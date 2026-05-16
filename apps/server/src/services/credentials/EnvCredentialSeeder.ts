import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { encryptJson } from "../../utils/crypto.js";
import type { CredentialConfig } from "../../routes/aiCredentials.routes.js";
import type { TelephonyCredentialConfig } from "../../routes/telephonyCredentials.routes.js";

/**
 * Credential provisioner.
 *
 * AI credentials are CENTRAL. There is exactly one master set, owned by the
 * "platform organization" (the founding super-admin's org). Every other
 * organization READS that same set live — no per-org copies are ever made.
 * So when the super-admin edits a key, model or voice in AI Services, every
 * organization (admins + managers) sees the change immediately.
 *
 * Environment variables are used ONLY to bootstrap the platform org the very
 * first time it has no credentials. After that the super-admin manages every
 * provider entirely from the AI Services screen.
 */

// The founding super-admin's organization — the single source of truth for
// every AI credential in the platform. Resolved from the earliest user with
// isPlatformAdmin = true.
export async function getPlatformOrgId(): Promise<string | null> {
  const founder = await prisma.user.findFirst({
    where: { isPlatformAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { organizationId: true }
  });
  return founder?.organizationId ?? null;
}

// Provider credentials read from environment variables — used only to
// bootstrap the platform organization on a fresh install.
function envAiCredentials(): Array<{ provider: string; config: CredentialConfig }> {
  const out: Array<{ provider: string; config: CredentialConfig }> = [];
  if (env.OPENAI_API_KEY) {
    out.push({ provider: "openai", config: { apiKey: env.OPENAI_API_KEY, defaultModel: env.OPENAI_MODEL || "gpt-4o-mini" } });
  }
  if (env.GROQ_API_KEY) {
    out.push({ provider: "groq", config: { apiKey: env.GROQ_API_KEY, defaultModel: env.GROQ_MODEL || "llama-3.1-8b-instant" } });
  }
  if (env.CEREBRAS_API_KEY) {
    out.push({ provider: "cerebras", config: { apiKey: env.CEREBRAS_API_KEY, defaultModel: env.CEREBRAS_MODEL || "llama3.1-8b" } });
  }
  if (env.CARTESIA_API_KEY) {
    out.push({
      provider: "cartesia",
      config: {
        apiKey: env.CARTESIA_API_KEY,
        defaultVoiceId: env.CARTESIA_DEFAULT_VOICE_ID,
        sttModel: env.CARTESIA_STT_MODEL || "ink-whisper",
        ttsModel: env.CARTESIA_TTS_MODEL || "sonic-2"
      }
    });
  }
  if (env.ELEVENLABS_API_KEY) {
    out.push({
      provider: "elevenlabs",
      config: {
        apiKey: env.ELEVENLABS_API_KEY,
        defaultVoiceId: env.ELEVENLABS_DEFAULT_VOICE_ID,
        modelId: env.ELEVENLABS_DEFAULT_MODEL || "eleven_turbo_v2_5"
      }
    });
  }
  if (env.SARVAM_API_KEY) {
    out.push({
      provider: "sarvam",
      config: {
        apiKey: env.SARVAM_API_KEY,
        defaultVoiceId: env.SARVAM_DEFAULT_VOICE_ID || "anushka",
        ttsModel: env.SARVAM_TTS_MODEL || "bulbul:v2"
      }
    });
  }
  if (env.DEEPGRAM_API_KEY) {
    out.push({ provider: "deepgram", config: { apiKey: env.DEEPGRAM_API_KEY, defaultModel: env.DEEPGRAM_MODEL || "nova-3" } });
  }
  if (env.GEMINI_API_KEY) {
    out.push({
      provider: "gemini",
      config: {
        apiKey: env.GEMINI_API_KEY,
        defaultModel: env.GEMINI_MODEL || "gemini-2.0-flash-live-001",
        defaultVoice: env.GEMINI_VOICE || "Kore"
      }
    });
  }
  return out;
}

/**
 * Bootstrap the platform org's AI credentials from environment variables.
 *
 * Idempotent: only adds providers the platform org is currently missing, so it
 * is safe to call on every server start and on every credential fetch. Once the
 * super-admin has configured a provider in the UI it is never touched again.
 *
 * Returns the number of credentials seeded. Logs (and seeds nothing) if there
 * is no platform super-admin yet — that is a setup error the operator must fix.
 */
export async function ensurePlatformAiCredentials(): Promise<number> {
  const platformOrgId = await getPlatformOrgId();
  if (!platformOrgId) {
    console.warn(
      "[Provisioner] No platform super-admin found — AI credentials cannot be " +
        "bootstrapped. Create a user with isPlatformAdmin=true."
    );
    return 0;
  }

  const existing = await prisma.aiCredential.findMany({
    where: { organizationId: platformOrgId },
    select: { provider: true }
  });
  const existingProviders = new Set(existing.map((c) => c.provider));

  let seeded = 0;
  for (const { provider, config } of envAiCredentials()) {
    if (existingProviders.has(provider)) continue;
    await prisma.aiCredential.create({
      data: {
        organizationId: platformOrgId,
        provider,
        name: "Default (from .env)",
        credentialsEncrypted: encryptJson(config),
        isDefault: true
      }
    });
    seeded++;
  }
  if (seeded > 0) {
    console.log(
      `[Provisioner] Bootstrapped ${seeded} AI credential(s) from env for platform org ${platformOrgId}`
    );
  }
  return seeded;
}

/**
 * Ensure an organization has a Plivo telephony ACCOUNT. The platform org is
 * bootstrapped from env; every other org copies the platform org's account.
 *
 * The phone NUMBER is never seeded or copied — each organization adds its own
 * on the My Numbers page so two organizations never share a caller-ID.
 */
export async function seedTelephonyCredentialsForOrganization(organizationId: string): Promise<number> {
  const existing = await prisma.telephonyConfig.findMany({
    where: { organizationId },
    select: { provider: true }
  });
  if (existing.some((c) => c.provider === "plivo")) return 0;

  const platformOrgId = await getPlatformOrgId();

  // ─── Platform org (or none yet): bootstrap the Plivo account from env ────
  if (!platformOrgId || platformOrgId === organizationId) {
    if (!env.PLIVO_AUTH_ID || !env.PLIVO_AUTH_TOKEN) return 0;
    const config: TelephonyCredentialConfig = {
      authId: env.PLIVO_AUTH_ID,
      authToken: env.PLIVO_AUTH_TOKEN
    };
    await prisma.telephonyConfig.create({
      data: {
        organizationId,
        provider: "plivo",
        displayName: "Default (from .env)",
        credentialsEncrypted: encryptJson(config),
        defaultFromNumber: null,
        isDefault: true,
        status: "configured"
      }
    });
    console.log(`[Provisioner] Bootstrapped Plivo account from env for platform org ${organizationId}`);
    return 1;
  }

  // ─── Tenant org: copy the platform org's Plivo account (auth only) ───────
  const source = await prisma.telephonyConfig.findFirst({
    where: { organizationId: platformOrgId, provider: "plivo" },
    orderBy: [{ isDefault: "desc" }]
  });
  if (!source) return 0;

  await prisma.telephonyConfig.create({
    data: {
      organizationId,
      provider: "plivo",
      displayName: source.displayName,
      credentialsEncrypted: source.credentialsEncrypted,
      defaultFromNumber: null, // each org adds its own number in My Numbers
      isDefault: true,
      status: "configured"
    }
  });
  console.log(`[Provisioner] Copied Plivo account from platform org → ${organizationId}`);
  return 1;
}
