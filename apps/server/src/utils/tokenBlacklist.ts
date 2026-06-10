import Redis from "ioredis";
import { env } from "../config/env.js";

/**
 * Redis-backed JWT blacklist. On logout we push the token's `jti` (unique id)
 * into Redis with a TTL equal to the token's remaining lifetime. The auth
 * middleware rejects any request whose token jti is in the blacklist.
 *
 * Entries auto-expire so the blacklist never grows beyond a handful of MB
 * even at high logout volume.
 *
 * IMPORTANT: this module sits in the HOT PATH of every authenticated
 * request. When Redis is unreachable we MUST fail open in milliseconds —
 * never block the request waiting for retries. A naive ioredis client with
 * `maxRetriesPerRequest > 0` will add seconds of latency to every API call
 * during a Redis outage. We avoid that by:
 *   - lazyConnect: true → no startup connect attempt that fails N times
 *   - maxRetriesPerRequest: 0 → an operation either succeeds against an
 *     established connection or returns instantly
 *   - a "ready" gate that short-circuits ALL ops when not connected
 *
 * Net effect when Redis is down: every isBlacklisted() returns false in
 * <1 ms, every addToBlacklist() is a silent no-op, and the app continues
 * to function normally (with the caveat that revoked tokens stay valid
 * until JWT expiry instead of being immediately killed).
 */
const KEY_PREFIX = "jwt:blacklist:";

// One process-wide client. Reuses the same Redis instance BullMQ uses but
// through its own connection so a slow blacklist op never blocks the queue.
let client: Redis | null = null;
// Tracks the most recent successful "ready" handshake. Without this gate
// we'd let ioredis time-out every single request when the server is offline.
let isReady = false;
let connectAttemptedAt = 0;

function getClient(): Redis {
  if (client) return client;
  const isTls = env.REDIS_URL.startsWith("rediss://");
  client = new Redis(env.REDIS_URL, {
    tls: isTls ? {} : undefined,
    // 0 retries = "either it works against a live connection or it fails
    // instantly". Critical for keeping the auth-middleware hot path fast
    // during a Redis outage.
    maxRetriesPerRequest: 0,
    enableReadyCheck: true,
    lazyConnect: true,
    // Don't spam reconnect attempts more than once a second.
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
    // Down-shift to debug-level noise so a Redis outage doesn't spam the
    // log with thousands of identical lines. The single console.error per
    // restart attempt below is enough signal for ops.
    const now = Date.now();
    if (now - connectAttemptedAt > 30_000) {
      connectAttemptedAt = now;
      console.error(
        `[tokenBlacklist] Redis unreachable (${err.message || "no message"}). Blacklist is failing open until Redis is back.`
      );
    }
  });
  // Kick off the lazy connect once.
  client.connect().catch(() => {
    // Initial connect failed → retryStrategy will keep trying in the
    // background. Don't block startup.
  });
  return client;
}

/**
 * Add a token jti to the blacklist with a TTL. Caller computes ttlSeconds as
 * `tokenExp - nowEpoch` so the entry expires when the JWT does. Silent no-op
 * if Redis isn't currently connected.
 */
export async function addToBlacklist(jti: string, ttlSeconds: number): Promise<void> {
  if (!jti) return;
  const c = getClient();
  if (!isReady) {
    // Don't silently swallow the revocation. The caller (logout / password
    // change) also bumps the user's tokenVersion, which invalidates the token
    // regardless, but ops should still see that the blacklist couldn't record
    // it so a Redis outage is visible.
    console.warn(
      `[tokenBlacklist] Redis not ready — skipped blacklisting jti=${jti}. Token is still revoked via tokenVersion bump.`
    );
    return;
  }
  const ttl = Math.max(60, Math.floor(ttlSeconds));
  try {
    await c.set(`${KEY_PREFIX}${jti}`, "1", "EX", ttl);
  } catch {
    // Already covered by the "error" listener above.
  }
}

/**
 * Returns true if the jti is in the blacklist. Critical hot path — never
 * waits on a disconnected Redis. Fails open (returns false) immediately
 * when not connected.
 */
export async function isBlacklisted(jti: string): Promise<boolean> {
  if (!jti) return false;
  const c = getClient();
  // Short-circuit: if Redis isn't healthy right now, treat as "not
  // blacklisted" without making the round-trip. This is what keeps the
  // auth middleware fast during a Redis outage.
  if (!isReady) return false;
  try {
    const v = await c.get(`${KEY_PREFIX}${jti}`);
    return v !== null;
  } catch {
    return false;
  }
}
