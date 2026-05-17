import OpenAI from "openai";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { resolveGroqCredential } from "../credentials/CredentialResolver.js";

const GROQ_BASE_URL = "https://api.groq.com/openai/v1";
const RATING_MODEL_DEFAULT = "llama-3.3-70b-versatile";

export interface SkillRating {
  rating: number | null;
  reason: string;
  evidence: string;
}

export interface RatingResult {
  selfIntro: { rating: number | null; reason: string };
  communication: { rating: number | null; reason: string };
  skills: Record<string, SkillRating>;
}

const FALLBACK_SKILLS = ["Communication", "Clarity"];

// ─── Non-screening rating templates ──────────────────────────────────────
// Each template defines the fields the post-call evaluator fills in. "score"
// = 1-5 number, "boolean" = Yes/No/Unclear, "label" = one of `options`.
export interface TemplateField {
  key: string;
  label: string;
  kind: "score" | "boolean" | "label";
  options?: string[];
}

export interface TemplateFieldResult {
  label: string;
  kind: "score" | "boolean" | "label";
  value: string;
  reason: string;
}

export const TEMPLATE_SPECS: Record<string, TemplateField[]> = {
  lead_qualification: [
    { key: "interested", label: "Interested", kind: "boolean" },
    { key: "leadQuality", label: "Lead quality", kind: "label", options: ["Hot", "Warm", "Cold"] },
    { key: "budgetSignal", label: "Budget signal", kind: "label", options: ["Strong", "Some", "None"] },
    { key: "timeline", label: "Timeline", kind: "label", options: ["Immediate", "This month", "Later"] }
  ],
  sales: [
    { key: "interested", label: "Interested", kind: "boolean" },
    { key: "conversionLikelihood", label: "Conversion likelihood", kind: "score" },
    { key: "sentiment", label: "Sentiment", kind: "label", options: ["Positive", "Neutral", "Negative"] },
    { key: "nextStep", label: "Next step", kind: "label", options: ["Ready to close", "Follow-up needed", "Send information", "Not interested"] }
  ],
  appointment: [
    { key: "outcome", label: "Outcome", kind: "label", options: ["Confirmed", "Rescheduled", "Cancelled", "No response"] },
    { key: "attendanceLikelihood", label: "Will attend", kind: "label", options: ["Likely", "Unsure", "Unlikely"] }
  ],
  feedback: [
    { key: "sentiment", label: "Sentiment", kind: "label", options: ["Positive", "Neutral", "Negative"] },
    { key: "satisfaction", label: "Satisfaction", kind: "score" },
    { key: "issueResolved", label: "Issue resolved", kind: "boolean" },
    { key: "wouldRecommend", label: "Would recommend", kind: "boolean" }
  ]
};

function normalizeRatingValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const rounded = Math.round(value);
    return rounded >= 1 && rounded <= 5 ? rounded : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return null;

    const match = trimmed.match(/-?\d+(?:\.\d+)?/);
    if (!match) return null;

    const parsed = Number.parseFloat(match[0]);
    if (!Number.isFinite(parsed)) return null;

    const rounded = Math.round(parsed);
    return rounded >= 1 && rounded <= 5 ? rounded : null;
  }

  return null;
}

/**
 * Attempts to auto-extract technical skills from an agent's system prompt.
 * Looks for common patterns like "on ReactJS, NodeJS, and SQLite".
 */
export function extractSkillsFromPrompt(systemPrompt: string): string[] {
  if (!systemPrompt) return [];
  const patterns = [
    /(?:interview(?:er)?|screening|assessment|questions?)\s+on\s+([A-Za-z0-9 ,.+\-/]+?)(?:\.|\n|$)/i,
    /(?:technologies|skills|stack)\s*[:\-]\s*([A-Za-z0-9 ,.+\-/]+?)(?:\.|\n|$)/i,
    /assessing\s+([A-Za-z0-9 ,.+\-/]+?)(?:\.|\n|$)/i
  ];
  for (const re of patterns) {
    const m = systemPrompt.match(re);
    if (m?.[1]) {
      return m[1]
        .split(/,|and|&|\//i)
        .map((s) => s.trim())
        .filter((s) => s.length > 1 && s.length < 40);
    }
  }
  return [];
}

export class RatingService {
  // Rating generation uses Groq — fast, free-tier friendly, and reliable
  // JSON output for structured ratings.
  private async getClient(organizationId: string): Promise<{ client: OpenAI; model: string }> {
    const cred = await resolveGroqCredential(organizationId, null);
    const apiKey = cred.apiKey || env.GROQ_API_KEY;
    if (!apiKey) throw new Error("GROQ_API_KEY not configured for rating generation");

    return {
      client: new OpenAI({ apiKey, baseURL: GROQ_BASE_URL }),
      model: RATING_MODEL_DEFAULT
    };
  }

  /**
   * Generate a structured rating for a completed call.
   * Returns parsed rating + the model name used.
   * Rating always uses Groq llama-3.3-70b (independent of the agent's LLM provider).
   */
  async generate(
    organizationId: string,
    transcript: string,
    skills: string[]
  ): Promise<{ result: RatingResult; model: string }> {
    const skillList = skills.length > 0 ? skills : FALLBACK_SKILLS;
    const { client, model } = await this.getClient(organizationId);

    // 30s timeout so a hung Gemini call doesn't block the Bull worker slot forever
    const abortController = new AbortController();
    const abortTimeout = setTimeout(() => abortController.abort(), 30_000);

    const systemPrompt =
      "You are an impartial technical interview evaluator. Based ONLY on the transcript, rate the candidate. " +
      "CRITICAL — the candidate's answers were captured by automatic speech-to-text over a noisy phone call, so the transcript frequently contains MISRECOGNIZED words: technical terms come out garbled (e.g. \"North East\" or \"Note JS\" for \"NodeJS\", \"crops\" for \"props\", \"escalator\" for a library name). " +
      "Rate the candidate's UNDERLYING TECHNICAL MEANING and INTENT — never the literal wording or transcription quality. " +
      "If the candidate clearly intended a correct concept, give full credit as if they had said it cleanly. Do NOT lower the score for garbled words, broken grammar, accent, or speech-to-text errors. " +
      "Give a LOW score ONLY when the answer is genuinely technically WRONG, irrelevant, or the concept is absent — not when it is merely poorly transcribed. " +
      "For each skill, give an integer rating 1-5, a one-sentence reason (<= 25 words), and a short quote from the candidate as evidence (<= 20 words). " +
      "Rating scale (judged on INTENT, not wording): 1=wrong or no relevant knowledge, 2=partially correct intent, 3=correct basic intent, 4=correct intent with specifics, 5=correct intent with strong detail or examples. " +
      "If a skill was never discussed, set rating to null and reason to 'not assessed'. " +
      "Also rate selfIntro (clarity, relevance, confidence) and communication (fluency) — for these too, do not penalize speech-to-text garbling, only a genuine inability to communicate. " +
      "Return STRICT JSON only, no markdown.";

    const schemaHint = {
      selfIntro: { rating: "1-5 or null", reason: "<=25 words" },
      communication: { rating: "1-5 or null", reason: "<=25 words" },
      skills: skillList.reduce((acc, s) => {
        acc[s] = { rating: "1-5 or null", reason: "<=25 words", evidence: "<=20 words exact quote" };
        return acc;
      }, {} as Record<string, unknown>)
    };

    const userPrompt = `Skills to rate: ${JSON.stringify(skillList)}
Expected JSON shape: ${JSON.stringify(schemaHint)}

Transcript:
${transcript}`;

    let completion;
    try {
      completion = await client.chat.completions.create(
        {
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt }
          ],
          temperature: 0.1,
          max_tokens: 900,
          response_format: { type: "json_object" }
        },
        { signal: abortController.signal as AbortSignal }
      );
    } finally {
      clearTimeout(abortTimeout);
    }

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as Partial<RatingResult>;

    // Normalize: ensure every configured skill is present in result
    const skills_ = (parsed.skills ?? {}) as Record<string, Partial<SkillRating>>;
    const normalizedSkills: Record<string, SkillRating> = {};
    for (const s of skillList) {
      const v = skills_[s] ?? {};
      normalizedSkills[s] = {
        rating: normalizeRatingValue(v.rating),
        reason: typeof v.reason === "string" ? v.reason : "not assessed",
        evidence: typeof v.evidence === "string" ? v.evidence : ""
      };
    }

    const result: RatingResult = {
      selfIntro: {
        rating: normalizeRatingValue(parsed.selfIntro?.rating),
        reason: typeof parsed.selfIntro?.reason === "string" ? parsed.selfIntro.reason : "not assessed"
      },
      communication: {
        rating: normalizeRatingValue(parsed.communication?.rating),
        reason: typeof parsed.communication?.reason === "string" ? parsed.communication.reason : "not assessed"
      },
      skills: normalizedSkills
    };

    return { result, model };
  }

  // Normalize one LLM-returned field value to the field's allowed shape.
  private normalizeFieldValue(field: TemplateField, value: unknown): string {
    const s =
      typeof value === "string" ? value.trim()
        : typeof value === "number" ? String(value)
          : typeof value === "boolean" ? (value ? "Yes" : "No")
            : "";
    if (field.kind === "boolean") {
      if (/^(y|true)/i.test(s)) return "Yes";
      if (/^(n|false)/i.test(s)) return "No";
      return "Unclear";
    }
    if (field.kind === "score") {
      const n = normalizeRatingValue(s);
      return n === null ? "N/A" : String(n);
    }
    // label
    const opts = field.options ?? [];
    const match = opts.find((o) => o.toLowerCase() === s.toLowerCase());
    return match ?? "Unknown";
  }

  /**
   * Generate a rating for a non-screening template (lead qualification, sales,
   * appointment, feedback). Returns one { value, reason } per template field.
   */
  async generateTemplateRating(
    organizationId: string,
    transcript: string,
    template: string
  ): Promise<{ fields: Record<string, TemplateFieldResult>; overall: number | null; model: string }> {
    const spec = TEMPLATE_SPECS[template];
    if (!spec) throw new Error(`Unknown rating template: ${template}`);

    const { client, model } = await this.getClient(organizationId);
    const abortController = new AbortController();
    const abortTimeout = setTimeout(() => abortController.abort(), 30_000);

    const fieldRules = spec
      .map((f) => {
        if (f.kind === "boolean") return `"${f.key}": "Yes", "No" or "Unclear"`;
        if (f.kind === "score") return `"${f.key}": integer 1-5 (1=poor, 5=excellent)`;
        return `"${f.key}": one of ${JSON.stringify(f.options ?? [])}`;
      })
      .join("; ");

    const systemPrompt =
      "You are an impartial call evaluator. Based ONLY on the transcript, assess the call. " +
      "For each field return an object { value, reason }, where reason is one short sentence (<=25 words). " +
      "Field value rules — " + fieldRules + ". " +
      'If the transcript does not cover a field, set value to "Unknown". ' +
      'Return STRICT JSON only, no markdown, shaped as { "fields": { "<key>": { "value": ..., "reason": ... } } }.';

    const userPrompt = `Fields to assess: ${spec.map((f) => f.key).join(", ")}

Transcript:
${transcript}`;

    let completion;
    try {
      completion = await client.chat.completions.create(
        {
          model,
          messages: [
            { role: "system", content: systemPrompt },
            { role: "user", content: userPrompt }
          ],
          temperature: 0.1,
          max_tokens: 700,
          response_format: { type: "json_object" }
        },
        { signal: abortController.signal as AbortSignal }
      );
    } finally {
      clearTimeout(abortTimeout);
    }

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as {
      fields?: Record<string, { value?: unknown; reason?: unknown }>;
    };
    const parsedFields = parsed.fields ?? {};

    const fields: Record<string, TemplateFieldResult> = {};
    let scoreSum = 0;
    let scoreCount = 0;
    for (const f of spec) {
      const v = parsedFields[f.key] ?? {};
      const value = this.normalizeFieldValue(f, v.value);
      fields[f.key] = {
        label: f.label,
        kind: f.kind,
        value,
        reason: typeof v.reason === "string" ? v.reason : ""
      };
      if (f.kind === "score") {
        const n = normalizeRatingValue(value);
        if (n !== null) {
          scoreSum += n;
          scoreCount += 1;
        }
      }
    }

    const overall = scoreCount > 0 ? scoreSum / scoreCount : null;
    return { fields, overall, model };
  }

  /**
   * Generate and persist a rating for a single call.
   * Idempotent: overwrites existing rating row for the call.
   */
  async rateCall(callId: string): Promise<{ status: "rated" | "skipped" | "failed"; reason?: string }> {
    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: {
        agent: true,
        student: true,
        turns: { orderBy: { sequence: "asc" } }
      }
    });

    if (!call) return { status: "failed", reason: "call not found" };
    if (!call.agent) return { status: "failed", reason: "call has no agent" };

    const candidatePhone = call.student?.phone ?? call.targetPhone ?? null;
    const candidateName = call.student?.name ?? call.targetName ?? null;

    const duration = call.durationSeconds ?? 0;
    const transcript =
      call.transcriptText?.trim() ||
      call.turns
        .map((t) => `${t.speaker === "assistant" ? "Agent" : "Candidate"}: ${t.text}`)
        .join("\n");

    if (duration < 30 || transcript.length < 200) {
      await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "skipped" } });
      return { status: "skipped", reason: "call too short for meaningful rating" };
    }

    const ratingTemplate =
      (call.agent as unknown as { ratingTemplate?: string }).ratingTemplate || "screening";

    // ─── Non-screening templates (lead qualification, sales, appointment, feedback) ───
    if (ratingTemplate !== "screening" && TEMPLATE_SPECS[ratingTemplate]) {
      try {
        const { fields, overall, model } = await this.generateTemplateRating(
          call.organizationId,
          transcript,
          ratingTemplate
        );
        await prisma.callRating.upsert({
          where: { callId },
          create: {
            callId,
            organizationId: call.organizationId,
            agentId: call.agentId ?? null,
            candidatePhone,
            candidateName,
            skillRatings: {} as object,
            template: ratingTemplate,
            templateFields: fields as unknown as object,
            overallRating: overall,
            model,
            status: "rated",
            errorMessage: null
          },
          update: {
            agentId: call.agentId ?? null,
            candidatePhone,
            candidateName,
            skillRatings: {} as object,
            template: ratingTemplate,
            templateFields: fields as unknown as object,
            overallRating: overall,
            selfIntroRating: null,
            selfIntroReason: null,
            communicationRating: null,
            communicationReason: null,
            model,
            status: "rated",
            errorMessage: null,
            generatedAt: new Date()
          }
        });
        await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "rated" } });
        return { status: "rated" };
      } catch (err) {
        const msg = (err as Error).message;
        console.error(`[RatingService] Template rating failed for call ${callId}:`, msg);
        await prisma.callRating
          .upsert({
            where: { callId },
            create: {
              callId,
              organizationId: call.organizationId,
              agentId: call.agentId ?? null,
              skillRatings: {} as object,
              template: ratingTemplate,
              model: "",
              status: "failed",
              errorMessage: msg
            },
            update: { status: "failed", errorMessage: msg, generatedAt: new Date() }
          })
          .catch(() => undefined);
        await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "failed" } });
        return { status: "failed", reason: msg };
      }
    }

    // Pull skills from agent.ratingSkills (Json), else auto-extract from prompt
    const agentSkills = (call.agent as unknown as { ratingSkills: unknown }).ratingSkills;
    let skills: string[] = [];
    if (Array.isArray(agentSkills)) {
      skills = (agentSkills as unknown[]).filter((v): v is string => typeof v === "string");
    }
    if (skills.length === 0) {
      skills = extractSkillsFromPrompt(call.agent.systemPrompt ?? "");
    }

    try {
      const { result, model } = await this.generate(
        call.organizationId,
        transcript,
        skills
      );

      // Compute overall rating as weighted average of all numeric ratings
      const numeric: number[] = [];
      if (typeof result.selfIntro.rating === "number") numeric.push(result.selfIntro.rating);
      if (typeof result.communication.rating === "number") numeric.push(result.communication.rating);
      for (const s of Object.values(result.skills)) {
        if (typeof s.rating === "number") numeric.push(s.rating);
      }
      const overall = numeric.length > 0 ? numeric.reduce((a, b) => a + b, 0) / numeric.length : null;

      await prisma.callRating.upsert({
        where: { callId },
        create: {
          callId,
          organizationId: call.organizationId,
          agentId: call.agentId ?? null,
          candidatePhone,
          candidateName,
          selfIntroRating: result.selfIntro.rating ?? null,
          selfIntroReason: result.selfIntro.reason,
          communicationRating: result.communication.rating ?? null,
          communicationReason: result.communication.reason,
          skillRatings: result.skills as unknown as object,
          overallRating: overall,
          model,
          status: "rated",
          errorMessage: null
        },
        update: {
          agentId: call.agentId ?? null,
          candidatePhone,
          candidateName,
          selfIntroRating: result.selfIntro.rating ?? null,
          selfIntroReason: result.selfIntro.reason,
          communicationRating: result.communication.rating ?? null,
          communicationReason: result.communication.reason,
          skillRatings: result.skills as unknown as object,
          overallRating: overall,
          model,
          status: "rated",
          errorMessage: null,
          generatedAt: new Date()
        }
      });

      await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "rated" } });
      return { status: "rated" };
    } catch (err) {
      const msg = (err as Error).message;
      console.error(`[RatingService] Failed for call ${callId}:`, msg);
      await prisma.callRating
        .upsert({
          where: { callId },
          create: {
            callId,
            organizationId: call.organizationId,
            agentId: call.agentId ?? null,
            skillRatings: {} as object,
            model: "",
            status: "failed",
            errorMessage: msg
          },
          update: {
            status: "failed",
            errorMessage: msg,
            generatedAt: new Date()
          }
        })
        .catch(() => undefined);
      await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "failed" } });
      return { status: "failed", reason: msg };
    }
  }
}

export const ratingService = new RatingService();
