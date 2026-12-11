import { createHash } from "node:crypto";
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
const WARMUP_MODEL = "gemini-3.5-flash-lite";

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

// Key for the per-prompt cache registry. SHA-256 rather than a short hash:
// prompts are personalised per call (candidate name etc.), and two different
// prompts sharing a key would hand one call another call's instructions.
function cacheRegistryKey(apiKey: string, model: string, systemInstruction: string): string {
  return createHash("sha256")
    .update(apiKey)
    .update("\u0000")
    .update(model)
    .update("\u0000")
    .update(systemInstruction)
    .digest("base64url");
}

// One server-side context cache, as this machine knows it.
interface ContextCacheEntry {
  /** The cache's resource name once created; null while creating or after a failure. */
  name: string | null;
  /** The creation in flight, shared by everyone who asks meanwhile; null otherwise. */
  creating: Promise<string | null> | null;
  /** Ready: the last moment the cache is handed out. Failed: when to try again. */
  usableUntil: number;
  /** After a failed reply on the cached path, replies skip the cache until then. */
  pausedUntil: number;
}

export class GeminiService {
  // See GroqService.clients — caching the SDK client per key keeps the HTTP
  // connection pool warm across calls.
  private clients = new Map<string, OpenAI>();

  // Native @google/genai clients (one per key) — used ONLY for the explicit
  // context-cache path. The OpenAI-compat `clients` above remain the default
  // and the automatic fallback.
  private nativeClients = new Map<string, GoogleGenAI>();
  // Per-(key, model, prompt) registry of server-side context caches.
  private cacheRegistry = new Map<string, ContextCacheEntry>();
  private lastCachePruneAt = 0;
  // How long Google keeps each cache. Storage is billed per hour, so this is
  // kept just long enough to cover a whole call (the longest agents end calls
  // at 15 minutes), which means a call normally creates exactly one cache.
  private readonly CACHE_TTL_SECONDS = 20 * 60;
  // Stop handing a cache out this long before Google deletes it, so a reply
  // that starts just inside the window can't reach a cache that is gone.
  private readonly CACHE_SAFETY_MS = 90_000;
  // After a failed creation, wait this long before trying again...
  private readonly CACHE_RETRY_MS = 60_000;
  // ...or this long when the prompt is under the model's minimum cache size
  // (1,024 tokens on gemini-3.5-flash-lite), which retrying cannot fix.
  private readonly CACHE_TOO_SMALL_RETRY_MS = 6 * 60 * 60_000;
  // After a reply fails on the cached path, later replies for that prompt go
  // straight to the normal path for this long, so a lasting fault costs one
  // failed attempt rather than one per reply.
  private readonly CACHE_PAUSE_MS = 60_000;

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

  // The name of a READY server-side context cache holding this prompt, or null.
  // Never waits: when there is no usable cache yet, it starts (or leaves
  // running) the creation in the background and returns null, so the reply
  // goes out on the normal path straight away. A reply is never held up by
  // caching; replies after the cache is ready use it.
  private readyCache(systemInstruction: string, model: string, apiKey?: string): string | null {
    const key = apiKey || env.GEMINI_API_KEY;
    if (!key) return null;
    this.pruneCacheRegistry();
    const regKey = cacheRegistryKey(key, model, systemInstruction);
    const entry = this.cacheRegistry.get(regKey);
    const now = Date.now();
    if (entry && (entry.creating || now < entry.usableUntil)) {
      // Being created, paused, or failed and waiting to retry → null.
      if (entry.creating || now < entry.pausedUntil) return null;
      return entry.name;
    }
    // None yet, or it is about to expire: build a fresh one for later replies.
    void this.createCache(regKey, systemInstruction, model, key);
    return null;
  }

  // Creates the cache for one prompt. Everyone asking while it is in flight
  // shares the same creation. Never throws: a failure is remembered, logged,
  // and retried later; replies meanwhile use the normal path.
  private createCache(
    regKey: string,
    systemInstruction: string,
    model: string,
    key: string
  ): Promise<string | null> {
    const existing = this.cacheRegistry.get(regKey);
    if (existing?.creating) return existing.creating;

    const startedAt = Date.now();
    const entry: ContextCacheEntry = { name: null, creating: null, usableUntil: 0, pausedUntil: 0 };
    const creating = this.getNativeClient(key)
      .caches.create({
        model,
        config: {
          systemInstruction,
          ttl: `${this.CACHE_TTL_SECONDS}s`,
          // Without a limit a hung request would leave this prompt "creating"
          // for good, and it would never be cached.
          httpOptions: { timeout: 15_000 }
        }
      })
      .then((c) => {
        if (!c.name) throw new Error("Gemini returned no cache name");
        entry.name = c.name;
        // Counted from when we ASKED, so we always stop before Google deletes it.
        entry.usableUntil = startedAt + this.CACHE_TTL_SECONDS * 1000 - this.CACHE_SAFETY_MS;
        console.log(
          `[Gemini] explicit cache ready in ${Date.now() - startedAt}ms ` +
          `(${c.usageMetadata?.totalTokenCount ?? "?"} tokens, kept ${this.CACHE_TTL_SECONDS / 60} min)`
        );
        return c.name;
      })
      .catch((err: unknown) => {
        const message = (err as Error)?.message ?? String(err);
        const tooSmall = /too small|min_total_token_count/i.test(message);
        entry.name = null;
        entry.usableUntil = Date.now() + (tooSmall ? this.CACHE_TOO_SMALL_RETRY_MS : this.CACHE_RETRY_MS);
        console.warn(
          tooSmall
            ? `[Gemini] prompt is below the model's minimum size for explicit caching; ` +
              `its replies use the normal path`
            : `[Gemini] explicit cache create failed (${message.slice(0, 300)}); ` +
              `replies use the normal path, retrying in ${this.CACHE_RETRY_MS / 1000}s`
        );
        return null;
      })
      .finally(() => {
        entry.creating = null;
      });
    entry.creating = creating;
    this.cacheRegistry.set(regKey, entry);
    return creating;
  }

  // Called when a reply on the cached path failed before anything was spoken.
  // A 403/404 means the cache itself is gone (deleted or expired early:
  // "CachedContent not found"), so it is forgotten and the next reply builds a
  // fresh one. Anything else may have nothing to do with the cache, so it is
  // kept but skipped for CACHE_PAUSE_MS: a lasting fault then costs one failed
  // attempt instead of one on every reply.
  private onCachedReplyFailed(
    systemInstruction: string,
    model: string,
    apiKey: string | undefined,
    cacheName: string,
    status: number | undefined
  ): void {
    const key = apiKey || env.GEMINI_API_KEY;
    if (!key) return;
    const regKey = cacheRegistryKey(key, model, systemInstruction);
    const entry = this.cacheRegistry.get(regKey);
    if (!entry || entry.creating || entry.name !== cacheName) return;
    if (status === 403 || status === 404) {
      this.cacheRegistry.delete(regKey);
    } else {
      entry.pausedUntil = Date.now() + this.CACHE_PAUSE_MS;
    }
  }

  // Drops expired and retry-due entries, at most once a minute.
  private pruneCacheRegistry(): void {
    const now = Date.now();
    if (now - this.lastCachePruneAt < 60_000) return;
    this.lastCachePruneAt = now;
    for (const [regKey, entry] of this.cacheRegistry) {
      if (!entry.creating && entry.usableUntil <= now) this.cacheRegistry.delete(regKey);
    }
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
  // starts creating the context cache (about 2s) so it is ready by the first
  // real turn. With it off, preserves the previous warm-up (a tiny request that
  // warms the HTTP connection). Never throws — priming must never affect the call.
  async primeCache(systemPrompt: string, model: string, apiKey?: string, language?: string): Promise<void> {
    if (!(apiKey || env.GEMINI_API_KEY)) return;
    try {
      if (env.GEMINI_EXPLICIT_CACHE) {
        const systemInstruction = systemPrompt + buildVoiceCallGuidelines(language);
        this.readyCache(systemInstruction, model, apiKey);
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
    // repeated turns don't re-send or re-pay for it (cached input is billed at
    // a tenth of the normal rate). Uses the cache only when it is already
    // ready — never waits for one — and falls back to the OpenAI-compat path
    // below if caching is off, not ready yet, or fails BEFORE any audio is
    // produced, so a live call is never put at risk. Turns carrying per-turn
    // system directives skip the cache (buildMessages handles those).
    if (
      env.GEMINI_EXPLICIT_CACHE &&
      (apiKey || env.GEMINI_API_KEY) &&
      !history.some((m) => m.role === "system")
    ) {
      const systemInstruction = systemPrompt + buildVoiceCallGuidelines(language);
      let cacheName: string | null = null;
      try {
        cacheName = this.readyCache(systemInstruction, model, apiKey);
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
          const anyErr = err as { name?: string; message?: string; status?: number; cacheSafeFallback?: boolean };
          const isAbort =
            signal?.aborted === true ||
            anyErr.name === "AbortError" ||
            (anyErr.message ?? "").toLowerCase().includes("abort");
          if (isAbort) throw err;
          // Already streamed audio? Don't re-run the OpenAI path (double-speak).
          if (!anyErr.cacheSafeFallback) throw err;
          this.onCachedReplyFailed(systemInstruction, model, apiKey, cacheName, anyErr.status);
          console.warn(
            `[Gemini] explicit-cache path failed pre-stream (status=${anyErr.status ?? "?"}) — ` +
            `falling back to OpenAI-compat: ${(anyErr.message ?? String(err)).slice(0, 300)}`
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
