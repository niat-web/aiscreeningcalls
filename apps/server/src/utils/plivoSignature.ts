import crypto from "node:crypto";
import type { Request } from "express";
import { env } from "../config/env.js";

/**
 * Plivo's webhook signature verification (V3).
 *
 * Plivo signs every webhook with HMAC-SHA256 using the receiving account's
 * Auth Token. Without this check anyone can POST to /api/webhooks/plivo/*
 * with a known CallUUID and forge a call's lifecycle status.
 *
 * Spec (per https://www.plivo.com/docs/voice/concepts/signing-and-validation/):
 *   - Headers:
 *       X-Plivo-Signature-V3        — base64-encoded HMAC
 *       X-Plivo-Signature-V3-Nonce  — random nonce, varies per request
 *   - For POST with form body:
 *       string_to_sign = full_url + nonce + raw_url_encoded_body
 *   - For GET:
 *       string_to_sign = full_url + nonce
 *   - HMAC-SHA256(string_to_sign, auth_token), base64 encoded.
 *
 * In development we accept unverified requests (Plivo doesn't sign local
 * traffic) but log a warning. In production the verification is strict.
 */

function getFullUrl(req: Request): string {
  // Plivo signs the URL it was CONFIGURED with — so prefer env.SERVER_URL as
  // the canonical base over reconstructing from req (which can drift behind
  // proxies / ngrok).
  const base = env.SERVER_URL.replace(/\/+$/, "");
  // req.originalUrl already includes the query string when present.
  return `${base}${req.originalUrl}`;
}

function getRawBody(req: Request): string {
  const candidate = (req as unknown as { rawBody?: unknown }).rawBody;
  return typeof candidate === "string" ? candidate : "";
}

function computeExpectedSignature(stringToSign: string, authToken: string): string {
  return crypto.createHmac("sha256", authToken).update(stringToSign).digest("base64");
}

function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export interface PlivoSignatureResult {
  ok: boolean;
  reason?: string;
}

/**
 * Verify a Plivo webhook signature against the provided auth token. Returns
 * `{ ok: true }` on success or `{ ok: false, reason }` on any failure (missing
 * header, missing nonce, mismatch).
 */
export function verifyPlivoSignatureWithToken(req: Request, authToken: string): PlivoSignatureResult {
  if (!authToken) return { ok: false, reason: "no-auth-token" };

  const signature = req.headers["x-plivo-signature-v3"];
  const nonce = req.headers["x-plivo-signature-v3-nonce"];

  if (typeof signature !== "string" || !signature.trim()) {
    return { ok: false, reason: "missing-signature-header" };
  }
  if (typeof nonce !== "string" || !nonce.trim()) {
    return { ok: false, reason: "missing-nonce-header" };
  }

  const url = getFullUrl(req);
  const body = req.method === "GET" ? "" : getRawBody(req);
  const stringToSign = `${url}${nonce}${body}`;

  const expected = computeExpectedSignature(stringToSign, authToken);
  if (!safeEqual(expected, signature)) {
    return { ok: false, reason: "signature-mismatch" };
  }
  return { ok: true };
}

/**
 * Convenience wrapper: verify against the platform's configured
 * PLIVO_AUTH_TOKEN. Routes that already know which org/auth-token applies
 * should call verifyPlivoSignatureWithToken directly.
 *
 * Behavior:
 *   - Production: any failure returns ok=false.
 *   - Non-production: failures log a warning and return ok=true so local dev
 *     against ngrok-tunneled webhooks (where Plivo signing may differ subtly)
 *     keeps working. Tighten by setting NODE_ENV=production.
 */
export function verifyPlivoSignatureLenient(req: Request, authToken: string | undefined | null): PlivoSignatureResult {
  const result = verifyPlivoSignatureWithToken(req, authToken ?? "");
  if (result.ok) return result;

  // Fail CLOSED by default. Only an explicit PLIVO_SIGNATURE_INSECURE=true
  // opt-in (intended for local dev against tunneled webhooks) downgrades a
  // failure to a warning. Production/staging always reject forged webhooks.
  if (!env.PLIVO_SIGNATURE_INSECURE) {
    return result;
  }
  console.warn(
    `[plivoSignature] WARNING: signature check failed (${result.reason}) on ${req.method} ${req.originalUrl} — accepting because PLIVO_SIGNATURE_INSECURE=true.`
  );
  return { ok: true, reason: `insecure-bypass:${result.reason}` };
}
