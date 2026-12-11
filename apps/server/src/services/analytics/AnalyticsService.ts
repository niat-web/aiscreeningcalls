import OpenAI from "openai";
import { env } from "../../config/env.js";
import { resolveGeminiCredential } from "../credentials/CredentialResolver.js";

// Post-call analytics (summary + structured extraction) run on Gemini via its
// OpenAI-compatible endpoint — the same provider the calls and ratings use.
// Reuses the org's existing Gemini credential, falling back to env.GEMINI_API_KEY.
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";
// 2.5 models 404 for Google keys from newer projects; 3.5 Flash-Lite works for all.
const ANALYTICS_MODEL = "gemini-3.5-flash-lite";

export class AnalyticsService {
  private async getClient(
    organizationId: string
  ): Promise<{ client: OpenAI; model: string } | null> {
    const cred = await resolveGeminiCredential(organizationId, null);
    const apiKey = cred.apiKey || env.GEMINI_API_KEY;
    if (!apiKey) return null;
    return {
      client: new OpenAI({ apiKey, baseURL: GEMINI_BASE_URL }),
      model: ANALYTICS_MODEL
    };
  }

  async buildSummary(organizationId: string, transcript: string, agentName: string): Promise<string> {
    if (!transcript.trim()) return "";
    try {
      const ctx = await this.getClient(organizationId);
      if (!ctx) return "";
      const completion = await ctx.client.chat.completions.create({
        model: ctx.model,
        messages: [
          {
            role: "user",
            content: `Summarize this voice screening call conducted by AI agent "${agentName}" in 2-3 concise sentences. Focus on candidate's key responses and overall outcome.\n\nTranscript:\n${transcript}`
          }
        ],
        temperature: 0.3,
        max_tokens: 600
      });
      return completion.choices[0]?.message?.content?.trim() ?? "";
    } catch (err) {
      console.error("[AnalyticsService] summarize error:", (err as Error).message);
      return "";
    }
  }

  async extractData(
    organizationId: string,
    transcript: string,
    extractionPrompt: string
  ): Promise<Record<string, unknown>> {
    if (!transcript.trim() || !extractionPrompt.trim()) return {};
    try {
      const ctx = await this.getClient(organizationId);
      if (!ctx) return {};
      const completion = await ctx.client.chat.completions.create({
        model: ctx.model,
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
        max_tokens: 800,
        response_format: { type: "json_object" }
      });
      const raw = completion.choices[0]?.message?.content ?? "{}";
      return JSON.parse(raw) as Record<string, unknown>;
    } catch (err) {
      console.error("[AnalyticsService] extract error:", (err as Error).message);
      return {};
    }
  }
}
