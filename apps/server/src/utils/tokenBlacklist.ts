import Redis from "ioredis";
import { env } from "../config/env.js";

/**
 * Redis-backed JWT blacklist. On logout we push the token's `jti` (unique id)
 * into Redis with a TTL equal to the token's remaining lifetime. The auth
 * middleware rejects any request whose token jti is in the blacklist.
 *
 * Entries auto-expire so the blacklist never grows beyond a handful of MB
 * even at high logout volume.
 */
const KEY_PREFIX = "jwt:blacklist:";

// One process-wide client. Reuses the same Redis instance BullMQ uses but
// through its own connection so a slow blacklist op never blocks the queue.
let client: Redis | null = null;

function getClient(): Redis {
  if (client) return client;
  const isTls = env.REDIS_URL.startsWith("rediss://");
  client = new Redis(env.REDIS_URL, {
    tls: isTls ? {} : undefined,
    maxRetriesPerRequest: 2,
    enableReadyCheck: false,
    lazyConnect: false
  });
  client.on("error", (err) => {
    // Don't crash the process if Redis flaps — auth middleware fails open
    // (i.e. acts as if the jti isn't blacklisted) so users aren't all locked
    // out during a Redis outage. The trade-off is intentional.
    console.error(`[tokenBlacklist] Redis error: ${err.message}`);
  });
  return client;
}

/**
 * Add a token jti to the blacklist with a TTL. Caller computes ttlSeconds as
 * `tokenExp - nowEpoch` so the entry expires when the JWT does.
 */
export async function addToBlacklist(jti: string, ttlSeconds: number): Promise<void> {
  if (!jti) return;
  // Floor at 60s so jitter / clock-skew doesn't immediately drop the entry.
  const ttl = Math.max(60, Math.floor(ttlSeconds));
  try {
    await getClient().set(`${KEY_PREFIX}${jti}`, "1", "EX", ttl);
  } catch (err) {
    console.error(`[tokenBlacklist] add failed: ${(err as Error).message}`);
  }
}

/**
 * Returns true if the jti is in the blacklist. On Redis errors we return
 * false (fail open) — preferable to locking every user out during an outage.
 */
export async function isBlacklisted(jti: string): Promise<boolean> {
  if (!jti) return false;
  try {
    const v = await getClient().get(`${KEY_PREFIX}${jti}`);
    return v !== null;
  } catch (err) {
    console.error(`[tokenBlacklist] check failed: ${(err as Error).message}`);
    return false;
  }
}
