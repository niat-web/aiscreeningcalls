import Redis from "ioredis";
import { env } from "../../config/env.js";
import type { CallContext } from "./callContextCache.js";

/**
 * Redis-backed dial-time context — the cross-machine twin of the in-memory
 * caches in callContextCache.ts.
 *
 * WHY: we run 2+ Fly machines. The machine that DIALS a call stashes the
 * auth-token/engine/agent/call-fields in ITS memory, but Fly's proxy may route
 * Plivo's /answer webhook and media WebSocket to the OTHER machine — whose
 * memory has nothing. That miss falls back to 2-3 Mongo Atlas queries right on
 * the pickup→welcome critical path (+300-600ms), and silently loses the
 * `shouldRecord` flag (cross-machine calls were never recorded).
 *
 * Writing the same payload to Redis at dial time (fire-and-forget) lets ANY
 * machine restore it in ~1ms. Read order everywhere stays:
 *   memory (same machine, free) → Redis (~1ms) → DB (as slow as before).
 *
 * Discipline mirrors welcomeCacheStore: lazy connect, fail OPEN — if Redis is
 * down, callers just use the existing DB fallback; a call can never break
 * because of this store.
 */

const KEY_PREFIX = "dial-ctx:";
// Matches callContextCache CACHE_TTL_MS (30 min) — the webhook/WS fire within
// seconds of dial; a never-answered call's entry just expires.
const TTL_SECONDS = 30 * 60;

/** The Call-row fields the media bridge needs for {variable} interpolation. */
export interface CallFields {
  targetName: string | null;
  targetPhone: string | null;
  targetEmail: string | null;
  metadataJson: unknown;
}

export interface StoredDialContext {
  ctx: Omit<CallContext, "storedAt">;
  /** The full Prisma Agent row, stored opaquely (bridge casts it). JSON
   *  round-trip turns Dates into strings — the bridge never reads agent date
   *  fields, verified before shipping. */
  agent: unknown;
  callFields: CallFields;
}

let client: Redis | null = null;
let isReady = false;
let errorLoggedAt = 0;

function getClient(): Redis {
  if (client) return client;
  const isTls = env.REDIS_URL.startsWith("rediss://");
  client = new Redis(env.REDIS_URL, {
    tls: isTls ? {} : undefined,
    maxRetriesPerRequest: 0,
    enableOfflineQueue: false,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(times * 500, 10_000)
  });
  client.on("ready", () => { isReady = true; });
  client.on("end", () => { isReady = false; });
  client.on("error", (err) => {
    isReady = false;
    // Log at most once a minute — a down Redis shouldn't spam every dial.
    if (Date.now() - errorLoggedAt > 60_000) {
      errorLoggedAt = Date.now();
      console.warn(`[dialContextStore] Redis error (failing open): ${err.message}`);
    }
  });
  void client.connect().catch(() => undefined);
  return client;
}

/** Fire-and-forget write at dial time. Never throws, never blocks the dial. */
export function saveDialContext(callId: string, payload: StoredDialContext): void {
  try {
    const c = getClient();
    if (!isReady) return; // fail open — memory cache still covers same-machine
    void c
      .setex(KEY_PREFIX + callId, TTL_SECONDS, JSON.stringify(payload))
      .catch(() => undefined);
  } catch {
    /* fail open */
  }
}

/** Cross-machine restore. Returns null on miss, parse error, or Redis down. */
export async function loadDialContext(callId: string): Promise<StoredDialContext | null> {
  try {
    const c = getClient();
    if (!isReady) return null;
    const raw = await c.get(KEY_PREFIX + callId);
    if (!raw) return null;
    return JSON.parse(raw) as StoredDialContext;
  } catch {
    return null;
  }
}
