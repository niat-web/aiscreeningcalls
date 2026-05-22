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

  // Source of truth for role + activation is the DB, not the JWT.
  // Re-reading per request lets role changes and deactivations take effect
  // on the next API call instead of waiting for token expiry.
  try {
    const user = await prisma.user.findUnique({
      where: { id: payload.userId },
      select: { id: true, organizationId: true, role: true, isActive: true, isPlatformAdmin: true }
    });

    if (!user || !user.isActive) {
      res.status(401).json({ message: "Session no longer valid." });
      return;
    }

    req.auth = {
      userId: user.id,
      organizationId: user.organizationId,
      role: normalizeRole(user.role),
      isPlatformAdmin: user.isPlatformAdmin,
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
