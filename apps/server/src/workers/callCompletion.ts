import { EventEmitter } from "node:events";
import IORedis from "ioredis";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";

// Single in-process emitter the worker subscribes to and the Plivo webhook
// handler publishes to when a call reaches a terminal state.
// This lets the worker treat each job as "dial + wait for hangup" instead of
// "dial and immediately move on", so a batch of N candidates is processed
// strictly one-at-a-time.
const emitter = new EventEmitter();
emitter.setMaxListeners(100);

const TERMINAL_STATUSES = new Set(["completed", "busy", "failed", "no-answer", "canceled"]);

// ─── Cross-machine completion signalling (Redis pub/sub) ─────────────────────
// The in-process emitter above only wakes a worker on the SAME machine. With
// more than one Fly machine running, the Plivo hangup webhook can land on
// machine B while the worker that dialed the call is waiting on machine A.
// We mirror every completion onto a Redis channel so the waiting worker is
// woken regardless of which machine received the webhook. ioredis requires a
// SEPARATE connection for subscribing (a subscribed client can't issue normal
// commands), so we create a dedicated publisher and subscriber, configured the
// same way the Bull queues create theirs (TLS for rediss://).
const CALL_COMPLETED_CHANNEL = "call-completed";

const isTls = env.REDIS_URL.startsWith("rediss://");
const redisOptions = {
  tls: isTls ? {} : undefined,
  maxRetriesPerRequest: null as number | null,
  enableReadyCheck: false
};

// Guard: if REDIS_URL is unset/empty, degrade to the in-process emitter +
// DB-poll behaviour rather than crashing. (env defaults REDIS_URL to a local
// instance, so in practice these are always created, but the guard keeps the
// single-process / no-Redis case working.)
const redisConfigured = Boolean(env.REDIS_URL);

const publisher = redisConfigured ? new IORedis(env.REDIS_URL, redisOptions) : null;
const subscriber = redisConfigured ? new IORedis(env.REDIS_URL, redisOptions) : null;

// Don't let a transient Redis hiccup take the process down — the in-process
// fast path and DB poll keep things moving while ioredis reconnects.
publisher?.on("error", (err) =>
  console.warn(`[callCompletion] Redis publisher error: ${err.message}`)
);
subscriber?.on("error", (err) =>
  console.warn(`[callCompletion] Redis subscriber error: ${err.message}`)
);

if (subscriber) {
  subscriber.subscribe(CALL_COMPLETED_CHANNEL).catch((err) =>
    console.warn(`[callCompletion] Could not subscribe to ${CALL_COMPLETED_CHANNEL}: ${(err as Error).message}`)
  );
  subscriber.on("message", (channel, message) => {
    if (channel !== CALL_COMPLETED_CHANNEL) return;
    try {
      const { callId, status } = JSON.parse(message) as { callId: string; status: string };
      if (callId && status) {
        // Re-emit locally so any worker waiting on this machine resolves.
        emitter.emit(`call:${callId}:done`, status);
      }
    } catch {
      // Ignore malformed messages — the DB poll is the backstop.
    }
  });
}

export function notifyCallCompleted(callId: string, status: string): void {
  // 1) Fast path: wake any waiter on THIS machine immediately.
  emitter.emit(`call:${callId}:done`, status);
  // 2) Fan out to other machines via Redis. Fire-and-forget; the publisher's
  //    own waiters were already handled above, and the DB poll covers the rest
  //    if the publish ever fails.
  if (publisher) {
    publisher
      .publish(CALL_COMPLETED_CHANNEL, JSON.stringify({ callId, status }))
      .catch((err) =>
        console.warn(`[callCompletion] Redis publish failed for ${callId}: ${(err as Error).message}`)
      );
  }
}

// Wait for a call to reach a terminal status. Resolves on:
//   • Plivo hangup webhook (fast path, ~0ms after carrier reports hangup)
//   • Periodic DB poll (safety net for missed webhooks)
//   • Hard timeout (caps a stuck call so the queue never freezes)
export async function waitForCallCompletion(
  callId: string,
  opts: { timeoutMs?: number; pollMs?: number } = {}
): Promise<string> {
  const timeoutMs = opts.timeoutMs ?? 10 * 60_000; // 10 min hard cap
  const pollMs = opts.pollMs ?? 15_000;            // 15s DB poll safety

  // Short-circuit if the call is already terminal (race: webhook arrived
  // before we subscribed).
  const existing = await prisma.call.findUnique({
    where: { id: callId },
    select: { status: true }
  });
  if (existing && TERMINAL_STATUSES.has(existing.status)) {
    return existing.status;
  }

  return new Promise<string>((resolve) => {
    const eventName = `call:${callId}:done`;
    let settled = false;
    let pollTimer: NodeJS.Timeout | null = null;
    let timeoutTimer: NodeJS.Timeout | null = null;

    const cleanup = () => {
      if (settled) return;
      settled = true;
      emitter.off(eventName, onEvent);
      if (pollTimer) clearInterval(pollTimer);
      if (timeoutTimer) clearTimeout(timeoutTimer);
    };

    const onEvent = (status: string) => {
      cleanup();
      resolve(status);
    };

    emitter.once(eventName, onEvent);

    pollTimer = setInterval(async () => {
      try {
        const row = await prisma.call.findUnique({
          where: { id: callId },
          select: { status: true }
        });
        if (row && TERMINAL_STATUSES.has(row.status)) {
          cleanup();
          resolve(row.status);
        }
      } catch {
        // Swallow — next poll or webhook will recover.
      }
    }, pollMs);

    timeoutTimer = setTimeout(() => {
      cleanup();
      resolve("timeout");
    }, timeoutMs);
  });
}
