import Redis from "ioredis";
import { env } from "../config/env.js";

/**
 * Minimal best-effort Redis mutex, used to serialize the dial-time quota gate
 * per organization. Across multiple machines two workers can both pass
 * checkQuota for the same org before either has placed its call, blowing past
 * the monthly-minute cap. Holding a short per-org lock around checkQuota+dial
 * closes that race.
 *
 * Degrades gracefully: if Redis is unreachable / not configured, acquisition
 * returns a no-op release and the caller proceeds exactly as before (current
 * behaviour). This is a guard against a rare overspend, NOT a correctness
 * requirement — failing open is the right trade-off.
 *
 * Reuses the same fail-open client discipline as tokenBlacklist (lazyConnect,
 * 0 retries, a "ready" gate) so a Redis outage never adds latency to dialing.
 */
let client: Redis | null = null;
let isReady = false;
let connectErrorLoggedAt = 0;

function getClient(): Redis {
  if (client) return client;
  const isTls = env.REDIS_URL.startsWith("rediss://");
  client = new Redis(env.REDIS_URL, {
    tls: isTls ? {} : undefined,
    maxRetriesPerRequest: 0,
    enableReadyCheck: true,
    lazyConnect: true,
    retryStrategy: (times) => Math.min(1000 * times, 5_000)
  });
  client.on("ready", () => {
    isReady = true;
  });
  client.on("end", () => {
    isReady = false;
  });
  client.on("error", (err) => {
    isReady = false;
    const now = Date.now();
    if (now - connectErrorLoggedAt > 30_000) {
      connectErrorLoggedAt = now;
      console.warn(
        `[redisLock] Redis unreachable (${err.message || "no message"}). Per-org quota lock failing open until Redis is back.`
      );
    }
  });
  client.connect().catch(() => {
    /* retryStrategy keeps trying in the background */
  });
  return client;
}

// No-op release for the fail-open path so callers can always `await release()`.
const NOOP_RELEASE = async (): Promise<void> => {};

// ─── Per-org live-call concurrency gate ────────────────────────────────────
// A Redis counter per org tracks how many of its calls are on the line RIGHT
// NOW. The dialer increments it just before placing a call and decrements when
// the call settles, so the sum is shared across ALL machines. The super-admin
// sets each org's ceiling via Organization.maxConcurrentCalls; the dialer reads
// that and refuses to exceed it (re-queues the job instead).
//
// Fail-open, same discipline as the lock above: if Redis is down the counter
// helpers degrade to "no limit" so dialing never stalls on a Redis outage.
// Each counter key carries a TTL so a crashed worker that never decrements
// can't leak a permanently-inflated count and wedge an org's dialing forever.
const ACTIVE_CALLS_TTL_SECONDS = 30 * 60; // > max call duration (10m cap) + slack

// Release resilience: a slot reserved with INCR MUST be brought back down, or it
// leaks and — with a low per-org limit — permanently wedges the org's dialing.
// The old release skipped the decrement whenever the client wasn't "ready" at
// that instant, so a single transient Redis reconnect between dial and settle
// stranded the slot forever. Retry the decrement a few times so a brief blip
// can't drop it.
const RELEASE_MAX_ATTEMPTS = 5;
const RELEASE_RETRY_DELAY_MS = 200;

function activeCallsKey(orgId: string): string {
  return `org-active-calls:${orgId}`;
}

// Atomic reserve, evaluated server-side so the two machines can't interleave an
// INCR / limit-check / EXPIRE. Crucially the TTL is refreshed ONLY when a slot
// is actually granted — NOT on the rejection path. The old code ran EXPIRE on
// every call (grants and rejections alike), so a leaked counter kept having its
// 30-min TTL refreshed by the very calls it was blocking and never aged out.
// Now a wedged org produces only rejections → no TTL refresh → the leak expires
// and dialing self-heals.
//   KEYS[1] = counter key   ARGV[1] = limit   ARGV[2] = ttl seconds
//   returns 1 = granted, 0 = over the ceiling (roll back, caller re-queues)
const ACQUIRE_SLOT_LUA = `
local next = redis.call('incr', KEYS[1])
if next > tonumber(ARGV[1]) then
  redis.call('decr', KEYS[1])
  return 0
end
redis.call('expire', KEYS[1], tonumber(ARGV[2]))
return 1
`;

/**
 * Try to reserve one concurrency slot for an org. Atomically increments the
 * org's live-call counter and returns whether the post-increment value is still
 * within `limit`. If it would exceed the limit, the increment is rolled back and
 * `false` is returned (the caller should re-queue, not dial).
 *
 * Fails open: when Redis is unreachable it returns `true` (slot granted) so a
 * Redis outage never blocks dialing — matching the existing quota-lock policy.
 */
export async function tryAcquireOrgCallSlot(
  orgId: string,
  limit: number
): Promise<boolean> {
  if (!orgId) return true;
  // A non-positive limit is treated as "no concurrency" — but callers normalize
  // to >= 1, so this is just a defensive guard.
  if (!Number.isFinite(limit) || limit < 1) limit = 1;
  const c = getClient();
  if (!isReady) return true; // fail open
  try {
    const granted = await c.eval(
      ACQUIRE_SLOT_LUA,
      1,
      activeCallsKey(orgId),
      limit,
      ACTIVE_CALLS_TTL_SECONDS
    );
    return Number(granted) === 1;
  } catch {
    return true; // fail open on any Redis error
  }
}

/**
 * Release one concurrency slot for an org (call when a dialed call settles).
 * Idempotency is the caller's responsibility — release exactly once per
 * successful tryAcquireOrgCallSlot. Floors at 0 so a double-release can't drive
 * the counter negative and grant phantom extra slots.
 *
 * Resilient to a transient Redis reconnect: retries the decrement briefly rather
 * than silently skipping it (which used to leak the slot on any blip). Only if
 * Redis stays down for the whole retry window does it give up — and then the
 * 30-min TTL is the last-resort reclaim (which now actually fires, because the
 * acquire path no longer refreshes the TTL on rejections).
 */
export async function releaseOrgCallSlot(orgId: string): Promise<void> {
  if (!orgId) return;
  const c = getClient();
  const key = activeCallsKey(orgId);
  for (let attempt = 0; attempt < RELEASE_MAX_ATTEMPTS; attempt++) {
    if (isReady) {
      try {
        const next = await c.decr(key);
        if (next < 0) {
          // Never let the counter go negative (a stray release / TTL expiry race).
          await c.set(key, "0", "EX", ACTIVE_CALLS_TTL_SECONDS);
        }
        return;
      } catch {
        // fall through and retry — a blip mustn't strand the slot
      }
    }
    await new Promise((r) => setTimeout(r, RELEASE_RETRY_DELAY_MS));
  }
  /* Redis unreachable for the whole window — the 30-min TTL reclaims the slot. */
}

/**
 * Acquire a per-org lock. Returns a release() to call when done (in a finally).
 * When Redis is down / the key is already held, returns the no-op release and
 * the caller proceeds without the lock (degrades to current behaviour). Kept
 * deliberately simple — no spin/retry; a contended dial just goes through.
 */
export async function acquireOrgQuotaLock(
  orgId: string,
  ttlMs = 5000
): Promise<() => Promise<void>> {
  if (!orgId) return NOOP_RELEASE;
  const c = getClient();
  if (!isReady) return NOOP_RELEASE;
  const key = `org-quota-lock:${orgId}`;
  const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  try {
    const ok = await c.set(key, token, "PX", ttlMs, "NX");
    if (ok !== "OK") return NOOP_RELEASE;
  } catch {
    return NOOP_RELEASE;
  }
  // Release only if we still own the key (compare-and-delete), so we never
  // delete a lock another worker took after ours expired.
  return async () => {
    try {
      const current = await c.get(key);
      if (current === token) await c.del(key);
    } catch {
      /* lock will expire on its own via PX TTL */
    }
  };
}

// ─── Per-org ANNOUNCEMENT dial pacing (rate gate) ──────────────────────────
// Enforces "at most one announcement dial every `gapSeconds`" for an org,
// shared across both machines via a single Redis key. Used ONLY for
// announcement (one-way) calls — two-way conversation dials never call this.
//
// Implementation: a SET NX with a `gapSeconds` TTL acts as a cooldown. If the
// key is absent, we claim it (TTL = gap) and allow the dial. If it's present,
// another dial happened within the window → we report how many ms remain so
// the caller can wait exactly that long and retry, producing a steady one-per-
// gap cadence without bursts. Fails OPEN (allow immediately) when Redis is down
// or gapSeconds<=0, so pacing never blocks dialing on an outage.
//
//   returns { allowed: true } when the dial may proceed now, or
//           { allowed: false, waitMs } when it must wait before retrying.
export async function tryAcquireAnnouncementDialSlot(
  orgId: string,
  gapSeconds: number
): Promise<{ allowed: boolean; waitMs: number }> {
  if (!orgId || gapSeconds <= 0) return { allowed: true, waitMs: 0 };
  const c = getClient();
  if (!isReady) return { allowed: true, waitMs: 0 }; // fail open
  const key = `org-announce-pace:${orgId}`;
  try {
    // Claim the cooldown window atomically. PX in ms; NX = only if absent.
    const ok = await c.set(key, String(Date.now()), "PX", gapSeconds * 1000, "NX");
    if (ok === "OK") return { allowed: true, waitMs: 0 };
    // Someone holds the window — find how long until it frees.
    const pttl = await c.pttl(key);
    const waitMs = pttl > 0 ? pttl : gapSeconds * 1000;
    return { allowed: false, waitMs };
  } catch {
    return { allowed: true, waitMs: 0 }; // fail open
  }
}
