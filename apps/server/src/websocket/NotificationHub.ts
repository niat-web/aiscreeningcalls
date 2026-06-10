import type { Server } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { verifyAuthToken } from "../utils/auth.js";
import { isBlacklisted } from "../utils/tokenBlacklist.js";
import { prisma } from "../db/prisma.js";

/**
 * Real-time notification fan-out for in-app events (ratings finished, batches
 * completed, campaigns completed, calls ending). Independent from the media
 * bridge — this hub mounts at /ws/notifications and is authenticated with the
 * user's regular JWT (passed as `?token=…` because browsers can't set
 * Authorization headers on WebSocket connects).
 *
 * Topology: per-org rooms. Anyone in org X gets every event published to org X.
 * No cross-org leakage.
 *
 * Connections are deliberately lightweight: only auth at upgrade, no per-event
 * DB lookups. Heavy work (rendering, cache invalidation, browser notifications)
 * happens on the client.
 */

export type NotificationEvent =
  | {
      type: "rating.created";
      orgId: string;
      callId: string;
      candidateName: string | null;
      overallRating: number | null;
      agentName: string | null;
      at: string;
    }
  | {
      type: "call.terminal";
      orgId: string;
      callId: string;
      status: string;
      candidateName: string | null;
      agentName: string | null;
      at: string;
    }
  | {
      type: "batch.completed";
      orgId: string;
      batchId: string;
      batchName: string;
      totalItems: number;
      successCount: number;
      failedCount: number;
      at: string;
    }
  | {
      type: "campaign.completed";
      orgId: string;
      campaignId: string;
      campaignName: string;
      at: string;
    }
  | {
      type: "quota.threshold";
      orgId: string;
      // Usage percentage threshold just crossed (80, 95 or 100).
      pct: number;
      // Billed minutes used / the effective minute allowance for this IST month.
      usedMinutes: number;
      limitMinutes: number;
      at: string;
    };

interface Subscription {
  socket: WebSocket;
  orgId: string;
  userId: string;
}

// orgId → set of subscriptions. We keep a flat list inside each org so
// publish is O(N_subs_in_org) and the common case (one or two browser tabs
// open) is microseconds.
const roomsByOrg = new Map<string, Set<Subscription>>();

function addSub(sub: Subscription): void {
  const set = roomsByOrg.get(sub.orgId) ?? new Set<Subscription>();
  set.add(sub);
  roomsByOrg.set(sub.orgId, set);
}

function removeSub(sub: Subscription): void {
  const set = roomsByOrg.get(sub.orgId);
  if (!set) return;
  set.delete(sub);
  if (set.size === 0) roomsByOrg.delete(sub.orgId);
}

function safeSend(socket: WebSocket, payload: unknown): void {
  if (socket.readyState !== WebSocket.OPEN) return;
  try {
    socket.send(JSON.stringify(payload));
  } catch {
    // Closed connections fall out of the room on the next remove cycle.
  }
}

/**
 * Publish a notification to every connected client in the org. Safe to call
 * from any worker / route — silent no-op if nobody is listening.
 *
 * Returns the number of clients the event was delivered to (useful for tests
 * + logging).
 */
export function publishNotification(event: NotificationEvent): number {
  const set = roomsByOrg.get(event.orgId);
  if (!set || set.size === 0) return 0;
  let delivered = 0;
  for (const sub of set) {
    safeSend(sub.socket, event);
    delivered += 1;
  }
  return delivered;
}

/**
 * Mount the notification WebSocket on the existing HTTP server. Auth is via
 * a JWT passed as the `token` query param (browsers can't set Authorization
 * headers on WebSocket upgrades). The token MUST be a regular access token
 * issued by /api/auth/login — same JWT used for HTTP requests.
 */
export function mountNotificationHub(server: Server): WebSocketServer {
  const wss = new WebSocketServer({ noServer: true });

  server.on("upgrade", async (request, socket, head) => {
    if (!request.url?.startsWith("/ws/notifications")) {
      // Other handlers will pick this up (media bridge etc.). Don't destroy
      // here.
      return;
    }

    const url = new URL(request.url, "http://placeholder");
    const token = url.searchParams.get("token");
    if (!token) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    let payload;
    try {
      payload = verifyAuthToken(token);
    } catch {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    if (payload.jti && (await isBlacklisted(payload.jti))) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    // Authoritative check against the DB: a long-lived socket must be tied to a
    // user who is still active and whose tokenVersion still matches the token.
    // We also take organizationId from the DB row (not the token claim) so the
    // socket joins the room it's actually entitled to.
    let dbUser;
    try {
      dbUser = await prisma.user.findUnique({
        where: { id: payload.userId },
        select: { id: true, isActive: true, organizationId: true, tokenVersion: true }
      });
    } catch {
      socket.write("HTTP/1.1 500 Internal Server Error\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    if (!dbUser || !dbUser.isActive || (payload.tv ?? 0) !== (dbUser.tokenVersion ?? 0)) {
      socket.write("HTTP/1.1 401 Unauthorized\r\nContent-Length: 0\r\nConnection: close\r\n\r\n");
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      const sub: Subscription = {
        socket: ws,
        // Room membership comes from the DB row, never the (possibly stale)
        // token claim.
        orgId: dbUser!.organizationId,
        userId: dbUser!.id
      };
      addSub(sub);

      // Greet the client so the frontend knows the connection is live.
      safeSend(ws, { type: "hello", orgId: sub.orgId, at: new Date().toISOString() });

      // Heartbeat: server expects a ping every ~25s from the client (browsers
      // can't send pings, so the client sends a {type:"ping"} message and we
      // reply with {type:"pong"}). A connection that goes 60s without any
      // inbound message is presumed dead and closed.
      let lastInboundAt = Date.now();
      const heartbeat = setInterval(() => {
        if (Date.now() - lastInboundAt > 60_000) {
          try { ws.terminate(); } catch { /* ignore */ }
          clearInterval(heartbeat);
        }
      }, 15_000);

      ws.on("message", (data) => {
        lastInboundAt = Date.now();
        try {
          const msg = JSON.parse(data.toString()) as { type?: string };
          if (msg.type === "ping") safeSend(ws, { type: "pong", at: new Date().toISOString() });
        } catch {
          // ignore malformed frames
        }
      });

      ws.on("close", () => {
        removeSub(sub);
        clearInterval(heartbeat);
      });

      ws.on("error", () => {
        removeSub(sub);
        clearInterval(heartbeat);
      });
    });
  });

  return wss;
}
