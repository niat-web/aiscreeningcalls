import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { decryptJson } from "../utils/crypto.js";
import { requireRoles } from "../middleware/auth.middleware.js";
import type { CredentialConfig } from "./aiCredentials.routes.js";
import type { TelephonyCredentialConfig } from "./telephonyCredentials.routes.js";

export const balanceRoutes = Router();

interface ProviderBalance {
  provider: "plivo" | "deepgram" | "cartesia" | "gemini";
  configured: boolean;
  available: boolean;
  balance?: number;       // remaining (USD or credits)
  currency?: string;       // "USD", "credits", etc.
  raw?: Record<string, unknown>;
  error?: string;
  fetchedAt: string;
}

// ─── Plivo: GET /v1/Account/{AUTH_ID}/ ─────────────────────────────────────────
async function fetchPlivoBalance(orgId: string): Promise<ProviderBalance> {
  const stamp = new Date().toISOString();
  try {
    const row = await prisma.telephonyConfig.findFirst({
      where: { organizationId: orgId, provider: "plivo", isDefault: true }
    });
    if (!row) {
      return { provider: "plivo", configured: false, available: false, fetchedAt: stamp };
    }
    const cfg = decryptJson<TelephonyCredentialConfig>(row.credentialsEncrypted) ?? {};
    if (!cfg.authId || !cfg.authToken) {
      return { provider: "plivo", configured: true, available: false, error: "Missing Auth ID or Auth Token", fetchedAt: stamp };
    }
    const auth = Buffer.from(`${cfg.authId}:${cfg.authToken}`).toString("base64");
    const res = await fetch(`https://api.plivo.com/v1/Account/${cfg.authId}/`, {
      headers: { Authorization: `Basic ${auth}` }
    });
    if (!res.ok) {
      return { provider: "plivo", configured: true, available: false, error: `HTTP ${res.status}`, fetchedAt: stamp };
    }
    const data = await res.json() as { cash_credits?: string; auto_recharge?: boolean };
    const balance = Number(data.cash_credits ?? 0);
    return {
      provider: "plivo",
      configured: true,
      available: true,
      balance,
      currency: "USD",
      raw: { cash_credits: data.cash_credits, auto_recharge: data.auto_recharge },
      fetchedAt: stamp
    };
  } catch (err) {
    return { provider: "plivo", configured: true, available: false, error: (err as Error).message, fetchedAt: stamp };
  }
}

// ─── Deepgram: GET /v1/projects/{id}/balances ──────────────────────────────────
async function fetchDeepgramBalance(orgId: string): Promise<ProviderBalance> {
  const stamp = new Date().toISOString();
  try {
    const row = await prisma.aiCredential.findFirst({
      where: { organizationId: orgId, provider: "deepgram", isDefault: true }
    });
    if (!row) {
      return { provider: "deepgram", configured: false, available: false, fetchedAt: stamp };
    }
    const cfg = decryptJson<CredentialConfig>(row.credentialsEncrypted);
    if (!cfg?.apiKey) {
      return { provider: "deepgram", configured: true, available: false, error: "Missing API key", fetchedAt: stamp };
    }
    // 1. Find a project ID
    const projects = await fetch("https://api.deepgram.com/v1/projects", {
      headers: { Authorization: `Token ${cfg.apiKey}` }
    });
    if (!projects.ok) {
      return { provider: "deepgram", configured: true, available: false, error: `Projects HTTP ${projects.status}`, fetchedAt: stamp };
    }
    const pjson = await projects.json() as { projects?: Array<{ project_id: string }> };
    const projectId = pjson.projects?.[0]?.project_id;
    if (!projectId) {
      return { provider: "deepgram", configured: true, available: false, error: "No projects found", fetchedAt: stamp };
    }
    // 2. Fetch balances
    const balRes = await fetch(`https://api.deepgram.com/v1/projects/${projectId}/balances`, {
      headers: { Authorization: `Token ${cfg.apiKey}` }
    });
    if (!balRes.ok) {
      return { provider: "deepgram", configured: true, available: false, error: `Balance HTTP ${balRes.status}`, fetchedAt: stamp };
    }
    const data = await balRes.json() as { balances?: Array<{ amount: number; units: string }> };
    const first = data.balances?.[0];
    return {
      provider: "deepgram",
      configured: true,
      available: true,
      balance: Number(first?.amount ?? 0),
      currency: first?.units ?? "USD",
      raw: { balances: data.balances ?? [] },
      fetchedAt: stamp
    };
  } catch (err) {
    return { provider: "deepgram", configured: true, available: false, error: (err as Error).message, fetchedAt: stamp };
  }
}

// ─── Cartesia: GET /usage/credits ──────────────────────────────────────────────
// Cartesia does NOT expose a "remaining balance" endpoint. The closest signal
// is /usage/credits which returns credits CONSUMED in a time window. We sum
// the buckets to surface "used this month" instead of a remaining figure.
//
// IMPORTANT: This endpoint requires a Cartesia *admin* API key
// (`sk_car_admin_...`), not the regular synthesis key (`sk_car_...`).
// Regular keys return 401/403 here.
async function fetchCartesiaBalance(orgId: string): Promise<ProviderBalance> {
  const stamp = new Date().toISOString();
  try {
    const row = await prisma.aiCredential.findFirst({
      where: { organizationId: orgId, provider: "cartesia", isDefault: true }
    });
    if (!row) {
      return { provider: "cartesia", configured: false, available: false, fetchedAt: stamp };
    }
    const cfg = decryptJson<CredentialConfig>(row.credentialsEncrypted);
    if (!cfg?.apiKey) {
      return { provider: "cartesia", configured: true, available: false, error: "Missing API key", fetchedAt: stamp };
    }

    // Window = first day of current UTC month → now.
    const now = new Date();
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
    const end = now.toISOString();
    const url = `https://api.cartesia.ai/usage/credits?start_ts=${encodeURIComponent(start)}&end_ts=${encodeURIComponent(end)}&interval=month`;

    const res = await fetch(url, {
      headers: {
        Authorization: `Bearer ${cfg.apiKey}`,
        "Cartesia-Version": "2026-03-01"
      }
    });

    if (res.status === 401 || res.status === 403) {
      return {
        provider: "cartesia",
        configured: true,
        available: false,
        error: "Admin API key required (sk_car_admin_…). Get one at play.cartesia.ai/keys/admin",
        fetchedAt: stamp
      };
    }
    if (!res.ok) {
      return { provider: "cartesia", configured: true, available: false, error: `HTTP ${res.status}`, fetchedAt: stamp };
    }

    const data = await res.json() as { data?: Array<{ credits: number; start_ts: string; end_ts: string }> };
    const totalCredits = (data.data ?? []).reduce((sum, bucket) => sum + (bucket.credits ?? 0), 0);

    return {
      provider: "cartesia",
      configured: true,
      available: true,
      balance: totalCredits,
      currency: "credits_used",
      raw: { buckets: data.data ?? [], periodStart: start, periodEnd: end },
      fetchedAt: stamp
    };
  } catch (err) {
    return { provider: "cartesia", configured: true, available: false, error: (err as Error).message, fetchedAt: stamp };
  }
}

// ─── Gemini: best-effort. Google billing API requires OAuth, so we just
//      verify the API key works and surface that. Real $ balance requires
//      the Cloud Billing API which is project-level and OAuth-only.
async function fetchGeminiBalance(orgId: string): Promise<ProviderBalance> {
  const stamp = new Date().toISOString();
  try {
    const row = await prisma.aiCredential.findFirst({
      where: { organizationId: orgId, provider: "gemini", isDefault: true }
    });
    if (!row) {
      return { provider: "gemini", configured: false, available: false, fetchedAt: stamp };
    }
    const cfg = decryptJson<CredentialConfig>(row.credentialsEncrypted);
    if (!cfg?.apiKey) {
      return { provider: "gemini", configured: true, available: false, error: "Missing API key", fetchedAt: stamp };
    }
    // Probe the models endpoint with the API key — if it returns 200 the key
    // is active. Google does not expose remaining quota via this API, so we
    // surface "active" status instead of a number.
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(cfg.apiKey)}`,
      { method: "GET" }
    );
    if (!res.ok) {
      return { provider: "gemini", configured: true, available: false, error: `HTTP ${res.status}`, fetchedAt: stamp };
    }
    const data = await res.json() as { models?: Array<unknown> };
    return {
      provider: "gemini",
      configured: true,
      available: true,
      currency: "tier",
      raw: { modelsCount: data.models?.length ?? 0, note: "Google does not expose remaining quota via API key — only Cloud Billing API (OAuth) does." },
      fetchedAt: stamp
    };
  } catch (err) {
    return { provider: "gemini", configured: true, available: false, error: (err as Error).message, fetchedAt: stamp };
  }
}

// ─── GET /api/balances ─────────────────────────────────────────────────────────
balanceRoutes.get(
  "/",
  requireRoles(["admin"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const [plivo, deepgram, cartesia, gemini] = await Promise.all([
      fetchPlivoBalance(orgId),
      fetchDeepgramBalance(orgId),
      fetchCartesiaBalance(orgId),
      fetchGeminiBalance(orgId)
    ]);
    res.json({ balances: [plivo, deepgram, cartesia, gemini] });
  })
);
