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

// ── Full agent-config cache (dial-time → WS-connect) ────────────────────────
// The media WebSocket handler needs the FULL agent record (welcome, voice,
// prompt, STT/TTS settings…) the instant Plivo connects, so it can dispatch the
// cached welcome without a DB round trip on the pickup→welcome critical path.
// The call worker already loads this exact agent object to place the dial, so
// we stash the same object here for free (no extra query). handleCallSession
// reads it on connect and falls back to a DB read on any miss (server restart
// between dial and pickup, cross-machine WS, TTL expiry) — so a miss is only
// ever "as slow as today", never a failure.
interface CachedAgent {
  agent: unknown; // the Prisma Agent row, stored opaquely (MediaBridge casts it)
  storedAt: number;
}

const agentConfigCache = new Map<string, CachedAgent>();

export function setAgentConfigCache(callId: string, agent: unknown): void {
  agentConfigCache.set(callId, { agent, storedAt: Date.now() });
}

export function getAgentConfigCache(callId: string): unknown | null {
  const hit = agentConfigCache.get(callId);
  if (!hit) return null;
  if (Date.now() - hit.storedAt > CACHE_TTL_MS) {
    agentConfigCache.delete(callId);
    return null;
  }
  return hit.agent;
}

export function clearAgentConfigCache(callId: string): void {
  agentConfigCache.delete(callId);
}

// ── Call-fields cache (dial-time → WS-connect) ──────────────────────────────
// The 4 Call-row fields the bridge needs for {variable} interpolation. Stashed
// at dial time (the worker already loaded them) so pickup skips the
// `prisma.call.findUnique` on the welcome critical path entirely. Same-machine
// twin of dialContextStore's Redis copy; falls back to Redis → DB on a miss.
export interface CallFieldsCacheEntry {
  targetName: string | null;
  targetPhone: string | null;
  targetEmail: string | null;
  metadataJson: unknown;
}

const callFieldsCache = new Map<string, { fields: CallFieldsCacheEntry; storedAt: number }>();

export function setCallFieldsCache(callId: string, fields: CallFieldsCacheEntry): void {
  callFieldsCache.set(callId, { fields, storedAt: Date.now() });
}

export function getCallFieldsCache(callId: string): CallFieldsCacheEntry | null {
  const hit = callFieldsCache.get(callId);
  if (!hit) return null;
  if (Date.now() - hit.storedAt > CACHE_TTL_MS) {
    callFieldsCache.delete(callId);
    return null;
  }
  return hit.fields;
}

// Sweep stale entries every 5 minutes so a server that never sees the matching
// webhook (e.g. Plivo timeout) doesn't grow these maps forever.
setInterval(() => {
  const now = Date.now();
  for (const [callId, ctx] of cache.entries()) {
    if (now - ctx.storedAt > CACHE_TTL_MS) cache.delete(callId);
  }
  for (const [callId, entry] of agentConfigCache.entries()) {
    if (now - entry.storedAt > CACHE_TTL_MS) agentConfigCache.delete(callId);
  }
  for (const [callId, entry] of callFieldsCache.entries()) {
    if (now - entry.storedAt > CACHE_TTL_MS) callFieldsCache.delete(callId);
  }
}, 5 * 60_000).unref();
