/**
 * Tiny in-memory cache populated at dial-time so the Plivo `/answer` webhook
 * can respond in ~30ms instead of doing two DB queries (Call lookup + org
 * Plivo credential lookup) inside its critical path.
 *
 * The answer webhook fires within 0–20s of dial — well inside this TTL. If
 * the cache is missed for any reason (server restart between dial and answer,
 * race, etc.), the webhook handler falls back to its previous DB-backed path.
 *
 * Auto-evicts after CACHE_TTL_MS so a never-answered call doesn't leak.
 */

const CACHE_TTL_MS = 30 * 60_000; // 30 minutes — generous; Plivo ring_timeout is 45s.

export interface CallContext {
  authToken: string;
  engine: string; // "announcement" | "pipeline" | "gemini-live"
  agentId: string;
  organizationId: string;
  // Whether this call should be recorded (platform master switch AND the
  // agent's per-agent toggle were both ON at dial time). The MediaBridge
  // reads this when the WS opens to decide whether to spin up a recorder.
  shouldRecord?: boolean;
  storedAt: number;
}

const cache = new Map<string, CallContext>();

export function setCallContext(callId: string, ctx: Omit<CallContext, "storedAt">): void {
  cache.set(callId, { ...ctx, storedAt: Date.now() });
}

export function getCallContext(callId: string): CallContext | null {
  const hit = cache.get(callId);
  if (!hit) return null;
  if (Date.now() - hit.storedAt > CACHE_TTL_MS) {
    cache.delete(callId);
    return null;
  }
  return hit;
}

export function clearCallContext(callId: string): void {
  cache.delete(callId);
}

// Sweep stale entries every 5 minutes so a server that never sees the matching
// webhook (e.g. Plivo timeout) doesn't grow this map forever.
setInterval(() => {
  const now = Date.now();
  for (const [callId, ctx] of cache.entries()) {
    if (now - ctx.storedAt > CACHE_TTL_MS) cache.delete(callId);
  }
}, 5 * 60_000).unref();
