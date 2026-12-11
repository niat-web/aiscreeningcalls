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

// The client connects lazily, so the first slot check after a machine starts
// used to find it "not ready", fail open, and dial without counting the call —
// while its release still decremented, leaving the shared counter one short for
// the rest of the batch (5 allowed, 7 live). Wait briefly for the connection
// instead, so only a real Redis outage fails open.
const READY_WAIT_MS = 2_500;

async function waitForReady(): Promise<boolean> {
  const c = getClient();
  if (isReady) return true;
  return new Promise((resolve) => {
    const onReady = () => {
      clearTimeout(timer);
      resolve(true);
    };
    const timer = setTimeout(() => {
      c.off("ready", onReady);
      resolve(isReady);
    }, READY_WAIT_MS);
    c.once("ready", onReady);
  });
}

/** Open the Redis connection at boot so the first dial never waits for it. */
export function warmRedisLock(): void {
  getClient();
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
 * `granted: false` is returned (the caller should re-queue, not dial).
 *
 * Fails CLOSED: when Redis can't be reached the call is not dialled (the
 * worker waits, then hands it back to the queue), because dialling uncounted
 * is exactly how an org went over its limit. Nothing is lost by waiting — the
 * call queue itself lives in Redis, so no call can start while it is down.
 * `counted` says whether the counter was actually incremented; release the
 * slot only when it was.
 */
export async function tryAcquireOrgCallSlot(
  orgId: string,
  limit: number
): Promise<{ granted: boolean; counted: boolean }> {
  if (!orgId) return { granted: true, counted: false };
  // A non-positive limit is treated as "no concurrency" — but callers normalize
  // to >= 1, so this is just a defensive guard.
  if (!Number.isFinite(limit) || limit < 1) limit = 1;
  const c = getClient();
  if (!(await waitForReady())) return { granted: false, counted: false };
  try {
    const granted = await c.eval(
      ACQUIRE_SLOT_LUA,
      1,
      activeCallsKey(orgId),
      limit,
      ACTIVE_CALLS_TTL_SECONDS
    );
    const ok = Number(granted) === 1;
    return { granted: ok, counted: ok };
  } catch {
    return { granted: false, counted: false };
  }
}

/** The org's live-call counter, or null when Redis can't be read right now. */
export async function readOrgCallSlots(orgId: string): Promise<number | null> {
  if (!orgId || !isReady) return null;
  try {
    const raw = await getClient().get(activeCallsKey(orgId));
    return raw === null ? 0 : Math.max(0, Number(raw) || 0);
  } catch {
    return null;
  }
}

// Correct the counter against the real number of live calls (from the DB).
// Relative INCRBY/DECRBY, evaluated atomically, so a dial that reserves a slot
// at the same moment is never overwritten, and two machines correcting at once
// can't apply the same fix twice.
//   KEYS[1] = counter   ARGV[1] = live calls in DB   ARGV[2] = confirmed excess
//   ARGV[3] = ttl       returns the counter after the fix
const RECONCILE_SLOTS_LUA = `
local c = tonumber(redis.call('get', KEYS[1]) or '0')
local live = tonumber(ARGV[1])
local excess = tonumber(ARGV[2])
if c < live then
  redis.call('incrby', KEYS[1], live - c)
  redis.call('expire', KEYS[1], tonumber(ARGV[3]))
  return live
end
if excess > 0 and c - excess >= live then
  return redis.call('decrby', KEYS[1], excess)
end
return c
`;

/**
 * Raise the counter to `liveInDb` when it is below it (calls on the line that
 * were never counted — the over-limit case), or lower it by `confirmedExcess`
 * (slots leaked by a crashed worker). Returns the new value, or null when
 * Redis can't be reached.
 */
export async function reconcileOrgCallSlots(
  orgId: string,
  liveInDb: number,
  confirmedExcess: number
): Promise<number | null> {
  if (!orgId || !isReady) return null;
  try {
    const next = await getClient().eval(
      RECONCILE_SLOTS_LUA,
      1,
      activeCallsKey(orgId),
      Math.max(0, liveInDb),
      Math.max(0, confirmedExcess),
      ACTIVE_CALLS_TTL_SECONDS
    );
    return Number(next);
  } catch {
    return null;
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

// ─── GLOBAL dial-rate gate (Plivo CPS ceiling) ──────────────────────────────
// Plivo enforces a per-account CALLS-PER-SECOND limit — 2 CPS on this account.
// It is a rate on STARTING calls, completely unrelated to how many may be live
// at once (50 concurrency). Exceeding it does not queue: Plivo rejects the
// request outright and the call lands in the UI as a bare "failed" with no
// duration and no hangup cause — indistinguishable from a genuine no-answer.
//
// That is exactly the trap in making the dialer more parallel. Until now the
// org concurrency ceiling of 2 was ACCIDENTALLY acting as the rate limiter (at
// most 2 workers could ever dial at once, which is ≤2 CPS by construction).
// Raising maxConcurrentCalls to 10 removes that protection: 10 free workers
// dial in the same millisecond, ~8 are rejected, and the batch looks broken.
// So every dial — two-way, announcement, callback, test — passes through here.
//
// Evenly SPACED, not bucketed. A plain "N per second" counter fires all N in
// the first millisecond of each second, which is still a burst as far as the
// carrier is concerned. Instead each caller reserves the next free instant on a
// shared timeline and is told exactly how long to sleep, producing the steady
// one-call-per-interval cadence the provider expects.
//
// Reservation is FIFO by arrival, so it is fair across organisations AND across
// agents within one organisation by construction: whoever asks first gets the
// next slot, regardless of which org/agent they belong to or how large their
// batch is. That is what lets several agents in the same org dial together
// without one batch starving another.
//
// Fails OPEN when Redis is unreachable, matching every other gate in this file —
// a Redis outage must never stop dialling. The provider's own rate limit is
// still the backstop in that window.
const DIAL_GATE_KEY = "plivo-dial-gate";

// Reserve the next slot and return how many ms to wait for it.
//   KEYS[1] = gate key
//   ARGV[1] = minimum interval between dials, ms
//   ARGV[2] = caller's clock, ms
//   ARGV[3] = key TTL, ms  (self-heals if dialling stops)
// returns: ms the caller must sleep before dialling (0 = go now)
const RESERVE_DIAL_SLOT_LUA = `
local nextFree = tonumber(redis.call('get', KEYS[1]) or '0')
local now = tonumber(ARGV[2])
local interval = tonumber(ARGV[1])
local slot = nextFree
if slot < now then slot = now end
redis.call('set', KEYS[1], slot + interval, 'PX', tonumber(ARGV[3]))
return slot - now
`;

/**
 * Reserve this process's turn to place ONE call, platform-wide.
 *
 * Returns the milliseconds to sleep before dialling. The slot is already
 * reserved when this returns, so the caller must either dial after waiting or
 * simply not dial — there is no release. A skipped slot costs at most one
 * interval of throughput and can never cause an over-rate dial.
 *
 * @param minIntervalMs spacing between consecutive dials across the whole platform
 * @param maxWaitMs     give up if the queue is longer than this (caller defers)
 */
export async function reserveGlobalDialSlot(
  minIntervalMs: number,
  maxWaitMs: number
): Promise<{ allowed: boolean; waitMs: number }> {
  if (!Number.isFinite(minIntervalMs) || minIntervalMs <= 0) {
    return { allowed: true, waitMs: 0 };
  }
  const c = getClient();
  if (!isReady) return { allowed: true, waitMs: 0 }; // fail open

  try {
    // TTL comfortably exceeds the longest queue we would ever wait out, so a
    // quiet period lets the key expire and the next dial starts immediately.
    const ttlMs = Math.max(minIntervalMs * 4, maxWaitMs + minIntervalMs, 10_000);
    const raw = await c.eval(
      RESERVE_DIAL_SLOT_LUA,
      1,
      DIAL_GATE_KEY,
      String(Math.round(minIntervalMs)),
      String(Date.now()),
      String(Math.round(ttlMs))
    );
    const waitMs = Math.max(0, Number(raw) || 0);
    // Too far back in the queue — tell the caller to defer rather than pin a
    // worker. The slot stays reserved and simply goes unused.
    if (waitMs > maxWaitMs) return { allowed: false, waitMs };
    return { allowed: true, waitMs };
  } catch {
    return { allowed: true, waitMs: 0 }; // fail open on any Redis error
  }
}
