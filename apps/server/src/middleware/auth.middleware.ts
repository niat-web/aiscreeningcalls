import type { NextFunction, Request, Response } from "express";
import { verifyAuthToken } from "../utils/auth.js";
import { normalizeRole, type UserRole } from "../utils/roles.js";
import { prisma } from "../db/prisma.js";
import { isBlacklisted } from "../utils/tokenBlacklist.js";

function readBearerToken(request: Request) {
  const authorization = request.headers.authorization;

  if (!authorization?.startsWith("Bearer ")) {
    return null;
  }

  return authorization.slice("Bearer ".length).trim();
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
