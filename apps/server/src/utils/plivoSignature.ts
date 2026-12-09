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

// Plivo signs the EXACT URL it requested. Behind Fly's TLS-terminating proxy the
// real public URL lives in the forwarded headers, but the app also configured
// the webhook from env.SERVER_URL — so we build EVERY plausible form of the URL
// and accept the signature if ANY of them matches. This tolerates scheme/host
// normalization, trailing slashes and SERVER_URL drift WITHOUT weakening the
// check: the HMAC + the account's secret must still match one genuine URL.
function candidateUrls(req: Request): string[] {
  const urls = new Set<string>();
  const path = req.originalUrl; // path + query string, exactly as received

  // 1) Reconstruct the exact URL Plivo hit, from proxy-forwarded headers.
  const fwdProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim();
  const fwdHost = String(req.headers["x-forwarded-host"] ?? "").split(",")[0].trim();
  const host = fwdHost || String(req.headers["host"] ?? "").trim();
  if (host) {
    const proto = fwdProto || "https";
    urls.add(`${proto}://${host}${path}`);
    // Also both scheme variants in case the proxy reported the other one.
    urls.add(`https://${host}${path}`);
    urls.add(`http://${host}${path}`);
  }

  // 2) The configured base — what the app told Plivo to call (env.SERVER_URL).
  const base = env.SERVER_URL.replace(/\/+$/, "");
  urls.add(`${base}${path}`);

  // 3) The same forms WITHOUT the query string.
  //
  // Every form above uses req.originalUrl, which on a GET carries the ~20
  // parameters Plivo appends (CallUUID, From, To, SessionStart…). If Plivo signs
  // the answer_url as CONFIGURED — i.e. the bare path we handed it, before its
  // own params were appended — none of the forms above can ever match, which
  // fits the observed 100% mismatch on GET (no body involved, so the signature
  // is url+nonce only, and the auth token demonstrably works for the Call API).
  //
  // Adding the query-less variants is security-neutral: the HMAC must still
  // verify against a real secret, so a forged request matches nothing. It simply
  // gives the correct URL form a chance to be tried.
  const pathNoQuery = path.split("?")[0];
  if (pathNoQuery !== path) {
    if (host) {
      const proto = fwdProto || "https";
      urls.add(`${proto}://${host}${pathNoQuery}`);
      urls.add(`https://${host}${pathNoQuery}`);
      urls.add(`http://${host}${pathNoQuery}`);
    }
    urls.add(`${base}${pathNoQuery}`);
  }

  return Array.from(urls);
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

// ─── Plivo's official V3 string-to-sign ─────────────────────────────────────
// Ported from Plivo's own SDK (plivo-python plivo/utils/signature_v3.py):
//   GET : scheme://host + URL-decoded path, then "?" + the query parameters
//         decoded and sorted by name, joined as k=v&k=v (first value only).
//   POST: the same URL (with "?" always present), then "." if the URL had a
//         query, then every POST parameter sorted by name as key+value.
//   signature = base64(HMAC-SHA256(auth_token, string_to_sign + "." + nonce))
// The X-Plivo-Signature-V3 header can hold several comma-separated signatures.

function safeDecodePath(path: string): string {
  try {
    return decodeURIComponent(path);
  } catch {
    return path;
  }
}

function sortedQueryString(query: string): string {
  const sp = new URLSearchParams(query);
  const keys = Array.from(new Set(Array.from(sp.keys()))).sort();
  return keys.map((k) => `${k}=${sp.get(k) ?? ""}`).join("&");
}

function sortedParamsString(sp: URLSearchParams): string {
  const keys = Array.from(new Set(Array.from(sp.keys()))).sort();
  return keys
    .map((k) => {
      const values = sp.getAll(k);
      if (values.length > 1) return values.sort().map((v) => `${k}${v}`).join("");
      return `${k}${values[0] ?? ""}`;
    })
    .join("");
}

function postParams(req: Request): URLSearchParams {
  if (req.method === "GET") return new URLSearchParams();
  const contentType = String(req.headers["content-type"] ?? "");
  if (!contentType.includes("application/x-www-form-urlencoded")) return new URLSearchParams();
  return new URLSearchParams(getRawBody(req));
}

function officialV3StringsToSign(req: Request): string[] {
  const [rawPath, ...rest] = req.originalUrl.split("?");
  const query = rest.join("?");
  const path = safeDecodePath(rawPath);
  const sortedQuery = sortedQueryString(query);
  const params = postParams(req);
  const hasPostParams = Array.from(params.keys()).length > 0;

  const prefixes = new Set<string>();
  const fwdProto = String(req.headers["x-forwarded-proto"] ?? "").split(",")[0].trim();
  const fwdHost = String(req.headers["x-forwarded-host"] ?? "").split(",")[0].trim();
  const host = fwdHost || String(req.headers["host"] ?? "").trim();
  if (host) {
    prefixes.add(`${fwdProto || "https"}://${host}`);
    prefixes.add(`https://${host}`);
    prefixes.add(`http://${host}`);
  }
  prefixes.add(env.SERVER_URL.replace(/\/+$/, ""));

  const out: string[] = [];
  for (const prefix of prefixes) {
    let base = `${prefix}${path}`;
    if (!hasPostParams) {
      if (sortedQuery) base += `?${sortedQuery}`;
    } else {
      base += `?${sortedQuery}`;
      if (sortedQuery) base += ".";
      base += sortedParamsString(params);
    }
    out.push(base);
  }
  return out;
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

  const provided = signature
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const matches = (expected: string) => provided.some((p) => safeEqual(expected, p));

  // Plivo's official algorithm first.
  for (const base of officialV3StringsToSign(req)) {
    if (matches(computeExpectedSignature(`${base}.${nonce}`, authToken))) {
      return { ok: true };
    }
  }

  // Older forms this file used before, kept as a fallback.
  const body = req.method === "GET" ? "" : getRawBody(req);
  const urls = candidateUrls(req);
  for (const url of urls) {
    if (matches(computeExpectedSignature(`${url}${nonce}${body}`, authToken))) {
      return { ok: true };
    }
  }

  // Opt-in diagnostics (set PLIVO_SIG_DEBUG=true): on a real Plivo request this
  // logs exactly which URL forms we tried, so the diverging part is visible and
  // we can correct it. The auth token / secret is NEVER logged.
  if (process.env.PLIVO_SIG_DEBUG === "true") {
    console.warn(
      `[plivoSignature] no URL form matched on ${req.method} ${req.originalUrl} — ` +
        `tried: ${urls.join(" | ")} ; nonce=${String(nonce)} bodyLen=${body.length}`
    );
  }
  return { ok: false, reason: "signature-mismatch" };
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

/**
 * Verify against SEVERAL candidate auth tokens, accepting if ANY matches.
 *
 * A call may be placed with an agent-specific Plivo credential, the org's
 * default credential, or the platform env token — and Plivo signs the webhook
 * with whichever one actually placed the call. The webhook handler can't always
 * know which (e.g. the in-memory call context lives on the machine that dialed,
 * so a cross-machine webhook misses it). Trying every plausible token closes
 * that gap WITHOUT weakening security: an attacker holds none of these secrets,
 * so a forged request still matches nothing.
 */
export function verifyPlivoSignatureWithTokens(
  req: Request,
  authTokens: Array<string | undefined | null>
): PlivoSignatureResult {
  const tokens = Array.from(
    new Set(authTokens.filter((t): t is string => typeof t === "string" && t.length > 0))
  );
  if (tokens.length === 0) return { ok: false, reason: "no-auth-token" };
  let lastReason = "signature-mismatch";
  for (const token of tokens) {
    const r = verifyPlivoSignatureWithToken(req, token);
    if (r.ok) return r;
    lastReason = r.reason ?? lastReason;
  }
  return { ok: false, reason: lastReason };
}

/**
 * Multi-token variant of verifyPlivoSignatureLenient: tries every candidate
 * token, and only on total failure applies the PLIVO_SIGNATURE_INSECURE bypass.
 */
export function verifyPlivoSignatureLenientMulti(
  req: Request,
  authTokens: Array<string | undefined | null>
): PlivoSignatureResult {
  const result = verifyPlivoSignatureWithTokens(req, authTokens);
  if (result.ok) return result;
  if (!env.PLIVO_SIGNATURE_INSECURE) return result;
  console.warn(
    `[plivoSignature] WARNING: signature check failed (${result.reason}) on ${req.method} ${req.originalUrl} — accepting because PLIVO_SIGNATURE_INSECURE=true.`
  );
  return { ok: true, reason: `insecure-bypass:${result.reason}` };
}
