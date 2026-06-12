import OpenAI from "openai";
import { env } from "../../config/env.js";
import type { ConversationMessage } from "./OpenAIService.js";
import { buildVoiceCallGuidelines } from "./voiceGuidelines.js";

// Google exposes an OpenAI-compatible endpoint for Gemini models, so we can
// reuse the OpenAI SDK instead of pulling in @google/generative-ai. Same trick
// we already use for Groq.
// Docs: https://ai.google.dev/gemini-api/docs/openai
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

export class GeminiService {
  // See GroqService.clients — caching the SDK client per key keeps the HTTP
  // connection pool warm across calls.
  private clients = new Map<string, OpenAI>();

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
    await client.models.list();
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

    // Disable Gemini 2.5 "thinking" for fast first-token latency (see streamNextTurn).
    const disableThinking = model.includes("2.5");
    const completion = await client.chat.completions.create({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      ...(disableThinking ? { reasoning_effort: "none" } : {})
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
    const client = this.getClient(apiKey);
    const messages = this.buildMessages(systemPrompt, history, language);

    // Gemini 2.5 models "think" before replying, which adds ~1–2s to the first
    // token — unacceptable for a live phone call. Disable thinking on 2.5-series
    // models so the reply starts streaming immediately. "none" is a Gemini-only
    // value (not in the OpenAI type union), hence the cast. Older 2.0 models
    // don't think, so we skip the param for them.
    const disableThinking = model.includes("2.5");
    let stream;
    try {
      stream = await client.chat.completions.create(
        {
          model,
          messages,
          temperature,
          max_tokens: maxTokens,
          stream: true,
          ...(disableThinking ? { reasoning_effort: "none" } : {}),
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
