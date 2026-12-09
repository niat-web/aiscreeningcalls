import crypto from "node:crypto";
import Redis from "ioredis";
import { env } from "../../config/env.js";

/**
 * Persistent (Redis-backed) store for rendered welcome audio.
 *
 * WHY: the in-memory welcome cache dies with the process, so every deploy or
 * machine restart re-rendered EVERY active agent's welcome through Cartesia —
 * at 500 agents that's 500 paid renders per restart, per machine. Persisting
 * the rendered mulaw bytes in Redis means an agent's welcome is rendered by
 * Cartesia exactly ONCE (on its first real use), and every later boot simply
 * loads the bytes back — zero Cartesia credits on restarts.
 *
 * Invalidation is free: the cache key is derived from provider+model+voice+
 * speed+text, so editing an agent's welcome text or voice produces a NEW key;
 * the next call renders (once) under the new key and the stale entry simply
 * ages out via TTL.
 *
 * Discipline mirrors utils/redisLock.ts: lazy connect, fail OPEN — if Redis is
 * down, callers just fall back to rendering (current behaviour), never block.
 */

const KEY_PREFIX = "welcome-audio:";
// Sliding 60-day TTL, refreshed on every read: an agent used at least every
// two months never re-renders; a retired welcome's bytes clean themselves up.
const TTL_SECONDS = 60 * 24 * 60 * 60;
// Guard: never store absurdly large blobs (welcomes are ~40-450KB mulaw).
const MAX_STORE_BYTES = 2 * 1024 * 1024;

let client: Redis | null = null;
let isReady = false;
let errorLoggedAt = 0;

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
  client.on("ready", () => { isReady = true; });
  client.on("end", () => { isReady = false; });
  client.on("error", (err) => {
    isReady = false;
    const now = Date.now();
    if (now - errorLoggedAt > 30_000) {
      errorLoggedAt = now;
      console.warn(`[welcomeStore] Redis unreachable (${err.message || "no message"}) — welcome persistence degraded to render-on-boot.`);
    }
  });
  client.connect().catch(() => { /* retryStrategy keeps trying */ });
  return client;
}

// The in-memory cacheKey embeds the full welcome text — hash it so Redis keys
// stay short and never leak prompt text into key listings.
function storeKey(cacheKey: string): string {
  return KEY_PREFIX + crypto.createHash("sha1").update(cacheKey).digest("hex");
}

/** Load previously-rendered welcome audio. null = not stored / Redis down. */
export async function loadWelcomeFromStore(cacheKey: string): Promise<Buffer | null> {
  const c = getClient();
  if (!isReady) return null;
  try {
    const key = storeKey(cacheKey);
    const buf = await c.getBuffer(key);
    if (!buf || buf.length < 4_000) return null;
    // Sliding TTL: an entry that keeps being used never expires.
    c.expire(key, TTL_SECONDS).catch(() => undefined);
    return buf;
  } catch {
    return null;
  }
}

/** Persist rendered welcome audio (fire-and-forget safe; never throws). */
export async function saveWelcomeToStore(cacheKey: string, audio: Buffer): Promise<void> {
  if (!audio || audio.length < 4_000 || audio.length > MAX_STORE_BYTES) return;
  const c = getClient();
  if (!isReady) return;
  try {
    await c.set(storeKey(cacheKey), audio, "EX", TTL_SECONDS);
  } catch {
    /* fail open — worst case we re-render on next boot */
  }
}

// ─── Per-candidate welcomes ──────────────────────────────────────────────────
// A welcome with {variables} ("Hi, am I speaking with Asha?") is different for
// every candidate, so it can never live in the long-lived per-agent store
// above. It is rendered while the phone rings and only has to survive until
// the candidate picks up — on whichever machine receives the call. A short TTL
// keeps these from piling up; a redial of the same candidate inside the window
// reuses the bytes for free.
const CALL_KEY_PREFIX = "welcome-call:";
const CALL_TTL_SECONDS = 15 * 60;

function callStoreKey(cacheKey: string): string {
  return CALL_KEY_PREFIX + crypto.createHash("sha1").update(cacheKey).digest("hex");
}

/**
 * Open the Redis connection now instead of on first use.
 *
 * The client connects lazily and every read fails open while it is still
 * connecting. On a machine whose first use was a live call, that meant the
 * lookup for a welcome another machine had already rendered returned "not
 * found" instantly — and the candidate waited for a live render. Call once at
 * server start so the connection is up long before the first pickup.
 */
export function connectWelcomeStore(): void {
  getClient();
}

/** Wait (briefly) for a connection that is still being established. */
async function ready(c: Redis, waitMs: number): Promise<boolean> {
  if (isReady) return true;
  if (waitMs <= 0) return false;
  return new Promise<boolean>((resolve) => {
    const onReady = (): void => { clearTimeout(timer); resolve(true); };
    const timer = setTimeout(() => { c.off("ready", onReady); resolve(isReady); }, waitMs);
    c.once("ready", onReady);
  });
}

/** Load a per-candidate welcome rendered at dial time. null = miss / Redis down. */
export async function loadCallWelcomeFromStore(cacheKey: string): Promise<Buffer | null> {
  const c = getClient();
  if (!(await ready(c, 400))) return null;
  try {
    const buf = await c.getBuffer(callStoreKey(cacheKey));
    if (!buf || buf.length < 4_000) return null;
    return buf;
  } catch {
    return null;
  }
}

/** Persist a per-candidate welcome for the ring window (never throws). */
export async function saveCallWelcomeToStore(cacheKey: string, audio: Buffer): Promise<void> {
  if (!audio || audio.length < 4_000 || audio.length > MAX_STORE_BYTES) return;
  const c = getClient();
  if (!(await ready(c, 2_000))) return;
  try {
    await c.set(callStoreKey(cacheKey), audio, "EX", CALL_TTL_SECONDS);
  } catch {
    /* fail open — the call simply renders its welcome live */
  }
}

// ─── The same welcome, addressed by call id ─────────────────────────────────
// The key above needs the agent's voice and the final welcome text, which a
// machine that did not dial only knows AFTER it has loaded the call's context.
// Fetching the audio only then puts a second Redis round trip on the
// pickup → first word path. The call id, however, is in the media socket's URL
// — so the dialing machine also stores the audio under the call id, and the
// receiving machine starts fetching it the instant the socket opens, alongside
// the context. The first 20 bytes are the SHA-1 of the content key, so the
// session can confirm the audio is for exactly the text and voice it is about
// to speak before using it.
const CALL_ID_KEY_PREFIX = "welcome-callid:";
const KEY_HASH_BYTES = 20;

export function welcomeKeyHash(cacheKey: string): Buffer {
  return crypto.createHash("sha1").update(cacheKey).digest();
}

export interface CallWelcomeForCall {
  keyHash: Buffer;
  audio: Buffer;
}

/** Store a rendered per-candidate welcome under its call id (never throws). */
export async function saveCallWelcomeForCall(
  callId: string,
  cacheKey: string,
  audio: Buffer
): Promise<void> {
  if (!audio || audio.length < 4_000 || audio.length > MAX_STORE_BYTES) return;
  const c = getClient();
  if (!(await ready(c, 2_000))) return;
  try {
    const value = Buffer.concat([welcomeKeyHash(cacheKey), audio]);
    await c.set(CALL_ID_KEY_PREFIX + callId, value, "EX", CALL_TTL_SECONDS);
  } catch {
    /* fail open */
  }
}

/** Fetch the welcome stored for a call id. null = miss / Redis down. */
export async function loadCallWelcomeForCall(callId: string): Promise<CallWelcomeForCall | null> {
  const c = getClient();
  if (!(await ready(c, 400))) return null;
  try {
    const buf = await c.getBuffer(CALL_ID_KEY_PREFIX + callId);
    if (!buf || buf.length < KEY_HASH_BYTES + 4_000) return null;
    return {
      keyHash: buf.subarray(0, KEY_HASH_BYTES),
      audio: buf.subarray(KEY_HASH_BYTES)
    };
  } catch {
    return null;
  }
}
