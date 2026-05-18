import OpenAI from "openai";
import { env } from "../../config/env.js";
import type { ConversationMessage } from "./OpenAIService.js";
import { buildVoiceCallGuidelines } from "./voiceGuidelines.js";

const GROQ_BASE_URL = "https://api.groq.com/openai/v1";

export class GroqService {
  // Cache one OpenAI SDK client per key so the keep-alive socket survives
  // across calls — fresh clients re-pay DNS+TCP+TLS on every request and
  // turn 250ms first-token latency into ~3.8s.
  private clients = new Map<string, OpenAI>();

  private getClient(apiKey?: string): OpenAI {
    const key = apiKey || env.GROQ_API_KEY;
    if (!key) {
      throw new Error("GROQ_API_KEY is not configured.");
    }
    const cached = this.clients.get(key);
    if (cached) return cached;
    const client = new OpenAI({
      apiKey: key,
      baseURL: GROQ_BASE_URL,
      maxRetries: 1,
      timeout: 20_000
    });
    this.clients.set(key, client);
    return client;
  }

  async warmup(apiKey?: string): Promise<void> {
    const key = apiKey || env.GROQ_API_KEY;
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
      stream: true,
      // Groq emits a final chunk with usage stats when this is enabled. We use
      // it to log cached_tokens — confirms whether prompt caching is hitting.
      // A healthy cache hit on turn 2+ should show cached >= ~80% of prompt.
      stream_options: { include_usage: true }
    }, signal ? { signal } : undefined);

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
        console.log(`[Groq] tokens prompt=${prompt} cached=${cached} (${hitPct}%) completion=${completion}`);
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
