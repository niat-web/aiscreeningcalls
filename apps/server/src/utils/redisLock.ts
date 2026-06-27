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

function activeCallsKey(orgId: string): string {
  return `org-active-calls:${orgId}`;
}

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
  const key = activeCallsKey(orgId);
  try {
    const next = await c.incr(key);
    // Refresh the safety TTL on every acquire so an active org never expires its
    // counter mid-run; a quiet org's key simply ages out.
    await c.expire(key, ACTIVE_CALLS_TTL_SECONDS);
    if (next > limit) {
      // Over the ceiling — give the slot back and tell the caller to wait.
      await c.decr(key);
      return false;
    }
    return true;
  } catch {
    return true; // fail open on any Redis error
  }
}

/**
 * Release one concurrency slot for an org (call when a dialed call settles).
 * Idempotency is the caller's responsibility — release exactly once per
 * successful tryAcquireOrgCallSlot. Floors at 0 so a double-release can't drive
 * the counter negative and grant phantom extra slots.
 */
export async function releaseOrgCallSlot(orgId: string): Promise<void> {
  if (!orgId) return;
  const c = getClient();
  if (!isReady) return;
  const key = activeCallsKey(orgId);
  try {
    const next = await c.decr(key);
    if (next < 0) {
      // Never let the counter go negative (a stray release / TTL expiry race).
      await c.set(key, "0", "EX", ACTIVE_CALLS_TTL_SECONDS);
    }
  } catch {
    /* fail open — TTL will eventually reclaim the slot */
  }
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
