import { Router } from "express";
import type { Prisma } from "@prisma/client";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mapAgent } from "../utils/viewModels.js";
import { checkQuota } from "../utils/quota.js";
import { callQueue } from "../queues/callQueue.js";
import type { CallJobData } from "../workers/callWorker.js";
import { getPlatformOrgId } from "../services/credentials/EnvCredentialSeeder.js";
import { getPlatformConfig } from "../utils/platformConfig.js";
import { clampInactivityDays } from "../utils/agentActivity.js";
import { defaultTtsSpeedRate } from "../utils/ttsDefaults.js";
import { prewarmWelcomeAudio } from "../websocket/MediaBridgeServer.js";
import {
  DEFAULT_SARVAM_V4_VOICE_ID,
  isSarvamV4Model,
  isSarvamV4Voice
} from "../services/tts/sarvamVoiceFamily.js";

export const agentRoutes = Router();

const TELEPHONY_PROVIDERS = new Set(["plivo"]);
const DEFAULT_AGENT_NAME = "New Agent";
const DEFAULT_SARVAM_VOICE_ID = "shreya";

function readString(value: unknown, fallback = "") {
  if (typeof value === "string") {
    return value;
  }

  if (value == null) {
    return fallback;
  }

  return String(value);
}

function readTrimmedString(value: unknown, fallback = "") {
  const nextValue = readString(value, fallback).trim();
  return nextValue || fallback;
}

function readNullableString(value: unknown) {
  const nextValue = readString(value).trim();
  return nextValue ? nextValue : null;
}

function readNumber(value: unknown, fallback: number) {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }

  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);

    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }

  return fallback;
}

function readBoolean(value: unknown, fallback = false) {
  if (typeof value === "boolean") {
    return value;
  }

  if (typeof value === "string") {
    if (value === "true") {
      return true;
    }

    if (value === "false") {
      return false;
    }
  }

  return fallback;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === "string" && v.trim().length > 0);
}

function readProvider(value: unknown, fallback: string, allowed?: Set<string>) {
  const normalized = readTrimmedString(value, fallback).toLowerCase();

  if (allowed && !allowed.has(normalized)) {
    return fallback;
  }

  return normalized;
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    || "agent";
}

// The rating template decides what the post-call rating worker evaluates and
// what columns the Ratings page shows for this agent. The value is a slug
// pointing at a row in the RatingTemplate table — either a system template
// ("screening", "lead_qualification", "sales", "appointment", "feedback") or
// an org-custom slug. Any non-empty string is accepted; lookup at rate-time
// falls back to "screening" if the slug resolves to nothing.
function readRatingTemplate(value: unknown): string {
  // Allow an empty value to persist — it represents the "Select any template"
  // (no template chosen) state in the UI. We deliberately do NOT coerce empty
  // back to "screening" here, otherwise a deliberate no-template choice would
  // silently re-save as screening. The post-call rater still falls back to the
  // "screening" rubric at rate time when the slug is empty, so ratings keep
  // working either way.
  return typeof value === "string" ? value.trim() : "";
}

function readKeypadConfig(payload: Record<string, unknown>): Prisma.InputJsonValue | undefined {
  const value = payload.keypadConfig ?? payload.keypadConfigJson;
  return value && typeof value === "object" ? (value as Prisma.InputJsonValue) : undefined;
}

/**
 * Build full agent write input for CREATE — includes all fields with defaults.
 * Used for POST /agents only.
 */
function buildAgentCreateInput(payload: Record<string, unknown>) {
  const name = readTrimmedString(payload.name, DEFAULT_AGENT_NAME);
  return {
    name,
    slug: slugify(name),
    status: readTrimmedString(payload.status, "draft"),
    conversationEngine: readTrimmedString(payload.conversationEngine, "pipeline"),
    geminiModel: readTrimmedString(payload.geminiModel, "gemini-2.0-flash-live-001"),
    geminiVoice: readTrimmedString(payload.geminiVoice, "Kore"),
    welcomeMessage: readString(payload.welcomeMessage, ""),
    systemPrompt: readString(payload.prompt ?? payload.systemPrompt, ""),
    finalMessage: readNullableString(payload.finalCallMessage ?? payload.finalMessage),
    // New-agent provider defaults — Gemini LLM + Sarvam STT + Sarvam TTS.
    llmProvider: readProvider(payload.llmProvider, "gemini"),
    llmModel: readTrimmedString(payload.llmModel, "gemini-3.5-flash-lite"),
    llmTemperature: readNumber(payload.llmTemperature, 0.2),
    llmMaxTokens: Math.max(1, Math.round(readNumber(payload.llmTokens ?? payload.llmMaxTokens, 450))),
    language: readTrimmedString(payload.language, "English"),
    sttProvider: readProvider(payload.sttProvider, "sarvam"),
    sttModel: readTrimmedString(payload.sttModel, "saaras:v3"),
    keywords: readNullableString(payload.keywords),
    ttsProvider: readProvider(payload.ttsProvider, "sarvam"),
    ttsModel: readTrimmedString(payload.ttsModel, "bulbul:v3"),
    // Voice default is resolved in the POST handler from the platform Voice
    // Library (Voice.isDefault) — not from env — so the super-admin can pick
    // which voice new agents start with via Settings → Voice Library.
    ttsVoiceId: readNullableString(payload.ttsVoiceName ?? payload.ttsVoiceId),
    ttsBufferSize: Math.max(0, Math.round(readNumber(payload.ttsBufferSize, 200))),
    ttsSpeedRate: readNumber(
      payload.ttsSpeedRate,
      defaultTtsSpeedRate(readProvider(payload.ttsProvider, "sarvam"))
    ),
    ttsSampleRate: Math.max(8000, Math.round(readNumber(payload.ttsSampleRate, 8000))),
    ttsSimilarityBoost: readNumber(payload.ttsSimilarityBoost, 0.75),
    ttsStability: readNumber(payload.ttsStability, 0.5),
    ttsStyleExaggeration: readNumber(payload.ttsStyleExaggeration, 0),
    preciseTranscript: readBoolean(payload.preciseTranscript, false),
    interruptAfterWords: Math.max(0, Math.round(readNumber(payload.interruptAfterWords, 2))),
    responseRate: readTrimmedString(payload.responseRate, "Balanced"),
    telephonyProvider: readProvider(payload.telephonyProvider, "plivo", TELEPHONY_PROVIDERS),
    telephonyCredentialId: readNullableString(payload.telephonyCredentialId) ?? null,
    endpointingMs: Math.max(0, Math.round(readNumber(payload.endpointingMs, 1500))),
    linearDelayMs: Math.max(0, Math.round(readNumber(payload.linearDelayMs, 200))),
    userOnlineDetection: readBoolean(payload.userOnlineDetection, false),
    userOnlinePrompt: readNullableString(payload.userOnlinePrompt),
    invokeAfterSeconds: Math.max(0, Math.round(readNumber(payload.invokeAfterSeconds, 9))),
    ambientNoise: readTrimmedString(payload.ambientNoise, "None"),
    noiseCancellation: readBoolean(payload.noiseCancellation, false),
    voicemailDetection: readBoolean(payload.voicemailDetection, false),
    dtmfEnabled: readBoolean(payload.dtmfEnabled, false),
    keypadConfigJson: readKeypadConfig(payload),
    autoReschedule: readBoolean(payload.autoReschedule, false),
    autoCallbackEnabled: readBoolean(payload.autoCallbackEnabled, false),
    hangupOnSilence: readBoolean(payload.hangupOnSilence, true),
    hangupOnSilenceSeconds: Math.max(0, Math.round(readNumber(payload.hangupOnSilenceSeconds, 30))),
    callTimeoutSeconds: Math.max(0, Math.round(readNumber(payload.callTimeoutSeconds, 900))),
    summarizationEnabled: readBoolean(payload.summarizationEnabled, false),
    extractionEnabled: readBoolean(payload.extractionEnabled, false),
    extractionPrompt: readNullableString(payload.extractionPrompt),
    ratingTemplate: readRatingTemplate(payload.ratingTemplate),
    knowledgeBaseIds: readStringArray(payload.knowledgeBaseIds),
    variables: readStringArray(payload.variables),
    analyticsWebhookUrl: readNullableString(payload.analyticsWebhookUrl),
    inboundNumberId: readNullableString(payload.inboundNumberId),
    calendarEnabled: readBoolean(payload.calendarEnabled, false),
    calendarCredentialId: readNullableString(payload.calendarCredentialId),
    calendarHostEmail: readNullableString(payload.calendarHostEmail),
    calendarEventName: readNullableString(payload.calendarEventName),
    calendarEventDurationMinutes: Math.max(5, Math.round(readNumber(payload.calendarEventDurationMinutes, 30))),
    llmCredentialId: readNullableString(payload.llmCredentialId) ?? null,
    sttCredentialId: readNullableString(payload.sttCredentialId) ?? null,
    ttsCredentialId: readNullableString(payload.ttsCredentialId) ?? null,
    geminiCredentialId: readNullableString(payload.geminiCredentialId) ?? null
  };
}

/**
 * Build PARTIAL agent update input — only includes fields actually present
 * in the payload. Critical for MongoDB Atlas which has a 50-field pipeline
 * limit on updates. Also more efficient (only touches what changed).
 */
function buildAgentUpdateInput(payload: Record<string, unknown>): Record<string, unknown> {
  const update: Record<string, unknown> = {};
  const has = (key: string) => key in payload && payload[key] !== undefined;

  if (has("name")) {
    const name = readTrimmedString(payload.name, DEFAULT_AGENT_NAME);
    update.name = name;
    update.slug = slugify(name);
  }
  if (has("status")) update.status = readTrimmedString(payload.status, "draft");
  if (has("conversationEngine")) update.conversationEngine = readTrimmedString(payload.conversationEngine, "pipeline");
  if (has("geminiModel")) update.geminiModel = readTrimmedString(payload.geminiModel, "gemini-2.0-flash-live-001");
  if (has("geminiVoice")) update.geminiVoice = readTrimmedString(payload.geminiVoice, "Kore");
  if (has("welcomeMessage")) update.welcomeMessage = readString(payload.welcomeMessage, "");
  if (has("prompt") || has("systemPrompt")) {
    update.systemPrompt = readString(payload.prompt ?? payload.systemPrompt, "");
  }
  if (has("finalCallMessage") || has("finalMessage")) {
    update.finalMessage = readNullableString(payload.finalCallMessage ?? payload.finalMessage);
  }
  if (has("llmProvider")) update.llmProvider = readProvider(payload.llmProvider, "gemini");
  if (has("llmModel")) update.llmModel = readTrimmedString(payload.llmModel, "gemini-3.5-flash-lite");
  if (has("llmTemperature")) update.llmTemperature = readNumber(payload.llmTemperature, 0.2);
  if (has("llmTokens") || has("llmMaxTokens")) {
    update.llmMaxTokens = Math.max(1, Math.round(readNumber(payload.llmTokens ?? payload.llmMaxTokens, 450)));
  }
  if (has("llmCredentialId")) update.llmCredentialId = readNullableString(payload.llmCredentialId);
  if (has("language")) update.language = readTrimmedString(payload.language, "English");
  if (has("sttProvider")) update.sttProvider = readProvider(payload.sttProvider, "cartesia");
  if (has("sttModel")) update.sttModel = readTrimmedString(payload.sttModel, "ink-whisper");
  if (has("sttCredentialId")) update.sttCredentialId = readNullableString(payload.sttCredentialId);
  if (has("keywords")) update.keywords = readNullableString(payload.keywords);
  if (has("ttsProvider")) update.ttsProvider = readProvider(payload.ttsProvider, "sarvam");
  if (has("ttsModel")) update.ttsModel = readTrimmedString(payload.ttsModel, "bulbul:v3");
  if (has("ttsVoiceName") || has("ttsVoiceId")) {
    update.ttsVoiceId = readNullableString(payload.ttsVoiceName ?? payload.ttsVoiceId);
  }
  if (has("ttsCredentialId")) update.ttsCredentialId = readNullableString(payload.ttsCredentialId);
  if (has("geminiCredentialId")) update.geminiCredentialId = readNullableString(payload.geminiCredentialId);
  if (has("ttsBufferSize")) update.ttsBufferSize = Math.max(0, Math.round(readNumber(payload.ttsBufferSize, 200)));
  if (has("ttsSpeedRate")) update.ttsSpeedRate = readNumber(payload.ttsSpeedRate, 1);
  if (has("ttsSampleRate")) update.ttsSampleRate = Math.max(8000, Math.round(readNumber(payload.ttsSampleRate, 8000)));
  if (has("ttsSimilarityBoost")) update.ttsSimilarityBoost = readNumber(payload.ttsSimilarityBoost, 0.75);
  if (has("ttsStability")) update.ttsStability = readNumber(payload.ttsStability, 0.5);
  if (has("ttsStyleExaggeration")) update.ttsStyleExaggeration = readNumber(payload.ttsStyleExaggeration, 0);
  if (has("preciseTranscript")) update.preciseTranscript = readBoolean(payload.preciseTranscript, false);
  if (has("interruptAfterWords")) {
    update.interruptAfterWords = Math.max(0, Math.round(readNumber(payload.interruptAfterWords, 2)));
  }
  if (has("responseRate")) update.responseRate = readTrimmedString(payload.responseRate, "Balanced");
  if (has("telephonyProvider")) {
    update.telephonyProvider = readProvider(payload.telephonyProvider, "plivo", TELEPHONY_PROVIDERS);
  }
  if (has("telephonyCredentialId")) update.telephonyCredentialId = readNullableString(payload.telephonyCredentialId);
  if (has("endpointingMs")) update.endpointingMs = Math.max(0, Math.round(readNumber(payload.endpointingMs, 1500)));
  if (has("linearDelayMs")) update.linearDelayMs = Math.max(0, Math.round(readNumber(payload.linearDelayMs, 200)));
  if (has("userOnlineDetection")) update.userOnlineDetection = readBoolean(payload.userOnlineDetection, false);
  if (has("userOnlinePrompt")) update.userOnlinePrompt = readNullableString(payload.userOnlinePrompt);
  if (has("invokeAfterSeconds")) {
    update.invokeAfterSeconds = Math.max(0, Math.round(readNumber(payload.invokeAfterSeconds, 9)));
  }
  if (has("ambientNoise")) update.ambientNoise = readTrimmedString(payload.ambientNoise, "None");
  if (has("noiseCancellation")) update.noiseCancellation = readBoolean(payload.noiseCancellation, false);
  if (has("voicemailDetection")) update.voicemailDetection = readBoolean(payload.voicemailDetection, false);
  if (has("dtmfEnabled")) update.dtmfEnabled = readBoolean(payload.dtmfEnabled, false);
  if (has("keypadConfig") || has("keypadConfigJson")) {
    update.keypadConfigJson = readKeypadConfig(payload) ?? null;
  }
  if (has("autoReschedule")) update.autoReschedule = readBoolean(payload.autoReschedule, false);
  if (has("autoCallbackEnabled")) update.autoCallbackEnabled = readBoolean(payload.autoCallbackEnabled, false);
  if (has("hangupOnSilence")) update.hangupOnSilence = readBoolean(payload.hangupOnSilence, true);
  if (has("hangupOnSilenceSeconds")) {
    update.hangupOnSilenceSeconds = Math.max(0, Math.round(readNumber(payload.hangupOnSilenceSeconds, 30)));
  }
  if (has("callTimeoutSeconds")) {
    update.callTimeoutSeconds = Math.max(0, Math.round(readNumber(payload.callTimeoutSeconds, 900)));
  }
  if (has("summarizationEnabled")) update.summarizationEnabled = readBoolean(payload.summarizationEnabled, false);
  if (has("extractionEnabled")) update.extractionEnabled = readBoolean(payload.extractionEnabled, false);
  if (has("extractionPrompt")) update.extractionPrompt = readNullableString(payload.extractionPrompt);
  if (has("ratingTemplate")) update.ratingTemplate = readRatingTemplate(payload.ratingTemplate);
  if (has("knowledgeBaseIds")) update.knowledgeBaseIds = readStringArray(payload.knowledgeBaseIds);
  if (has("variables")) update.variables = readStringArray(payload.variables);
  if (has("analyticsWebhookUrl")) update.analyticsWebhookUrl = readNullableString(payload.analyticsWebhookUrl);
  if (has("inboundNumberId")) update.inboundNumberId = readNullableString(payload.inboundNumberId);
  if (has("calendarEnabled")) update.calendarEnabled = readBoolean(payload.calendarEnabled, false);
  if (has("calendarCredentialId")) update.calendarCredentialId = readNullableString(payload.calendarCredentialId);
  if (has("calendarHostEmail")) update.calendarHostEmail = readNullableString(payload.calendarHostEmail);
  if (has("calendarEventName")) update.calendarEventName = readNullableString(payload.calendarEventName);
  if (has("calendarEventDurationMinutes")) {
    update.calendarEventDurationMinutes = Math.max(5, Math.round(readNumber(payload.calendarEventDurationMinutes, 30)));
  }

  return update;
}

agentRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? "50"), 10)));
    const skip = (page - 1) * limit;
    const search = String(req.query.search ?? "").trim();

    // Back-compat: callers that don't pass `?page=…` get the legacy "return
    // a plain array of every agent" shape so the AgentChatPanel and other
    // helpers that consume `useAgents()` without pagination params keep
    // working. New paginated callers pass `?page=1` (set by useAgents()
    // when they care).
    const paginated = req.query.page !== undefined || req.query.limit !== undefined;

    const where: Record<string, unknown> = { organizationId: orgId };
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { slug: { contains: search, mode: "insensitive" } }
      ];
    }

    // Compute the inactivity badge against the platform-configured window.
    const cfg = await getPlatformConfig();
    const thresholdDays = clampInactivityDays(
      (cfg as unknown as { agentInactivityDays?: number }).agentInactivityDays
    );

    if (!paginated && !search) {
      const agents = await prisma.agent.findMany({ where, orderBy: { updatedAt: "desc" } });
      res.json(agents.map((a) => mapAgent(a, thresholdDays)));
      return;
    }

    const [agents, total] = await Promise.all([
      prisma.agent.findMany({
        where,
        orderBy: { updatedAt: "desc" },
        skip,
        take: limit
      }),
      prisma.agent.count({ where })
    ]);

    res.json({
      rows: agents.map((a) => mapAgent(a, thresholdDays)),
      total,
      page,
      limit
    });
  })
);

agentRoutes.post(
  "/",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const quota = await checkQuota(req.auth!.organizationId, "agents");
    if (!quota.ok) {
      res.status(403).json({ message: quota.message });
      return;
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    const input = buildAgentCreateInput(payload);

    // If no voice was supplied, fall back to the platform Voice Library's
    // current default for the chosen TTS provider. Lets the super-admin
    // control what new agents start with via Settings → Voice Library
    // (instead of the old env-var hardcode).
    if (!input.ttsVoiceId) {
      // Sarvam's v4 model and its older models use different voices (v4 ones
      // are name_language_style), so the default is only taken when it
      // belongs to the same family as the new agent's model.
      const sarvamV4 = input.ttsProvider === "sarvam" && isSarvamV4Model(input.ttsModel);
      const fitsModel = (voiceId: string) =>
        input.ttsProvider !== "sarvam" || isSarvamV4Voice(voiceId) === sarvamV4;
      const platformOrgId = await getPlatformOrgId();
      if (platformOrgId) {
        const defaultVoice = await prisma.voice.findFirst({
          where: { organizationId: platformOrgId, provider: input.ttsProvider, isDefault: true }
        });
        if (defaultVoice && fitsModel(defaultVoice.voiceId)) input.ttsVoiceId = defaultVoice.voiceId;
      }
      if (!input.ttsVoiceId && input.ttsProvider === "sarvam") {
        input.ttsVoiceId = sarvamV4 ? DEFAULT_SARVAM_V4_VOICE_ID : DEFAULT_SARVAM_VOICE_ID;
      }
    }

    const agent = await prisma.agent.create({
      data: {
        organizationId: req.auth!.organizationId,
        // Record the creator so the agents list can offer a "My agents" filter.
        createdById: req.auth!.userId,
        // Creating an agent counts as activity — starts the inactivity clock.
        lastActiveAt: new Date(),
        ...input
      }
    });

    res.status(201).json(mapAgent(agent));
  })
);

agentRoutes.get(
  "/:agentId",
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);

    const agent = await prisma.agent.findUnique({
      where: { id: agentId }
    });

    if (!agent || agent.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    // Pass the inactivity threshold so the detail page can render the
    // inactive-agent overlay (previously only the list computed the badge).
    const cfg = await getPlatformConfig();
    const thresholdDays = clampInactivityDays(
      (cfg as unknown as { agentInactivityDays?: number }).agentInactivityDays
    );
    res.json(mapAgent(agent, thresholdDays));
  })
);

agentRoutes.patch(
  "/:agentId",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);

    const existingAgent = await prisma.agent.findUnique({
      where: { id: agentId }
    });

    if (!existingAgent || existingAgent.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    const updateData = buildAgentUpdateInput(payload);

    // If nothing to update, just return the existing agent
    if (Object.keys(updateData).length === 0) {
      res.json(mapAgent(existingAgent));
      return;
    }

    // A save/edit is activity — bump the inactivity clock. Applied in the
    // first chunk below so it persists even when the update is split.
    (updateData as Record<string, unknown>).lastActiveAt = new Date();

    // MongoDB Atlas rejects update pipelines over 50 stages. When the full
    // agent is sent from the UI, the update can exceed that limit, so split
    // it into chunks of 40 and apply sequentially. Each chunk is a separate
    // prisma.agent.update call; MongoDB's own atomic guarantees only apply
    // per-call, but no other writer mutates agents, so this is safe here.
    const MAX_FIELDS_PER_UPDATE = 40;
    const entries = Object.entries(updateData);
    let agent = existingAgent;

    if (entries.length <= MAX_FIELDS_PER_UPDATE) {
      agent = await prisma.agent.update({
        where: { id: agentId },
        data: updateData
      });
    } else {
      for (let i = 0; i < entries.length; i += MAX_FIELDS_PER_UPDATE) {
        const chunk = Object.fromEntries(entries.slice(i, i + MAX_FIELDS_PER_UPDATE));
        agent = await prisma.agent.update({
          where: { id: agentId },
          data: chunk
        });
      }
    }

    res.json(mapAgent(agent));
  })
);

// Reactivate an inactive agent: bump lastActiveAt so it's no longer flagged
// inactive and re-enters the boot welcome prewarm, and warm its welcome audio
// now so the next call plays instantly. Idempotent — safe to call on an
// already-active agent.
agentRoutes.post(
  "/:agentId/activate",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);
    const existing = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!existing || existing.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    const agent = await prisma.agent.update({
      where: { id: agentId },
      data: { lastActiveAt: new Date() }
    });

    // Best-effort immediate welcome warm — don't block the response on it.
    void prewarmWelcomeAudio(agentId).catch((err) => {
      console.warn(`[agents/activate] prewarm failed for ${agentId}: ${(err as Error).message}`);
    });

    const cfg = await getPlatformConfig();
    const thresholdDays = clampInactivityDays(
      (cfg as unknown as { agentInactivityDays?: number }).agentInactivityDays
    );
    res.json(mapAgent(agent, thresholdDays));
  })
);

// Manually mark an agent inactive: park lastActiveAt at the epoch so it is
// flagged inactive under ANY threshold (1–365 days). Inactive agents are
// skipped by the boot welcome prewarm, so they stop consuming Cartesia renders
// and cache slots. Reversible any time via /activate (or implicitly by editing
// the agent or dialing with it — real work bumps lastActiveAt).
agentRoutes.post(
  "/:agentId/deactivate",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);
    const existing = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!existing || existing.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    const agent = await prisma.agent.update({
      where: { id: agentId },
      data: { lastActiveAt: new Date(0) }
    });

    const cfg = await getPlatformConfig();
    const thresholdDays = clampInactivityDays(
      (cfg as unknown as { agentInactivityDays?: number }).agentInactivityDays
    );
    res.json(mapAgent(agent, thresholdDays));
  })
);

agentRoutes.delete(
  "/:agentId",
  requireRoles(["admin"]),
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);
    const organizationId = req.auth!.organizationId;

    const [agent, campaignCount, callCount] = await Promise.all([
      prisma.agent.findUnique({
        where: { id: agentId }
      }),
      prisma.campaign.count({
        where: {
          organizationId,
          agentId
        }
      }),
      prisma.call.count({
        where: {
          organizationId,
          agentId
        }
      })
    ]);

    if (!agent || agent.organizationId !== organizationId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    if (campaignCount > 0 || callCount > 0) {
      res.status(409).json({
        message: "This agent is already connected to campaigns or calls and cannot be deleted."
      });
      return;
    }

    await Promise.all([
      prisma.phoneNumber.updateMany({
        where: {
          organizationId,
          assignedAgentId: agentId
        },
        data: {
          assignedAgentId: null
        }
      }),
      prisma.agent.delete({
        where: { id: agentId }
      })
    ]);

    res.status(204).send();
  })
);

// ─── Chat with agent (text-based prompt testing) ────────────────────────────
// Admin/manager only — the chat endpoint hits a real LLM and burns API credits
// on every request. Viewers/recruiters were previously able to drive it
// freely just by being authenticated.
agentRoutes.post(
  "/:agentId/chat",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });

    if (!agent || agent.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    const { messages, systemPrompt } = req.body as {
      messages: Array<{ role: string; content: string }>;
      systemPrompt?: string;
    };

    // Chat with agent ALWAYS uses Gemini 2.5 Flash — independent of the agent's
    // configured LLM provider. Resolve the org's Gemini credential, falling back
    // to env.GEMINI_API_KEY. (GeminiService runs 2.5 models with thinking
    // disabled, so replies stay fast.)
    const { resolveGeminiCredential } = await import("../services/credentials/CredentialResolver.js");
    const cred = await resolveGeminiCredential(req.auth!.organizationId, null);
    const apiKey = cred.apiKey || env.GEMINI_API_KEY;

    if (!apiKey) {
      res.status(400).json({ message: "Gemini API key is not configured." });
      return;
    }

    const { GeminiService } = await import("../services/llm/GeminiService.js");
    const gemini = new GeminiService();
    // Inject the agent's linked knowledge base so chat testing matches a real
    // call's behaviour.
    const { buildKnowledgeBaseBlock } = await import(
      "../services/knowledgeBase/knowledgeBasePrompt.js"
    );
    const kbBlock = await buildKnowledgeBaseBlock(
      req.auth!.organizationId,
      agent.knowledgeBaseIds
    );
    const prompt = (systemPrompt || agent.systemPrompt) + kbBlock;
    const history = (messages || []).map((m) => ({
      role: m.role as "user" | "assistant",
      content: m.content
    }));

    const reply = await gemini.generateNextTurn(
      prompt,
      history,
      // Test chat uses the agent's own model, so it behaves like a real call.
      agent.llmModel || "gemini-3.5-flash-lite",
      agent.llmTemperature,
      agent.llmMaxTokens,
      apiKey,
      agent.language
    );

    res.json({ reply });
  })
);

// ─── AI Edit: rewrite the agent's system prompt from a plain-English
// instruction using Gemini 2.5 Flash. Admin/manager only (burns API credits).
// Takes the current prompt + the requested change; returns the full new prompt.
agentRoutes.post(
  "/prompt-assist",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const { currentPrompt, instruction } = req.body as {
      currentPrompt?: unknown;
      instruction?: unknown;
    };
    const promptText = typeof currentPrompt === "string" ? currentPrompt : "";
    const change = typeof instruction === "string" ? instruction.trim() : "";
    if (!change) {
      res.status(400).json({ message: "Describe the change you want to make." });
      return;
    }

    const { resolveGeminiCredential } = await import(
      "../services/credentials/CredentialResolver.js"
    );
    const cred = await resolveGeminiCredential(req.auth!.organizationId, null);
    const apiKey = cred.apiKey || env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(400).json({ message: "Gemini API key is not configured." });
      return;
    }

    const { default: OpenAI } = await import("openai");
    const client = new OpenAI({
      apiKey,
      baseURL: "https://generativelanguage.googleapis.com/v1beta/openai/"
    });

    const completion = await client.chat.completions.create({
      model: "gemini-3.5-flash-lite",
      messages: [
        {
          role: "system",
          content:
            "You are an expert at writing system prompts for AI voice-calling agents that run real phone conversations (screening calls, reminders, etc.). " +
            "You are given the agent's CURRENT system prompt and a CHANGE the user wants. Rewrite the prompt to incorporate the change cleanly: keep everything that still applies, preserve the overall structure, tone and any {variable} placeholders, and do not drop existing instructions unless the change clearly replaces them. " +
            "Return ONLY the full updated system prompt as plain text — no markdown, no code fences, no preamble, no explanation."
        },
        {
          role: "user",
          content: `CURRENT PROMPT:\n${promptText || "(empty)"}\n\nCHANGE REQUESTED:\n${change}`
        }
      ],
      temperature: 0.4,
      // Roomy: Gemini 2.5 Flash spends "thinking" tokens out of this budget.
      max_tokens: 4000
    });

    const updated = completion.choices[0]?.message?.content?.trim() ?? "";
    if (!updated) {
      res.status(502).json({ message: "The AI returned an empty prompt. Please try again." });
      return;
    }
    res.json({ prompt: updated });
  })
);

// ─── AI Agent Builder: generate a full agent (welcome + structured prompt +
// rating template) from a plain-English use case, using Gemini 2.5 Flash.
// Admin/manager only (burns API credits). Returns the editable blueprint — it
// does NOT persist anything; the client saves via POST /rating-templates +
// POST /agents after the user reviews/edits.
agentRoutes.post(
  "/generate",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    const useCase = str(req.body?.useCase);
    const personaName = str(req.body?.personaName);
    // Optional structured hints from the builder form (all may be empty).
    const callingFromCompany = str(req.body?.callingFromCompany);
    const roleTitle = str(req.body?.roleTitle);
    const clientCompany = str(req.body?.clientCompany);
    const questionCount = str(req.body?.questionCount);
    const focusAreas = str(req.body?.focusAreas);
    if (useCase.length < 3) {
      res.status(400).json({ message: "Describe the agent's use case first." });
      return;
    }

    const { resolveGeminiCredential } = await import(
      "../services/credentials/CredentialResolver.js"
    );
    const cred = await resolveGeminiCredential(req.auth!.organizationId, null);
    const apiKey = cred.apiKey || env.GEMINI_API_KEY;
    if (!apiKey) {
      res.status(400).json({ message: "Gemini API key is not configured." });
      return;
    }

    const { generateAgentBlueprint } = await import(
      "../services/llm/agentGenerator.js"
    );
    try {
      const blueprint = await generateAgentBlueprint(useCase, apiKey, {
        personaName: personaName || undefined,
        callingFromCompany: callingFromCompany || undefined,
        roleTitle: roleTitle || undefined,
        clientCompany: clientCompany || undefined,
        questionCount: questionCount || undefined,
        focusAreas: focusAreas || undefined
      });
      res.json(blueprint);
    } catch (err) {
      res.status(502).json({
        message: (err as Error).message || "Generation failed. Please try again."
      });
    }
  })
);

agentRoutes.post(
  "/:agentId/test-call",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);
    const agent = await prisma.agent.findUnique({
      where: { id: agentId }
    });

    if (!agent || agent.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    // Hard stop: no test calls once the monthly minute allowance is used up.
    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    const phoneNumber = readTrimmedString(payload.phoneNumber, "");

    if (!phoneNumber) {
      res.status(400).json({ message: "Provide a phone number to trigger a test call." });
      return;
    }

    // Optional per-variable values for a personalized test call. There is no CSV
    // for a single test dial, so the UI passes the values directly here; we store
    // them as the call's metadataJson so the live bridge fills {name}, {role}, …
    // exactly like a batch/campaign call would. Empty → behaves as a plain call.
    const rawVars = payload.variables;
    const testVariables: Record<string, string> = {};
    if (rawVars && typeof rawVars === "object" && !Array.isArray(rawVars)) {
      for (const [k, v] of Object.entries(rawVars as Record<string, unknown>)) {
        const key = k.toLowerCase().trim();
        if (key && (typeof v === "string" || typeof v === "number")) {
          const val = String(v).trim();
          if (val) testVariables[key] = val;
        }
      }
    }

    // Pick a from-number: agent's telephony credential → org default credential
    // → legacy PhoneNumber record → error.
    const { resolveTelephonyCredential } = await import("../services/credentials/CredentialResolver.js");
    const telCred = await resolveTelephonyCredential(
      req.auth!.organizationId,
      agent.telephonyProvider,
      agent.telephonyCredentialId
    );

    let fromPhone = telCred.fromNumber ?? "";

    if (!fromPhone) {
      const legacyNumber = await prisma.phoneNumber.findFirst({
        where: {
          organizationId: req.auth!.organizationId,
          provider: agent.telephonyProvider,
          isActive: true
        },
        orderBy: { isDefaultOutbound: "desc" }
      });
      fromPhone = legacyNumber?.phoneNumber ?? "";
    }

    if (!fromPhone) {
      res.status(400).json({
        message: `No ${agent.telephonyProvider} phone number found. Add a ${agent.telephonyProvider} account in Settings → Providers.`
      });
      return;
    }

    // Reject only RECENT duplicates. A non-terminal call older than 90s is an
    // orphan from a crashed session or a missed Plivo status webhook — those
    // must not block new dials. A boot-time sweep also cleans stale orphans,
    // but this guard is the runtime safety net.
    const DUPLICATE_WINDOW_MS = 90_000;
    const recentCutoff = new Date(Date.now() - DUPLICATE_WINDOW_MS);
    const inFlight = await prisma.call.findFirst({
      where: {
        agentId: agent.id,
        targetPhone: phoneNumber,
        status: { in: ["queued", "ringing", "in-progress"] },
        createdAt: { gte: recentCutoff }
      },
      orderBy: { createdAt: "desc" }
    });
    if (inFlight) {
      res.status(409).json({
        message: `A call to ${phoneNumber} is already in progress (status=${inFlight.status}). Wait for it to finish before dialing again.`,
        callId: inFlight.id
      });
      return;
    }

    const call = await prisma.call.create({
      data: {
        organizationId: req.auth!.organizationId,
        agentId: agent.id,
        // A typed {name}/{email} value personalizes the test too; otherwise the
        // long-standing "Test Caller" default is preserved.
        targetName: testVariables.name || "Test Caller",
        targetPhone: phoneNumber,
        targetEmail: testVariables.email || null,
        telephonyProvider: agent.telephonyProvider,
        status: "queued",
        ...(Object.keys(testVariables).length > 0 ? { metadataJson: testVariables } : {})
      }
    });

    // Queue the call job
    const jobData: CallJobData = {
      callId: call.id,
      organizationId: req.auth!.organizationId,
      agentId: agent.id,
      to: phoneNumber,
      from: fromPhone,
      provider: agent.telephonyProvider
    };

    await callQueue.add(jobData, {
      attempts: 1,
      removeOnComplete: 100,
      removeOnFail: 200
    });

    res.json({
      message: `Test call queued to ${phoneNumber} via ${agent.telephonyProvider}. You should receive a call shortly.`,
      callId: call.id,
      phoneNumber
    });
  })
);
