import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

/**
 * Short-lived signed token issued by /answer endpoints and verified at the
 * media WebSocket upgrade. Binds a single WS connection to a single callId
 * so an attacker who guesses a callId can't open a stream to /ws/media/:id.
 *
 * TTL is intentionally short — Plivo opens the WS within ~500ms of receiving
 * the answer XML, so even a 60-second window is generous.
 */
const MEDIA_TOKEN_TTL_SECONDS = 5 * 60;

interface MediaTokenPayload {
  callId: string;
  type: "media";
}

export function signMediaToken(callId: string): string {
  const payload: MediaTokenPayload = { callId, type: "media" };
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn: MEDIA_TOKEN_TTL_SECONDS });
}

export interface MediaTokenVerifyResult {
  ok: boolean;
  reason?: string;
}

export function verifyMediaToken(token: string | undefined | null, expectedCallId: string): MediaTokenVerifyResult {
  if (!token) return { ok: false, reason: "missing-token" };
  try {
    const decoded = jwt.verify(token, env.JWT_SECRET) as MediaTokenPayload;
    if (decoded.type !== "media") return { ok: false, reason: "wrong-type" };
    if (decoded.callId !== expectedCallId) return { ok: false, reason: "callid-mismatch" };
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: `verify-failed:${(err as Error).name}` };
  }
}
