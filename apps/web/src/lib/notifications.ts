import { AUTH_TOKEN_STORAGE_KEY } from "@/stores/authStore";

/**
 * Client connector for the server's /ws/notifications hub. Handles:
 *   - Auth (JWT as ?token=… because browsers can't set headers on WS upgrade)
 *   - Exponential-backoff reconnect on drops
 *   - Heartbeat ping every 25s so proxies don't close the connection
 *   - A simple typed event bus that React hooks subscribe to
 *
 * Single global connection per browser tab. Created lazily on first
 * subscribe; auto-closes when the last subscriber unsubscribes.
 */

export interface RatingCreatedEvent {
  type: "rating.created";
  orgId: string;
  callId: string;
  candidateName: string | null;
  overallRating: number | null;
  agentName: string | null;
  at: string;
}

export interface CallTerminalEvent {
  type: "call.terminal";
  orgId: string;
  callId: string;
  status: string;
  candidateName: string | null;
  agentName: string | null;
  at: string;
}

export interface BatchCompletedEvent {
  type: "batch.completed";
  orgId: string;
  batchId: string;
  batchName: string;
  totalItems: number;
  successCount: number;
  failedCount: number;
  at: string;
}

export interface CampaignCompletedEvent {
  type: "campaign.completed";
  orgId: string;
  campaignId: string;
  campaignName: string;
  at: string;
}

// Emitted when the workspace crosses a monthly-minutes usage threshold (e.g.
// 80% / 100%). `pct` is the percentage of the monthly minute quota consumed.
export interface QuotaThresholdEvent {
  type: "quota.threshold";
  orgId: string;
  pct: number;
  at: string;
}

export type NotificationEvent =
  | RatingCreatedEvent
  | CallTerminalEvent
  | BatchCompletedEvent
  | CampaignCompletedEvent
  | QuotaThresholdEvent;

type Listener = (event: NotificationEvent) => void;

function wsUrl(): string {
  // Derive ws(s):// from the same origin the API uses. VITE_API_URL points
  // at the /api root, so strip that and swap the scheme.
  const apiBase = (import.meta.env.VITE_API_URL as string | undefined) ?? "http://localhost:3000/api";
  const origin = apiBase.replace(/\/api\/?$/, "");
  return origin.replace(/^http/, "ws") + "/ws/notifications";
}

class NotificationClient {
  private socket: WebSocket | null = null;
  private listeners = new Set<Listener>();
  private reconnectAttempts = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private intentionallyClosed = false;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    if (this.listeners.size === 1) this.connect();
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.disconnect();
    };
  }

  private connect(): void {
    this.intentionallyClosed = false;
    const token = window.localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    if (!token) {
      // No session — try again later in case the user logs in.
      this.scheduleReconnect();
      return;
    }

    try {
      const url = `${wsUrl()}?token=${encodeURIComponent(token)}`;
      this.socket = new WebSocket(url);
    } catch (err) {
      console.warn("[notifications] WebSocket construction failed:", err);
      this.scheduleReconnect();
      return;
    }

    this.socket.addEventListener("open", () => {
      this.reconnectAttempts = 0;
      this.startHeartbeat();
    });

    this.socket.addEventListener("message", (event) => {
      try {
        const parsed = JSON.parse(String(event.data)) as { type?: string };
        if (!parsed.type || parsed.type === "hello" || parsed.type === "pong") return;
        for (const l of this.listeners) {
          try {
            l(parsed as NotificationEvent);
          } catch (err) {
            console.warn("[notifications] listener threw:", err);
          }
        }
      } catch {
        // ignore malformed frames
      }
    });

    this.socket.addEventListener("close", () => {
      this.stopHeartbeat();
      this.socket = null;
      if (!this.intentionallyClosed) this.scheduleReconnect();
    });

    this.socket.addEventListener("error", () => {
      // Errors trigger a "close" too; let the close handler do the reconnect
      // bookkeeping.
    });
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = setInterval(() => {
      if (this.socket?.readyState === WebSocket.OPEN) {
        try {
          this.socket.send(JSON.stringify({ type: "ping" }));
        } catch {
          // Will surface via the error/close handlers
        }
      }
    }, 25_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (this.intentionallyClosed) return;
    if (this.reconnectTimer) return;
    // Exponential backoff with jitter; capped at 30s.
    const attempt = ++this.reconnectAttempts;
    const base = Math.min(30_000, 1000 * Math.pow(2, attempt - 1));
    const delay = base * (0.7 + Math.random() * 0.6);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private disconnect(): void {
    this.intentionallyClosed = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.stopHeartbeat();
    if (this.socket) {
      try {
        this.socket.close(1000, "client unsubscribe");
      } catch {
        // ignore
      }
      this.socket = null;
    }
  }
}

export const notificationClient = new NotificationClient();
