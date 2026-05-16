import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { decryptJson } from "../../utils/crypto.js";
import type { CredentialConfig } from "../../routes/aiCredentials.routes.js";
import type { TelephonyCredentialConfig } from "../../routes/telephonyCredentials.routes.js";
import { getPlatformOrgId } from "./EnvCredentialSeeder.js";

/**
 * Resolved credential for an agent's AI service.
 *
 * AI credentials are CENTRAL — they all belong to the platform organization
 * and are shared by every organization. There is NO environment-variable
 * fallback at call time: if the platform org has no credential for a provider,
 * resolution returns source "none" and the caller must surface a clear error.
 */
export interface ResolvedCredential {
  apiKey: string;
  defaultModel?: string;
  defaultVoiceId?: string;
  sttModel?: string;
  ttsModel?: string;
  defaultVoice?: string;
  modelId?: string;
  source: "database" | "none";
}

/**
 * Load a specific credential by id, but only honor it if it belongs to the
 * central platform org. Stale ids left over from the old per-org copy scheme
 * resolve to null and fall through to the platform default.
 */
async function loadCredentialFromDb(
  credentialId: string | null | undefined,
  platformOrgId: string | null
): Promise<CredentialConfig | null> {
  if (!credentialId) return null;
  try {
    const cred = await prisma.aiCredential.findUnique({ where: { id: credentialId } });
    if (!cred) return null;
    if (platformOrgId && cred.organizationId !== platformOrgId) return null;
    return decryptJson<CredentialConfig>(cred.credentialsEncrypted);
  } catch (err) {
    console.error("[CredentialResolver] Failed to load credential:", (err as Error).message);
    return null;
  }
}

/**
 * The platform org's default credential for a provider — falls back to any
 * credential for that provider if none is explicitly flagged default.
 */
async function loadDefaultForProvider(
  platformOrgId: string | null,
  provider: string
): Promise<CredentialConfig | null> {
  if (!platformOrgId) return null;
  try {
    const cred =
      (await prisma.aiCredential.findFirst({
        where: { organizationId: platformOrgId, provider, isDefault: true }
      })) ??
      (await prisma.aiCredential.findFirst({
        where: { organizationId: platformOrgId, provider }
      }));
    if (!cred) return null;
    return decryptJson<CredentialConfig>(cred.credentialsEncrypted);
  } catch {
    return null;
  }
}

/**
 * Resolve OpenAI credential for an agent.
 * Priority: agent.llmCredentialId → platform org default for openai.
 */
export async function resolveOpenAiCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "openai");

  if (config?.apiKey) {
    return { apiKey: config.apiKey, defaultModel: config.defaultModel, source: "database" };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve Groq credential for an agent.
 * Priority: agent.llmCredentialId → platform org default for groq.
 */
export async function resolveGroqCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "groq");

  if (config?.apiKey) {
    return { apiKey: config.apiKey, defaultModel: config.defaultModel, source: "database" };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve Cerebras credential for an agent.
 * Priority: agent.llmCredentialId → platform org default for cerebras.
 */
export async function resolveCerebrasCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "cerebras");

  if (config?.apiKey) {
    return { apiKey: config.apiKey, defaultModel: config.defaultModel, source: "database" };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve the LLM credential for an agent based on its provider config.
 * Routes to the matching provider based on llmProvider. Defaults to OpenAI.
 */
export async function resolveLlmCredential(
  organizationId: string,
  llmProvider: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  if (llmProvider === "groq") {
    return resolveGroqCredential(organizationId, credentialId);
  }
  if (llmProvider === "cerebras") {
    return resolveCerebrasCredential(organizationId, credentialId);
  }
  if (llmProvider === "gemini") {
    return resolveGeminiCredential(organizationId, credentialId);
  }
  return resolveOpenAiCredential(organizationId, credentialId);
}

/**
 * Resolve Cartesia credential (used for both STT and TTS).
 * Priority: specific credentialId → platform org default for cartesia.
 */
export async function resolveCartesiaCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "cartesia");

  if (config?.apiKey) {
    return {
      apiKey: config.apiKey,
      defaultVoiceId: config.defaultVoiceId,
      sttModel: config.sttModel,
      ttsModel: config.ttsModel,
      source: "database"
    };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve ElevenLabs credential.
 */
export async function resolveElevenLabsCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "elevenlabs");

  if (config?.apiKey) {
    return {
      apiKey: config.apiKey,
      defaultVoiceId: config.defaultVoiceId,
      modelId: config.modelId,
      source: "database"
    };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve Sarvam credential (TTS / STT provider for Indian languages).
 */
export async function resolveSarvamCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "sarvam");

  if (config?.apiKey) {
    return {
      apiKey: config.apiKey,
      defaultVoiceId: config.defaultVoiceId,
      ttsModel: config.ttsModel,
      source: "database"
    };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve Deepgram credential.
 */
export async function resolveDeepgramCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "deepgram");

  if (config?.apiKey) {
    return { apiKey: config.apiKey, defaultModel: config.defaultModel, source: "database" };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve Gemini credential.
 */
export async function resolveGeminiCredential(
  _organizationId: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  const platformOrgId = await getPlatformOrgId();
  let config = await loadCredentialFromDb(credentialId, platformOrgId);
  if (!config) config = await loadDefaultForProvider(platformOrgId, "gemini");

  if (config?.apiKey) {
    return {
      apiKey: config.apiKey,
      defaultModel: config.defaultModel,
      defaultVoice: config.defaultVoice,
      source: "database"
    };
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve the STT credential for an agent based on its provider config.
 */
export async function resolveSttCredential(
  organizationId: string,
  sttProvider: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  if (sttProvider === "cartesia") {
    return resolveCartesiaCredential(organizationId, credentialId);
  }
  if (sttProvider === "deepgram") {
    return resolveDeepgramCredential(organizationId, credentialId);
  }
  if (sttProvider === "sarvam") {
    return resolveSarvamCredential(organizationId, credentialId);
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolve the TTS credential for an agent based on its provider config.
 */
export async function resolveTtsCredential(
  organizationId: string,
  ttsProvider: string,
  credentialId?: string | null
): Promise<ResolvedCredential> {
  if (ttsProvider === "cartesia") {
    return resolveCartesiaCredential(organizationId, credentialId);
  }
  if (ttsProvider === "elevenlabs") {
    return resolveElevenLabsCredential(organizationId, credentialId);
  }
  if (ttsProvider === "sarvam") {
    return resolveSarvamCredential(organizationId, credentialId);
  }
  return { apiKey: "", source: "none" };
}

/**
 * Resolved telephony credential for an agent. Plivo is the only supported
 * provider; this type is kept as a discriminated shape for forward
 * compatibility if more providers are added later.
 */
export interface ResolvedTelephonyCredential {
  provider: "plivo";
  authId?: string;
  authToken?: string;
  // Phone number associated with this credential
  fromNumber?: string;
  source: "database" | "env" | "none";
}

async function loadTelephonyFromDb(credentialId: string | null | undefined) {
  if (!credentialId) return null;
  try {
    const cred = await prisma.telephonyConfig.findUnique({ where: { id: credentialId } });
    if (!cred) return null;
    return cred;
  } catch (err) {
    console.error("[CredentialResolver] Failed to load telephony credential:", (err as Error).message);
    return null;
  }
}

async function loadDefaultTelephonyForProvider(organizationId: string, provider: string) {
  try {
    return await prisma.telephonyConfig.findFirst({
      where: { organizationId, provider, isDefault: true }
    });
  } catch {
    return null;
  }
}

/**
 * Resolve telephony credential for an agent.
 * Priority: agent.telephonyCredentialId → org default for provider → env fallback
 */
export async function resolveTelephonyCredential(
  organizationId: string,
  _telephonyProvider: string,
  credentialId?: string | null
): Promise<ResolvedTelephonyCredential> {
  const provider = "plivo" as const;

  let row = await loadTelephonyFromDb(credentialId);
  // Only honor the explicit credential if it matches the requested provider,
  // otherwise fall back to the org default for the provider.
  if (row && row.provider !== provider) row = null;
  if (!row) row = await loadDefaultTelephonyForProvider(organizationId, provider);

  if (row) {
    const config = decryptJson<TelephonyCredentialConfig>(row.credentialsEncrypted) ?? {};
    return {
      provider,
      authId: config.authId,
      authToken: config.authToken,
      fromNumber: row.defaultFromNumber ?? undefined,
      source: "database"
    };
  }

  // Env fallback
  if (env.PLIVO_AUTH_ID && env.PLIVO_AUTH_TOKEN) {
    return {
      provider,
      authId: env.PLIVO_AUTH_ID,
      authToken: env.PLIVO_AUTH_TOKEN,
      fromNumber: env.PLIVO_DEFAULT_NUMBER,
      source: "env"
    };
  }

  return { provider, source: "none" };
}
