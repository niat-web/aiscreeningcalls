import Redis from "ioredis";
import { env } from "../config/env.js";

/**
 * Account lockout for the login endpoint. After too many failed attempts for a
 * given email inside the window we return 429, blunting credential-stuffing /
 * brute-force without locking a victim out permanently (the counter expires).
 *
 * Backing store: Redis when available (so the limit holds across all server
 * instances), otherwise a per-process in-memory Map fallback. The Redis client
 * is constructed the same way as the JWT blacklist (lazyConnect, 0 retries,
 * a "ready" gate) so a Redis outage never adds latency to the login path —
 * when Redis is down we transparently use the in-memory counter instead.
 */

const KEY_PREFIX = "login:fail:";
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const WINDOW_SECONDS = Math.floor(WINDOW_MS / 1000);

// ─── Redis client (mirrors tokenBlacklist's construction) ──────────────────
let client: Redis | null = null;
let isReady = false;
let connectAttemptedAt = 0;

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
    if (now - connectAttemptedAt > 30_000) {
      connectAttemptedAt = now;
      console.error(
        `[loginThrottle] Redis unreachable (${err.message || "no message"}). Falling back to in-memory lockout counters.`
      );
    }
  });
  client.connect().catch(() => {
    // retryStrategy keeps trying in the background; don't block startup.
  });
  return client;
}

// ─── In-memory fallback ────────────────────────────────────────────────────
// Map email → { count, expiresAt }. Used whenever Redis isn't ready. Entries
// are pruned lazily on access so the map can't grow unbounded.
const memCounters = new Map<string, { count: number; expiresAt: number }>();

function memGet(email: string): number {
  const entry = memCounters.get(email);
  if (!entry) return 0;
  if (entry.expiresAt <= Date.now()) {
    memCounters.delete(email);
    return 0;
  }
  return entry.count;
}

function memIncrement(email: string): void {
  const now = Date.now();
  const entry = memCounters.get(email);
  if (!entry || entry.expiresAt <= now) {
    memCounters.set(email, { count: 1, expiresAt: now + WINDOW_MS });
  } else {
    entry.count += 1;
  }
  if (memCounters.size > 5000 && Math.random() < 0.01) {
    for (const [k, v] of memCounters.entries()) {
      if (v.expiresAt <= now) memCounters.delete(k);
    }
  }
}

function key(email: string): string {
  return `${KEY_PREFIX}${email.toLowerCase()}`;
}

/**
 * Returns true if this email is currently locked out (>= MAX_ATTEMPTS failures
 * inside the window). Never throws / never blocks on a dead Redis.
 */
export async function isLoginLocked(email: string): Promise<boolean> {
  const c = getClient();
  if (isReady) {
    try {
      const v = await c.get(key(email));
      return v !== null && parseInt(v, 10) >= MAX_ATTEMPTS;
    } catch {
      // fall through to the in-memory counter
    }
  }
  return memGet(email.toLowerCase()) >= MAX_ATTEMPTS;
}

/**
 * Record one failed attempt for this email and (re)arm the window TTL.
 */
export async function recordFailedLogin(email: string): Promise<void> {
  const c = getClient();
  if (isReady) {
    try {
      const k = key(email);
      const count = await c.incr(k);
      // Set the TTL only on the first failure so the window is fixed from the
      // first miss, not extended by every subsequent attempt.
      if (count === 1) {
        await c.expire(k, WINDOW_SECONDS);
      }
      return;
    } catch {
      // fall through to the in-memory counter
    }
  }
  memIncrement(email.toLowerCase());
}

/**
 * Clear the failure counter for this email — call on a successful login.
 */
export async function resetFailedLogins(email: string): Promise<void> {
  const c = getClient();
  if (isReady) {
    try {
      await c.del(key(email));
    } catch {
      // ignore — best-effort reset
    }
  }
  memCounters.delete(email.toLowerCase());
}

export const LOGIN_MAX_ATTEMPTS = MAX_ATTEMPTS;
