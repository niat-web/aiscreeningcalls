import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { UserRole } from "./roles.js";
import { env } from "../config/env.js";

export interface AuthTokenPayload {
  userId: string;
  organizationId: string;
  role: UserRole;
  // Set by authMiddleware from the DB row, not carried in the JWT.
  isPlatformAdmin?: boolean;
}

// Decoded token includes the standard JWT claims we now rely on for the
// logout-blacklist flow.
export interface VerifiedAuthToken extends AuthTokenPayload {
  jti: string;
  exp: number; // epoch seconds
}

export function signAuthToken(payload: AuthTokenPayload) {
  // jti = unique per-token ID so the logout flow can revoke this specific
  // token without invalidating every token the user has.
  const jti = crypto.randomUUID();
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: "30d",
    jwtid: jti
  });
}

export function verifyAuthToken(token: string): VerifiedAuthToken {
  const decoded = jwt.verify(token, env.JWT_SECRET) as Partial<VerifiedAuthToken>;
  // jti/exp are set by jsonwebtoken when we signed with `jwtid` + `expiresIn`.
  // Older tokens signed before this change won't have jti — treat the empty
  // string as "no jti" and let downstream code skip blacklist checks for them
  // (they'll expire on the 30-day window).
  return {
    userId: String(decoded.userId ?? ""),
    organizationId: String(decoded.organizationId ?? ""),
    role: decoded.role as UserRole,
    isPlatformAdmin: decoded.isPlatformAdmin,
    jti: typeof decoded.jti === "string" ? decoded.jti : "",
    exp: typeof decoded.exp === "number" ? decoded.exp : 0
  };
}
