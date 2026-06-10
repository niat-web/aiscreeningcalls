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
