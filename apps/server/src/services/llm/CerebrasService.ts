import OpenAI from "openai";
import { env } from "../../config/env.js";
import type { ConversationMessage } from "./OpenAIService.js";
import { buildVoiceCallGuidelines } from "./voiceGuidelines.js";

const CEREBRAS_BASE_URL = "https://api.cerebras.ai/v1";

/**
 * Cerebras inference is OpenAI-compatible, so we reuse the OpenAI SDK with
 * a different base URL. Cerebras's wafer-scale chips deliver ~2,200 tok/sec
 * on llama3.1-8b vs Groq's ~750 tok/sec on the same architecture, which
 * cuts ~300-500 ms off the LLM portion of every conversational turn.
 *
 * Available free-tier model IDs (May 2026): "llama3.1-8b" (Production,
 * deprecating 2026-05-27), "qwen-3-235b-a22b-instruct-2507" (Preview,
 * 1 RPM — not usable for live calls).
 */
export class CerebrasService {
  // See GroqService.clients — caching the SDK client per key keeps the HTTP
  // connection pool warm across calls.
  private clients = new Map<string, OpenAI>();

  private getClient(apiKey?: string): OpenAI {
    const key = apiKey || env.CEREBRAS_API_KEY;
    if (!key) {
      throw new Error("CEREBRAS_API_KEY is not configured.");
    }
    const cached = this.clients.get(key);
    if (cached) return cached;
    const client = new OpenAI({ apiKey: key, baseURL: CEREBRAS_BASE_URL, timeout: 12_000, maxRetries: 1 });
    this.clients.set(key, client);
    return client;
  }

  private buildMessages(
    systemPrompt: string,
    history: ConversationMessage[],
    language?: string
  ): OpenAI.Chat.ChatCompletionMessageParam[] {
    // Voice-call guidelines mirror those used by GroqService / OpenAIService /
    // GeminiService so behavior is identical regardless of which provider the
    // agent picks — all four share buildVoiceCallGuidelines().
    const voiceCallGuidelines = buildVoiceCallGuidelines(language);

    return [
      { role: "system", content: systemPrompt + voiceCallGuidelines },
      ...history.map((m) => ({ role: m.role, content: m.content }))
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

    const completion = await client.chat.completions.create({
      model,
      messages,
      temperature,
      max_tokens: maxTokens
    });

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

    const stream = await client.chat.completions.create({
      model,
      messages,
      temperature,
      max_tokens: maxTokens,
      stream: true
    }, signal ? { signal } : undefined);

    let buffer = "";
    let fullResponse = "";
    const sentenceEnders = /([.!?])\s/;

    for await (const chunk of stream) {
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
