import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";
import { verifyAuthToken } from "../utils/auth.js";
import { normalizeRole, type UserRole } from "../utils/roles.js";
import { prisma } from "../db/prisma.js";
import { isBlacklisted } from "../utils/tokenBlacklist.js";
import { consumeQuota, recordOutcome, recordEndpointOutcome } from "../utils/apiUsage.js";
import { getPlatformConfig } from "../utils/platformConfig.js";
import { env } from "../config/env.js";

// API keys are minted as `acai_<hex>` (see settings.routes.ts). They are an
// ADDITIONAL accepted credential alongside JWT login sessions — sent the same
// way OpenAI/Gemini keys are: `Authorization: Bearer acai_…` on every request.
const API_KEY_PREFIX = "acai_";

// Scoping: an API key may ONLY hit these route mounts (the programmatic surface
// — trigger calls, read results). Sensitive admin/credential/platform routes are
// intentionally NOT reachable with a key, even though a key authenticates.
const API_KEY_ALLOWED_PREFIXES = [
  "/api/agents",
  "/api/campaigns",
  "/api/batches",
  "/api/calls",
  "/api/alert",
  "/api/ratings",
  "/api/dashboard",
  "/api/analytics",
  "/api/wallet",
  "/api/balances",
  "/api/numbers",
  "/api/recordings",
  "/api/rating-templates"
];

// Throttle lastUsedAt writes so a busy key doesn't hammer the DB: at most one
// update per key per minute. In-memory is fine — it's a best-effort timestamp.
const LAST_USED_THROTTLE_MS = 60_000;
const lastUsedWrites = new Map<string, number>();

function readBearerToken(request: Request) {
  const authorization = request.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }

  return authorization.slice("Bearer ".length).trim();
}

/**
 * Authenticate a request bearing an `acai_…` API key. Hashes the key, matches it
 * against a non-revoked ApiKey row, enforces the route allowlist, populates
 * req.auth as an org-scoped service principal, and bumps lastUsedAt (throttled).
 */
async function authenticateApiKey(req: Request, res: Response, next: NextFunction, rawKey: string) {
  const keyHash = crypto.createHash("sha256").update(rawKey).digest("hex");

  let key;
  try {
    // Look up by hash only, then check revocation in code. We deliberately do
    // NOT filter `revokedAt: null` in the query: a freshly-created key has NO
    // revokedAt field in MongoDB (Prisma omits unset optional fields), and a
    // `null` filter doesn't reliably match a missing field — which would reject
    // every valid key.
    key = await prisma.apiKey.findFirst({
      where: { keyHash },
      select: {
        id: true,
        organizationId: true,
        name: true,
        lastUsedAt: true,
        revokedAt: true,
        dailyLimit: true,
        monthlyLimit: true
      }
    });
  } catch {
    res.status(500).json({ message: "Unable to validate API key." });
    return;
  }

  if (!key || key.revokedAt) {
    res.status(401).json({ message: "Invalid or revoked API key." });
    return;
  }

  // Scope check: which routes this key may call. baseUrl is the router mount
  // (e.g. "/api/calls"); fall back to originalUrl for safety.
  const path = req.baseUrl || req.originalUrl || "";
  const allowed = API_KEY_ALLOWED_PREFIXES.some((p) => path.startsWith(p));
  if (!allowed) {
    res.status(403).json({
      message: "This endpoint is not available via API key. Use a logged-in session for this action."
    });
    return;
  }

  // Org-scoped service principal. Not a real user and never a platform admin.
  req.auth = {
    userId: `apikey_${key.id}`,
    organizationId: key.organizationId,
    role: normalizeRole("admin"),
    isPlatformAdmin: false,
    email: `apikey:${key.name}`,
    viaApiKey: true,
    apiKeyId: key.id
  };

  // Record the outcome (success / failed / 429) once the response is sent, so
  // the usage dashboard reflects every request — including ones we 429 below.
  const keyId = key.id;
  const orgId = key.organizationId;
  res.on("finish", () => {
    void recordOutcome(keyId, orgId, res.statusCode);
    // Per-endpoint breakdown. `req.route.path` is the matched PATTERN (e.g.
    // "/:agentId/test-call") and is only set after routing; combine it with the
    // router's mount prefix (req.baseUrl, e.g. "/api/agents") to record a stable
    // "/api/agents/:agentId/test-call". If no route matched (404), route is ""
    // and recordEndpointOutcome no-ops.
    const routePath = (req.route as { path?: string } | undefined)?.path ?? "";
    const pattern = routePath ? `${req.baseUrl}${routePath}` : "";
    void recordEndpointOutcome(keyId, orgId, req.method, pattern, res.statusCode);
  });

  // ── Rate limiting (DB-only, IST calendar windows) ───────────────────────
  // Limit resolution: per-key override → super-admin default (PlatformConfig,
  // applies to all orgs) → env fallback. getPlatformConfig is cached (~10s).
  let defaultDaily = env.API_KEY_DAILY_LIMIT;
  let defaultMonthly = env.API_KEY_MONTHLY_LIMIT;
  try {
    const cfg = await getPlatformConfig();
    defaultDaily = cfg.apiKeyDailyLimitDefault ?? defaultDaily;
    defaultMonthly = cfg.apiKeyMonthlyLimitDefault ?? defaultMonthly;
  } catch {
    /* fall back to env defaults */
  }
  const dailyLimit = key.dailyLimit ?? defaultDaily;
  const monthlyLimit = key.monthlyLimit ?? defaultMonthly;
  const decision = await consumeQuota(keyId, orgId, dailyLimit, monthlyLimit);

  // Standard rate-limit headers (daily window) so callers can self-throttle.
  res.setHeader("X-RateLimit-Limit", dailyLimit);
  res.setHeader("X-RateLimit-Remaining", Math.max(0, dailyLimit - decision.dailyUsed));
  res.setHeader("X-RateLimit-Reset", decision.resetAt);

  if (!decision.allowed) {
    const retryAfter = Math.max(1, decision.resetAt - Math.floor(Date.now() / 1000));
    res.setHeader("Retry-After", retryAfter);
    res.status(429).json({
      message:
        decision.blockedBy === "monthly"
          ? `Monthly API limit reached (${monthlyLimit.toLocaleString("en-IN")} requests). Resets at the start of next month.`
          : `Daily API limit reached (${dailyLimit.toLocaleString("en-IN")} requests). Resets at midnight IST.`,
      scope: decision.blockedBy,
      limit: decision.blockedBy === "monthly" ? monthlyLimit : dailyLimit,
      used: decision.blockedBy === "monthly" ? decision.monthlyUsed : decision.dailyUsed
    });
    return;
  }

  // Best-effort, throttled lastUsedAt bump (fire-and-forget).
  const now = Date.now();
  const lastWrite = lastUsedWrites.get(key.id) ?? 0;
  if (now - lastWrite > LAST_USED_THROTTLE_MS) {
    lastUsedWrites.set(key.id, now);
    prisma.apiKey
      .update({ where: { id: key.id }, data: { lastUsedAt: new Date() } })
      .catch(() => undefined);
  }

  next();
}

// ─── User-record cache ───────────────────────────────────────────────────
// Auth middleware used to fetch the user from MongoDB on EVERY API request
// to keep role + isActive fresh. With ~200 ms Atlas round-trip and ~6
// parallel requests per page load, that was the dominant source of
// perceived slowness app-wide.
//
// Cache for a short TTL so role demotions / deactivations still propagate
// within ~30 seconds. Logout fully invalidates via the JWT blacklist, so
// the cache can't keep a revoked session alive.
interface CachedUser {
  id: string;
  organizationId: string;
  role: string;
  isActive: boolean;
  isPlatformAdmin: boolean;
  email: string;
  tokenVersion: number;
}
const USER_CACHE_TTL_MS = 30_000;
const userCache = new Map<string, { user: CachedUser; expiresAt: number }>();

async function loadUser(userId: string): Promise<CachedUser | null> {
  const cached = userCache.get(userId);
  const now = Date.now();
  if (cached && cached.expiresAt > now) {
    return cached.user;
  }
  const fresh = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, organizationId: true, role: true, isActive: true, isPlatformAdmin: true, email: true, tokenVersion: true }
  });
  if (!fresh) {
    userCache.delete(userId);
    return null;
  }
  userCache.set(userId, { user: fresh, expiresAt: now + USER_CACHE_TTL_MS });
  // Lazy cleanup: every 200 accesses, sweep expired entries so the map
  // doesn't grow unbounded on a long-running process.
  if (userCache.size > 200 && Math.random() < 0.01) {
    for (const [k, v] of userCache.entries()) {
      if (v.expiresAt <= now) userCache.delete(k);
    }
  }
  return fresh;
}

/**
 * Drop a user from the cache. Call this from any route that materially
 * changes a user's role / isActive / isPlatformAdmin so the change takes
 * effect immediately instead of after the 30-second TTL.
 */
export function invalidateUserCache(userId: string): void {
  userCache.delete(userId);
}

export async function authMiddleware(req: Request, res: Response, next: NextFunction) {
  const token = readBearerToken(req);

  if (!token) {
    res.status(401).json({ message: "Authentication required." });
    return;
  }

  // API key path: `Authorization: Bearer acai_…` (no login session). Verified
  // separately from JWTs; existing login flow below is untouched.
  if (token.startsWith(API_KEY_PREFIX)) {
    await authenticateApiKey(req, res, next, token);
    return;
  }

  let payload;
  try {
    payload = verifyAuthToken(token);
  } catch {
    res.status(401).json({ message: "Invalid or expired session." });
    return;
  }

  // Reject revoked tokens (added to the blacklist on /auth/logout).
  if (payload.jti && (await isBlacklisted(payload.jti))) {
    res.status(401).json({ message: "Session has been revoked." });
    return;
  }

  // Source of truth for role + activation is the DB, but we cache the
  // record briefly to avoid the 6-trips-to-Atlas penalty on parallel
  // page-load fan-outs. See loadUser() above for the TTL semantics.
  try {
    const user = await loadUser(payload.userId);

    if (!user || !user.isActive) {
      // Deactivated: don't keep a stale entry around.
      userCache.delete(payload.userId);
      res.status(401).json({ message: "Session no longer valid." });
      return;
    }

    // Token-version gate. Bumping the user's tokenVersion (logout-all /
    // password change / deactivation / role change) invalidates every
    // previously-issued JWT. A missing tv claim counts as 0 so tokens signed
    // before this change keep working until the user's version is bumped.
    if ((payload.tv ?? 0) !== (user.tokenVersion ?? 0)) {
      userCache.delete(payload.userId);
      res.status(401).json({ message: "Session expired." });
      return;
    }

    req.auth = {
      userId: user.id,
      organizationId: user.organizationId,
      role: normalizeRole(user.role),
      isPlatformAdmin: user.isPlatformAdmin,
      email: user.email,
      tokenJti: payload.jti,
      tokenExp: payload.exp
    };
    next();
  } catch {
    res.status(500).json({ message: "Unable to validate session." });
  }
}

// Gate routes to cross-org platform super-admins only.
export function requirePlatformAdmin(req: Request, res: Response, next: NextFunction) {
  if (!req.auth?.isPlatformAdmin) {
    res.status(403).json({ message: "Platform administrator access required." });
    return;
  }
  next();
}

export function requireRoles(allowedRoles: UserRole[]) {
  return function roleMiddleware(req: Request, res: Response, next: NextFunction) {
    const role = normalizeRole(req.auth?.role);

    if (!allowedRoles.includes(role)) {
      res.status(403).json({ message: "You do not have permission to access this resource." });
      return;
    }

    next();
  };
}
