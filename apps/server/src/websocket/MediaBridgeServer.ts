import type { Server } from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { CallSessionStore } from "./CallSessionStore.js";
import { CartesiaSttService } from "../services/stt/CartesiaSttService.js";
import { SarvamSttService } from "../services/stt/SarvamSttService.js";
import { GeminiService } from "../services/llm/GeminiService.js";
import { CartesiaTtsService, CartesiaTtsSession, cartesiaLanguageCode } from "../services/tts/CartesiaTtsService.js";
import { SarvamTtsService, SarvamTtsSession } from "../services/tts/SarvamTtsService.js";
import {
  loadWelcomeFromStore,
  saveWelcomeToStore,
  loadCallWelcomeFromStore,
  saveCallWelcomeToStore,
  loadCallWelcomeForCall,
  saveCallWelcomeForCall,
  welcomeKeyHash,
  connectWelcomeStore,
  type CallWelcomeForCall
} from "../services/tts/welcomeCacheStore.js";
import { NearFieldGate } from "../services/audio/NearFieldGate.js";
import { isBackchannel, isStrayWord, heardPrefix } from "../services/telephony/backchannel.js";
import { buildKnowledgeBaseBlock } from "../services/knowledgeBase/knowledgeBasePrompt.js";
import { AnalyticsService } from "../services/analytics/AnalyticsService.js";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";
import type { ConversationMessage } from "../services/llm/types.js";
import {
  resolveLlmCredential,
  resolveSttCredential,
  resolveTtsCredential,
  type ResolvedCredential
} from "../services/credentials/CredentialResolver.js";
import { verifyMediaToken } from "../utils/mediaToken.js";
import { getCallContext, getAgentConfigCache, clearAgentConfigCache, getCallFieldsCache } from "../services/telephony/callContextCache.js";
import { loadDialContext, type CallFields } from "../services/telephony/dialContextStore.js";
import { hangupCall } from "../utils/callControl.js";
import { buildCallVariables, hasTemplateVariables, interpolateVariables } from "../utils/interpolate.js";

// Real-time voice screening pipeline.
// Load-bearing invariants:
//   - Every candidate utterance goes through the LLM (no canned replies except call-control).
//   - TTS is streamed chunk-by-chunk to Plivo; barge-in aborts LLM + TTS + clears Plivo audio.
//   - Sarvam VAD waits ~500ms; bridge adds 100-450ms grace before firing the LLM turn.

// Verbose transcript/pipeline logging is OFF by default in production — it
// floods logs and can leak candidate utterances. Opt in explicitly with
// MEDIABRIDGE_VERBOSE='true', and keep it on automatically outside production
// (dev/staging) where the noise is useful.
const BRIDGE_VERBOSE =
  process.env.MEDIABRIDGE_VERBOSE === "true" || process.env.NODE_ENV !== "production";
const log: (...args: unknown[]) => void = BRIDGE_VERBOSE
  ? console.log.bind(console)
  : () => {};

const convo = (...args: unknown[]) => console.log(...args);

const sessionStore = new CallSessionStore();
const cartesiaSttService = new CartesiaSttService();
const sarvamSttService = new SarvamSttService();
const geminiLlmService = new GeminiService();
const cartesiaTtsService = new CartesiaTtsService();
const sarvamTtsService = new SarvamTtsService();
const analyticsService = new AnalyticsService();

const welcomeAudioCache = new Map<string, Buffer>();
const WELCOME_CACHE_MAX_ENTRIES = 128;

function welcomeCacheKey(
  text: string,
  ttsProvider: string,
  ttsModel: string,
  voiceId: string,
  speedRate: number
): string {
  return [
    ttsProvider,
    ttsModel,
    voiceId,
    Math.round(speedRate * 100) / 100,
    text.trim()
  ].join("|");
}

interface PlivoMediaMessage {
  event: string;
  sequenceNumber?: string;
  streamSid?: string;
  streamId?: string; // Plivo uses streamId; Twilio-style payloads use streamSid
  name?: string; // checkpoint name echoed back on Plivo's "played" event
  start?: {
    // Plivo sends streamId / callId (camelCase "Id"). Keep the Twilio-style
    // streamSid / callSid as optional fallbacks for other providers.
    streamId?: string;
    streamSid?: string;
    callId?: string;
    callSid?: string;
    tracks?: string[];
    mediaFormat?: { encoding: string; sampleRate: number; channels: number };
  };
  media?: {
    track: string;
    chunk: string;
    timestamp: string;
    payload: string; // base64-encoded mulaw audio
  };
  stop?: {
    streamSid: string;
    callSid: string;
  };
}

interface AgentConfig {
  id: string;
  organizationId: string;
  name: string;
  language: string;
  conversationEngine: string;
  geminiModel: string;
  geminiVoice: string;
  systemPrompt: string;
  welcomeMessage: string;
  finalMessage: string | null;
  llmProvider: string;
  llmModel: string;
  llmTemperature: number;
  llmMaxTokens: number;
  llmCredentialId: string | null;
  sttProvider: string;
  sttModel: string;
  sttCredentialId: string | null;
  ttsProvider: string;
  ttsModel: string;
  ttsVoiceId: string | null;
  ttsCredentialId: string | null;
  geminiCredentialId: string | null;
  ttsStability: number;
  ttsSimilarityBoost: number;
  ttsStyleExaggeration: number;
  ttsSpeedRate: number;
  ttsSampleRate: number;
  keywords: string | null;
  hangupOnSilence: boolean;
  hangupOnSilenceSeconds: number;
  callTimeoutSeconds: number;
  summarizationEnabled: boolean;
  extractionEnabled: boolean;
  extractionPrompt: string | null;
  preciseTranscript: boolean;
  interruptAfterWords: number;
  responseRate: string;
  endpointingMs: number;
  linearDelayMs: number;
  userOnlineDetection: boolean;
  knowledgeBaseIds: string[];
}

interface ResolvedCredentials {
  llm: ResolvedCredential;
  llmProvider: "gemini";
  stt: ResolvedCredential;
  tts: ResolvedCredential;
}

async function resolveCredentialsForAgent(agent: AgentConfig): Promise<ResolvedCredentials> {
  // Gemini is the only supported LLM provider.
  const llmProvider = "gemini" as const;
  const [llm, stt, tts] = await Promise.all([
    resolveLlmCredential(agent.organizationId, llmProvider, agent.llmCredentialId),
    resolveSttCredential(agent.organizationId, agent.sttProvider, agent.sttCredentialId),
    resolveTtsCredential(agent.organizationId, agent.ttsProvider, agent.ttsCredentialId)
  ]);
  return { llm, llmProvider, stt, tts };
}

// Put audio into the in-memory welcome cache with LRU eviction. One shared
// helper so the prewarm, live-render, and Redis-restore paths behave the same.
function setWelcomeMemoryCache(cacheKey: string, audio: Buffer): void {
  if (welcomeAudioCache.size >= WELCOME_CACHE_MAX_ENTRIES) {
    const oldest = welcomeAudioCache.keys().next().value;
    if (oldest) welcomeAudioCache.delete(oldest);
  }
  welcomeAudioCache.set(cacheKey, audio);
}

// Warm the welcome audio for an agent so the media-WS open path is a cache hit
// (saves ~3-4s of Cartesia TLS+synthesis on pickup).
//
// Lookup order: memory → Redis (persisted from a previous render — FREE, no
// Cartesia) → Cartesia render (paid, happens ONCE per unique welcome; the
// result is persisted to Redis so later boots/machines load it for free).
//
// opts.renderIfMissing=false is the BOOT mode: load whatever Redis has, but
// never spend Cartesia credits at startup. An agent whose welcome was never
// rendered simply renders on its first real dial (this same function runs
// while the phone rings, with renderIfMissing=true).
export async function prewarmWelcomeAudio(
  agentId: string,
  opts?: { renderIfMissing?: boolean }
): Promise<void> {
  const renderIfMissing = opts?.renderIfMissing ?? true;
  const t0 = Date.now();
  try {
    const agentRow = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agentRow) return;
    const agent = agentRow as unknown as AgentConfig;

    const text = (agent.welcomeMessage ?? "").trim();
    if (!text) return;
    if (agent.ttsProvider !== "cartesia" && agent.ttsProvider !== "sarvam") return;
    // A welcome containing {variables} is per-candidate — it must NOT be prewarmed
    // into the shared per-agent cache (that would cache a literal "{name}").
    // Those are rendered per call by prewarmCallWelcome while the phone rings.
    if (hasTemplateVariables(text)) return;

    const creds = await resolveCredentialsForAgent(agent);
    const voiceId = agent.ttsVoiceId ?? creds.tts.defaultVoiceId ?? "";
    if (!voiceId || !creds.tts.apiKey) return;

    const cacheKey = welcomeCacheKey(
      text,
      agent.ttsProvider,
      agent.ttsModel,
      voiceId,
      agent.ttsSpeedRate ?? 1
    );
    if (welcomeAudioCache.has(cacheKey)) {
      console.log(`[prewarm] Welcome already cached for "${agent.name}" — skipping`);
      return;
    }

    // Persistent-cache hit: restored from Redis, zero Cartesia credits. This is
    // what makes deploys/restarts free — the render from a previous boot (or
    // the other machine) is reused instead of re-synthesized.
    const stored = await loadWelcomeFromStore(cacheKey);
    if (stored) {
      setWelcomeMemoryCache(cacheKey, stored);
      console.log(
        `[prewarm] Welcome restored from Redis (${stored.length}B) for "${agent.name}" in ${Date.now() - t0}ms — ` +
        `no Cartesia spend (${welcomeAudioCache.size}/${WELCOME_CACHE_MAX_ENTRIES} entries)`
      );
      return;
    }

    if (!renderIfMissing) {
      // Boot mode: never spend credits at startup. First real dial renders it.
      console.log(`[prewarm] "${agent.name}" welcome not in Redis — will render once on its first call`);
      return;
    }

    console.log(`[prewarm] Rendering welcome for "${agent.name}" while phone is ringing…`);
    const audio = await renderWelcomeAudio(agent, creds.tts.apiKey, voiceId, text);

    if (!audio || audio.length < 4_000) {
      console.warn(`[prewarm] Welcome render returned ${audio?.length ?? 0}B — not caching (likely error)`);
      return;
    }

    setWelcomeMemoryCache(cacheKey, audio);
    // Persist so this render is the LAST one this welcome ever needs — every
    // future boot (and the other machine) loads it from Redis for free.
    void saveWelcomeToStore(cacheKey, audio);
    console.log(
      `[prewarm] Welcome cached (${audio.length}B) for "${agent.name}" in ${Date.now() - t0}ms — ` +
      `next call will play instantly (${welcomeAudioCache.size}/${WELCOME_CACHE_MAX_ENTRIES} entries)`
    );
  } catch (err) {
    console.warn(`[prewarm] Welcome pre-render failed (will fall back to live stream): ${(err as Error).message}`);
  }
}

function sarvamLangCode(lang: string): string {
  switch ((lang ?? "").toLowerCase()) {
    case "hindi":    return "hi-IN";
    case "tamil":    return "ta-IN";
    case "telugu":   return "te-IN";
    case "kannada":  return "kn-IN";
    case "malayalam":return "ml-IN";
    case "marathi":  return "mr-IN";
    case "gujarati": return "gu-IN";
    case "bengali":  return "bn-IN";
    case "punjabi":  return "pa-IN";
    case "odia":     return "od-IN";
    default:         return "en-IN";
  }
}

// Render a whole welcome to Plivo-ready mu-law in one request. Used only OFF
// the live path (while the phone rings), where a one-shot render is fine.
async function renderWelcomeAudio(
  agent: AgentConfig,
  apiKey: string,
  voiceId: string,
  text: string
): Promise<Buffer | null> {
  if (agent.ttsProvider === "cartesia") {
    return cartesiaTtsService.synthesize(text, {
      apiKey,
      modelId: agent.ttsModel,
      voiceId,
      speedRate: agent.ttsSpeedRate ?? 1,
      language: cartesiaLanguageCode(agent.language)
    });
  }
  if (agent.ttsProvider === "sarvam") {
    return sarvamTtsService.synthesize(text, {
      apiKey,
      modelId: agent.ttsModel,
      voiceId: voiceId.toLowerCase(),
      speedRate: agent.ttsSpeedRate,
      sampleRate: agent.ttsSampleRate,
      language: sarvamLangCode(agent.language)
    });
  }
  return null;
}

// ─── Per-candidate welcome, rendered while the phone rings ──────────────────
// "Hi, am I speaking with {name}?" is unique to each candidate, so it never
// hit the shared welcome cache: every call resolved credentials, opened the
// TTS socket and synthesized the line AFTER the candidate had already picked
// up — about half a second of dead air on top of Plivo's own connect time.
// The phone rings for 5-20 seconds first. prewarmCallWelcome uses that time to
// render this candidate's exact welcome, so on pickup the session only has to
// send bytes it already holds.
//
// Keyed by the same welcomeCacheKey as the shared cache (it embeds the final,
// interpolated text and the voice), so the session finds it without knowing
// which machine dialed: memory on the dialing machine, Redis on the others.
const CALL_WELCOME_TTL_MS = 15 * 60_000;
const CALL_WELCOME_MAX_ENTRIES = 300;
const callWelcomeCache = new Map<string, { audio: Buffer; at: number }>();
const callWelcomePending = new Map<string, Promise<Buffer | null>>();

function perCallWelcomeEnabled(): boolean {
  return process.env.WELCOME_PRERENDER_PER_CALL !== "0";
}

function setCallWelcome(cacheKey: string, audio: Buffer): void {
  if (callWelcomeCache.size >= CALL_WELCOME_MAX_ENTRIES) {
    const oldest = callWelcomeCache.keys().next().value;
    if (oldest) callWelcomeCache.delete(oldest);
  }
  callWelcomeCache.set(cacheKey, { audio, at: Date.now() });
}

// One line for the call summary: how much audio the gate silenced, so a log
// shows at a glance whether it helped, did nothing, or cut too much.
function describeGate(gate: NearFieldGate | null): string {
  if (!gate) return "background-voice filter: off";
  const s = gate.getStats();
  if (!s.calibrated) return "background-voice filter: on, never engaged (candidate level not learned)";
  const seconds = (ms: number) => (ms / 1000).toFixed(1);
  return (
    `background-voice filter: on — silenced ${seconds(s.silencedMs)}s of ${seconds(s.totalMs)}s ` +
    `(${seconds(s.silencedSpeechMs)}s of it quieter voices), candidate level ${s.candidateLevelDb}dB, ` +
    `(loudest ${s.peakCandidateLevelDb}dB), noise floor ${s.noiseFloorDb}dB, recoveries=${s.rescues}
` +
    ` line loudness: ${describeLoudness(s.levelHistogram)}`
  );
}

// "-48…-42dB 12.3s, -30…-24dB 2.1s" — where the call's audio sat, so a log
// shows how far apart the candidate and the background really were.
function describeLoudness(histogram: Array<{ fromDb: number; ms: number }>): string {
  const parts: string[] = [];
  for (let i = 0; i < histogram.length; i++) {
    const { fromDb, ms } = histogram[i];
    if (ms < 100) continue;
    const range = i === histogram.length - 1 ? `above ${fromDb}dB` : `${fromDb}…${histogram[i + 1].fromDb}dB`;
    parts.push(`${range} ${(ms / 1000).toFixed(1)}s`);
  }
  return parts.length > 0 ? parts.join(", ") : "nothing above -60dB";
}

function capped<T>(promise: Promise<T | null>, ms: number): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise.then(
      (value) => { clearTimeout(timer); resolve(value); },
      () => { clearTimeout(timer); resolve(null); }
    );
  });
}

/**
 * Render this candidate's personalised welcome while their phone rings.
 * Fire-and-forget from the dial path: never throws, never delays the dial. A
 * miss of any kind simply leaves the session on its existing live-render path.
 */
export async function prewarmCallWelcome(
  callId: string,
  rawAgent: unknown,
  callFields: CallFields
): Promise<void> {
  if (!perCallWelcomeEnabled()) return;
  const t0 = Date.now();
  try {
    const agent = rawAgent as AgentConfig;
    if (!agent || !hasTemplateVariables(agent.welcomeMessage)) return;
    if (agent.ttsProvider !== "cartesia" && agent.ttsProvider !== "sarvam") return;

    // Must produce the exact string the session will speak (see the
    // personalised-call block in handleCallSession) or the keys won't match.
    const text = interpolateVariables(
      agent.welcomeMessage ?? "",
      buildCallVariables(callFields)
    ).text.trim();
    if (!text) return;

    const creds = await resolveCredentialsForAgent(agent);
    const voiceId = agent.ttsVoiceId || creds.tts.defaultVoiceId || "";
    if (!voiceId || !creds.tts.apiKey) return;

    const cacheKey = welcomeCacheKey(
      text,
      agent.ttsProvider,
      agent.ttsModel,
      voiceId,
      agent.ttsSpeedRate ?? 1
    );
    const existing = callWelcomeCache.get(cacheKey);
    if (existing && Date.now() - existing.at < CALL_WELCOME_TTL_MS) {
      // Already rendered for an earlier dial of this candidate — still publish
      // it under THIS call id for whichever machine takes the pickup.
      void saveCallWelcomeForCall(callId, cacheKey, existing.audio);
      console.log(`[prewarm] Personalised welcome reused (${existing.audio.length}B) for call ${callId} — plays instantly on pickup`);
      return;
    }
    // Same welcome already being rendered for another dial: share that render.
    const inFlight = callWelcomePending.get(cacheKey);
    if (inFlight) {
      const shared = await inFlight;
      if (shared) void saveCallWelcomeForCall(callId, cacheKey, shared);
      return;
    }

    const render = (async (): Promise<Buffer | null> => {
      // A redial of the same candidate inside the TTL reuses the earlier render.
      const stored = await loadCallWelcomeFromStore(cacheKey);
      if (stored) return stored;
      const audio = await renderWelcomeAudio(agent, creds.tts.apiKey as string, voiceId, text);
      if (!audio || audio.length < 4_000) return null;
      void saveCallWelcomeToStore(cacheKey, audio);
      return audio;
    })().catch((err) => {
      console.warn(`[prewarm] Personalised welcome render failed for call ${callId}: ${(err as Error).message}`);
      return null;
    });

    callWelcomePending.set(cacheKey, render);
    const audio = await render;
    callWelcomePending.delete(cacheKey);
    if (!audio) return;

    setCallWelcome(cacheKey, audio);
    // Publish under the call id so a different machine can fetch it the
    // moment the media socket opens (see loadCallWelcomeForCall).
    void saveCallWelcomeForCall(callId, cacheKey, audio);
    console.log(
      `[prewarm] Personalised welcome ready (${audio.length}B) for call ${callId} in ${Date.now() - t0}ms — ` +
      `plays instantly on pickup`
    );
  } catch (err) {
    console.warn(`[prewarm] Personalised welcome skipped for call ${callId}: ${(err as Error).message}`);
  }
}

/**
 * Find a personalised welcome rendered at dial time. Never waits long: the
 * live render it would otherwise fall back to needs ~500ms of its own
 * (credentials + TTS socket), and that setup already runs in parallel.
 */
async function lookupCallWelcome(
  cacheKey: string,
  fromOtherMachine: Promise<CallWelcomeForCall | null>
): Promise<Buffer | null> {
  if (!perCallWelcomeEnabled()) return null;
  const hit = callWelcomeCache.get(cacheKey);
  if (hit && Date.now() - hit.at < CALL_WELCOME_TTL_MS) return hit.audio;
  // Same machine, render still in flight (candidate picked up very fast).
  const pending = callWelcomePending.get(cacheKey);
  if (pending) return capped(pending, 600);
  // Another machine dialed. The fetch by call id started when the socket
  // opened, so it has normally finished by now; allow it a little longer.
  const stored = await capped(fromOtherMachine, 400);
  if (!stored) return null;
  // Only use it if it was rendered for exactly this text and voice.
  if (!stored.keyHash.equals(welcomeKeyHash(cacheKey))) return null;
  return stored.audio;
}

// μ-law → 16-bit PCM lookup table (ITU-T G.711, RFC 1890). Built once at
// module load — only 512 bytes, hit millions of times for cached audio.
// Plivo's `<Play>` rejects G.711 μ-law WAV (format code 7), so we decode
// to standard PCM 16-bit before wrapping.
const MULAW_DECODE_TABLE: Int16Array = (() => {
  const expLut = [0, 132, 396, 924, 1980, 4092, 8316, 16764];
  const table = new Int16Array(256);
  for (let i = 0; i < 256; i++) {
    const u = ~i & 0xff;
    const sign = u & 0x80;
    const exponent = (u >> 4) & 0x07;
    const mantissa = u & 0x0f;
    let sample = expLut[exponent] + (mantissa << (exponent + 3));
    if (sign !== 0) sample = -sample;
    table[i] = sample;
  }
  return table;
})();

function mulawToPcm16(mulaw: Buffer): Buffer {
  const out = Buffer.alloc(mulaw.length * 2);
  for (let i = 0; i < mulaw.length; i++) {
    out.writeInt16LE(MULAW_DECODE_TABLE[mulaw[i]], i * 2);
  }
  return out;
}

// Wrap a raw 16-bit PCM mono buffer in a standard WAV (RIFF) container.
// Standard PCM (format code 1) — universally decodable by Plivo's `<Play>`.
function wrapPcm16AsWav(pcm: Buffer): Buffer {
  const sampleRate = 8000;
  const channels = 1;
  const bitsPerSample = 16;
  const formatCode = 1; // WAVE_FORMAT_PCM
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);
  const dataSize = pcm.length;

  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);          // fmt chunk size for PCM = 16
  header.writeUInt16LE(formatCode, 20);  // audio format = 1 (PCM)
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcm]);
}

// Resolve the cached welcome audio for an agent and return it as a Plivo-
// playable WAV. Returns null if the cache doesn't have it (e.g. prewarm
// hasn't completed yet or TTS provider isn't cartesia). The answer-webhook
// path checks this and falls back to <Stream> if null.
export async function getWelcomeWavForAgent(agentId: string): Promise<Buffer | null> {
  try {
    const agentRow = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agentRow) return null;
    const agent = agentRow as unknown as AgentConfig;

    const text = (agent.welcomeMessage ?? "").trim();
    if (!text || agent.ttsProvider !== "cartesia") return null;
    // Personalized welcomes ({name}, …) can't use the shared per-agent cache —
    // return null so the answer webhook falls back to <Stream>, where the live
    // session interpolates and synthesizes the per-candidate welcome.
    if (hasTemplateVariables(text)) return null;

    // Voice ID is normally resolved from the org's TTS credential. We do that
    // lookup lazily and ONLY if the cache lookup needs it — we try the most
    // likely keys first to keep this off the critical path.
    let voiceId = agent.ttsVoiceId ?? "";
    if (!voiceId) {
      const creds = await resolveCredentialsForAgent(agent);
      voiceId = creds.tts.defaultVoiceId ?? "";
    }
    if (!voiceId) return null;

    const cacheKey = welcomeCacheKey(
      text,
      agent.ttsProvider,
      agent.ttsModel,
      voiceId,
      agent.ttsSpeedRate ?? 1
    );
    const mulaw = welcomeAudioCache.get(cacheKey);
    if (!mulaw) return null;
    const pcm = mulawToPcm16(mulaw);
    return wrapPcm16AsWav(pcm);
  } catch (err) {
    console.warn(`[getWelcomeWavForAgent] Lookup failed: ${(err as Error).message}`);
    return null;
  }
}

export function createMediaBridgeServer(server: Server) {
  const wss = new WebSocketServer({ noServer: true });

  // Open the welcome store's Redis connection at boot, not on the first call.
  connectWelcomeStore();

  server.on("upgrade", (request, socket, head) => {
    if (!request.url?.startsWith("/ws/media/")) {
      // Not ours — return WITHOUT destroying. Other upgrade handlers
      // (e.g. NotificationHub at /ws/notifications) need a chance to claim
      // the socket. Destroying it here would kill every non-media WS.
      return;
    }

    // Parse callId + token from the URL. Plivo connects with
    //   /ws/media/<callId>?t=<jwt>
    // where the token was issued by the /answer endpoint and is bound to
    // this specific callId. Without this gate, anyone who guesses a
    // callId could open a WebSocket and stream audio into the bridge as
    // if they were Plivo.
    const url = request.url!;
    const pathPart = url.split("/ws/media/")[1] ?? "";
    const [callIdRaw, queryString] = pathPart.split("?");
    const callId = callIdRaw || "unknown";
    const queryParams = new URLSearchParams(queryString ?? "");
    const token = queryParams.get("t");

    const verification = verifyMediaToken(token, callId);
    if (!verification.ok) {
      console.warn(
        `[MediaBridge] Rejecting WS upgrade for call ${callId} — ${verification.reason}`
      );
      // Polite HTTP 401 before closing the socket so dev tooling sees a
      // useful response code.
      socket.write(
        "HTTP/1.1 401 Unauthorized\r\n" +
          "Content-Length: 0\r\n" +
          "Connection: close\r\n\r\n"
      );
      socket.destroy();
      return;
    }

    // wp=1 — the welcome was already played by Plivo's <Play> element straight
    // from the answer XML (fast-path); the session must do welcome bookkeeping
    // only and never re-send the audio.
    const welcomePlayedExternally = queryParams.get("wp") === "1";

    // a=<epoch ms> — when the answer webhook replied, i.e. the moment of
    // pickup as our servers saw it. Only used to log how long each step of
    // pickup → first word took; absent on inbound calls and older URLs.
    const answeredAtMs = Number(queryParams.get("a")) || 0;
    const upgradeAtMs = Date.now();

    wss.handleUpgrade(request, socket, head, (ws) => {
      void handleCallSession(ws, callId, welcomePlayedExternally, { answeredAtMs, upgradeAtMs });
    });
  });

  return wss;
}

// ============================================================================
// Pipeline call session
// ============================================================================
async function handleCallSession(
  ws: WebSocket,
  callId: string,
  welcomePlayedExternally = false,
  pickup: { answeredAtMs: number; upgradeAtMs: number } = { answeredAtMs: 0, upgradeAtMs: Date.now() }
): Promise<void> {
  // Plivo starts sending frames the instant the socket opens, but the real
  // handlers are attached at the bottom of this function — after the dial
  // context has been loaded, which on a cross-machine call awaits Redis or
  // Mongo. `ws` drops any event that has no listener, so a "start" frame or a
  // close arriving during that wait was simply lost: the welcome then waited
  // for the next media frame, and an early hang-up left the session's sockets
  // and timers running until the call timeout. Hold those events here and
  // replay them once the real handlers exist.
  const early: {
    frames: Array<{ raw: unknown; isBinary: boolean }>;
    close: { code: number; reason: Buffer } | null;
  } = { frames: [], close: null };
  const onEarlyMessage = (raw: unknown, isBinary: boolean): void => {
    if (early.frames.length < 500) early.frames.push({ raw, isBinary });
  };
  const onEarlyClose = (code: number, reason: Buffer): void => {
    early.close = { code, reason };
  };
  ws.on("message", onEarlyMessage);
  ws.on("close", onEarlyClose);

  // Start fetching this call's pre-rendered welcome right away, in parallel
  // with loading the call's context below. Only the call id is needed, and
  // that came with the socket. On the machine that dialed this is redundant
  // (the audio is in memory); on any other machine it is what makes the
  // welcome ready by the time the session is.
  const welcomeFromOtherMachine: Promise<CallWelcomeForCall | null> = perCallWelcomeEnabled()
    ? loadCallWelcomeForCall(callId).catch(() => null)
    : Promise.resolve(null);

  // Dial-time context, three tiers: this machine's memory (free) → Redis
  // (~1ms — covers the cross-machine WS where the OTHER machine dialed) → DB
  // (as slow as before; only on a genuine double miss e.g. Redis down after a
  // restart). On a full memory+Redis hit the welcome dispatches with ZERO
  // database round trips.
  let rawAgent: unknown | null = getAgentConfigCache(callId);
  let callFields = getCallFieldsCache(callId);
  let dialCtx = getCallContext(callId);

  if (!rawAgent || !callFields || !dialCtx) {
    const stored = await loadDialContext(callId);
    if (stored) {
      rawAgent = rawAgent ?? stored.agent;
      callFields = callFields ?? stored.callFields;
      if (!dialCtx && stored.ctx) dialCtx = { ...stored.ctx, storedAt: Date.now() };
      log(`[MediaBridge] Dial context restored from Redis for call ${callId} (cross-machine WS)`);
    }
  }

  if (!rawAgent || !callFields) {
    const call = rawAgent
      ? await prisma.call.findUnique({ where: { id: callId } })
      : await prisma.call.findUnique({ where: { id: callId }, include: { agent: true } });
    if (call) {
      rawAgent = rawAgent ?? (call as unknown as { agent?: unknown }).agent ?? null;
      callFields = callFields ?? {
        targetName: call.targetName,
        targetPhone: call.targetPhone,
        targetEmail: call.targetEmail,
        metadataJson: call.metadataJson
      };
    }
  }

  if (!rawAgent || !callFields) {
    console.error(`[MediaBridge] Call ${callId} not found or has no agent. Closing.`);
    ws.close(1008, "Call not found");
    return;
  }

  // Clone so the in-place welcome/prompt interpolation below never mutates the
  // shared cached agent object (which a retry/fallback could reuse).
  const agent: AgentConfig = { ...(rawAgent as AgentConfig) };
  sessionStore.create(callId, agent.id);

  // Silences voices quieter than the candidate's own (people talking behind
  // them, the agent's echo) before the audio reaches speech-to-text, so they
  // can neither hold a finished turn open nor cut the agent off. Passes
  // everything until it has learned the candidate's level. NEARFIELD_GATE=0
  // switches it off; announcement agents never listen, so they skip it.
  const nearFieldGate: NearFieldGate | null =
    process.env.NEARFIELD_GATE === "0" || agent.conversationEngine === "announcement"
      ? null
      : new NearFieldGate({ marginDb: env.NEARFIELD_MARGIN_DB });

  let gateCalibrationLogged = false;
  let gateRescuesLogged = 0;

  // Pickup → first word, broken into its steps, logged once per call.
  let plivoStartAtMs = 0;
  let pickupTimingLogged = false;
  function logPickupTiming(source: "ready" | "live"): void {
    if (pickupTimingLogged) return;
    pickupTimingLogged = true;
    const now = Date.now();
    const startAt = plivoStartAtMs || now;
    const parts: string[] = [];
    if (pickup.answeredAtMs > 0) {
      parts.push(`total=${now - pickup.answeredAtMs}ms`);
      parts.push(`plivo-connect=${pickup.upgradeAtMs - pickup.answeredAtMs}ms`);
    }
    parts.push(`session-ready=${startAt - pickup.upgradeAtMs}ms`);
    parts.push(`welcome-audio=${now - startAt}ms (${source === "ready" ? "pre-rendered" : "rendered live"})`);
    convo(`[TIMING] pickup → first word: ${parts.join(" | ")}`);
  }

  // ─── Personalized-call variables ─────────────────────────────────────────
  // Substitute {name}, {role}, {date}… in the welcome + system prompt from this
  // call's CSV-derived values (Call.metadataJson) plus name/phone/email. This is
  // a strict NO-OP when the text has no {placeholders}, so agents without
  // variables behave byte-for-byte exactly as before. `welcomeWasTemplated` is
  // captured from the RAW welcome (before interpolation) so the per-call welcome
  // can skip the shared per-agent audio cache (a personalized welcome is unique).
  const callVariables = buildCallVariables(callFields);
  const welcomeWasTemplated = hasTemplateVariables(agent.welcomeMessage);
  if (welcomeWasTemplated || hasTemplateVariables(agent.systemPrompt)) {
    const w = interpolateVariables(agent.welcomeMessage ?? "", callVariables);
    const p = interpolateVariables(agent.systemPrompt ?? "", callVariables);
    agent.welcomeMessage = w.text;
    agent.systemPrompt = p.text;
    const unresolved = Array.from(new Set([...w.missing, ...p.missing]));
    log(
      `[MediaBridge] Personalized call ${callId}: vars=[${Object.keys(callVariables).join(", ") || "none"}]` +
        (unresolved.length ? ` — unresolved placeholders left literal: {${unresolved.join("}, {")}}` : "")
    );
  }

  // ─── Google Calendar tool: scheduling guidance ───────────────────────────
  // When the agent has the calendar tool enabled, ensure it captures an
  // unambiguous date + time during the call so the post-rating job can create
  // the event. Appended to the system prompt HERE — before the Gemini warm-up
  // captures the prefix (below) and before the KB fold-in — so the cached prompt
  // stays byte-for-byte identical to what each real turn sends.
  if ((agent as unknown as { calendarEnabled?: boolean }).calendarEnabled) {
    agent.systemPrompt =
      agent.systemPrompt +
      "\n\n--- Scheduling ---\n" +
      "Before ending the call, confirm a specific meeting date AND time with the candidate. " +
      "Read it back explicitly as a concrete weekday + date and a clock time " +
      '(for example, "so that\'s Tuesday the 24th at 4 PM, correct?") and get a clear yes. ' +
      'Do not accept vague answers like "sometime next week" — ask for the exact day and time. ' +
      "All dates and times are in India Standard Time (IST).";
  }

  // Load the agent's linked knowledge base OFF the critical path. The welcome
  // does not need it, and the first LLM turn is many seconds away (welcome
  // playback + caller speaking + end-of-turn silence). The first turn awaits
  // this promise once and folds the result into agent.systemPrompt.
  const knowledgeReady: Promise<string> = buildKnowledgeBaseBlock(
    agent.organizationId,
    agent.knowledgeBaseIds
  ).catch((err) => {
    console.error(`[MediaBridge] Knowledge base load failed: ${(err as Error).message}`);
    return "";
  });
  // Folds the knowledge base into agent.systemPrompt EXACTLY once, and lets
  // every caller await the same completion.
  //
  // Was a bare `if (!knowledgeApplied) { knowledgeApplied = true; await … }` in
  // two places (the live turn and the eager speculation). Because the flag was
  // set BEFORE the await, whichever ran second saw `true` and skipped — while
  // the first had not finished appending yet. On a slow knowledge-base read the
  // turn's LLM call therefore went out with no knowledge base at all. A shared
  // promise makes "applied" mean "finished", not "started".
  let knowledgeFold: Promise<void> | null = null;
  function applyKnowledgeOnce(): Promise<void> {
    if (!knowledgeFold) {
      knowledgeFold = knowledgeReady
        .then((kbBlock) => {
          if (kbBlock) {
            agent.systemPrompt = agent.systemPrompt + kbBlock;
            log(`[MediaBridge] Knowledge base applied (+${kbBlock.length} chars to prompt)`);
          }
        })
        .catch((err) => {
          console.error(`[MediaBridge] Knowledge base fold failed: ${(err as Error).message}`);
        });
    }
    return knowledgeFold;
  }

  // Mark the call in-progress WITHOUT blocking. The candidate is waiting to
  // hear the welcome; this DB write is not on that path, so fire-and-forget.
  prisma.call
    .update({ where: { id: callId }, data: { status: "in-progress", answeredAt: new Date() } })
    .catch((err) => console.error("[MediaBridge] call status update failed:", (err as Error).message));

  // Resolve credentials in the BACKGROUND. The cached welcome audio needs only
  // the agent record — not credentials — so we do NOT await here. That lets the
  // welcome dispatch the instant Plivo's first media arrives, instead of after
  // a second DB round trip. STT, the LLM and live TTS each await credsReady
  // before they run; by then (the welcome plays for several seconds) credential
  // resolution has long since finished.
  let creds!: ResolvedCredentials;
  let credsResolved = false;
  const credsReady: Promise<void> = resolveCredentialsForAgent(agent)
    .then((c) => {
      creds = c;
      credsResolved = true;
      log(
        `[MediaBridge] Credentials resolved call=${callId} agent="${agent.name}" ` +
        `llm=${c.llmProvider}/${agent.llmModel} stt=${agent.sttProvider}/${agent.sttModel} ` +
        `tts=${agent.ttsProvider}/${agent.ttsModel} ` +
        `creds: llm=${c.llm.source} stt=${c.stt.source} tts=${c.tts.source}`
      );
    })
    .catch((err) => {
      console.error("[MediaBridge] Credential resolution failed:", (err as Error).message);
    });

  log(`[MediaBridge] Session started call=${callId} agent="${agent.name}" engine=${agent.conversationEngine}`);

  if (agent.ttsSpeedRate < 0.6 || agent.ttsSpeedRate > 1.4) {
    console.warn(
      `[MediaBridge] CONFIG NOTE: ttsSpeedRate=${agent.ttsSpeedRate}. ` +
      `(1.0=normal, 0.7=medium-slow, 0.5=very slow, 1.3=fast). ` +
      `Cartesia internally clamps the equivalent slider to [-1, +1].`
    );
  }

  // Announcement agents play the welcome message once and then the call ends —
  // no STT, no LLM, no conversation loop. Conversation agents are unaffected.
  const isAnnouncement = agent.conversationEngine === "announcement";

  type Phase = "connecting" | "speaking" | "listening" | "thinking" | "interrupted" | "ending";

  type ActiveResponse = {
    aborted: boolean;
    llmAbort: AbortController;
    ttsAbort: AbortController;
    // 0 = candidate has heard zero bytes of agent audio yet. Any "barge-in"
    // detected before this is non-zero is phantom (VAD jitter / handsfree echo)
    // and must not abort the in-flight TTS.
    firstAudioSentAt: number;
    endAfterReply: boolean;
    // The sentence playing right now (null between sentences).
    speakingSentence?: string | null;
    // Where the candidate cut in: the sentence that was playing and how long
    // it had been playing. Lets the AI continue from there, not start over.
    cut?: { sentence: string; heardMs: number } | null;
  };

  const conversationHistory: ConversationMessage[] = [];
  let sequenceNumber = 0;
  let phase: Phase = "connecting";
  let pendingUtterance = "";

  // ─── Eager-LLM speculation state ──────────────────────────────────────────
  // Holds the one in-flight background LLM call started while the end-of-turn
  // silence window is still counting. Sentences are buffered here and only
  // released once the turn actually fires AND the fired utterance matches
  // what the speculation answered — a reply to a half-sentence can never
  // reach the candidate. See startSpeculation().
  type EagerSpeculation = {
    utterance: string;
    historyLen: number;
    abort: AbortController;
    sentences: string[];
    consumer: ((sentence: string) => void) | null;
    settled: Promise<string>;
    failed: boolean;
    startedAt: number;
  };
  let speculation: EagerSpeculation | null = null;
  // How many speculations the CURRENT turn has already started. Reset whenever a
  // turn fires (see fireTurnIfReady) so every turn gets its own budget.
  let speculationsThisTurn = 0;
  const eagerLlmEnabled = (() => {
    const ids = env.EAGER_LLM_AGENT_IDS.split(",").map((s) => s.trim()).filter(Boolean);
    return ids.includes("*") || ids.includes(agent.id);
  })();
  let utteranceTimer: ReturnType<typeof setTimeout> | null = null;
  let silenceTimer: ReturnType<typeof setTimeout> | null = null;
  let callTimeoutTimer: ReturnType<typeof setTimeout> | null = null;
  let checkInTimer: ReturnType<typeof setTimeout> | null = null;
  // Re-check timer for a Sarvam VAD speech-start that landed inside the echo
  // window: if the candidate is still speaking once the window closes, it was a
  // real interruption — barge in then instead of waiting for the full transcript.
  let echoRecheckTimer: ReturnType<typeof setTimeout> | null = null;
  // Clears a candidateSpeaking flag left latched by a speech-start that never
  // produced a transcript (see armSpeakingWatchdog).
  let speakingWatchdogTimer: ReturnType<typeof setTimeout> | null = null;
  // Safety net for a barge-in that yields no candidate words at all — see
  // armBargeRecovery.
  let bargeRecoveryTimer: ReturnType<typeof setTimeout> | null = null;
  // Re-answers the candidate's turn when a speech-start threw the reply away
  // while it was being prepared and no words followed. See armSilentAbortReplay.
  let silentAbortReplayTimer: ReturnType<typeof setTimeout> | null = null;
  // Holds a Sarvam barge-in while we find out whether the candidate is only
  // saying "okay"/"hmm" (agent keeps talking) or really interrupting (agent
  // stops). See beginBargeConfirm.
  let bargeConfirmTimer: ReturnType<typeof setInterval> | null = null;
  // An acknowledgement heard over the agent's reply. If it landed on the
  // reply's closing question, it is that question's answer.
  let ackDuringReply: { text: string; at: number } | null = null;
  // The text of the turn the AI is currently answering, and whether a
  // speech-start during "thinking" was held back because that turn was only a
  // "yes"/"okay": the next words decide whether to keep or redo the reply.
  let inflightTurnText = "";
  let ackHoldActive = false;
  // This call's measured speaking speed (audio ms per character), learned
  // from sentences that played to the end. Used to estimate how much of a
  // cut-off sentence the candidate heard.
  let spokenChars = 0;
  let spokenMs = 0;
  let sttWs: WebSocket | null = null;
  let isClosed = false;
  let isTerminating = false;
  // Set once the agent itself has decided to end the call (goodbye after
  // <<END_CALL>>, announcement delivered, time-limit goodbye). If the line
  // drops after that, the call still ended the way the agent meant it to;
  // without it, the candidate hung up partway through.
  let agentEndReason: "completed" | "timeout" | null = null;
  let streamSid = "";
  let welcomeSent = false;
  let welcomeStreaming = false;
  let welcomeFinishedAt = 0;
  let checkInFired = false;
  let activeResponse: ActiveResponse | null = null;
  let speechStartedAt = 0;
  let lastSpeechEndedAt = 0;
  // Session-level clock for "when did agent audio last leave for Plivo".
  //
  // ActiveResponse.firstAudioSentAt is reset to 0 at the START of every sentence
  // (speakSentenceLive), so between sentences it reads 0 — and the echo-window
  // check then computed elapsed=0 and treated a late echo from the PREVIOUS
  // sentence as if the current one had only just begun. That is what produced
  // "within 900ms echo-protection window (elapsed=0ms)" followed immediately by
  // a barge-in on the agent's own voice. This clock never resets mid-turn, so it
  // is a correct fallback anchor. It does NOT change SARVAM_BARGE_PROTECT_MS or
  // any barge-in timing — it only makes the existing window measure from the
  // right instant.
  let lastAgentAudioAt = 0;
  // Timestamp of the most recent STT speech-start. Used to tell "the candidate
  // is STILL talking" (a new speech-start arrived after we scheduled the
  // re-check) apart from "candidateSpeaking is merely still latched from the
  // echo that scheduled it".
  let lastSpeechStartAt = 0;
  let lastTranscriptNormalized = "";
  let lastTranscriptAt = 0;
  // Timestamp of the most recent transcript word (interim OR final) confirmed
  // to be the candidate, not agent echo. This is the silence-window anchor:
  // end-of-turn = END_OF_TURN_SILENCE_MS elapsed since this moment.
  let lastVoiceAt = 0;
  let interruptionCount = 0;
  let plivoMediaEventsReceived = 0;
  let sttBytesForwarded = 0;
  let firstMediaAt = 0;
  let lastMediaAt = 0;
  const POST_WELCOME_CHECKIN_MS = 6000;

  // ─── Gemini implicit-cache warm-up (pipeline + Gemini only) ──────────────
  // While the welcome plays (the candidate hasn't spoken yet), prime Gemini's
  // implicit cache with the STATIC prefix (system prompt + knowledge base) so
  // the FIRST real turn already hits a warm cache instead of paying a cold
  // full-prefill. The prefix sent here is byte-for-byte identical to what every
  // turn sends (base prompt + KB) — that match is what lets the cache hit.
  //
  // Strictly best-effort: fire-and-forget, output discarded (max_tokens=1), all
  // errors swallowed. It never blocks the welcome or a turn and cannot affect
  // the call. Skipped for announcement agents (no LLM) and non-Gemini providers.
  const warmupBaseSystemPrompt = agent.systemPrompt;
  if (!isAnnouncement) {
    void Promise.all([credsReady, knowledgeReady])
      .then(([, kbBlock]) => {
        if (isClosed || !credsResolved || creds.llmProvider !== "gemini") return;
        const warmPrompt = warmupBaseSystemPrompt + (kbBlock || "");
        // Prime the Gemini context cache (or, when explicit caching is off, warm
        // the HTTP connection) while the welcome plays, so the first real turn is
        // already warm. Best-effort: never blocks or affects the call.
        return geminiLlmService.primeCache(warmPrompt, agent.llmModel, creds.llm.apiKey, agent.language);
      })
      .catch(() => {
        /* warm-up is best-effort; a failure must never affect the call */
      });
  }

  // Adaptive turn-taking state.
  let candidateAnsweringQuestion = false;   // agent's last turn ended with "?"
  let lastCandidateTurnComplete = true;     // did the candidate's last answer look finished
  let endCallDeferredOnce = false;          // <<END_CALL>> already suppressed once
  let pendingFromContinuationBargeIn = false;
  // Deepgram VAD says the candidate is mid-utterance RIGHT NOW. Tracked from
  // SpeechStarted / UtteranceEnd / speech_final so the turn never ends while
  // the candidate is still talking — even when Deepgram's transcript delivery
  // lags several seconds behind the actual speech.
  let candidateSpeaking = false;
  // A "barge-in" sooner than this after the agent's first audio means the agent
  // cut in on a candidate who was still answering — treat it as a continuation.
  const CONTINUATION_BARGE_MS = 1500;
  // ── Completeness-based turn-taking ───────────────────────────────────────
  // The candidate's turn ends after a window of CONTINUOUS silence (no
  // transcript words, interim OR final). The window length depends ONLY on
  // whether the sentence sounds grammatically FINISHED — NOT on answer length:
  //   - finished (ends "." / "?" on a real word)        → 1.5s  (fast reply)
  //   - clearly mid-thought ("...and", "...to", no stop) → 3.0s  (still pausing)
  // This stops slow / ESL candidates being chopped into fragments mid-answer,
  // while a candidate who has clearly finished still gets a fast reply.
  // A pause shorter than the window is NOT end-of-turn — every new word
  // refreshes it, so the agent simply keeps listening.
  // Trimmed from 1500/3000ms to cut the perceived reply delay (~0.5–1s faster
  // per turn). Going lower risks chopping slow speakers mid-answer.
  // End-of-turn silence windows, now env-tunable (TURN_SILENCE_*_MS) so the
  // latency/cut-off trade-off can be dialed per-deploy without a code change.
  // A finished-sounding sentence ends the turn after the (short) COMPLETE
  // window; a phrase that trails off mid-thought gets the longer INCOMPLETE
  // window so a pausing candidate isn't chopped. Sarvam's speech-start VAD
  // hold (below) still catches a candidate who resumes after either window.
  const END_OF_TURN_SILENCE_MS = env.TURN_SILENCE_COMPLETE_MS;
  const END_OF_TURN_SILENCE_INCOMPLETE_MS = env.TURN_SILENCE_INCOMPLETE_MS;
  // Sarvam STT sends no mid-speech transcript, so its barge-in must fire on the
  // VAD speech-start event. Ignore speech-start within this window after the
  // agent's audio starts — that is when Sarvam's echo-phantom START_SPEECH
  // fires. A real interruption after the window aborts the agent. Env-tunable
  // (SARVAM_BARGE_PROTECT_MS) so the barge-in strictness can be dialed per
  // deploy without a code change — lower for stricter/faster barge-in.
  const SARVAM_BARGE_PROTECT_MS = env.SARVAM_BARGE_PROTECT_MS;
  // Sarvam sends no interim words, so a candidate who pauses then RESUMES
  // mid-answer is invisible to the silence timer. While Sarvam's VAD reports
  // they are speaking again, hold the turn — capped so a stuck speech-start
  // (noise with no following transcript) cannot freeze the turn forever.
  const SARVAM_SPEAKING_HOLD_CAP_MS = 12000;
  // How long after the candidate's own voice was last heard (by the near-field
  // gate) a remote speech-start is still believed to be them. Longer than the
  // gate's hangover plus a breath, shorter than any real mid-answer resume.
  const CANDIDATE_VOICE_STALE_MS = 900;

  const recentAgentSpeech: Array<{ normalized: string; at: number }> = [];

  const PLAYBACK_TAIL_MS = 120;
  // Welcome on speakerphone can echo back through the candidate's mic for over
  // a second; shorter guards let phantom transcripts through.
  const POST_SPEECH_ECHO_GUARD_MS = 1500;
  const DUPLICATE_STT_WINDOW_MS = 800;
  const ECHO_GUARD_WINDOW_MS = 1500;
  const INTERRUPT_LOCKOUT_MS = 180;
  const FAST_RESPONSE_TARGET_MS = 1800;
  const END_CALL_SENTINEL = "<<END_CALL>>";

  function normalize(text: string): string {
    return text
      .trim()
      .toLowerCase()
      .replace(/[.,!?"'`()\[\]{}:;-]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function countWords(text: string): number {
    const n = normalize(text);
    return n ? n.split(/\s+/).filter(Boolean).length : 0;
  }

  function rememberAgentSpeech(text: string): void {
    const n = normalize(text);
    if (!n) return;
    recentAgentSpeech.push({ normalized: n, at: Date.now() });
    while (recentAgentSpeech.length > 0 && Date.now() - recentAgentSpeech[0]!.at > 10_000) {
      recentAgentSpeech.shift();
    }
  }

  function isLikelyAgentEcho(text: string): boolean {
    const n = normalize(text);
    if (!n) return false;
    const words = [...new Set(n.split(/\s+/).filter(Boolean))];
    if (words.length === 0) return false;
    const now = Date.now();
    return recentAgentSpeech.some((seg) => {
      if (now - seg.at > ECHO_GUARD_WINDOW_MS) return false;
      const segWords = new Set(seg.normalized.split(/\s+/).filter(Boolean));
      let common = 0;
      for (const w of words) if (segWords.has(w)) common++;
      if (words.length <= 2) return common === words.length;
      return common >= 2 && common / words.length >= 0.75;
    });
  }

  function sanitize(text: string): string {
    return text.replace(/\s+/g, " ").trim();
  }

  // Mechanical STT noise: a single word repeated >=5x consecutively is a known
  // STT decoder loop (Sarvam saaras has been observed emitting "amount amount
  // amount…" 100+ times on background noise). Pure noise filter, not content.
  function isStuckRepetitionLoop(text: string): boolean {
    const words = text.toLowerCase().trim().split(/\s+/).filter(Boolean);
    if (words.length < 6) return false;
    let runWord = "";
    let runLen = 0;
    let maxRun = 0;
    for (const w of words) {
      if (w === runWord) { runLen++; } else { runWord = w; runLen = 1; }
      if (runLen > maxRun) maxRun = runLen;
    }
    return maxRun >= 5;
  }

  // Mechanical: a single STT fragment longer than this is overwhelmingly a
  // hallucination (real candidate utterances arrive as sub-30-word chunks).
  const RAW_TRANSCRIPT_MAX_WORDS = 60;

  function stripEndCallSentinel(text: string): { spoken: string; endRequested: boolean } {
    if (!text.includes(END_CALL_SENTINEL)) {
      return { spoken: text, endRequested: false };
    }
    const cleaned = text.split(END_CALL_SENTINEL).join(" ").replace(/\s+/g, " ").trim();
    return { spoken: cleaned, endRequested: true };
  }

  // Re-checks every 1s whether the candidate has actually been silent for
  // `hangupOnSilenceSeconds`. Cannot use a flat setTimeout because Sarvam STT
  // emits NO interim transcripts — a candidate can speak continuously for 30s
  // and the bridge would see zero `noteVoiceActivity` calls in that window,
  // even though the candidate is actively talking. The poll consults
  // candidateSpeaking (Sarvam/Deepgram VAD's real-time flag) so the timer is
  // suppressed while the candidate is mid-utterance.
  //
  // Per-turn semantics (not cumulative): resetSilenceTimer() is called when
  //   - the welcome FINISHES (agent's first listening window opens)
  //   - the candidate speaks (any voice activity)
  //   - the agent finishes a reply (new listening window opens)
  // Each call restarts the "silence anchor". A pause shorter than
  // `hangupOnSilenceSeconds` simply keeps waiting.
  let silenceAnchorAt = 0;
  function resetSilenceTimer(): void {
    if (isAnnouncement) return;
    if (!agent.hangupOnSilence) return;
    silenceAnchorAt = Date.now();
    if (silenceTimer) clearTimeout(silenceTimer);
    const tick = () => {
      if (isClosed || isTerminating) return;
      // Hold while the candidate is currently producing audio that Sarvam's
      // VAD has confirmed is speech. Without this, Sarvam users see calls
      // hang up mid-sentence on any answer longer than the silence threshold.
      if (candidateSpeaking) {
        silenceAnchorAt = Date.now();
      }
      // Also hold while the agent is speaking/thinking — the candidate is
      // expected to be listening, not talking. This is what enforces the
      // "per-listening-window" rule the user requested.
      if (phase === "speaking" || phase === "thinking" || welcomeStreaming) {
        silenceAnchorAt = Date.now();
      }
      const elapsedSinceAnchor = Date.now() - silenceAnchorAt;
      if (elapsedSinceAnchor >= agent.hangupOnSilenceSeconds * 1000) {
        log(`[MediaBridge] Silence timeout — ${elapsedSinceAnchor}ms since last candidate voice activity`);
        void endCall("silence-timeout");
        return;
      }
      silenceTimer = setTimeout(tick, 1000);
    };
    silenceTimer = setTimeout(tick, 1000);
  }

  function sendAudioChunkToPlivo(chunk: Buffer): void {
    if (isClosed || ws.readyState !== WebSocket.OPEN) return;
    // Session-level anchor for the echo window — see lastAgentAudioAt.
    lastAgentAudioAt = Date.now();
    ws.send(JSON.stringify({
      event: "playAudio",
      media: {
        contentType: "audio/x-mulaw",
        sampleRate: 8000,
        payload: chunk.toString("base64")
      }
    }));
  }

  function clearPlivoAudio(): void {
    if (isClosed || ws.readyState !== WebSocket.OPEN) return;
    // Flush Plivo's playout buffer so barge-in cuts the agent's voice
    // immediately. We forward TTS to Plivo faster than real-time, so several
    // seconds of audio can sit buffered ahead of what the candidate is actually
    // hearing — aborting our TTS only stops us sending MORE; this drops what
    // Plivo already holds. Send the event even when we never captured a
    // streamId (Plivo accepts the bare event): the old `!streamSid` gate could
    // silently disable barge-in cut-through (audio still plays without an id, so
    // the failure was invisible). Logged so every barge-in's flush is verifiable
    // in the call logs.
    const payload: Record<string, unknown> = { event: "clearAudio" };
    if (streamSid) payload.streamId = streamSid;
    ws.send(JSON.stringify(payload));
    log(`[MediaBridge] clearAudio → Plivo (flush playout buffer, streamId=${streamSid || "none"})`);
  }

  // ─── Real playback-end confirmation (Plivo checkPoint) ────────────────────
  // We forward audio to Plivo faster than realtime, so "when did the candidate
  // actually finish HEARING it" can only be known from Plivo's side. After
  // queueing the welcome we send a checkPoint; Plivo answers with a "played"
  // event the moment everything queued before it has genuinely played out.
  // That event ends the welcome guard at the REAL playback end instead of the
  // byte-math estimate — so a candidate who answers the instant the welcome
  // finishes is heard, not dropped as welcome echo. The estimate remains the
  // fallback timeout, so behaviour is never worse than before if the event
  // doesn't arrive.
  let welcomePlayedResolve: (() => void) | null = null;

  function sendPlivoCheckpoint(name: string): void {
    if (isClosed || ws.readyState !== WebSocket.OPEN) return;
    const payload: Record<string, unknown> = { event: "checkPoint", name };
    if (streamSid) payload.streamId = streamSid;
    ws.send(JSON.stringify(payload));
    convo(`[TTS] checkPoint "${name}" → Plivo (asks for real playback-end confirmation)`);
  }

  async function streamSentenceToPlivo(
    text: string,
    abortSignal: AbortSignal,
    onFirstChunk?: () => void,
    collectChunks?: Buffer[]
  ): Promise<{ status: "completed" | "interrupted"; bytesSent: number; firstChunkAt: number }> {
    let firstChunkAt = 0;
    let totalBytes = 0;

    if (!text.trim() || isClosed) {
      return { status: "completed", bytesSent: 0, firstChunkAt: 0 };
    }
    if (!creds.tts.apiKey) {
      console.error(`[MediaBridge] TTS credential missing for ${agent.ttsProvider}`);
      return { status: "completed", bytesSent: 0, firstChunkAt: 0 };
    }
    const voiceId = agent.ttsVoiceId ?? creds.tts.defaultVoiceId ?? "";
    if (!voiceId) {
      console.error(`[MediaBridge] TTS voiceId not configured`);
      return { status: "completed", bytesSent: 0, firstChunkAt: 0 };
    }

    const ttsStartAt = Date.now();
    const onChunk = (chunk: Buffer) => {
      if (abortSignal.aborted || isClosed) return;
      if (firstChunkAt === 0) {
        firstChunkAt = Date.now();
        log(`[MediaBridge] First TTS chunk → Plivo (+${chunk.length}B)`);
        convo(`[TTS] First chunk from ${agent.ttsProvider} in ${firstChunkAt - ttsStartAt}ms (+${chunk.length}B)`);
        if (onFirstChunk) {
          try { onFirstChunk(); } catch { /* ignore */ }
        }
      }
      totalBytes += chunk.length;
      if (collectChunks) collectChunks.push(chunk);
      sendAudioChunkToPlivo(chunk);
    };

    try {
      if (agent.ttsProvider === "cartesia") {
        log(`[MediaBridge] TTS stream start (cartesia): "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}"`);
        if (cartesiaSession) {
          await cartesiaSession.synthesize(
            text,
            {
              modelId: agent.ttsModel,
              voiceId,
              speedRate: agent.ttsSpeedRate,
              language: cartesiaLanguageCode(agent.language)
            },
            onChunk,
            abortSignal
          );
        } else {
          await cartesiaTtsService.synthesizeStreaming(
            text,
            {
              apiKey: creds.tts.apiKey,
              modelId: agent.ttsModel,
              voiceId,
              speedRate: agent.ttsSpeedRate,
              language: cartesiaLanguageCode(agent.language)
            },
            onChunk,
            abortSignal
          );
        }
        if (totalBytes === 0 && !abortSignal.aborted && !isClosed) {
          console.warn(
            `[MediaBridge] Cartesia streaming returned 0 bytes — falling back to REST for "${text.slice(0, 40)}…"`
          );
          const audio = await cartesiaTtsService.synthesize(text, {
            apiKey: creds.tts.apiKey,
            modelId: agent.ttsModel,
            voiceId,
            speedRate: agent.ttsSpeedRate,
            language: cartesiaLanguageCode(agent.language)
          });
          if (audio && audio.length > 0 && !abortSignal.aborted) {
            // 32KB ≈ 4s of mulaw 8kHz — small enough that barge-in mid-playback
            // can still drop most pending audio via clearAudio.
            const CHUNK = 32_000;
            for (let i = 0; i < audio.length; i += CHUNK) {
              if (abortSignal.aborted) break;
              onChunk(audio.subarray(i, Math.min(i + CHUNK, audio.length)));
            }
          }
        }
      } else {
        // Sarvam is the only non-Cartesia TTS provider now (ElevenLabs removed).
        // Prefer the streaming socket — REST only answers once the whole
        // sentence is rendered, which is 1-3s of dead air on a live call.
        if (sarvamSession) {
          log(`[MediaBridge] TTS stream start (sarvam): "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}"`);
          try {
            await sarvamSession.synthesize(text, onChunk, abortSignal);
          } catch (streamErr) {
            const e = streamErr as Error & { name?: string };
            if (abortSignal.aborted || e?.name === "AbortError") throw streamErr;
            // Retire the socket for the rest of the call so we don't pay the
            // failure on every sentence.
            sarvamSession = null;
            if (totalBytes > 0) {
              // Part of the sentence already reached the candidate; replaying it
              // over REST would repeat the opening words.
              console.error(
                `[MediaBridge] Sarvam streaming failed after ${totalBytes}B — sentence cut short: ${e?.message ?? String(streamErr)}`
              );
              convo(`[TTS] Sarvam stream failed after ${totalBytes}B: ${e?.message ?? String(streamErr)}`);
            } else {
              console.warn(
                `[MediaBridge] Sarvam streaming unavailable (${e?.message ?? String(streamErr)}) — falling back to REST`
              );
            }
          }
        }
        // REST fallback: streaming disabled, unavailable, or it produced nothing.
        if (totalBytes === 0 && !abortSignal.aborted && !isClosed) {
          log(`[MediaBridge] TTS REST (sarvam): "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}"`);
          const audio = await sarvamTtsService.synthesize(text, {
            apiKey: creds.tts.apiKey,
            modelId: agent.ttsModel,
            voiceId,
            speedRate: agent.ttsSpeedRate,
            sampleRate: agent.ttsSampleRate,
            language: sarvamLangCode(agent.language)
          });
          if (audio && !abortSignal.aborted) onChunk(audio);
        }
      }
    } catch (err) {
      const e = err as Error & { name?: string };
      if (abortSignal.aborted || e?.name === "AbortError") {
        log(`[MediaBridge] TTS aborted mid-stream (${totalBytes}B forwarded)`);
        return { status: "interrupted", bytesSent: totalBytes, firstChunkAt };
      }
      if (e?.name === "CartesiaPrematureClose") {
        console.error(`[MediaBridge] Cartesia WS closed prematurely after ${totalBytes}B — sentence cut short: "${text.slice(0, 80)}"`);
        convo(`[TTS] PREMATURE CLOSE from cartesia after ${totalBytes}B — sentence cut short: "${text.slice(0, 80)}"`);
        // Estimate how much of the sentence actually played. mulaw 8kHz ≈ 8000
        // bytes/s; word ≈ 0.3-0.5s of audio. If the WS died before the second
        // half of the sentence reached the candidate, fall back to a one-shot
        // REST synth on the FULL text and play whatever wasn't already heard.
        // Bypassed (a) when the sentence is trivially short already-played, or
        // (b) when the user has already barged in or hung up.
        const approxAudioMsSent = totalBytes > 0 ? Math.ceil(totalBytes / 8) : 0;
        const approxAudioMsTotal = text.length * 70; // ~70ms per char (rough)
        const playedFractionPct = approxAudioMsTotal > 0
          ? Math.round((approxAudioMsSent / approxAudioMsTotal) * 100)
          : 100;
        const shouldRetry =
          !abortSignal.aborted &&
          !isClosed &&
          totalBytes > 0 &&
          playedFractionPct < 70 &&
          creds.tts.apiKey &&
          agent.ttsProvider === "cartesia";
        if (shouldRetry) {
          try {
            console.warn(
              `[MediaBridge] Cartesia retry — synthesizing full sentence over REST (estimated ${playedFractionPct}% played before close)`
            );
            convo(`[TTS] Cartesia retry via REST (~${playedFractionPct}% played before WS close)`);
            const audio = await cartesiaTtsService.synthesize(text, {
              apiKey: creds.tts.apiKey,
              modelId: agent.ttsModel,
              voiceId,
              speedRate: agent.ttsSpeedRate,
              language: cartesiaLanguageCode(agent.language)
            });
            if (audio && audio.length > 0 && !abortSignal.aborted && !isClosed) {
              // Stream the back-half (~30%+ of audio) so we don't repeat the
              // already-spoken first portion verbatim. The slice anchor uses
              // bytes already sent — overshoot a bit so consecutive halves
              // don't double-pronounce the boundary syllable.
              const startByte = Math.min(
                Math.max(0, Math.floor(audio.length * (playedFractionPct / 100)) - 800),
                audio.length
              );
              const CHUNK = 32_000;
              for (let i = startByte; i < audio.length; i += CHUNK) {
                if (abortSignal.aborted) break;
                onChunk(audio.subarray(i, Math.min(i + CHUNK, audio.length)));
              }
              return { status: "completed", bytesSent: totalBytes, firstChunkAt };
            }
          } catch (retryErr) {
            console.error(`[MediaBridge] Cartesia REST retry failed: ${(retryErr as Error).message}`);
          }
        }
        return { status: "completed", bytesSent: totalBytes, firstChunkAt };
      }
      console.error("[MediaBridge] TTS stream error:", e?.message ?? String(err));
      convo(`[TTS] ERROR from ${agent.ttsProvider} after ${totalBytes}B: ${e?.message ?? String(err)}`);
      return { status: "completed", bytesSent: totalBytes, firstChunkAt };
    }

    if (abortSignal.aborted) {
      return { status: "interrupted", bytesSent: totalBytes, firstChunkAt };
    }

    // mulaw 8kHz = 8000 bytes/s; wait out remaining playback before yielding
    // so the next sentence doesn't overlap.
    if (totalBytes > 0 && firstChunkAt > 0) {
      const totalPlaybackMs = Math.ceil(totalBytes / 8) + PLAYBACK_TAIL_MS;
      const elapsed = Date.now() - firstChunkAt;
      const remaining = Math.max(0, totalPlaybackMs - elapsed);
      if (remaining > 0) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(() => {
            abortSignal.removeEventListener("abort", onAbort);
            resolve();
          }, remaining);
          const onAbort = () => {
            clearTimeout(timer);
            resolve();
          };
          abortSignal.addEventListener("abort", onAbort, { once: true });
        });
      }
    }

    return {
      status: abortSignal.aborted ? "interrupted" : "completed",
      bytesSent: totalBytes,
      firstChunkAt
    };
  }

  async function speakSentenceLive(
    sentence: string,
    response: ActiveResponse
  ): Promise<"completed" | "interrupted"> {
    if (response.aborted || isClosed) return "interrupted";

    phase = "speaking";
    speechStartedAt = Date.now();
    response.firstAudioSentAt = 0;
    response.speakingSentence = sentence;
    rememberAgentSpeech(sentence);

    const result = await streamSentenceToPlivo(
      sentence,
      response.ttsAbort.signal,
      () => { response.firstAudioSentAt = Date.now(); }
    );

    lastSpeechEndedAt = Date.now();
    const playbackMs = result.bytesSent > 0 ? Math.ceil(result.bytesSent / 8) : 0;
    if (!response.aborted) response.speakingSentence = null;
    if (result.status === "completed" && result.bytesSent > 0) {
      spokenChars += sentence.length;
      spokenMs += playbackMs;
    }
    if (result.status === "interrupted") {
      log(`[MediaBridge] Sentence interrupted → listening`);
      convo(`[TTS] Sentence INTERRUPTED after ${result.bytesSent}B (~${playbackMs}ms): "${sentence.slice(0, 80)}"`);
    } else {
      log(`[MediaBridge] Sentence done (${result.bytesSent}B) → listening`);
      convo(`[TTS] Sentence done ${result.bytesSent}B (~${playbackMs}ms playback): "${sentence.slice(0, 80)}"`);
    }
    if (!response.aborted) phase = "listening";
    return result.status;
  }

  async function streamWelcomeMessage(): Promise<void> {
    if (welcomeSent) return;
    welcomeSent = true;

    const text = agent.welcomeMessage.trim();
    if (!text) {
      log(`[MediaBridge] No welcome configured — bridging to LLM bootstrap`);
      // The LLM bootstrap needs credentials — wait for them first.
      void credsReady.then(() => {
        if (isClosed || !credsResolved) return;
        void processUserUtterance(
          "The call has just started. Begin the conversation as instructed in your prompt."
        );
      });
      return;
    }

    // Resolve the welcome voice. agent.ttsVoiceId (set on most agents) lets us
    // build the cache key and hit the pre-rendered welcome WITHOUT waiting for
    // credential resolution — this is what dispatches the welcome ~1-2s sooner.
    // Only fall back to the provider default voice (which needs credentials) if
    // the agent has no voice of its own.
    let cacheVoiceId = agent.ttsVoiceId ?? "";
    if (!cacheVoiceId) {
      await credsReady;
      cacheVoiceId = (credsResolved ? creds.tts.defaultVoiceId : undefined) ?? "";
    }

    log(`[MediaBridge] Welcome dispatch — "${text.slice(0, 60)}${text.length > 60 ? "…" : ""}"`);
    convo(
      `\n┌─[AGENT WELCOME]──────────────────────────────────────────\n` +
      `│ "${text}"\n` +
      `│ tts=${agent.ttsProvider}/${agent.ttsModel} voice=${cacheVoiceId || "-"}\n` +
      `└──────────────────────────────────────────────────────────`
    );

    const ttsAbort = new AbortController();
    const llmAbort = new AbortController();
    const response: ActiveResponse = {
      aborted: false,
      llmAbort,
      ttsAbort,
      firstAudioSentAt: 0,
      endAfterReply: false
    };
    activeResponse = response;

    // Welcome is uninterruptible — Sarvam phantom VAD events and mistranscribed
    // echo (e.g. "Okay", "Bye") would otherwise cut the agent off mid-welcome.
    welcomeStreaming = true;
    phase = "speaking";
    speechStartedAt = Date.now();
    rememberAgentSpeech(text);

    const cacheKey = welcomeCacheKey(
      text,
      agent.ttsProvider,
      agent.ttsModel,
      cacheVoiceId,
      agent.ttsSpeedRate ?? 1
    );
    // A personalized welcome (contained {variables}) is unique per candidate —
    // never read from or write to the shared per-agent cache for it. It has its
    // own short-lived store, filled while the phone was ringing.
    let cached = welcomeWasTemplated ? undefined : welcomeAudioCache.get(cacheKey);
    if (!cached && welcomeWasTemplated) {
      cached = (await lookupCallWelcome(cacheKey, welcomeFromOtherMachine)) ?? undefined;
    }

    let result;
    if (cached && cached.length > 4_000) {
      const sendStart = Date.now();
      log(`[MediaBridge] Welcome from cache (${cached.length}B) — instant dispatch (skipping Cartesia)`);
      convo(`[AGENT WELCOME] CACHE HIT (${cached.length}B) — dispatching to Plivo immediately`);

      response.firstAudioSentAt = Date.now();
      logPickupTiming("ready");
      const CHUNK = 32_000;
      for (let off = 0; off < cached.length; off += CHUNK) {
        if (isClosed || ttsAbort.signal.aborted) break;
        sendAudioChunkToPlivo(cached.subarray(off, Math.min(off + CHUNK, cached.length)));
      }
      const dispatchMs = Date.now() - sendStart;
      const playbackMs = Math.ceil(cached.length / 8) + PLAYBACK_TAIL_MS;
      convo(`[TTS] Welcome dispatched in ${dispatchMs}ms; expected playback ${playbackMs}ms`);

      // Ask Plivo to confirm the REAL playback end. Whichever fires first wins:
      // Plivo's "played" confirmation (real end at the candidate's ear) or the
      // byte-math estimate (fallback — identical to the old behaviour). Ending
      // the guard at the real end means a candidate who answers the instant
      // the welcome finishes is captured instead of dropped as echo.
      sendPlivoCheckpoint("welcome-end");
      await new Promise<void>((resolve) => {
        const t = setTimeout(() => {
          welcomePlayedResolve = null;
          resolve();
        }, playbackMs);
        welcomePlayedResolve = () => {
          clearTimeout(t);
          welcomePlayedResolve = null;
          convo(`[TTS] Welcome playback CONFIRMED by Plivo checkpoint — opening mic at real playback end`);
          resolve();
        };
        ttsAbort.signal.addEventListener("abort", () => {
          clearTimeout(t);
          welcomePlayedResolve = null;
          resolve();
        }, { once: true });
      });

      result = { status: "completed" as const, bytesSent: cached.length, firstChunkAt: response.firstAudioSentAt };
    } else {
      // No pre-rendered audio — synthesize live. This path needs credentials,
      // so wait for them here (the cached path above never reaches this point).
      await credsReady;
      const collected: Buffer[] = [];
      try {
        result = await streamSentenceToPlivo(
          text,
          ttsAbort.signal,
          () => { response.firstAudioSentAt = Date.now(); logPickupTiming("live"); },
          collected
        );
      } catch (err) {
        console.error("[MediaBridge] Welcome streaming error:", (err as Error).message);
        result = { status: "completed" as const, bytesSent: 0, firstChunkAt: 0 };
      }

      // Persist for next call so subsequent welcomes dispatch instantly —
      // memory for this process, Redis so the render survives deploys/restarts
      // and is shared with the other machine (no Cartesia re-spend, ever).
      if (
        result.status === "completed" &&
        !ttsAbort.signal.aborted &&
        collected.length > 0 &&
        !welcomeWasTemplated
      ) {
        const fullAudio = Buffer.concat(collected);
        if (fullAudio.length > 4_000) {
          setWelcomeMemoryCache(cacheKey, fullAudio);
          void saveWelcomeToStore(cacheKey, fullAudio);
          log(`[MediaBridge] Welcome cached (${fullAudio.length}B) — next call will be instant`);
          convo(`[AGENT WELCOME] CACHED for next call (${fullAudio.length}B, ${welcomeAudioCache.size}/${WELCOME_CACHE_MAX_ENTRIES} entries)`);
        }
      }
    }

    welcomeStreaming = false;
    lastSpeechEndedAt = Date.now();
    if (activeResponse === response) activeResponse = null;
    phase = "listening";

    // Same honesty rule as the per-sentence path: a welcome that produced zero
    // bytes (TTS error swallowed into a "completed" result) was still being
    // written to the transcript and history as if the candidate had heard it.
    if (result.status === "completed" && result.bytesSent > 0) {
      sequenceNumber++;
      const seq = sequenceNumber;
      prisma.callTurn.create({
        data: { callId, speaker: "assistant", sequence: seq, text }
      }).catch((err) => console.error("[MediaBridge] DB write error:", (err as Error).message));
      sessionStore.append(callId, `Agent: ${text}`);
      conversationHistory.push({ role: "assistant", content: text });
      welcomeFinishedAt = Date.now();
      // If the welcome ends on a question, the candidate's first reply is an
      // answer-to-a-question → give it the patient end-of-turn window.
      candidateAnsweringQuestion = /\?\s*$/.test(text);
      if (isAnnouncement) {
        // Announcement agent — the message has finished playing; end the call.
        log(`[MediaBridge] Announcement delivered (${result.bytesSent}B) — ending call`);
        agentEndReason = "completed";
        setTimeout(() => { void endCall("completed"); }, 1000);
      } else {
        log(`[MediaBridge] Welcome delivered (${result.bytesSent}B) — listening, check-in armed at ${POST_WELCOME_CHECKIN_MS}ms`);
        armCheckInTimer();
      }
    } else if (result.status === "completed") {
      // Completed but silent — TTS failed and the error was swallowed. Nothing
      // is persisted (see above), but the call still has to settle: an
      // announcement agent has no conversation loop to fall back on, so end it
      // rather than leave the line open until the call timeout.
      console.error(
        `[MediaBridge] Welcome produced NO audio for call ${callId} — candidate heard silence. ` +
        `Not recorded as delivered.`
      );
      convo(`[AGENT WELCOME] SILENT FAILURE — no audio sent, not persisted`);
      if (isAnnouncement) {
        setTimeout(() => { void endCall("failed"); }, 1000);
      } else {
        // Two-way: keep listening and let the check-in prompt recover the call.
        armCheckInTimer();
      }
    } else {
      log(`[MediaBridge] Welcome interrupted by candidate`);
    }

    resetSilenceTimer();
  }

  // The welcome was already played by Plivo's <Play> element straight from the
  // answer XML (WELCOME_PLAY_FASTPATH_AGENT_IDS). Plivo executes answer XML
  // sequentially, so by the time this WebSocket connects the welcome has
  // finished playing — run the exact post-playback bookkeeping that
  // streamWelcomeMessage() runs (history, DB turn, echo memory, timers,
  // announcement hangup), but send no audio.
  function markWelcomePlayedExternally(): void {
    if (welcomeSent) return;
    welcomeSent = true;

    const text = agent.welcomeMessage.trim();
    log(`[MediaBridge] Welcome delivered via <Play> fast-path — bookkeeping only (no audio re-sent)`);
    convo(
      `\n┌─[AGENT WELCOME]──────────────────────────────────────────\n` +
      `│ "${text}"\n` +
      `│ delivered via <Play> answer-XML fast-path\n` +
      `└──────────────────────────────────────────────────────────`
    );

    welcomeStreaming = false;
    lastSpeechEndedAt = Date.now();
    phase = "listening";
    if (text) {
      // Echo filtering must still know the welcome words, or the welcome
      // echoing down the line could be transcribed as candidate speech.
      rememberAgentSpeech(text);

      sequenceNumber++;
      const seq = sequenceNumber;
      prisma.callTurn.create({
        data: { callId, speaker: "assistant", sequence: seq, text }
      }).catch((err) => console.error("[MediaBridge] DB write error:", (err as Error).message));
      sessionStore.append(callId, `Agent: ${text}`);
      conversationHistory.push({ role: "assistant", content: text });
      welcomeFinishedAt = Date.now();
      // If the welcome ends on a question, the candidate's first reply is an
      // answer-to-a-question → give it the patient end-of-turn window.
      candidateAnsweringQuestion = /\?\s*$/.test(text);
    }

    if (isAnnouncement) {
      // With <Play>, Plivo (not us) plays the ~48s welcome — it is still
      // playing when this WebSocket connects. Ending the call now would cut it
      // off after ~1s (the original bug). Wait for the audio to actually finish
      // before hanging up: derive the real playback duration from the cached
      // mulaw (8 bytes = 1ms at 8kHz), then end. A small tail is added so the
      // last words aren't clipped. Falls back to a safe fixed wait if the cache
      // entry can't be measured for any reason.
      let waitMs = 60_000; // safe fallback — long enough for any announcement
      const cacheVoiceId = agent.ttsVoiceId ?? "";
      if (cacheVoiceId) {
        const cacheKey = welcomeCacheKey(
          text,
          agent.ttsProvider,
          agent.ttsModel,
          cacheVoiceId,
          agent.ttsSpeedRate ?? 1
        );
        const cachedMulaw = welcomeAudioCache.get(cacheKey);
        if (cachedMulaw && cachedMulaw.length > 4_000) {
          waitMs = Math.ceil(cachedMulaw.length / 8) + PLAYBACK_TAIL_MS + 500;
        }
      }
      log(`[MediaBridge] Announcement via <Play> — waiting ${waitMs}ms for Plivo to finish playing, then ending call`);
      agentEndReason = "completed";
      setTimeout(() => { void endCall("completed"); }, waitMs);
    } else {
      log(`[MediaBridge] Welcome (via <Play>) done — listening, check-in armed at ${POST_WELCOME_CHECKIN_MS}ms`);
      armCheckInTimer();
    }

    resetSilenceTimer();
  }

  // ─── Voicemail / carrier-announcement detection ───────────────────────────
  // Phrases that only ever appear in a recorded greeting or carrier IVR, never
  // in a live person's first words. Kept deliberately narrow and multi-word: a
  // false positive hangs up on a real candidate, which is far worse than the
  // ~60s of billed time a miss costs. Single ambiguous words ("hello", "sorry")
  // and anything a human might plausibly say are excluded on purpose.
  const VOICEMAIL_MARKERS = [
    "forwarded to voicemail",
    "please record your message",
    "record your message after",
    "after the tone",
    "at the tone",
    "after the beep",
    "leave a message",
    "is not available at the moment",
    "the person you are trying to reach",
    "the person you're trying to reach",
    "is switched off",
    "is currently unavailable",
    "please try again later",
    "when you have finished recording",
    "not reachable at the moment"
  ];

  function looksLikeVoicemail(text: string): boolean {
    const t = normalize(text);
    if (!t) return false;
    return VOICEMAIL_MARKERS.some((m) => t.includes(normalize(m)));
  }

  // `replay`: answer the candidate's LAST turn again — it is already saved and
  // already in history, so nothing is written or pushed a second time.
  async function processUserUtterance(
    transcript: string,
    continuation = false,
    replay = false
  ): Promise<void> {
    if (!transcript.trim() || isClosed || isTerminating) return;

    // Voicemail fast-path. Only considered on the candidate's FIRST substantive
    // turn — once a real back-and-forth has started, a later mention of any of
    // these phrases is just conversation and must never end the call.
    //
    // Without this the agent delivers its entire pitch to a recording: observed
    // live as a full "I'm calling from the HR Team at NxtWave…" script read to a
    // voicemail greeting, plus Gemini hallucinating a candidate name out of the
    // mistranscribed announcement. That burns ~60s of billed Plivo time and
    // ~2000 Cartesia credits, and writes a transcript the rating engine then
    // grades as a genuine conversation.
    const candidateTurnsSoFar = conversationHistory.filter((m) => m.role === "user").length;
    if (
      !replay &&
      env.VOICEMAIL_HANGUP_ENABLED &&
      !isAnnouncement &&
      candidateTurnsSoFar === 0 &&
      looksLikeVoicemail(transcript)
    ) {
      isTerminating = true;
      pendingUtterance = "";
      if (utteranceTimer) clearTimeout(utteranceTimer);
      clearSpeculation();
      log(`[MediaBridge] Voicemail/IVR detected on first turn — ending call without pitching: "${transcript.slice(0, 80)}"`);
      convo(`[CALL] VOICEMAIL DETECTED — "${transcript.slice(0, 80)}" — hanging up (no LLM/TTS spend)`);
      // Record what was heard so the call isn't a blank mystery in the UI.
      sequenceNumber++;
      prisma.callTurn
        .create({ data: { callId, speaker: "user", sequence: sequenceNumber, text: transcript } })
        .catch((err) => console.error("[MediaBridge] DB write error:", (err as Error).message));
      void endCall("voicemail");
      return;
    }

    convo(
      `\n┌─[CANDIDATE]──────────────────────────────────────────────\n` +
      `│ "${transcript}"\n` +
      `│ historyTurns=${conversationHistory.length} pendingPhase=${phase}\n` +
      `└──────────────────────────────────────────────────────────`
    );

    const PENDING_MAX_WORDS = 40;
    const appendPending = (next: string): void => {
      const merged = pendingUtterance ? `${pendingUtterance} ${next}` : next;
      const words = merged.trim().split(/\s+/);
      pendingUtterance =
        words.length > PENDING_MAX_WORDS
          ? words.slice(-PENDING_MAX_WORDS).join(" ")
          : merged;
    };

    if (phase === "thinking" && activeResponse) {
      appendPending(transcript);
      log(`[MediaBridge] Buffered during thinking (no audio yet): "${transcript}"`);
      return;
    }
    if (phase === "speaking" && activeResponse) {
      if (activeResponse.firstAudioSentAt === 0) {
        appendPending(transcript);
        log(`[MediaBridge] Buffered before any agent audio reached candidate: "${transcript}"`);
        return;
      }
      log(`[MediaBridge] Real barge-in during speaking — aborting + merging: "${transcript}"`);
      appendPending(transcript);
      noteCutPoint(activeResponse);
      activeResponse.aborted = true;
      activeResponse.llmAbort.abort();
      activeResponse.ttsAbort.abort();
      clearPlivoAudio();
      phase = "interrupted";
      return;
    }

    // This turn is now being consumed: the candidate is no longer "answering a
    // pending question", and we record whether their answer looked finished
    // (used to guard <<END_CALL>> against firing on a cut-off fragment).
    candidateAnsweringQuestion = false;
    lastCandidateTurnComplete = looksComplete(transcript);
    // A new turn starts — an acknowledgement from the previous reply is used up.
    ackDuringReply = null;
    inflightTurnText = transcript;
    ackHoldActive = false;

    phase = "thinking";
    if (silenceTimer) clearTimeout(silenceTimer);

    const utteranceReceivedAt = Date.now();
    const llmAbort = new AbortController();
    const ttsAbort = new AbortController();
    const response: ActiveResponse = {
      aborted: false,
      llmAbort,
      ttsAbort,
      firstAudioSentAt: 0,
      endAfterReply: false
    };
    activeResponse = response;

    let llmStallTimer: ReturnType<typeof setTimeout> | null = null;

    // Eager-LLM: claim any reply speculated during the silence window. Must be
    // taken BEFORE the history push below (the speculation snapshotted the
    // pre-push history). Non-matching speculations are aborted inside.
    const spec = takeMatchingSpeculation(transcript, continuation);

    try {
      if (replay) {
        log(`[MediaBridge] Re-answering the candidate's last turn (already saved): "${transcript}"`);
      } else {
        sequenceNumber++;
        prisma.callTurn.create({
          data: { callId, speaker: "user", sequence: sequenceNumber, text: transcript }
        }).catch((err) => console.error("[MediaBridge] DB write error:", (err as Error).message));
        sessionStore.append(callId, `Candidate: ${transcript}`);
        // A continuation barge-in is the candidate finishing their PREVIOUS
        // answer, not a new turn — merge it into that turn so the LLM sees one
        // continuous answer instead of two fragments.
        const prevTurn = conversationHistory[conversationHistory.length - 1];
        if (continuation && prevTurn?.role === "user") {
          prevTurn.content = `${prevTurn.content} ${transcript}`.trim();
          log(`[MediaBridge] Merged continuation into previous candidate turn`);
        } else {
          conversationHistory.push({ role: "user", content: transcript });
        }
      }

      if (!creds.llm.apiKey) {
        console.error(`[MediaBridge] LLM credential missing — cannot reply`);
        return;
      }

      // Last 4 turns (≈2 Q+A pairs) is enough context for the next reply —
      // phase detection lives in the system prompt, not in long history.
      // Halving this from 8 cuts ~40% of input tokens per turn and shaves
      // 150-300ms off Groq first-token latency.
      const HISTORY_WINDOW = 30;
      const llmHistory =
        conversationHistory.length > HISTORY_WINDOW
          ? conversationHistory.slice(-HISTORY_WINDOW)
          : conversationHistory;

      const llmService = geminiLlmService;

      log(`[MediaBridge] LLM stream start (${creds.llmProvider}/${agent.llmModel})`);
      convo(
        `[LLM] Stream start: provider=${creds.llmProvider} model=${agent.llmModel} ` +
        `temp=${agent.llmTemperature} maxTokens=${agent.llmMaxTokens} ` +
        `historyMsgs=${llmHistory.length}`
      );

      let playbackChain: Promise<void> = Promise.resolve();
      const spokenSentences: string[] = [];
      let endCallRequested = false;
      let firstSentenceQueued = false;
      let sawFirstToken = false;
      let firstAudioAtMs = 0;

      const onSentenceCallback = (rawSentence: string) => {
          if (response.aborted || isClosed) return;
          if (!sawFirstToken) {
            sawFirstToken = true;
            if (llmStallTimer) clearTimeout(llmStallTimer);
            llmStallTimer = null;
            log(`[MediaBridge] First LLM token in ${Date.now() - utteranceReceivedAt}ms`);
          }
          const sanitized = sanitize(rawSentence);
          if (!sanitized) return;

          const { spoken, endRequested } = stripEndCallSentinel(sanitized);
          if (endRequested && !endCallRequested) {
            // Guard: don't hang up if the candidate's last answer was a cut-off
            // fragment — they were likely interrupted mid-thought. Defer once
            // and give them another turn; honour a repeat request.
            if (!lastCandidateTurnComplete && !endCallDeferredOnce) {
              endCallDeferredOnce = true;
              log(`[MediaBridge] ${END_CALL_SENTINEL} deferred — last candidate answer looked fragmentary; giving them another turn`);
            } else {
              endCallRequested = true;
              isTerminating = true;
              agentEndReason = "completed";
              pendingUtterance = "";
              if (utteranceTimer) clearTimeout(utteranceTimer);
              log(`[MediaBridge] LLM emitted ${END_CALL_SENTINEL} — will end call after this reply plays`);
            }
          }

          if (!spoken) return;
          const sentence = spoken;

          log(`[MediaBridge] LLM sentence: "${sentence}"`);
          convo(`[LLM] Sentence (+${Date.now() - utteranceReceivedAt}ms): "${sentence}"`);

          playbackChain = playbackChain.then(async () => {
            if (response.aborted || isClosed) return;
            if (!firstSentenceQueued) {
              firstSentenceQueued = true;
              const lat = Date.now() - utteranceReceivedAt;
              log(
                `[MediaBridge] First TTS dispatch +${lat}ms` +
                (lat <= FAST_RESPONSE_TARGET_MS ? " (within target)" : " (over target)")
              );
            }
            const result = await speakSentenceLive(sentence, response);
            if (firstAudioAtMs === 0 && response.firstAudioSentAt > 0) {
              firstAudioAtMs = response.firstAudioSentAt - utteranceReceivedAt;
              convo(`[TURN] First audio reached candidate in ${firstAudioAtMs}ms (perceived response latency)`);
            }
            // Record a sentence as SPOKEN only if audio actually reached the
            // candidate. streamSentenceToPlivo returns "completed" from its
            // generic error handler even when zero bytes were sent (TTS 4xx/5xx,
            // provider concurrency rejection, exhausted credits) — so a silent
            // call was being written to the transcript as if it had been said,
            // and the rating engine then graded a conversation that never
            // happened. `bytesSent > 0` is the only honest signal.
            if (result === "completed" && !response.aborted && response.firstAudioSentAt > 0) {
              spokenSentences.push(sentence);
            } else if (result === "completed" && !response.aborted) {
              console.error(
                `[MediaBridge] TTS produced NO audio for "${sentence.slice(0, 60)}" — ` +
                `not recording it as spoken (candidate heard silence)`
              );
              convo(`[TTS] SILENT FAILURE — sentence not persisted: "${sentence.slice(0, 60)}"`);
            }
          }).catch((err) => {
            const e = err as Error;
            if (!response.aborted) {
              console.error(`[MediaBridge] Playback chain error:`, e.message);
            }
          });
      };

      // Per-provider first-token deadlines. Calibrated from observed baselines:
      //   Groq Llama-8b ~300ms, Cerebras ~300ms, OpenAI gpt-4o-mini ~600ms,
      //   Gemini Flash-Lite ~1100-1700ms (its system-prompt ingest is slower).
      // The deadline must give headroom over baseline so a normal-but-slow turn
      // is not killed by the watchdog. Groq raised to 6000ms because India-to-US
      // network latency on some ISPs makes a single round trip 3-4s before any
      // tokens stream — 1500ms was killing every turn on these networks.
      // Gemini bumped 3500→5000ms: on Indian ISPs, Flash cold-starts and
      // long-prompt ingest routinely cross 3.5s without being stalled. The
      // old deadline burned a retry cycle on every cold call, which the
      // candidate heard as an extra ~5s of dead air. 5s is still well below
      // the candidate's perception threshold for a "broken" agent.
      const STALL_DEADLINE_BY_PROVIDER: Record<string, number> = {
        gemini: 5000
      };
      const STALL_DEADLINE_MS =
        STALL_DEADLINE_BY_PROVIDER[creds.llmProvider] ?? 2000;
      const MAX_LLM_ATTEMPTS = 2;
      const effectiveMaxTokens = Math.max(120, agent.llmMaxTokens);

      // Fold the knowledge base into the system prompt once, before the very
      // first LLM turn. The promise was started at session creation, so by now
      // it has long since resolved — this await is effectively instant. Awaiting
      // the shared fold (rather than a boolean) guarantees the prompt is
      // COMPLETE before this turn reads it, even if the speculation started the
      // fold first.
      await applyKnowledgeOnce();

      let fullReply = "";
      if (spec) {
        // Eager-LLM HIT: the reply was (pre-)generated during the silence
        // window. Replay buffered sentences through the normal sentence
        // pipeline and attach it for any still-streaming remainder — TTS
        // dispatch, history writes, barge-in aborts and end-call handling all
        // run through the exact same code path as a live call.
        log(
          `[MediaBridge] Eager LLM HIT — reply pre-generated during silence window ` +
          `(${spec.sentences.length} sentence(s) buffered, +${Date.now() - spec.startedAt}ms head start)`
        );
        for (const s of spec.sentences.splice(0)) onSentenceCallback(s);
        spec.consumer = onSentenceCallback;
        const onSpecOuterAbort = () => spec.abort.abort();
        response.llmAbort.signal.addEventListener("abort", onSpecOuterAbort);
        // Watchdog: a stalled speculative stream must not hang the turn — give
        // it the same per-provider deadline, then abort and go live below.
        const specStallTimer = setTimeout(() => {
          if (!sawFirstToken && !response.aborted && !isClosed) {
            log(`[MediaBridge] Eager LLM stalled >${STALL_DEADLINE_MS}ms after turn-fire — aborting speculation, falling back to live LLM`);
            spec.abort.abort();
          }
        }, STALL_DEADLINE_MS);
        try {
          fullReply = await spec.settled;
        } finally {
          clearTimeout(specStallTimer);
          response.llmAbort.signal.removeEventListener("abort", onSpecOuterAbort);
        }
        if (!sawFirstToken) {
          // Speculation yielded nothing usable — behave exactly as if it never
          // existed and let the normal live path below handle the turn.
          fullReply = "";
          log(`[MediaBridge] Eager LLM produced no sentences — using live LLM call`);
        }
      }
      for (let attempt = 1; attempt <= MAX_LLM_ATTEMPTS; attempt++) {
        if (response.aborted || isClosed || sawFirstToken) break;
        const innerAbort = new AbortController();
        const onOuterAbort = () => innerAbort.abort();
        response.llmAbort.signal.addEventListener("abort", onOuterAbort);
        let stallFired = false;
        if (llmStallTimer) clearTimeout(llmStallTimer);
        llmStallTimer = setTimeout(() => {
          if (sawFirstToken || response.aborted || isClosed) return;
          stallFired = true;
          const willRetry = attempt < MAX_LLM_ATTEMPTS;
          console.warn(
            `[MediaBridge] LLM stall #${attempt} (>${STALL_DEADLINE_MS}ms, ${creds.llmProvider}/${agent.llmModel}) — ` +
            (willRetry ? "retrying on fresh socket" : "giving up")
          );
          convo(`[LLM] STALL #${attempt} after ${STALL_DEADLINE_MS}ms — ${willRetry ? "retry" : "give up"}`);
          try { innerAbort.abort(); } catch { /* ignore */ }
        }, STALL_DEADLINE_MS);

        // On retry, trim history aggressively — smaller context = faster
        // first-token, which is exactly what we need to recover from a stall.
        const historyForAttempt =
          attempt === 1 ? llmHistory : llmHistory.slice(-4);

        try {
          fullReply = await llmService.streamNextTurn(
            agent.systemPrompt,
            historyForAttempt,
            agent.llmModel,
            agent.llmTemperature,
            effectiveMaxTokens,
            onSentenceCallback,
            creds.llm.apiKey,
            innerAbort.signal,
            agent.language
          );
          if (llmStallTimer) clearTimeout(llmStallTimer);
          llmStallTimer = null;
          response.llmAbort.signal.removeEventListener("abort", onOuterAbort);
          break;
        } catch (err) {
          if (llmStallTimer) clearTimeout(llmStallTimer);
          llmStallTimer = null;
          response.llmAbort.signal.removeEventListener("abort", onOuterAbort);
          const e = err as Error & { name?: string };
          const isAbortErr =
            e?.name === "AbortError" || (e.message ?? "").toLowerCase().includes("abort");
          if (response.aborted) {
            log(`[MediaBridge] LLM aborted (barge-in)`);
            fullReply = "";
            break;
          }
          if (stallFired && attempt < MAX_LLM_ATTEMPTS) {
            continue;
          }
          if (isAbortErr) {
            fullReply = "";
            break;
          }
          console.error("[MediaBridge] LLM error:", e.message);
          fullReply = "";
          break;
        }
      }

      await playbackChain;

      const fallbackReply = response.aborted
        ? ""
        : stripEndCallSentinel(sanitize(fullReply.trim())).spoken;
      const assistantTurnText =
        spokenSentences.length > 0
          ? spokenSentences.join(" ").trim()
          : fallbackReply;

      // Cut off mid-reply: tell the AI what the candidate actually heard,
      // ending in "—" where they cut in, so it continues from there instead of
      // starting the line over. Only the AI's memory gets this; the saved
      // transcript below is unchanged.
      const cutText = response.aborted ? describeCut(response, spokenSentences.length) : "";
      if (cutText) {
        convo(`[AGENT] Cut off — AI will remember the candidate heard: "…${cutText.slice(-80)}"`);
      }

      if (assistantTurnText) {
        // If the agent's reply ends on a question, the candidate's next turn is
        // an answer-to-a-question → give it the patient end-of-turn window.
        candidateAnsweringQuestion = /\?\s*$/.test(assistantTurnText) && !cutText;
        conversationHistory.push({
          role: "assistant",
          content: cutText ? `${assistantTurnText} ${cutText}` : assistantTurnText
        });
        sequenceNumber++;
        prisma.callTurn.create({
          data: { callId, speaker: "assistant", sequence: sequenceNumber, text: assistantTurnText }
        }).catch((err) => console.error("[MediaBridge] DB write error:", (err as Error).message));
        sessionStore.append(callId, `Agent: ${assistantTurnText}`);
        const totalMs = Date.now() - utteranceReceivedAt;
        const playbackMs = firstAudioAtMs > 0 ? totalMs - firstAudioAtMs : totalMs;
        convo(
          `\n┌─[AGENT]──────────────────────────────────────────────────\n` +
          `│ "${assistantTurnText}"\n` +
          `│ sentences=${spokenSentences.length} aborted=${response.aborted} endRequested=${endCallRequested}\n` +
          `│ perceivedResponse=${firstAudioAtMs > 0 ? firstAudioAtMs + "ms" : "n/a"} ` +
          `playback=${playbackMs}ms turnTotal=${totalMs}ms\n` +
          `└──────────────────────────────────────────────────────────`
        );
      } else if (response.aborted && cutText) {
        // No sentence finished, but part of one was heard: the AI's memory
        // gets it; nothing is written to the saved transcript (as before).
        conversationHistory.push({ role: "assistant", content: cutText });
      } else if (response.aborted) {
        convo(`[AGENT] Reply aborted (barge-in) — nothing persisted`);
      } else {
        convo(`[AGENT] Empty reply from LLM (no spoken sentences, no fullReply)`);
      }

      // An "okay"/"yes" said over the reply's closing question answered it:
      // take it as the candidate's reply instead of waiting for another one.
      // (Set by handleTranscriptFragment while this reply was playing.)
      const ack = ackDuringReply as { text: string; at: number } | null;
      if (
        !response.aborted &&
        !endCallRequested &&
        ack &&
        /\?\s*$/.test(assistantTurnText) &&
        ack.at >= speechStartedAt &&
        !pendingUtterance.trim()
      ) {
        pendingUtterance = ack.text;
        log(`[MediaBridge] "${ack.text}" was said over the closing question — taking it as the answer`);
      }
      ackDuringReply = null;

      if (!response.aborted) {
        resetSilenceTimer();
      }

      if (endCallRequested && !response.aborted) {
        log(`[MediaBridge] LLM requested end-of-call — hanging up in 1500ms`);
        setTimeout(() => { void endCall("completed"); }, 1500);
      }
    } catch (err) {
      const e = err as Error & { name?: string };
      const expectedAbort =
        response.aborted ||
        e?.name === "AbortError" ||
        (e.message ?? "").toLowerCase().includes("abort");
      if (!expectedAbort) {
        console.error("[MediaBridge] Turn processing error:", e.message);
      }
    } finally {
      if (llmStallTimer) clearTimeout(llmStallTimer);
      llmStallTimer = null;
      if (activeResponse === response) activeResponse = null;
      if (!isClosed) phase = "listening";

      if (pendingUtterance.trim() && !isClosed && !isTerminating && !utteranceTimer) {
        const merged = pendingUtterance.trim();
        pendingUtterance = "";
        log(`[MediaBridge] Processing merged barge-in continuation: "${merged}"`);
        await processUserUtterance(merged);
      }
    }
  }

  // ─── Stuck-speech-start watchdog ──────────────────────────────────────────
  // Clears candidateSpeaking when a speech-start produced no candidate word.
  // The window is generous relative to Sarvam's own end-of-speech emission
  // (~640ms) so a real speaker is never cut: if ANY transcript arrived after the
  // speech-start, the flag is left exactly as-is and the normal turn logic runs
  // unchanged. Only the "VAD fired, nothing followed" case is corrected.
  const SPEAKING_WATCHDOG_MS = 2500;
  function armSpeakingWatchdog(): void {
    if (speakingWatchdogTimer) clearTimeout(speakingWatchdogTimer);
    const armedAt = Date.now();
    speakingWatchdogTimer = setTimeout(() => {
      speakingWatchdogTimer = null;
      if (isClosed || isTerminating) return;
      if (!candidateSpeaking) return;
      // A real speaker produced a word after the speech-start — leave alone.
      if (lastVoiceAt > armedAt || lastTranscriptAt > armedAt) return;
      log(
        `[MediaBridge] Speech-start produced no transcript in ${SPEAKING_WATCHDOG_MS}ms — ` +
        `clearing stuck candidateSpeaking (was holding the turn open)`
      );
      candidateSpeaking = false;
    }, SPEAKING_WATCHDOG_MS);
  }

  // Remember the sentence that was playing when the candidate cut in, and for
  // how long it had played. Called just before a reply is stopped.
  function noteCutPoint(response: ActiveResponse): void {
    if (response.aborted || response.cut) return;
    const sentence = response.speakingSentence;
    if (!sentence || response.firstAudioSentAt <= 0) return;
    response.cut = { sentence, heardMs: Date.now() - response.firstAudioSentAt };
  }

  // What the candidate heard of a reply that was cut off, as text for the AI's
  // memory: the cut sentence up to the cut ("…hiring for an—"), the whole
  // sentence if it had practically finished, or "" when nothing worth keeping.
  // Skipped when the agent had barely begun (the candidate was still finishing
  // their own answer — that reply is dropped and redone, as before).
  function describeCut(response: ActiveResponse, finishedSentences: number): string {
    const cut = response.cut;
    if (!cut || pendingFromContinuationBargeIn) return "";
    if (finishedSentences === 0 && cut.heardMs < CONTINUATION_BARGE_MS) return "";
    const msPerChar = spokenChars >= 40 ? spokenMs / spokenChars : 65;
    const heard = heardPrefix(cut.sentence, cut.heardMs, msPerChar);
    if (heard.whole) return cut.sentence;
    return heard.prefix ? `${heard.prefix}—` : "";
  }

  function cancelBargeConfirm(): void {
    if (bargeConfirmTimer) {
      clearInterval(bargeConfirmTimer);
      bargeConfirmTimer = null;
    }
  }

  // Sarvam heard the candidate start speaking over the agent. Instead of
  // stopping at once, keep talking until we know it is more than "okay":
  //   - the candidate has spoken BARGE_CONFIRM_VOICE_MS at their own volume, or
  //   - no words have come back within BARGE_CONFIRM_WAIT_MS (Sarvam returns a
  //     short word like "okay" about 0.5 s after it hears it start; anything
  //     slower is a longer sentence).
  // If the words come back first, handleTranscriptFragment decides: an
  // acknowledgement is ignored (agent never stopped), anything else stops it.
  function beginBargeConfirm(reason: string): void {
    if (!activeResponse || activeResponse.aborted) return;
    if (env.BARGE_CONFIRM_VOICE_MS <= 0) {
      bargeInCurrentResponse(reason);
      return;
    }
    if (bargeConfirmTimer) return; // already waiting on this utterance
    const forResponse = activeResponse;
    const startedAt = Date.now();
    const transcriptsBefore = lastTranscriptAt;
    // Sarvam signals speech-start ~0.35 s after the first sound, so count the
    // candidate's voice from a little before the signal.
    const voiceFrom = startedAt - 400;
    const gateUsable = nearFieldGate?.isCalibrated() === true;
    convo(`[STT] Candidate started talking over the agent (${reason}) — checking whether it is only an acknowledgement`);
    bargeConfirmTimer = setInterval(() => {
      // Only ever acts on the reply it started on.
      if (isClosed || isTerminating || activeResponse !== forResponse || forResponse.aborted) {
        cancelBargeConfirm();
        return;
      }
      // Words already came back and were handled (acknowledgement ignored, or
      // the agent already stopped) — nothing left to decide.
      if (lastTranscriptAt > transcriptsBefore) {
        cancelBargeConfirm();
        return;
      }
      const waited = Date.now() - startedAt;
      const voiceMs = gateUsable && nearFieldGate ? nearFieldGate.candidateVoiceMsSince(voiceFrom) : 0;
      if (gateUsable && voiceMs >= env.BARGE_CONFIRM_VOICE_MS) {
        cancelBargeConfirm();
        bargeInCurrentResponse(`${reason}; candidate kept talking (${voiceMs}ms of voice)`);
        return;
      }
      if (waited >= env.BARGE_CONFIRM_WAIT_MS) {
        cancelBargeConfirm();
        // With the filter calibrated and almost no candidate voice heard, the
        // sound was not them (echo, a noise, a voice behind them): keep talking.
        if (gateUsable && voiceMs < 120) {
          convo(`[STT] Speech-start not backed by the candidate's voice (${voiceMs}ms) — agent keeps talking`);
          return;
        }
        bargeInCurrentResponse(`${reason}; no short word came back within ${waited}ms`);
      }
    }, 50);
  }

  function bargeInCurrentResponse(reason: string, countAsInterruption = true): void {
    if (!activeResponse) return;
    if (echoRecheckTimer) { clearTimeout(echoRecheckTimer); echoRecheckTimer = null; }
    cancelBargeConfirm();
    if (countAsInterruption) interruptionCount++;
    log(`[MediaBridge] Barge-in detected: ${reason} → aborting LLM + TTS, clearing Plivo audio`);
    noteCutPoint(activeResponse);
    activeResponse.aborted = true;
    activeResponse.llmAbort.abort();
    activeResponse.ttsAbort.abort();
    log(`[MediaBridge] Old LLM aborted`);
    log(`[MediaBridge] Old TTS aborted`);
    clearSpeculation();
    clearPlivoAudio();
    phase = "interrupted";
    armBargeRecovery();
  }

  // ─── Barge-in recovery ────────────────────────────────────────────────────
  // A barge-in aborts the LLM + TTS and leaves the turn to be re-fired by the
  // candidate's words. When the barge came from a VAD speech-start that never
  // produced a transcript, those words never arrive: pendingUtterance stays
  // empty, so fireTurnIfReady early-returns and the aborted turn's finally block
  // (which also requires pendingUtterance) re-processes nothing. The agent goes
  // silent for the rest of the call.
  //
  // This re-arms the EXISTING post-welcome check-in — same prompt, same
  // POST_WELCOME_CHECKIN_MS window — but ONLY when the barge produced no
  // candidate speech and no new turn started. A normal barge-in (which always
  // yields a transcript) cancels this before it fires, so ordinary call
  // behaviour is untouched.
  function armBargeRecovery(): void {
    if (bargeRecoveryTimer) clearTimeout(bargeRecoveryTimer);
    const armedAt = Date.now();
    bargeRecoveryTimer = setTimeout(() => {
      bargeRecoveryTimer = null;
      if (isClosed || isTerminating || isAnnouncement) return;
      // Real barge-in: the candidate spoke, normal flow owns the turn.
      if (lastVoiceAt > armedAt || pendingUtterance.trim()) return;
      // A reply is already in flight or being spoken — nothing to recover.
      if (activeResponse || phase !== "listening") return;
      log(
        `[MediaBridge] Barge-in produced no candidate speech — re-arming check-in ` +
        `so the agent doesn't stay silent for the rest of the call`
      );
      // Allow the one-shot check-in to run again for this recovery.
      checkInFired = false;
      armCheckInTimer();
    }, POST_WELCOME_CHECKIN_MS);
  }

  // ─── Silent-abort replay ──────────────────────────────────────────────────
  // A Sarvam speech-start while the reply is being prepared throws that reply
  // away so the candidate's resumed words can be answered as one turn. When no
  // words follow (a sound, a breath, a voice behind them), nothing re-fires the
  // turn: the agent sat silent until the candidate spoke again. This waits for
  // the candidate to really be quiet and, if no words came, answers their last
  // turn again. Real words cancel it (the normal turn flow owns the reply).
  const SILENT_ABORT_REPLAY_FIRST_CHECK_MS = 1500;
  const SILENT_ABORT_REPLAY_RECHECK_MS = 400;
  function armSilentAbortReplay(turnText: string): void {
    if (silentAbortReplayTimer) clearTimeout(silentAbortReplayTimer);
    const abortedAt = Date.now();
    const check = (): void => {
      silentAbortReplayTimer = null;
      if (isClosed || isTerminating || isAnnouncement) return;
      // Words arrived after the abort, or a new reply is under way.
      if (lastTranscriptAt > abortedAt || lastVoiceAt > abortedAt || pendingUtterance.trim()) return;
      if (activeResponse && !activeResponse.aborted) return;

      const waited = Date.now() - abortedAt;
      const stillTalking =
        candidateSpeaking &&
        !(nearFieldGate?.isCalibrated() && nearFieldGate.msSinceCandidateVoice() > CANDIDATE_VOICE_STALE_MS);
      if (activeResponse || phase !== "listening" || utteranceTimer || stillTalking) {
        if (waited < SARVAM_SPEAKING_HOLD_CAP_MS) {
          silentAbortReplayTimer = setTimeout(check, SILENT_ABORT_REPLAY_RECHECK_MS);
          return;
        }
        // Still unclear after the hold cap — fall back to the check-in.
        resetSilenceTimer();
        armBargeRecovery();
        return;
      }

      // Only replay if the candidate's turn is still the last thing said.
      const last = conversationHistory[conversationHistory.length - 1];
      if (!last || last.role !== "user") return;
      candidateSpeaking = false;
      log(`[MediaBridge] Speech-start produced no words ${waited}ms after aborting the reply — answering "${turnText}" again`);
      convo(`[TURN] Reply was dropped for a sound that had no words — answering the candidate's last turn again`);
      void processUserUtterance(turnText, false, true);
    };
    silentAbortReplayTimer = setTimeout(check, SILENT_ABORT_REPLAY_FIRST_CHECK_MS);
  }

  // ─── Eager-LLM speculation ────────────────────────────────────────────────
  // While the end-of-turn silence window is still counting, generate the reply
  // in the background so the LLM's first-token latency overlaps the wait
  // instead of stacking after it. NOTHING is ever played early: sentences are
  // buffered in memory and only released by processUserUtterance once
  // fireTurnIfReady confirms the candidate is done AND the fired utterance
  // exactly matches the text this speculation answered. Any new candidate
  // speech restarts the speculation with the fuller text; a mismatch at
  // turn-fire aborts it and falls back to the normal live LLM call.
  function startSpeculation(): void {
    if (!eagerLlmEnabled || isClosed || isTerminating) return;
    if (phase !== "listening" || activeResponse) return;
    const utterance = pendingUtterance.trim();
    if (!utterance || !creds.llm.apiKey) return;
    // Churn cap. This runs on EVERY STT fragment, and each new fragment aborts
    // the in-flight speculation and starts another — every one having already
    // paid a full Gemini prefill (~2900 prompt tokens). Production logs show
    // "0 sentence(s) buffered" essentially every time, so the restarts buy
    // nothing measurable while costing a request each. The FIRST speculation
    // carries the entire observed head start and is never blocked here, so reply
    // latency is unchanged.
    if (speculationsThisTurn >= env.EAGER_LLM_MAX_PER_TURN) {
      return;
    }
    if (speculation) {
      if (speculation.utterance === utterance) return;
      speculation.abort.abort();
      speculation = null;
    }
    speculationsThisTurn++;
    const abort = new AbortController();
    const spec: EagerSpeculation = {
      utterance,
      historyLen: conversationHistory.length,
      abort,
      sentences: [],
      consumer: null,
      settled: Promise.resolve(""),
      failed: false,
      startedAt: Date.now()
    };
    spec.settled = (async () => {
      try {
        // Same one-time KB fold processUserUtterance does — shared promise, so
        // whichever path gets here first performs it and the other simply awaits
        // the SAME completion instead of skipping a half-finished fold.
        await applyKnowledgeOnce();
        const HISTORY_WINDOW = 30;
        const history: ConversationMessage[] = [
          ...conversationHistory,
          { role: "user", content: utterance }
        ];
        const windowed =
          history.length > HISTORY_WINDOW ? history.slice(-HISTORY_WINDOW) : history;
        return await geminiLlmService.streamNextTurn(
          agent.systemPrompt,
          windowed,
          agent.llmModel,
          agent.llmTemperature,
          Math.max(120, agent.llmMaxTokens),
          (sentence) => {
            if (abort.signal.aborted) return;
            if (spec.consumer) spec.consumer(sentence);
            else spec.sentences.push(sentence);
          },
          creds.llm.apiKey,
          abort.signal,
          agent.language
        );
      } catch {
        spec.failed = true;
        return "";
      }
    })();
    speculation = spec;
    convo(
      `[LLM] Eager speculation started during silence window: ` +
      `"${utterance.slice(0, 60)}${utterance.length > 60 ? "…" : ""}"`
    );
  }

  // Claim the speculation at turn-fire. Always detaches it; aborts it unless
  // it answered EXACTLY the utterance being processed against the SAME
  // history (continuation turns rewrite history, so they never reuse one).
  function takeMatchingSpeculation(utterance: string, continuation: boolean): EagerSpeculation | null {
    const spec = speculation;
    speculation = null;
    if (!spec) return null;
    const usable =
      !continuation &&
      !spec.failed &&
      spec.utterance === utterance.trim() &&
      spec.historyLen === conversationHistory.length;
    if (!usable) {
      spec.abort.abort();
      convo(
        `[LLM] Eager speculation discarded (` +
        (continuation ? "continuation turn" : spec.failed ? "speculation failed" : "utterance/history changed") +
        `) — falling back to live LLM call`
      );
      return null;
    }
    return spec;
  }

  function clearSpeculation(): void {
    if (speculation) {
      speculation.abort.abort();
      speculation = null;
    }
  }

  function candidateCouldHearAgent(): boolean {
    if (!activeResponse) return false;
    if (phase !== "speaking") return false;
    return activeResponse.firstAudioSentAt > 0;
  }

  // A short acknowledgement that is a complete answer on its own. The whole
  // utterance must be short — matching only the TAIL would wrongly fast-path a
  // long answer that happens to end with "...yes".
  function isShortConfirmation(text: string): boolean {
    const t = text.trim().toLowerCase();
    if (!t || countWords(t) > 5) return false;
    return /^(yes|no|ok|okay|yeah|yep|yup|nope|sure|done|right|correct|exactly|alright|ready)\b/i.test(t)
      || /\b(that's it|that's all|that is all|no more|i'm done|i am done|i'm ready|i am ready)\b/i.test(t);
  }

  // Function/mid-thought words — if an utterance ends on one of these, the
  // candidate is grammatically not finished, no matter what punctuation says.
  const MID_THOUGHT_TAIL = /\b(and|so|but|or|because|if|when|then|that|the|a|an|i|we|you|he|she|it|to|of|in|on|at|for|like|with|as|from|by|about|into|onto|over|under|my|our|your|their|his|her|its|am|is|are|was|were|be|been|being|do|does|did|have|has|had|will|would|should|could|can|may|might|must)$/i;

  // True only when the utterance looks like a finished thought.
  function looksComplete(text: string): boolean {
    const t = text.trim().toLowerCase();
    if (!t) return false;
    if (isShortConfirmation(t)) return true;
    if (!/[.!?]$/.test(t) || countWords(t) < 3) return false;
    // Deepgram's smart_format adds a period even mid-sentence ("I'm with.").
    // If the last real word is a function/mid-thought word, it is NOT complete.
    const lastWord = t.replace(/[.!?]+$/g, "").trim().split(/\s+/).pop() ?? "";
    if (MID_THOUGHT_TAIL.test(lastWord)) return false;
    return true;
  }

  // ─── Constant end-of-turn detection ──────────────────────────────────────
  // Per the enterprise turn-taking spec there is NO short/medium/long
  // distinction: every answer uses the SAME silence window. This function
  // therefore returns one constant. fireTurnIfReady() re-checks the real
  // silence elapsed since the candidate's last word (lastVoiceAt), so this
  // value is just the cadence at which that check first runs. The previous
  // 0.35-3.2s answer-shape grace is what made a candidate's normal ~1s
  // thinking pause end the turn early — the agent then talked over them.
  function getEndOfTurnGraceMs(
    _text: string,
    _speechFinal: boolean,
    _answeringQuestion: boolean
  ): number {
    return END_OF_TURN_SILENCE_MS;
  }

  // Arm (or re-arm) the end-of-turn timer. When it fires, fireTurnIfReady
  // decides whether the candidate has actually stopped.
  function armTurnTimer(graceMs: number): void {
    if (utteranceTimer) clearTimeout(utteranceTimer);
    utteranceTimer = setTimeout(fireTurnIfReady, graceMs);
  }

  // Called when the grace timer expires. The ONLY end-of-turn signal is
  // continuous silence since the candidate's last word (lastVoiceAt). Every
  // interim/final transcript word refreshes lastVoiceAt, so a pause shorter
  // than END_OF_TURN_SILENCE_MS keeps the turn open and the agent keeps
  // listening. Crucially, line noise and agent echo never produce candidate
  // words, so they can no longer hold the turn open — this is what fixes the
  // multi-second "late reply" (the old VAD-stuck hold could stall a turn up to
  // 7s while Deepgram's VAD fired on background noise).
  function fireTurnIfReady(): void {
    utteranceTimer = null;
    if (isClosed || isTerminating || !pendingUtterance.trim()) return;

    // A reply that was just stopped is still shutting down (a few ms). Let it
    // finish first so the two turns never overlap — with a short silence wait
    // the next turn can otherwise be ready before the old one has unwound.
    if (activeResponse && activeResponse.aborted) {
      utteranceTimer = setTimeout(fireTurnIfReady, 40);
      return;
    }

    // Sarvam streams no interim words, so lastVoiceAt cannot see a candidate
    // who PAUSED and then RESUMED mid-answer (e.g. "...JavaScript library"
    // [1.4s pause] "...used for single-page apps"). Sarvam's speech-start VAD
    // CAN see it: while it reports the candidate is speaking again, hold the
    // turn so the resumed speech is never cut off and the agent never talks
    // over them. Capped so a stuck speech-start cannot freeze the turn.
    // Sarvam's speech-start is a remote guess. If the gate knows the
    // candidate's level and has not heard their own voice for a while, whoever
    // Sarvam heard was not the candidate (a voice behind them, line noise) —
    // do not let it hold a finished turn open for up to 12 seconds.
    if (
      candidateSpeaking &&
      nearFieldGate?.isCalibrated() &&
      nearFieldGate.msSinceCandidateVoice() > CANDIDATE_VOICE_STALE_MS
    ) {
      log(`[MediaBridge] Speech-start not backed by the candidate's own voice (${Math.round(nearFieldGate.msSinceCandidateVoice())}ms since it was last heard) — not holding the turn`);
      candidateSpeaking = false;
    }
    if (agent.sttProvider === "sarvam" && candidateSpeaking) {
      const sinceVoiceNow = lastVoiceAt > 0 ? Date.now() - lastVoiceAt : 0;
      if (sinceVoiceNow < SARVAM_SPEAKING_HOLD_CAP_MS) {
        log(`[MediaBridge] Turn-end held — Sarvam VAD: candidate still speaking (${sinceVoiceNow}ms since last transcript)`);
        utteranceTimer = setTimeout(fireTurnIfReady, 400);
        return;
      }
    }

    // Pick the silence window by INTENT, not grammar. Only a short confirmation
    // ("yes", "okay", "done") gets the snappy COMPLETE window — a fast reply
    // feels natural there. EVERY substantive answer gets the patient INCOMPLETE
    // window so a candidate who pauses 1-2s mid-thought is never chopped: the
    // teacher waits for the student to finish. (A finished-sounding sentence is
    // no longer fast-pathed — candidates routinely end a clause with "." then
    // keep going.) Any new word refreshes lastVoiceAt and the candidate keeps
    // the floor; for Sarvam the VAD speech-start hold above also keeps it open.
    const isConfirm = isShortConfirmation(pendingUtterance);
    const silenceNeeded = isConfirm ? END_OF_TURN_SILENCE_MS : END_OF_TURN_SILENCE_INCOMPLETE_MS;

    const sinceVoice = lastVoiceAt > 0 ? Date.now() - lastVoiceAt : Number.POSITIVE_INFINITY;
    if (sinceVoice < silenceNeeded) {
      log(`[MediaBridge] Turn-end held — candidate spoke ${sinceVoice}ms ago (< ${silenceNeeded}ms silence, ${isConfirm ? "confirmation" : "answer"})`);
      utteranceTimer = setTimeout(fireTurnIfReady, silenceNeeded - sinceVoice + 30);
      return;
    }

    const full = pendingUtterance;
    pendingUtterance = "";
    candidateSpeaking = false;
    // New turn starts now — reset the per-turn speculation budget.
    speculationsThisTurn = 0;
    const continuation = pendingFromContinuationBargeIn;
    pendingFromContinuationBargeIn = false;
    log(`[MediaBridge] End-of-turn (${silenceNeeded}ms continuous silence, ${isConfirm ? "confirmation" : "answer"}, ${continuation ? "continuation" : "new turn"}): "${full}"`);
    void processUserUtterance(full, continuation);
  }

  // Called for EVERY Deepgram result — interim AND final. Interim hypotheses
  // stream every ~100-300ms while the candidate is actually speaking, so they
  // are what keeps the silence window open across natural sentence-to-sentence
  // pauses (Deepgram only emits a *final* every few seconds during continuous
  // speech — too sparse to anchor a 1.5s window on its own). Agent echo and
  // welcome-message bleed are filtered so the agent's own voice can never
  // refresh the window or be mistaken for the candidate.
  function noteVoiceActivity(transcript: string): void {
    if (isClosed || isTerminating) return;
    const text = transcript.trim();
    if (text.length <= 1) return;
    if (welcomeStreaming) return;
    if (
      lastSpeechEndedAt > 0 &&
      Date.now() - lastSpeechEndedAt < POST_SPEECH_ECHO_GUARD_MS &&
      isLikelyAgentEcho(text)
    ) {
      return;
    }
    if (isLikelyAgentEcho(text)) return;
    lastVoiceAt = Date.now();
    // Any confirmed candidate word resets the hangup-on-silence anchor too.
    // Critical for Deepgram which streams interims every ~300ms — without
    // this, a 25s candidate answer with no `final` could trigger silence-
    // timeout even though the candidate has been audibly talking the whole
    // time. Cheap: just bumps a number, no new timer churn.
    silenceAnchorAt = Date.now();
  }

  // A short fragment is treated as a voice or sound BEHIND the candidate (and
  // dropped) only when the gate is sure on both counts: almost none of it was
  // at the candidate's own volume, and its loudest moment was well below their
  // level. Production example: "Hmm" at -46dB / 0ms and "Hello" at -42.6dB /
  // 20ms against a -29dB candidate held a finished turn open for ~3s. A real
  // quiet "Okay" (80ms, 6.5dB below) still passes.
  const QUIET_FRAGMENT_MAX_WORDS = 2;
  const QUIET_FRAGMENT_MAX_VOICE_MS = 60;
  const QUIET_FRAGMENT_MIN_DB_BELOW = 10;

  function handleTranscriptFragment(
    transcript: string,
    metadata: { isFinal?: boolean; speechFinal?: boolean; noteVoice?: boolean } = {}
  ): void {
    const text = transcript.trim();
    if (!text || isClosed) return;

    convo(
      `[STT] Fragment from ${agent.sttProvider}: "${text}" ` +
      `(phase=${phase}, welcomeStreaming=${welcomeStreaming}, ` +
      `isFinal=${metadata.isFinal ?? "-"}, speechFinal=${metadata.speechFinal ?? "-"})`
    );
    // How loud were the words just transcribed, next to the candidate's own
    // level? Tells a candidate's answer from a voice or sound behind them.
    let fragmentVoiceMs: number | null = null;
    let quietBackground = false;
    if (nearFieldGate && metadata.isFinal !== false) {
      const seg = nearFieldGate.takeSegment();
      const cutoff = nearFieldGate.getCutoffDb();
      const candidateLevelDb = nearFieldGate.getStats().candidateLevelDb;
      if (cutoff !== null) fragmentVoiceMs = seg.candidateVoiceMs;
      convo(
        `[FILTER] "${text.slice(0, 30)}" — loudest ${seg.peakDb}dB, ` +
        (cutoff === null
          ? "candidate level not learned yet"
          : `candidate level ${candidateLevelDb}dB, cutoff ${cutoff}dB, ` +
            `${seg.candidateVoiceMs}ms at candidate volume, ${seg.silencedVoiceMs}ms of quieter voice silenced`)
      );
      quietBackground =
        cutoff !== null &&
        candidateLevelDb !== null &&
        countWords(text) <= QUIET_FRAGMENT_MAX_WORDS &&
        seg.candidateVoiceMs < QUIET_FRAGMENT_MAX_VOICE_MS &&
        seg.peakDb < candidateLevelDb - QUIET_FRAGMENT_MIN_DB_BELOW;
    }

    // Dropped BEFORE it counts as the candidate's voice, so it can neither keep
    // the turn open nor join (and so restart) the candidate's answer.
    if (quietBackground) {
      log(`[MediaBridge] Quiet background fragment dropped: "${text}"`);
      convo(`[STT] DROPPED (background voice — ${fragmentVoiceMs}ms at candidate volume, well below their level): "${text}"`);
      return;
    }
    if (metadata.noteVoice) noteVoiceActivity(text);

    if (
      lastSpeechEndedAt > 0 &&
      Date.now() - lastSpeechEndedAt < POST_SPEECH_ECHO_GUARD_MS &&
      isLikelyAgentEcho(text)
    ) {
      log(`[MediaBridge] Post-speech echo dropped: "${text}"`);
      convo(`[STT] DROPPED (post-speech echo +${Date.now() - lastSpeechEndedAt}ms): "${text}"`);
      return;
    }

    if (text.length <= 1) {
      convo(`[STT] DROPPED (single-char noise): "${text}"`);
      return;
    }

    if (isStuckRepetitionLoop(text)) {
      convo(`[STT] DROPPED (stuck-repetition loop, STT decoder noise): "${text.slice(0, 80)}…"`);
      return;
    }

    const rawWordCount = text.trim().split(/\s+/).filter(Boolean).length;
    if (rawWordCount > RAW_TRANSCRIPT_MAX_WORDS) {
      convo(`[STT] DROPPED (raw fragment ${rawWordCount} words > ${RAW_TRANSCRIPT_MAX_WORDS}, hallucination): "${text.slice(0, 80)}…"`);
      return;
    }

    if (isTerminating) {
      log(`[MediaBridge] Ignoring fragment during termination: "${text}"`);
      return;
    }

    const n = normalize(text);
    const now = Date.now();

    if (n && n === lastTranscriptNormalized && now - lastTranscriptAt <= DUPLICATE_STT_WINDOW_MS) {
      log(`[MediaBridge] Duplicate STT fragment dropped: "${text}"`);
      return;
    }
    lastTranscriptNormalized = n;
    lastTranscriptAt = now;

    log(`[MediaBridge] STT final transcript: "${text}"`);
    cancelCheckInTimer();

    if (welcomeStreaming) {
      log(`[MediaBridge] Transcript during welcome — dropped (likely echo): "${text}"`);
      convo(`[STT] DROPPED (welcome streaming, treated as echo): "${text}"`);
      return;
    }

    if (isLikelyAgentEcho(text)) {
      log(`[MediaBridge] Agent echo — dropped: "${text}"`);
      convo(`[STT] DROPPED (agent echo, word-overlap match): "${text}"`);
      return;
    }

    // A speech-start during "thinking" was held back because the turn being
    // answered was only a "yes"/"okay". These are the words that followed:
    // another acknowledgement ("Yes… hmm, yes") keeps the reply already being
    // prepared; anything with content replaces it with one merged turn.
    if (ackHoldActive) {
      ackHoldActive = false;
      if (activeResponse && !activeResponse.aborted) {
        if (isBackchannel(text) || isShortConfirmation(text)) {
          candidateSpeaking = false;
          convo(`[STT] More acknowledgement while the reply is prepared — keeping the reply: "${text}"`);
          return;
        }
        bargeInCurrentResponse(`Candidate kept talking after "${inflightTurnText}": "${text}"`, false);
        pendingFromContinuationBargeIn = true;
        pendingUtterance = pendingUtterance ? `${pendingUtterance} ${text}` : text;
        candidateSpeaking = !(metadata.speechFinal ?? false);
        armTurnTimer(getEndOfTurnGraceMs(pendingUtterance, metadata.speechFinal ?? false, candidateAnsweringQuestion));
        return;
      }
    }

    // Agent thinking, or speaking but no audio has reached candidate yet:
    // buffer instead of aborting — barge-in must wait for real agent audio.
    if (phase === "thinking" || (phase === "speaking" && !candidateCouldHearAgent())) {
      pendingUtterance = pendingUtterance ? `${pendingUtterance} ${text}` : text;
      log(`[MediaBridge] Buffered (phase=${phase}, no audio out yet): "${pendingUtterance}"`);
      return;
    }

    // "okay" / "hmm" / "yes" / "haan" over the agent's reply is a listener
    // acknowledging, not an interruption: the agent keeps talking and the
    // words do not become a turn. (If it landed on the reply's closing
    // question, processUserUtterance takes it as the answer.)
    if (
      activeResponse &&
      !activeResponse.aborted &&
      (phase === "speaking" || phase === "listening") &&
      isBackchannel(text)
    ) {
      cancelBargeConfirm();
      candidateSpeaking = false;
      ackDuringReply = { text, at: now };
      log(`[MediaBridge] Acknowledgement over the agent ("${text}") — agent keeps talking`);
      convo(`[STT] ACKNOWLEDGEMENT while agent talks — not an interruption, agent continues: "${text}"`);
      return;
    }

    // A lone word with little real voice behind it ("It's", "in") over the
    // agent is echo or line noise: keep talking. "No", "wait", "hello" and
    // other stop words still interrupt.
    if (
      activeResponse &&
      !activeResponse.aborted &&
      phase === "speaking" &&
      isStrayWord(text, fragmentVoiceMs)
    ) {
      cancelBargeConfirm();
      candidateSpeaking = false;
      convo(`[STT] STRAY WORD while agent talks (${fragmentVoiceMs}ms of voice) — ignored, agent continues: "${text}"`);
      return;
    }

    if (phase === "speaking") {
      const elapsedSinceFirstAudio = activeResponse ? now - activeResponse.firstAudioSentAt : 0;
      if (elapsedSinceFirstAudio < INTERRUPT_LOCKOUT_MS) {
        log(`[MediaBridge] Within ${INTERRUPT_LOCKOUT_MS}ms of first audio — ignoring as echo`);
        return;
      }
      // Mechanical noise floor: very short transcripts during agent speech can
      // be STT phantoms. The minimum word count is env-tunable (BARGE_MIN_WORDS)
      // — 1 = strictest (any single word aborts the agent). Agent-echo words are
      // already filtered above by isLikelyAgentEcho, so this only gates genuine
      // (non-echo) speech.
      const wc = countWords(text);
      if (wc < env.BARGE_MIN_WORDS) {
        log(`[MediaBridge] Sub-${env.BARGE_MIN_WORDS}-word transcript during speaking ("${text}") — phantom, not barging`);
        return;
      }
      // Continuation vs. true barge-in: if the candidate speaks within
      // CONTINUATION_BARGE_MS of the agent's first audio, the agent almost
      // certainly cut in on a candidate who was still answering — treat the
      // words as a continuation of their previous turn, not a new interruption.
      const isContinuation = elapsedSinceFirstAudio < CONTINUATION_BARGE_MS;
      if (isContinuation) {
        log(`[MediaBridge] Continuation (not barge-in): candidate resumed +${elapsedSinceFirstAudio}ms after first audio — "${text}"`);
        bargeInCurrentResponse(`Continuation +${elapsedSinceFirstAudio}ms: "${text}"`, false);
        pendingFromContinuationBargeIn = true;
      } else {
        bargeInCurrentResponse(`Candidate spoke (${wc} words) +${elapsedSinceFirstAudio}ms after first audio: "${text}"`, true);
      }
      pendingUtterance = pendingUtterance ? `${pendingUtterance} ${text}` : text;
      // speech_final=false means Deepgram finalised a chunk but the utterance
      // continues → the candidate is still talking.
      candidateSpeaking = !(metadata.speechFinal ?? false);
      armTurnTimer(getEndOfTurnGraceMs(pendingUtterance, metadata.speechFinal ?? false, candidateAnsweringQuestion));
      return;
    }

    resetSilenceTimer();

    pendingUtterance = pendingUtterance ? `${pendingUtterance} ${text}` : text;
    log(`[MediaBridge] STT accumulated: "${pendingUtterance}"`);

    const speechFinal = metadata.speechFinal ?? false;
    // The transcript itself signals whether the utterance is still going:
    // speech_final=false = mid-utterance, speech_final=true = Deepgram's
    // endpointer says it ended.
    candidateSpeaking = !speechFinal;
    armTurnTimer(getEndOfTurnGraceMs(pendingUtterance, speechFinal, candidateAnsweringQuestion));
    // Eager-LLM: think about the reply DURING the silence window we just
    // armed. Buffered silently; released only if this utterance fires as-is.
    startSpeculation();
  }

  // Deepgram VAD: the candidate has been silent for utterance_end_ms. This is
  // the RELIABLE "candidate stopped" signal — it tracks real speech, not
  // transcript delivery. Make it the primary turn-end trigger.
  function handleUtteranceEnd(): void {
    if (isClosed || isTerminating) return;
    candidateSpeaking = false;
    if (!pendingUtterance.trim() || phase !== "listening" || activeResponse) return;
    // Deepgram VAD confirms real silence. fireTurnIfReady still verifies the
    // full END_OF_TURN_SILENCE_MS window against lastVoiceAt before firing, so
    // this is only a prompt re-check — never an independent (variable) settle.
    log(`[MediaBridge] UtteranceEnd — candidate stopped (VAD); re-checking turn`);
    // Never check later than the shortest silence wait: with the wait at 0, a
    // finished "yes"/"okay" goes to the AI the moment its words arrive.
    armTurnTimer(Math.min(150, END_OF_TURN_SILENCE_MS));
  }

  function handleSpeechStarted(): void {
    if (isClosed || isTerminating) return;
    log(`[MediaBridge] STT speech started`);
    lastSpeechStartAt = Date.now();
    cancelCheckInTimer();
    // Watchdog for a speech-start that never produces a transcript (Sarvam
    // firing on line noise or the agent's echo). candidateSpeaking is only ever
    // cleared by handleUtteranceEnd or by a turn actually firing, so a stuck
    // speech-start held the turn open for the full
    // SARVAM_SPEAKING_HOLD_CAP_MS (12s) of dead air. This clears the flag ONLY
    // when no candidate word arrived after the speech-start; a real speaker
    // always produces one (Sarvam emits after ~640ms of silence), so genuine
    // turns are untouched and no timing constant changes.
    armSpeakingWatchdog();

    if (welcomeStreaming) {
      log(`[MediaBridge] Speech-start during welcome — ignored (welcome is uninterruptible)`);
      return;
    }

    // Deepgram VAD: the candidate is talking right now. This holds the
    // end-of-turn timer (via fireTurnIfReady) until UtteranceEnd confirms they
    // stopped — even across multi-second Deepgram transcript-delivery gaps.
    candidateSpeaking = true;

    if (phase === "thinking") {
      // Sarvam emits no interim words, so VAD speech-start is the ONLY signal
      // that the candidate resumed talking. During "thinking" the agent has not
      // produced any audio yet (firstAudioSentAt === 0), so there is no agent
      // echo to cause a phantom — a speech-start here is the candidate genuinely
      // continuing their answer (e.g. they paused 1-2s mid-thought). Yield like
      // a teacher waiting for a student: abort the half-formed reply so we never
      // speak a stale line over them. The resumed words buffer and re-fire as
      // one complete turn (the partial answer is already in history for context).
      // Kill-switch: MEDIABRIDGE_SARVAM_BARGE_IN=0 restores the old buffer-only
      // behaviour. Deepgram speech-start stays informational (it fires on noise).
      if (
        agent.sttProvider === "sarvam" &&
        activeResponse &&
        !activeResponse.aborted &&
        process.env.MEDIABRIDGE_SARVAM_BARGE_IN !== "0"
      ) {
        // Sarvam's speech-start is a remote guess and fires on voices behind
        // the candidate and on line noise. The gate hears the line first: if
        // it knows the candidate's level and has not heard their own voice
        // lately, this is not them — keep the reply instead of throwing it away.
        if (
          nearFieldGate?.isCalibrated() &&
          nearFieldGate.msSinceCandidateVoice() > CANDIDATE_VOICE_STALE_MS
        ) {
          candidateSpeaking = false;
          log(`[MediaBridge] Sarvam speech-start during thinking not backed by the candidate's own voice (${Math.round(nearFieldGate.msSinceCandidateVoice())}ms since last heard) — keeping the reply`);
          convo(`[STT] Speech-start while the reply is prepared, but not at the candidate's volume — reply kept`);
          return;
        }
        // The turn being answered was only "yes"/"okay": candidates often say
        // it twice ("Okay… yes, yes"). Restarting the reply on every repeat
        // left them in silence for seconds, so let the words decide instead
        // (handleTranscriptFragment keeps or replaces the reply).
        if (isBackchannel(inflightTurnText) || isShortConfirmation(inflightTurnText)) {
          ackHoldActive = true;
          log(`[MediaBridge] Sarvam speech-start during thinking after "${inflightTurnText}" — waiting for the words before redoing the reply`);
          return;
        }
        log(`[MediaBridge] Sarvam speech-start during thinking — candidate resumed; aborting half-formed reply to answer their complete thought`);
        activeResponse.aborted = true;
        activeResponse.llmAbort.abort();
        activeResponse.ttsAbort.abort();
        // No clearPlivoAudio — nothing has reached the candidate yet.
        // If no words follow, answer the same turn again (never stay silent).
        armSilentAbortReplay(inflightTurnText);
        return;
      }
      log(`[MediaBridge] Speech-start during thinking — buffering (no abort)`);
      return;
    }

    if (phase === "speaking") {
      // Deepgram streams mid-speech transcripts → its barge-in is confirmed by
      // real candidate words (handleTranscriptFragment). VAD speech-start alone
      // is NOT used for Deepgram: it fired on line noise and on the agent's own
      // echo, cutting the agent off mid-question.
      //
      // Sarvam sends NO mid-speech transcript — only one transcript AFTER the
      // utterance ends, far too late to stop the agent. So for Sarvam, VAD
      // speech-start IS the barge-in signal, gated by a per-sentence protection
      // window that skips Sarvam's echo-phantom START_SPEECH. Set
      // MEDIABRIDGE_SARVAM_BARGE_IN=0 to disable if echo causes false barges.
      if (
        agent.sttProvider === "sarvam" &&
        activeResponse &&
        process.env.MEDIABRIDGE_SARVAM_BARGE_IN !== "0"
      ) {
        // Anchor the echo window on the CURRENT sentence's first audio when we
        // have it, else on the session-level "when did agent audio last go out"
        // clock. The old `: 0` fallback made every between-sentence echo look
        // like it arrived 0ms after the agent started speaking, which forced it
        // down the re-check path below and produced a self-barge-in on the
        // agent's own voice. Timing constants are unchanged.
        const elapsed = activeResponse.firstAudioSentAt > 0
          ? Date.now() - activeResponse.firstAudioSentAt
          : lastAgentAudioAt > 0
            ? Date.now() - lastAgentAudioAt
            : 0;
        if (elapsed > SARVAM_BARGE_PROTECT_MS) {
          log(`[MediaBridge] Sarvam VAD barge-in: speech-start +${elapsed}ms after first audio`);
          convo(`[STT] SARVAM BARGE-IN via VAD speech-start (+${elapsed}ms after first audio)`);
          beginBargeConfirm(`Sarvam VAD speech-start +${elapsed}ms`);
        } else {
          log(`[MediaBridge] Sarvam speech-start ignored — within ${SARVAM_BARGE_PROTECT_MS}ms echo-protection window (elapsed=${elapsed}ms)`);
          // We can't yet tell if this speech-start is the agent's own echo or a
          // real interruption that simply began early. Re-check just after the
          // echo window closes: a brief echo phantom will have ended by then
          // (handleUtteranceEnd clears candidateSpeaking), but a real candidate
          // is still talking. If so, barge in NOW — otherwise the cut waits for
          // Sarvam's full transcript (~1s later), so the agent talks over the
          // candidate for a noticeable beat.
          if (echoRecheckTimer) clearTimeout(echoRecheckTimer);
          const recheckIn = Math.max(0, SARVAM_BARGE_PROTECT_MS - elapsed) + 60;
          // Snapshot the moment we scheduled this re-check. The candidate counts
          // as "still speaking" ONLY if NEW evidence lands after this instant —
          // another speech-start, or a confirmed candidate word. Testing
          // `candidateSpeaking` alone was always true here, because
          // handleSpeechStarted sets it BEFORE the echo classification runs and
          // only handleUtteranceEnd clears it (which needs ~640ms of Sarvam
          // silence and so can never arrive inside a ~90ms re-check). That made
          // the re-check a guaranteed self-barge-in on the agent's own echo.
          const scheduledAt = Date.now();
          echoRecheckTimer = setTimeout(() => {
            echoRecheckTimer = null;
            if (isClosed || isTerminating) return;
            const freshSpeech =
              lastSpeechStartAt > scheduledAt || lastVoiceAt > scheduledAt;
            if (phase === "speaking" && freshSpeech && activeResponse && !activeResponse.aborted) {
              const el = activeResponse.firstAudioSentAt > 0 ? Date.now() - activeResponse.firstAudioSentAt : 0;
              log(`[MediaBridge] Sarvam VAD barge-in (post-echo-window re-check): still speaking +${el}ms after first audio`);
              convo(`[STT] SARVAM BARGE-IN via VAD still-speaking past echo window (+${el}ms)`);
              beginBargeConfirm(`Sarvam VAD still-speaking +${el}ms`);
            }
          }, recheckIn);
        }
        return;
      }
      log(`[MediaBridge] Speech-start during speaking — informational only (Deepgram barge-in requires a confirmed transcript)`);
      return;
    }

    // phase === "listening": candidateSpeaking is now true, so if the grace
    // timer fires fireTurnIfReady will hold the turn until UtteranceEnd. No
    // manual timer extension needed.
  }

  let sttReconnectAttempts = 0;
  const STT_MAX_RECONNECTS = 6;
  // Capped, backed-off STT reconnect. The old close handlers blindly retried
  // every 500ms forever, so a bad/expired STT key spun a ~2/sec reconnect storm
  // for the whole call. Cap the attempts and back off exponentially; after the
  // cap, give up (logged) instead of hammering the provider.
  function scheduleSttReconnect(): void {
    if (isClosed) return;
    sttWs = null;
    if (sttReconnectAttempts >= STT_MAX_RECONNECTS) {
      convo(`[STT] PERMANENTLY DOWN for ${agent.sttProvider} after ${STT_MAX_RECONNECTS} reconnect attempts — candidate audio will NOT be transcribed.`);
      console.error(`[MediaBridge] STT (${agent.sttProvider}) gave up after ${STT_MAX_RECONNECTS} reconnects`);
      return;
    }
    sttReconnectAttempts++;
    const delay = Math.min(500 * 2 ** (sttReconnectAttempts - 1), 8000);
    setTimeout(() => {
      if (!isClosed) connectStt();
    }, delay);
  }

  function connectStt(): void {
    if (isClosed) return;
    if (!creds.stt.apiKey) {
      console.warn(`[MediaBridge] ${agent.sttProvider} STT key missing — STT disabled`);
      convo(`[STT] DISABLED — no API key for ${agent.sttProvider}. Candidate audio will NOT be transcribed.`);
      return;
    }
    convo(`[STT] Connecting to ${agent.sttProvider} model=${agent.sttModel} lang=${agent.language}`);

    if (agent.sttProvider === "sarvam") {
      sttWs = sarvamSttService.startStreamingSession(
        creds.stt.apiKey,
        agent.sttModel,
        sarvamLangCode(agent.language),
        (transcript, isFinal, speechFinal) => {
          // Track words so the silence window is anchored on real speech, not
          // on noisy VAD events. For a final, handleTranscriptFragment notes the
          // voice itself — after checking it was not a quiet voice behind the
          // candidate, which must not count as the candidate still talking.
          if (isFinal || speechFinal) {
            handleTranscriptFragment(transcript, { isFinal, speechFinal, noteVoice: true });
          } else {
            noteVoiceActivity(transcript);
          }
        },
        (err) => console.error("[MediaBridge] Sarvam STT error:", err.message),
        () => {
          if (!isClosed) {
            log(`[MediaBridge] STT closed — scheduling reconnect`);
            scheduleSttReconnect();
          }
        },
        handleUtteranceEnd,
        handleSpeechStarted
      );
    } else {
      // Cartesia is the only non-Sarvam STT provider now (Deepgram removed).
      sttWs = cartesiaSttService.startStreamingSession(
        creds.stt.apiKey,
        agent.sttModel,
        (transcript, isFinal, speechFinal) => {
          // Track interim + final words so the 1.5s silence window is anchored
          // on real speech, not on noisy VAD events.
          noteVoiceActivity(transcript);
          if (isFinal || speechFinal) {
            handleTranscriptFragment(transcript, { isFinal, speechFinal });
          }
        },
        (err) => console.error("[MediaBridge] Cartesia STT error:", err.message),
        () => {
          if (!isClosed) {
            scheduleSttReconnect();
          }
        }
      );
    }
  }

  // STT and the eager Cartesia WS both need credentials, so they start the
  // moment credsReady settles — in parallel with the welcome, never before it.
  // The candidate is silent during the welcome, so STT coming up ~1s later is
  // invisible; every sentence still reuses the warm Cartesia socket.
  let cartesiaSession: CartesiaTtsSession | null = null;
  let sarvamSession: SarvamTtsSession | null = null;
  void credsReady.then(() => {
    if (isClosed) return;
    if (!credsResolved) {
      convo(`[STT] DISABLED — credential resolution failed for ${agent.sttProvider}. Candidate audio will NOT be transcribed.`);
      return;
    }
    // Announcement agents never listen — skip the STT connection entirely.
    if (!isAnnouncement) connectStt();
    if (agent.ttsProvider === "cartesia" && creds.tts.apiKey) {
      cartesiaSession = new CartesiaTtsSession(creds.tts.apiKey);
      void cartesiaSession.ensureOpen().catch((err) => {
        console.error(`[MediaBridge] Cartesia session pre-open failed: ${(err as Error).message}. ` +
          `Falling back to per-sentence WS.`);
        cartesiaSession = null;
      });
    }
    if (agent.ttsProvider === "sarvam" && creds.tts.apiKey) {
      const voiceId = agent.ttsVoiceId ?? creds.tts.defaultVoiceId ?? "";
      if (voiceId) {
        sarvamSession = new SarvamTtsSession(creds.tts.apiKey, {
          modelId: agent.ttsModel,
          voiceId,
          speedRate: agent.ttsSpeedRate,
          language: sarvamLangCode(agent.language),
          sampleRate: agent.ttsSampleRate
        });
        void sarvamSession.ensureOpen().catch((err) => {
          console.error(`[MediaBridge] Sarvam TTS session pre-open failed: ${(err as Error).message}. ` +
            `Falling back to REST synthesis.`);
          sarvamSession = null;
        });
      }
    }
  });

  if (agent.callTimeoutSeconds > 0) {
    callTimeoutTimer = setTimeout(() => {
      void wrapUpAndEndOnTimeLimit();
    }, agent.callTimeoutSeconds * 1000);
  }

  // Call time limit reached. A two-way call used to be cut off mid-sentence;
  // now it stops the current reply, says the agent's final message (or a short
  // default goodbye) and then hangs up. isTerminating blocks any new turn while
  // the goodbye plays, and a hard cap guarantees the line is released even if
  // TTS stalls. Announcement agents keep the old immediate behaviour.
  const TIME_LIMIT_GOODBYE = "We are out of time for this call. Thank you for your time, goodbye!";
  const TIME_LIMIT_WRAP_UP_CAP_MS = 12_000;

  async function wrapUpAndEndOnTimeLimit(): Promise<void> {
    if (isClosed) return;
    if (isAnnouncement || ws.readyState !== WebSocket.OPEN) {
      void endCall("timeout");
      return;
    }
    isTerminating = true;
    agentEndReason = "timeout";
    const hardStop = setTimeout(() => { void endCall("timeout"); }, TIME_LIMIT_WRAP_UP_CAP_MS);
    try {
      if (activeResponse) {
        activeResponse.aborted = true;
        activeResponse.llmAbort.abort();
        activeResponse.ttsAbort.abort();
        clearPlivoAudio();
      }
      const text = (agent.finalMessage ?? "").trim() || TIME_LIMIT_GOODBYE;
      log(`[MediaBridge] Call time limit (${agent.callTimeoutSeconds}s) reached — saying goodbye before hanging up`);
      phase = "speaking";
      rememberAgentSpeech(text);
      const result = await streamSentenceToPlivo(text, new AbortController().signal);
      if (result.bytesSent > 0) {
        sequenceNumber++;
        prisma.callTurn.create({
          data: { callId, speaker: "assistant", sequence: sequenceNumber, text }
        }).catch((err) => console.error("[MediaBridge] DB write error:", (err as Error).message));
        sessionStore.append(callId, `Agent: ${text}`);
        const playbackMs = Math.ceil(result.bytesSent / 8) + PLAYBACK_TAIL_MS + 300;
        await new Promise((resolve) => setTimeout(resolve, Math.min(playbackMs, TIME_LIMIT_WRAP_UP_CAP_MS)));
      }
    } catch (err) {
      console.error("[MediaBridge] Time-limit goodbye failed:", (err as Error).message);
    } finally {
      clearTimeout(hardStop);
      void endCall("timeout");
    }
  }

  // Plivo's Stream WS silently closes after periods of zero inbound/outbound
  // media (observed during long candidate thinking pauses on hard questions).
  // The bridge then reports endCall("disconnected") even though the candidate
  // is still on the line. Sending an inert checkpoint frame every 10s keeps
  // Plivo's idle watchdog satisfied without polluting the audio stream.
  const PLIVO_KEEPALIVE_INTERVAL_MS = 10_000;
  const plivoKeepaliveTimer = setInterval(() => {
    if (isClosed || ws.readyState !== WebSocket.OPEN) return;
    try {
      // Plivo's event is "checkPoint" (capital P) — this was "checkpoint", so
      // the frame was unrecognised and silently dropped and the idle-watchdog
      // protection this interval exists for never actually worked. The "ka"
      // name is explicitly ignored by the "played" handler below so the welcome
      // guard is unaffected.
      //
      // streamId is REQUIRED. Correcting only the event name made Plivo start
      // parsing the frame, which it then rejected every 10s with an
      // "incorrectPayload" event because the id was missing. Skip entirely until
      // the stream has announced its id — before that there is nothing to keep
      // alive anyway.
      if (!streamSid) return;
      ws.send(JSON.stringify({ event: "checkPoint", name: "ka", streamId: streamSid }));
    } catch {
      /* swallow — next interval retries, ws.close handler will clean up */
    }
  }, PLIVO_KEEPALIVE_INTERVAL_MS);

  async function endCall(reason: string): Promise<void> {
    if (isClosed) return;
    isClosed = true;
    phase = "ending";
    log(
      `[MediaBridge] Call ended: reason=${reason}, interruptions=${interruptionCount}, ` +
      `mediaEvents=${plivoMediaEventsReceived}, sttBytesForwarded=${sttBytesForwarded}B, ` +
      `welcomeSent=${welcomeSent}, checkInFired=${checkInFired}`
    );

    const transcriptLines = conversationHistory
      .map((m, i) => `  ${i + 1}. ${m.role === "assistant" ? "AGENT    " : m.role === "user" ? "CANDIDATE" : "SYSTEM   "}: ${m.content}`)
      .join("\n");
    convo(
      `\n══════════════════════════════════════════════════════════\n` +
      ` CALL ENDED — reason=${reason}\n` +
      ` call=${callId} agent="${agent.name}"\n` +
      ` providers: stt=${agent.sttProvider}/${agent.sttModel} llm=${credsResolved ? creds.llmProvider : "?"}/${agent.llmModel} tts=${agent.ttsProvider}/${agent.ttsModel}\n` +
      ` stats: mediaEvents=${plivoMediaEventsReceived} sttBytes=${sttBytesForwarded}B interruptions=${interruptionCount} ` +
      `welcomeSent=${welcomeSent} checkInFired=${checkInFired}\n` +
      ` ${describeGate(nearFieldGate)}\n` +
      ` final pending="${pendingUtterance.slice(0, 40)}"\n` +
      `── transcript (${conversationHistory.length} turns) ──\n` +
      (transcriptLines || "  (empty)") +
      `\n══════════════════════════════════════════════════════════\n`
    );

    if (silenceTimer) clearTimeout(silenceTimer);
    if (callTimeoutTimer) clearTimeout(callTimeoutTimer);
    if (utteranceTimer) clearTimeout(utteranceTimer);
    if (checkInTimer) clearTimeout(checkInTimer);
    if (echoRecheckTimer) clearTimeout(echoRecheckTimer);
    if (speakingWatchdogTimer) clearTimeout(speakingWatchdogTimer);
    if (bargeRecoveryTimer) clearTimeout(bargeRecoveryTimer);
    if (silentAbortReplayTimer) clearTimeout(silentAbortReplayTimer);
    cancelBargeConfirm();
    clearInterval(plivoKeepaliveTimer);

    if (cartesiaSession) {
      cartesiaSession.close();
      cartesiaSession = null;
    }

    if (sarvamSession) {
      sarvamSession.close();
      sarvamSession = null;
    }

    if (activeResponse) {
      activeResponse.aborted = true;
      activeResponse.llmAbort.abort();
      activeResponse.ttsAbort.abort();
      activeResponse = null;
    }

    if (sttWs && sttWs.readyState === WebSocket.OPEN) {
      if (agent.sttProvider === "sarvam") sarvamSttService.close(sttWs);
      else cartesiaSttService.close(sttWs);
    }

    if (ws.readyState === WebSocket.OPEN) {
      ws.close(1000, "Call ended");
    }

    clearSpeculation();
    sessionStore.remove(callId);
    // Free the dial-time agent-config cache entry now the call is over (the
    // periodic sweeper is only a backstop for calls that never reach here).
    clearAgentConfigCache(callId);
    await finalizeCallRecord(callId, reason, agent);
  }

  function cancelCheckInTimer(): void {
    if (checkInTimer) {
      clearTimeout(checkInTimer);
      checkInTimer = null;
    }
  }

  function armCheckInTimer(): void {
    cancelCheckInTimer();
    if (checkInFired || isClosed || isTerminating) return;
    checkInTimer = setTimeout(() => {
      checkInTimer = null;
      if (checkInFired || isClosed || isTerminating) return;
      if (phase !== "listening") return;
      if (pendingUtterance.trim()) return; // candidate already speaking
      if (activeResponse) return;            // a turn is already in flight
      checkInFired = true;
      log(`[MediaBridge] Post-welcome silence ${POST_WELCOME_CHECKIN_MS}ms — sending check-in via LLM`);
      void processUserUtterance("[The candidate has not responded yet — please ask one short, warm sentence to check if they can hear you, then continue the screening.]");
    }, POST_WELCOME_CHECKIN_MS);
  }

  const wsOpenedAt = Date.now();
  log(`[MediaBridge] Plivo media WS attached for call ${callId}`);

  ws.on("message", (raw, isBinary) => {
    if (isBinary) {
      if (sttWs) {
        const buf = raw as Buffer;
        sttBytesForwarded += buf.length;
        if (agent.sttProvider === "sarvam") sarvamSttService.sendAudio(sttWs, buf);
        else cartesiaSttService.sendAudio(sttWs, buf);
      }
      return;
    }

    try {
      const msg = JSON.parse(raw.toString()) as PlivoMediaMessage;

      switch (msg.event) {
        case "connected":
        case "start": {
          // Plivo nests the stream id as start.streamId (camelCase "Id"); other
          // providers use streamSid or a top-level field. Try all so clearAudio
          // (the barge-in flush) can target the right stream.
          streamSid = msg.start?.streamId
            ?? msg.start?.streamSid
            ?? msg.streamId
            ?? msg.streamSid
            ?? "";
          sessionStore.setStreamSid(callId, streamSid);
          log(`[MediaBridge] Plivo ${msg.event} — streamSid=${streamSid}`);
          if (plivoStartAtMs === 0) plivoStartAtMs = Date.now();
          if (!welcomeSent) {
            if (welcomePlayedExternally) markWelcomePlayedExternally();
            else void streamWelcomeMessage();
          }
          // NOTE: do NOT arm the silence timer here. The candidate is still
          // listening to the welcome — that's not silence. The timer arms
          // when the welcome finishes (see streamWelcomeMessage → resetSilenceTimer).
          break;
        }

        case "media":
          plivoMediaEventsReceived++;
          if (firstMediaAt === 0) firstMediaAt = Date.now();
          lastMediaAt = Date.now();
          if (!welcomeSent) {
            streamSid = msg.streamId ?? msg.streamSid ?? streamSid;
            sessionStore.setStreamSid(callId, streamSid);
            if (plivoStartAtMs === 0) plivoStartAtMs = Date.now();
            log(`[MediaBridge] First media — streamSid=${streamSid} — triggering welcome`);
            if (welcomePlayedExternally) markWelcomePlayedExternally();
            else void streamWelcomeMessage();
            // Silence timer intentionally NOT armed here either — see "start"
            // above. Polite candidates who listen to a 7s welcome would
            // otherwise lose 7s of their hangup-on-silence budget.
          }
          if (msg.media?.payload) {
            const audioChunk = Buffer.from(msg.media.payload, "base64");
            // The gate hears every frame (it has to keep learning levels even
            // before speech-to-text is connected) and decides what STT gets:
            // the frame itself, or silence in place of a quieter voice.
            const forSTT = nearFieldGate
              ? nearFieldGate.process(audioChunk, phase === "listening" && !welcomeStreaming)
              : [audioChunk];
            if (nearFieldGate && !gateCalibrationLogged && nearFieldGate.isCalibrated()) {
              gateCalibrationLogged = true;
              convo(`[FILTER] Candidate level learned: ${nearFieldGate.getStats().candidateLevelDb}dB (cutoff ${nearFieldGate.getCutoffDb()}dB)`);
            }
            if (nearFieldGate && nearFieldGate.getRescueCount() > gateRescuesLogged) {
              gateRescuesLogged = nearFieldGate.getRescueCount();
              convo(`[FILTER] Recovery — quieter speech on the candidate's turn; level re-learned to ${nearFieldGate.getStats().candidateLevelDb}dB and held audio replayed`);
            }
            if (sttWs) {
              for (const chunk of forSTT) {
                sttBytesForwarded += chunk.length;
                if (agent.sttProvider === "sarvam") sarvamSttService.sendAudio(sttWs, chunk);
                else cartesiaSttService.sendAudio(sttWs, chunk);
              }
            }
          }
          if (plivoMediaEventsReceived % 500 === 0) {
            log(`[MediaBridge] Plivo media heartbeat: ${plivoMediaEventsReceived} events received, ${sttBytesForwarded}B forwarded to STT`);
          }
          break;

        case "stop":
          log(`[MediaBridge] Plivo STOP event for call ${callId} — Plivo says the call ended`);
          // STOP comes when the line drops. Before the agent has started its
          // goodbye, that means the candidate hung up partway through.
          void endCall(agentEndReason ?? "stop");
          break;

        case "played":
          // Plivo's answer to our checkPoint: everything queued before the
          // checkpoint has ACTUALLY finished playing at the candidate's ear.
          // Ends the welcome guard at the real playback end (see
          // sendPlivoCheckpoint). Require a matching name when Plivo echoes one.
          log(`[MediaBridge] Plivo played event (checkpoint="${msg.name ?? "-"}")`);
          // Ignore the 10s keepalive's own checkpoint. Now that it is sent with
          // the correct "checkPoint" event name, Plivo answers it — and an
          // unnamed echo would otherwise satisfy the `!msg.name` branch and open
          // the mic MID-WELCOME. Named "ka" frames are filtered here; the
          // welcome guard keeps its existing behaviour for every other case.
          if (msg.name === "ka") break;
          if (welcomePlayedResolve && (!msg.name || msg.name === "welcome-end")) {
            welcomePlayedResolve();
          }
          break;

        case "playedStream":
          // Plivo buffer-drain notification — informational only. Deliberately
          // NOT used to end the welcome guard: its exact semantics per queued
          // playAudio message are undocumented, and acting on it could open the
          // mic mid-welcome. The checkPoint→"played" pair above is the explicit,
          // documented confirmation.
          break;

        default:
          log(`[MediaBridge] Plivo unknown event "${msg.event}" — ignoring`);
          break;
      }
    } catch (err) {
      console.error("[MediaBridge] Plivo message parse error:", (err as Error).message);
    }
  });

  ws.on("close", (code: number, reasonBuf: Buffer) => {
    const reason = reasonBuf?.toString() || "(no reason given)";
    const wasClean = code === 1000 || code === 1001;
    const lifetimeMs = Date.now() - wsOpenedAt;
    const sinceLastMediaMs = lastMediaAt > 0 ? Date.now() - lastMediaAt : -1;
    log(
      `[MediaBridge] Plivo WS CLOSE: code=${code} reason="${reason}" ` +
      `clean=${wasClean} lifetime=${lifetimeMs}ms ` +
      `mediaEvents=${plivoMediaEventsReceived} sttBytes=${sttBytesForwarded}B ` +
      `firstMediaAt=${firstMediaAt > 0 ? `+${firstMediaAt - wsOpenedAt}ms` : "never"} ` +
      `lastMediaAt=${sinceLastMediaMs >= 0 ? `${sinceLastMediaMs}ms ago` : "never"} ` +
      `welcomeSent=${welcomeSent} welcomeFinishedAt=${welcomeFinishedAt > 0 ? `${Date.now() - welcomeFinishedAt}ms ago` : "n/a"} ` +
      `phase=${phase} pending="${pendingUtterance.slice(0, 40)}" ` +
      `weClosed=${isClosed}`
    );
    if (!isClosed) {
      log(`[MediaBridge] Plivo closed our WS while we were still active — treating as candidate disconnect`);
    }
    void endCall(isClosed ? "self-close" : agentEndReason ?? "disconnected");
  });
  ws.on("error", (err) => {
    console.error(`[MediaBridge] Plivo WebSocket error:`, err.message);
    void endCall("error");
  });

  // Real handlers are live — hand over anything that arrived while the session
  // was still loading (see the top of this function).
  ws.off("message", onEarlyMessage);
  ws.off("close", onEarlyClose);
  if (early.frames.length > 0) {
    log(`[MediaBridge] Replaying ${early.frames.length} frame(s) received before the session was ready`);
    for (const frame of early.frames) ws.emit("message", frame.raw, frame.isBinary);
    early.frames = [];
  }
  if (early.close) {
    ws.emit("close", early.close.code, early.close.reason);
  }
}

// ============================================================================
// Persist final call state (transcript + optional summary/extraction).
// Rating worker picks up Call rows separately on its 5-min poll.
// ============================================================================
async function finalizeCallRecord(callId: string, reason: string, agent: AgentConfig): Promise<void> {
  try {
    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: {
        turns: { orderBy: { sequence: "asc" } },
        student: true
      }
    });

    if (!call) return;

    // Hang up the PSTN leg for AGENT-initiated endings. When the agent ends the
    // call (silence-timeout, <<END_CALL>>/announcement → "completed", hard
    // "timeout") the bridge only closes the media WS — Plivo keeps the phone
    // line up (keepCallAlive), so the candidate hears dead air and we keep
    // billing until ring_timeout/time_limit. A real provider hangup stops that.
    // Skip reasons where Plivo/the candidate already tore the leg down
    // ("disconnected"/"self-close"/"error" come from the WS already closing).
    // "stop" (Plivo's STOP frame) was handled as "completed" before, so it keeps
    // the hangup that came with it.
    const AGENT_ENDED_REASONS = ["silence-timeout", "completed", "timeout", "stop"];
    if (call.providerCallId && AGENT_ENDED_REASONS.includes(reason)) {
      void hangupCall({
        organizationId: call.organizationId,
        agentId: call.agentId,
        provider: call.telephonyProvider,
        providerCallId: call.providerCallId
      });
    }

    const alreadyTerminal = ["completed", "failed", "no-answer", "busy"].includes(call.status);

    // "silence-timeout" means the candidate stopped speaking for hangup-on-
    // silence seconds — they DID pick up and the bridge has a real transcript.
    // Mapping it to "no-answer" was wrong on two counts: it broke retry-worker
    // logic (would re-dial candidates who were already screened) and it
    // skewed dashboard counts. A silence-timeout with any transcript is a
    // completed screening that ended via silence; with no transcript at all
    // it's still "no-answer".
    // Gate "completed" on actual CANDIDATE participation, not just any turn —
    // the welcome itself is an assistant turn, so a call where the candidate
    // never spoke (dropped during the welcome, hard-timeout with no answer,
    // silence with no reply) must NOT be recorded as a completed screening.
    //
    // EXCEPTION — announcement agents. They play the welcome once with STT/LLM
    // OFF and never listen, so they can NEVER produce a candidate turn by design.
    // For them, "the candidate picked up" IS the success condition (the message
    // was delivered), so we gate on answeredAt (stamped on pickup) instead. Note
    // Plivo's own "completed" status often arrives just AFTER the bridge closes
    // the WS with reason=disconnected, and the webhook's duplicate-guard would
    // discard it — so if we mislabel here as "no-answer", it stays wrong. This
    // keeps answered announcement calls out of the no-answer bucket (and off the
    // retry pass) while leaving conversational agents exactly as before.
    const isAnnouncement = agent.conversationEngine === "announcement";
    const hasCandidateTurn = (call.turns ?? []).some((t) => t.speaker !== "assistant");
    const engaged = isAnnouncement ? Boolean(call.answeredAt) : hasCandidateTurn;
    const statusMap: Record<string, string> = {
      completed: "completed",
      // Candidate hung up (Plivo STOP). Status stays "completed" as before;
      // endReason below is what marks it as ended midway.
      stop: "completed",
      timeout: engaged ? "completed" : "no-answer",
      "silence-timeout": engaged ? "completed" : "no-answer",
      disconnected: engaged ? "completed" : "no-answer",
      error: "failed"
    };
    const finalStatus = statusMap[reason] ?? "completed";

    const endedAt = new Date();
    // Bill from pickup (answeredAt) when available, NOT from ring start, so ring
    // time isn't charged as talk time (which inflated cost + quota). Falls back
    // to startedAt only when answeredAt is missing.
    const billingStart = call.answeredAt ?? call.startedAt;
    const durationSeconds = Math.max(0, Math.floor((endedAt.getTime() - billingStart.getTime()) / 1000));

    const transcriptText = call.turns
      .map((t) => `${t.speaker === "assistant" ? "Agent" : "Candidate"}: ${t.text}`)
      .join("\n");

    let summaryText: string | null = null;
    let extractedDataJson: Record<string, unknown> | null = null;

    if (transcriptText.trim()) {
      if (agent.summarizationEnabled) {
        summaryText = await analyticsService.buildSummary(agent.organizationId, transcriptText, agent.name);
      }
      if (agent.extractionEnabled && agent.extractionPrompt) {
        extractedDataJson = await analyticsService.extractData(agent.organizationId, transcriptText, agent.extractionPrompt);
      }
    }

    // A call that produced NO transcript can never be rated, and leaving it
    // "pending" strands it permanently: enqueuePendingRatings filters on
    // `transcriptText: { not: null }`, so the 5-minute auto-tick skips it on
    // every pass, forever. It then sits in the Ratings "pending" counter as if
    // work were still queued when nothing will ever pick it up.
    //
    // Settle it here instead. "skipped" is the same terminal state the rating
    // service already uses for announcement and agent-only calls, so the row
    // leaves the pending pool and the counter reflects reality.
    const hasTranscript = Boolean(transcriptText.trim());

    await prisma.call.update({
      where: { id: callId },
      data: {
        status: alreadyTerminal ? call.status : finalStatus,
        endReason: reason,
        endedAt,
        durationSeconds,
        transcriptText: transcriptText || null,
        ...(hasTranscript ? {} : { ratingStatus: "skipped" }),
        ...(summaryText ? { summaryText } : {}),
        ...(extractedDataJson
          ? { extractedDataJson: extractedDataJson as Parameters<typeof prisma.call.update>[0]["data"]["extractedDataJson"] }
          : {})
      }
    });

    if (call.studentId) {
      await prisma.student.update({
        where: { id: call.studentId },
        data: {
          latestStatus: alreadyTerminal ? call.status : finalStatus,
          lastCalledAt: endedAt
        }
      });
    }

    // Release the call worker immediately. It otherwise blocks on the Plivo
    // status webhook (which can be missed on a signature/URL mismatch) or a
    // 10-minute hard cap; the bridge knows the call is over right now.
    try {
      const writtenStatus = alreadyTerminal ? call.status : finalStatus;
      const { notifyCallCompleted } = await import("../workers/callCompletion.js");
      notifyCallCompleted(callId, writtenStatus);

      // Deliver to any org-configured outbound webhook subscriptions so
      // results can flow into an ATS/CRM without per-customer code.
      const { dispatchWebhookEvent } = await import("../services/webhooks/WebhookDispatcher.js");
      void dispatchWebhookEvent(
        call.organizationId,
        writtenStatus === "failed" || writtenStatus === "no-answer" ? "call.failed" : "call.completed",
        {
          callId,
          status: writtenStatus,
          durationSeconds,
          targetName: call.targetName,
          targetPhone: call.targetPhone,
          summaryText: summaryText ?? null
        }
      );
    } catch {
      /* best-effort */
    }
  } catch (err) {
    console.error("[finalizeCallRecord] error:", (err as Error).message);
  }
}
