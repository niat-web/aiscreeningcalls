import OpenAI from "openai";
import { env } from "../../config/env.js";
import { buildVoiceCallGuidelines } from "./voiceGuidelines.js";

export interface ConversationMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export class OpenAIService {
  // See GroqService.clients for why we cache per API key (warm HTTP pool).
  private clients = new Map<string, OpenAI>();

  private getClient(apiKey?: string): OpenAI {
    const key = apiKey || env.OPENAI_API_KEY;
    if (!key) {
      throw new Error("OPENAI_API_KEY is not configured.");
    }
    const cached = this.clients.get(key);
    if (cached) return cached;
    const client = new OpenAI({ apiKey: key, timeout: 15_000, maxRetries: 1 });
    this.clients.set(key, client);
    return client;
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

  /**
   * Streams LLM response and calls onSentence() for each complete sentence.
   * This allows TTS to start synthesizing the first sentence while the LLM
   * is still generating the rest — cutting latency by 1-2 seconds.
   * Returns the full response text when done.
   */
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

      // Check if buffer contains a complete sentence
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

    // Flush remaining buffer as the last sentence
    const remaining = buffer.trim();
    if (remaining) {
      onSentence(remaining, true);
    } else {
      // Signal completion even if buffer was empty (last sentence already sent)
      onSentence("", true);
    }

    return fullResponse.trim();
  }

  async summarize(transcript: string, agentName: string): Promise<string> {
    const client = this.getClient();
    const model = env.OPENAI_MODEL ?? "gpt-4o-mini";

    const completion = await client.chat.completions.create({
      model,
      messages: [
        {
          role: "user",
          content: `Summarize this voice screening call conducted by AI agent "${agentName}" in 2-3 concise sentences. Focus on candidate's key responses and overall outcome.\n\nTranscript:\n${transcript}`
        }
      ],
      temperature: 0.3,
      max_tokens: 200
    });

    return completion.choices[0]?.message?.content?.trim() ?? "";
  }

  async extract(transcript: string, extractionPrompt: string): Promise<Record<string, unknown>> {
    const client = this.getClient();
    const model = env.OPENAI_MODEL ?? "gpt-4o-mini";

    const completion = await client.chat.completions.create({
      model,
      messages: [
        {
          role: "system",
          content: "You are a data extraction assistant. Extract information from call transcripts and return valid JSON only."
        },
        {
          role: "user",
          content: `${extractionPrompt}\n\nCall transcript:\n${transcript}\n\nReturn only valid JSON, no markdown.`
        }
      ],
      temperature: 0.1,
      max_tokens: 500,
      response_format: { type: "json_object" }
    });

    try {
      const raw = completion.choices[0]?.message?.content ?? "{}";
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
}
