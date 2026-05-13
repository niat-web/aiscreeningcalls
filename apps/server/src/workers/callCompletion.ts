import { EventEmitter } from "node:events";
import { prisma } from "../db/prisma.js";

// Single in-process emitter the worker subscribes to and the Plivo/Exotel
// webhook handlers publish to when a call reaches a terminal state.
// This lets the worker treat each job as "dial + wait for hangup" instead of
// "dial and immediately move on", so a batch of N candidates is processed
// strictly one-at-a-time.
const emitter = new EventEmitter();
emitter.setMaxListeners(100);

const TERMINAL_STATUSES = new Set(["completed", "busy", "failed", "no-answer", "canceled"]);

export function notifyCallCompleted(callId: string, status: string): void {
  emitter.emit(`call:${callId}:done`, status);
}

// Wait for a call to reach a terminal status. Resolves on:
//   • Plivo/Exotel hangup webhook (fast path, ~0ms after carrier reports hangup)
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
