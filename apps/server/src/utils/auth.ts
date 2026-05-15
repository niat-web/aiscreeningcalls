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

export function signAuthToken(payload: AuthTokenPayload) {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: "30d"
  });
}

export function verifyAuthToken(token: string) {
  return jwt.verify(token, env.JWT_SECRET) as AuthTokenPayload;
}
