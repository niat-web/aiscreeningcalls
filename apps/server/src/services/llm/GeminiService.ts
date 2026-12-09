import OpenAI from "openai";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { env } from "../../config/env.js";
import type { ConversationMessage } from "./types.js";
import { buildVoiceCallGuidelines } from "./voiceGuidelines.js";

// Google exposes an OpenAI-compatible endpoint for Gemini models, so we can
// reuse the OpenAI SDK instead of pulling in @google/generative-ai. Same trick
// we already use for Groq.
// Docs: https://ai.google.dev/gemini-api/docs/openai
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

// Cheap, broadly-available model used only to prime the HTTP connection in
// warmup() — never user-facing. Same family the calls/ratings already use.
const WARMUP_MODEL = "gemini-2.5-flash";

// Gemini "thinking" delays the first token by 1–3s, too slow for a live call,
// so it is turned down for every model that thinks. 2.5 models accept "none";
// 3.x models and the -latest aliases reject "none" with a 400 but accept
// "minimal". 2.0 and older models don't think, so they get no setting.
function reasoningEffortFor(model: string): "none" | "minimal" | undefined {
  if (model.includes("2.5")) return "none";
  if (model.startsWith("gemini-3") || model.endsWith("-latest")) return "minimal";
  return undefined;
}

// The same setting for the native @google/genai client.
function nativeThinkingConfig(model: string) {
  const effort = reasoningEffortFor(model);
  if (effort === "none") return { thinkingBudget: 0 };
  if (effort === "minimal") return { thinkingLevel: ThinkingLevel.MINIMAL };
  return undefined;
}

// Stable, fast non-crypto hash (djb2) used to key the per-prompt cache registry.
function hashPrompt(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export class GeminiService {
  // See GroqService.clients — caching the SDK client per key keeps the HTTP
  // connection pool warm across calls.
  private clients = new Map<string, OpenAI>();

  // Native @google/genai clients (one per key) — used ONLY for the explicit
  // context-cache path. The OpenAI-compat `clients` above remain the default
  // and the automatic fallback.
  private nativeClients = new Map<string, GoogleGenAI>();
  // Per-(key, model, prompt-hash) registry of server-side context caches.
  // namePromise resolves to the cache resource name, or null when caching isn't
  // available for that prompt (below the model minimum / unsupported / error).
  private cacheRegistry = new Map<string, { namePromise: Promise<string | null>; expiresAt: number }>();
  private readonly CACHE_TTL_SECONDS = 3600; // server-side cache lifetime
  private readonly CACHE_REUSE_MS = (3600 - 300) * 1000; // local reuse window (5-min safety margin)

  private getClient(apiKey?: string): OpenAI {
    const key = apiKey || env.GEMINI_API_KEY;
    if (!key) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }
    const cached = this.clients.get(key);
    if (cached) return cached;
    const client = new OpenAI({ apiKey: key, baseURL: GEMINI_BASE_URL, timeout: 15_000, maxRetries: 1 });
    this.clients.set(key, client);
    return client;
  }

  async warmup(apiKey?: string): Promise<void> {
    const key = apiKey || env.GEMINI_API_KEY;
    if (!key) return;
    const client = this.getClient(key);
    // Do NOT use client.models.list() here: Gemini's OpenAI-compatible endpoint
    // rejects API-key auth on the /models route (401 "expected OAuth2 access
    // token"), which floods the logs on every keep-alive tick even though the
    // key is perfectly valid for actual calls. A 1-token chat completion warms
    // the exact HTTP path real turns use and authenticates correctly with the
    // API key, so the connection is primed without the spurious 401.
    await client.chat.completions.create({
      model: WARMUP_MODEL,
      messages: [{ role: "user", content: "ping" }],
      max_tokens: 1,
      temperature: 0
    });
  }

  // ─── Explicit context caching (native @google/genai) ─────────────────────

  private getNativeClient(apiKey?: string): GoogleGenAI {
    const key = apiKey || env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY is not configured.");
    const existing = this.nativeClients.get(key);
    if (existing) return existing;
    const client = new GoogleGenAI({ apiKey: key });
    this.nativeClients.set(key, client);
    return client;
  }

  // Create (or reuse) a server-side context cache holding the static prefix.
  // Returns the cache resource name, or null when caching can't be used for
  // this prompt (below the model minimum, unsupported model, or an error).
  // Concurrent callers for the same prompt share one in-flight creation.
  private async ensureCache(systemInstruction: string, model: string, apiKey?: string): Promise<string | null> {
    const key = apiKey || env.GEMINI_API_KEY;
    if (!key) return null;
    const regKey = `${key}:${model}:${hashPrompt(systemInstruction)}`;
    const now = Date.now();
    const existing = this.cacheRegistry.get(regKey);
    if (existing && existing.expiresAt > now) return existing.namePromise;

    const ai = this.getNativeClient(key);
    const entry: { namePromise: Promise<string | null>; expiresAt: number } = {
      namePromise: Promise.resolve(null),
      expiresAt: now + this.CACHE_REUSE_MS
    };
    entry.namePromise = ai.caches
      .create({ model, config: { systemInstruction, ttl: `${this.CACHE_TTL_SECONDS}s` } })
      .then((c) => c.name ?? null)
      .catch((err: unknown) => {
        console.warn(
          `[Gemini] explicit cache create failed (${(err as Error)?.message ?? String(err)}); using uncached path.`
        );
        return null;
      })
      .then((name) => {
        if (name) {
          console.log(`[Gemini] explicit cache ready ${name} (ttl=${this.CACHE_TTL_SECONDS}s)`);
        } else {
          // Don't hammer creation on every turn — back off ~1 min before retry.
          entry.expiresAt = Date.now() + 60_000;
        }
        return name;
      });
    this.cacheRegistry.set(regKey, entry);
    return entry.namePromise;
  }

  // Gemini Content requires role "user" | "model" (assistant → model). System
  // turns are excluded by the caller (they belong in the cached instruction).
  private toGeminiContents(
    history: ConversationMessage[]
  ): { role: "user" | "model"; parts: { text: string }[] }[] {
    return history
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? ("model" as const) : ("user" as const),
        parts: [{ text: m.content }]
      }));
  }

  // Best-effort priming during the welcome window. With explicit caching on,
  // creates/reuses the context cache so the first real turn is already warm.
  // With it off, preserves the previous warm-up (a tiny request that warms the
  // HTTP connection). Never throws — priming must never affect the call.
  async primeCache(systemPrompt: string, model: string, apiKey?: string, language?: string): Promise<void> {
    if (!(apiKey || env.GEMINI_API_KEY)) return;
    try {
      if (env.GEMINI_EXPLICIT_CACHE) {
        const systemInstruction = systemPrompt + buildVoiceCallGuidelines(language);
        await this.ensureCache(systemInstruction, model, apiKey);
      } else {
        await this.generateNextTurn(systemPrompt, [{ role: "user", content: "warm-up" }], model, 0, 1, apiKey, language);
      }
    } catch {
      /* best-effort; swallow */
    }
  }

  // Streamed generation against a server-side context cache (native SDK).
  // Mirrors the OpenAI-compat streaming loop exactly (same sentence splitting,
  // same onSentence contract). On failure BEFORE any sentence is emitted it
  // tags the error with `cacheSafeFallback` so the caller can retry uncached
  // without the candidate hearing the reply twice.
  private async streamNativeCached(
    cacheName: string,
    history: ConversationMessage[],
    model: string,
    temperature: number,
    maxTokens: number,
    onSentence: (sentence: string, isLast: boolean) => void,
    apiKey?: string,
    signal?: AbortSignal
  ): Promise<string> {
    const ai = this.getNativeClient(apiKey);
    const contents = this.toGeminiContents(history);
    const thinkingConfig = nativeThinkingConfig(model);

    const stream = await ai.models
      .generateContentStream({
        model,
        contents,
        config: {
          temperature,
          maxOutputTokens: maxTokens,
          cachedContent: cacheName,
          ...(thinkingConfig ? { thinkingConfig } : {}),
          ...(signal ? { abortSignal: signal } : {})
        }
      })
      .catch((err: unknown) => {
        // Failed before any audio → safe to fall back to the uncached path.
        if (err && typeof err === "object") (err as { cacheSafeFallback?: boolean }).cacheSafeFallback = true;
        throw err;
      });

    let buffer = "";
    let fullResponse = "";
    let emitted = 0;
    const sentenceEnders = /([.!?])\s/;

    try {
      for await (const chunk of stream) {
        const usage = chunk.usageMetadata;
        if (usage) {
          const cached = usage.cachedContentTokenCount ?? 0;
          const prompt = usage.promptTokenCount ?? 0;
          const completion = usage.candidatesTokenCount ?? 0;
          const hitPct = prompt > 0 ? Math.round((cached / prompt) * 100) : 0;
          console.log(
            `[Gemini] tokens prompt=${prompt} cached=${cached} (${hitPct}%) completion=${completion} [explicit-cache]`
          );
        }

        const token = chunk.text ?? "";
        if (!token) continue;

        buffer += token;
        fullResponse += token;

        let match: RegExpExecArray | null;
        while ((match = sentenceEnders.exec(buffer)) !== null) {
          const sentenceEnd = match.index + match[1].length;
          const sentence = buffer.slice(0, sentenceEnd).trim();
          buffer = buffer.slice(sentenceEnd).trimStart();
          if (sentence) {
            onSentence(sentence, false);
            emitted++;
          }
        }
      }
    } catch (err) {
      // Only safe to fall back if nothing was spoken yet, and not on abort.
      if (emitted === 0 && !signal?.aborted && err && typeof err === "object") {
        (err as { cacheSafeFallback?: boolean }).cacheSafeFallback = true;
      }
      throw err;
    }

    const remaining = buffer.trim();
    if (remaining) {
      onSentence(remaining, true);
    } else {
      onSentence("", true);
    }
    return fullResponse.trim();
  }

  private buildMessages(
    systemPrompt: string,
    history: ConversationMessage[],
    language?: string
  ): OpenAI.Chat.ChatCompletionMessageParam[] {
    const voiceCallGuidelines = buildVoiceCallGuidelines(language);

    // Gemini (via the OpenAI-compat endpoint) only honours ONE system message.
    // Any additional system-role messages that MediaBridgeServer appends as
    // per-turn state dumps get silently demoted to user-role by Google's
    // proxy → Gemini then treats them as input and echoes them back to the
    // caller. We merge every system message into the primary system prompt
    // here so Gemini receives a single authoritative instruction and the
    // history contains only user/assistant turns.
    const extraSystemMessages: string[] = [];
    const nonSystemHistory = history.filter((m) => {
      if (m.role === "system") {
        extraSystemMessages.push(m.content);
        return false;
      }
      return true;
    });

    const mergedSystemContent = [
      systemPrompt + voiceCallGuidelines,
      ...extraSystemMessages.map((c) => `\n\n--- Turn-level directive ---\n${c}`)
    ].join("");

    return [
      { role: "system", content: mergedSystemContent },
      ...nonSystemHistory.map((m) => ({ role: m.role, content: m.content }))
    ];
  }

  async generateNextTurn(
    systemPrompt: string,
    history: ConversationMessage[],
    model: string,
    temperature: number,
    maxTokens: number,
    apiKey?: string,
    language?: string
  ): Promise<string> {
    const client = this.getClient(apiKey);
    const messages = this.buildMessages(systemPrompt, history, language);

    // Turn Gemini "thinking" down for fast first-token latency (see reasoningEffortFor).
    const reasoningEffort = reasoningEffortFor(model);
    const completion = await client.chat.completions.create({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {})
    } as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming);

    return completion.choices[0]?.message?.content?.trim() ?? "";
  }

  async streamNextTurn(
    systemPrompt: string,
    history: ConversationMessage[],
    model: string,
    temperature: number,
    maxTokens: number,
    onSentence: (sentence: string, isLast: boolean) => void,
    apiKey?: string,
    signal?: AbortSignal,
    language?: string
  ): Promise<string> {
    // ─── Explicit context-cache fast path (opt-in via GEMINI_EXPLICIT_CACHE) ──
    // Reuses a server-side cache of the static prefix (system prompt + KB) so
    // repeated turns don't re-send or re-pay for it. Falls back to the
    // OpenAI-compat path below if caching is off, unavailable, or fails BEFORE
    // any audio is produced — a live call is never put at risk. Turns carrying
    // per-turn system directives skip the cache (buildMessages handles those).
    if (
      env.GEMINI_EXPLICIT_CACHE &&
      (apiKey || env.GEMINI_API_KEY) &&
      !history.some((m) => m.role === "system")
    ) {
      const systemInstruction = systemPrompt + buildVoiceCallGuidelines(language);
      let cacheName: string | null = null;
      try {
        cacheName = await this.ensureCache(systemInstruction, model, apiKey);
      } catch {
        cacheName = null;
      }
      if (cacheName) {
        try {
          return await this.streamNativeCached(
            cacheName,
            history,
            model,
            temperature,
            maxTokens,
            onSentence,
            apiKey,
            signal
          );
        } catch (err) {
          const anyErr = err as { name?: string; message?: string; cacheSafeFallback?: boolean };
          const isAbort =
            signal?.aborted === true ||
            anyErr.name === "AbortError" ||
            (anyErr.message ?? "").toLowerCase().includes("abort");
          if (isAbort) throw err;
          // Already streamed audio? Don't re-run the OpenAI path (double-speak).
          if (!anyErr.cacheSafeFallback) throw err;
          console.warn(
            `[Gemini] explicit-cache path failed pre-stream — falling back to OpenAI-compat: ${anyErr.message ?? String(err)}`
          );
          // fall through to the OpenAI-compat path below
        }
      }
    }

    const client = this.getClient(apiKey);
    const messages = this.buildMessages(systemPrompt, history, language);

    // Gemini models "think" before replying, which adds 1–3s to the first token,
    // unacceptable for a live phone call. reasoningEffortFor picks the setting
    // that turns it down for this model. "none" and "minimal" are Gemini-only
    // values (not in the OpenAI type union), hence the cast.
    const reasoningEffort = reasoningEffortFor(model);
    let stream;
    try {
      stream = await client.chat.completions.create(
        {
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: true,
          ...(reasoningEffort ? { reasoning_effort: reasoningEffort } : {}),
          // Gemini emits a final chunk with usage stats. Used to verify implicit
          // prompt caching is hitting (cached_tokens > 0 means cache hit).
          stream_options: { include_usage: true }
        } as unknown as OpenAI.Chat.ChatCompletionCreateParamsStreaming,
        signal ? { signal } : undefined
      );
    } catch (err) {
      const anyErr = err as {
        status?: number;
        name?: string;
        message?: string;
        error?: unknown;
        response?: { data?: unknown; status?: number };
      };
      const msg = (anyErr.message ?? "").toLowerCase();
      const isAbort =
        signal?.aborted === true ||
        anyErr.name === "AbortError" ||
        msg.includes("abort");
      if (isAbort) {
        // Caller-side abort (watchdog or barge-in). Not a Gemini failure.
        throw err;
      }
      console.error(
        `[Gemini] Request FAILED — status=${anyErr.status ?? "?"} ` +
        `message="${anyErr.message ?? ""}" ` +
        `body=${JSON.stringify(anyErr.error ?? anyErr.response?.data ?? null)}`
      );
      throw err;
    }

    let buffer = "";
    let fullResponse = "";
    const sentenceEnders = /([.!?])\s/;

    for await (const chunk of stream) {
      const usage = (chunk as { usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_tokens_details?: { cached_tokens?: number } } }).usage;
      if (usage) {
        const cached = usage.prompt_tokens_details?.cached_tokens ?? 0;
        const prompt = usage.prompt_tokens ?? 0;
        const completion = usage.completion_tokens ?? 0;
        const hitPct = prompt > 0 ? Math.round((cached / prompt) * 100) : 0;
        console.log(`[Gemini] tokens prompt=${prompt} cached=${cached} (${hitPct}%) completion=${completion}`);
      }

      const token = chunk.choices[0]?.delta?.content ?? "";
      if (!token) continue;

      buffer += token;
      fullResponse += token;

      let match: RegExpExecArray | null;
      while ((match = sentenceEnders.exec(buffer)) !== null) {
        const sentenceEnd = match.index + match[1].length;
        const sentence = buffer.slice(0, sentenceEnd).trim();
        buffer = buffer.slice(sentenceEnd).trimStart();

        if (sentence) {
          onSentence(sentence, false);
        }
      }
    }

    const remaining = buffer.trim();
    if (remaining) {
      onSentence(remaining, true);
    } else {
      onSentence("", true);
    }

    return fullResponse.trim();
  }
}
