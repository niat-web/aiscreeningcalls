import OpenAI from "openai";
import { env } from "../../config/env.js";
import { prisma } from "../../db/prisma.js";
import { resolveGeminiCredential } from "../credentials/CredentialResolver.js";
import { getPlatformOrgId } from "../credentials/EnvCredentialSeeder.js";
import { publishNotification } from "../../websocket/NotificationHub.js";

// Gemini exposes an OpenAI-compatible endpoint, so the OpenAI SDK below works
// unchanged — only the base URL, key and model differ from the old Groq setup.
// Switched off Groq's llama-3.3-70b-versatile because its per-day token cap
// (TPD) was rate-limiting (429) the rating worker.
const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";
const RATING_MODEL_DEFAULT = "gemini-2.5-flash";

// ─── Stage 2: header-based dynamic rating ────────────────────────────────
// A "cell" is the LLM's value for one column header. The LLM picks the kind
// at generation time based on what the column is asking for.
export interface RatingCell {
  value: string;
  reason: string;
  kind: "rating" | "boolean" | "label" | "text";
}

/**
 * Resolve a template slug to the row in the RatingTemplate table.
 * Lookup order: org-owned template with that slug → platform system template
 * with that slug → null (caller falls back to "screening" defaults).
 */
async function resolveTemplateBySlug(
  organizationId: string,
  slug: string
): Promise<{ id: string; slug: string; name: string; prompt: string; columnHeaders: string[] } | null> {
  const orgOwned = await prisma.ratingTemplate.findFirst({
    where: { organizationId, slug }
  });
  if (orgOwned) return orgOwned;

  const platformOrgId = await getPlatformOrgId();
  if (!platformOrgId || platformOrgId === organizationId) return null;
  const system = await prisma.ratingTemplate.findFirst({
    where: { organizationId: platformOrgId, slug, isSystem: true }
  });
  return system;
}

function normalizeCellKind(value: unknown): RatingCell["kind"] {
  const s = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (s === "rating" || s === "score" || s === "number") return "rating";
  if (s === "boolean" || s === "yes/no" || s === "yes_no") return "boolean";
  if (s === "label" || s === "category" || s === "enum") return "label";
  return "text";
}

function normalizeCellValue(kind: RatingCell["kind"], raw: unknown): string {
  if (raw == null) return "";
  const s =
    typeof raw === "string"
      ? raw.trim()
      : typeof raw === "number" || typeof raw === "boolean"
        ? String(raw)
        : "";
  if (!s) return "";
  if (kind === "rating") {
    const match = s.match(/-?\d+(?:\.\d+)?/);
    if (!match) return s;
    const n = Math.round(Number.parseFloat(match[0]));
    if (!Number.isFinite(n)) return s;
    return String(Math.max(1, Math.min(5, n)));
  }
  if (kind === "boolean") {
    if (/^(y|true|yes)/i.test(s)) return "Yes";
    if (/^(n|false|no)/i.test(s)) return "No";
    return "Unclear";
  }
  return s;
}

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
  // Rating generation uses Gemini (gemini-2.5-flash) via its OpenAI-compatible
  // endpoint — same structured-JSON prompts as before, with far higher rate
  // limits than Groq's per-day token cap. Reuses the org's existing Gemini
  // credential (the same one calls use), falling back to env.GEMINI_API_KEY.
  private async getClient(organizationId: string): Promise<{ client: OpenAI; model: string }> {
    const cred = await resolveGeminiCredential(organizationId, null);
    const apiKey = cred.apiKey || env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY not configured for rating generation");

    return {
      client: new OpenAI({ apiKey, baseURL: GEMINI_BASE_URL }),
      model: RATING_MODEL_DEFAULT
    };
  }

  /**
   * Generate a structured rating for a completed call.
   * Returns parsed rating + the model name used.
   * Rating always uses Gemini gemini-2.5-flash (independent of the agent's LLM provider).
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
          // Gemini 2.5 Flash spends "thinking" tokens out of this budget, so a
          // low cap truncates the JSON ("Unterminated string"). Keep it roomy.
          max_tokens: 3000,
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
          // Roomy so Gemini's thinking tokens don't truncate the JSON.
          max_tokens: 2500,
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
   * Stage 2: generic header-based rating. Sends the four inputs (template
   * prompt + agent prompt + transcript + column headers) to the LLM and asks
   * it to fill one cell per header. The LLM also picks the appropriate kind
   * per cell (rating / boolean / label / text). Returns normalized cells +
   * the overall (mean of rating-kind cells).
   */
  async generateCells(
    organizationId: string,
    transcript: string,
    columnHeaders: string[],
    templatePrompt: string,
    agentPrompt: string
  ): Promise<{ cells: Record<string, RatingCell>; overall: number | null; remarks: string; model: string }> {
    const headers = columnHeaders.filter((h) => h && h.trim().length > 0);
    if (headers.length === 0) {
      return { cells: {}, overall: null, remarks: "", model: RATING_MODEL_DEFAULT };
    }
    const { client, model } = await this.getClient(organizationId);

    const abortController = new AbortController();
    const abortTimeout = setTimeout(() => abortController.abort(), 30_000);

    const systemPrompt = [
      "You are an impartial call evaluator. Read the transcript and produce one cell per column header.",
      "For each cell you MUST decide the appropriate kind from the column's intent:",
      "  - kind='rating' → an integer 1-5 (1=poor, 5=excellent).",
      "  - kind='boolean' → 'Yes' / 'No' / 'Unclear'.",
      "  - kind='label' → a short categorical label (e.g. 'Hot', 'Positive', 'Confirmed').",
      "  - kind='text' → a brief free-text answer (<= 12 words).",
      "Speech-to-text often garbles technical terms. Score the candidate's INTENT, not the literal wording.",
      "",
      "EVIDENCE RULES — these override everything else:",
      "  - A numeric score (kind='rating') is allowed ONLY when the transcript contains actual candidate content relevant to that column — real sentences the candidate spoke that demonstrate the skill.",
      "  - Short confirmations/refusals ('yes', 'no', 'okay', 'hmm', 'no ma'am') are NEVER sufficient evidence to score a skill column (fluency, clarity, empathy, communication, self-intro, fit, etc.). In that case the cell MUST be value='N/A', reason='not assessed — no relevant candidate content'.",
      "  - SELF-CHECK: if your reason would say 'too short to assess', 'insufficient interaction', 'cannot assess', 'call ended prematurely' or anything similar, then the value MUST be 'N/A' — never a number. Giving a score while admitting you could not assess is forbidden.",
      "  - NEVER punish missing evidence with a low score. Absence of evidence = 'N/A', not 1/5.",
      "  - kind='boolean' / 'label' / 'text' cells MAY still be answered when the transcript states the answer explicitly (e.g. candidate clearly declined an offline drive → 'No'). Otherwise they are also 'N/A'.",
      "  - It is completely fine for MOST or ALL columns to be 'N/A' on a short call. Do not invent scores to fill the table.",
      "",
      "If a column was never covered in the call, set value='N/A' and reason='not assessed'.",
      "Reasons must be ONE sentence, <= 25 words.",
      "ALSO return a top-level 'remarks' string: a 1-2 sentence (<= 40 words) overall observation about the call — how the candidate came across, anything notable (declined, unavailable, strong/weak areas, cut the call short, background noise). Plain factual tone.",
      "Return STRICT JSON only — no markdown.",
      "",
      "Template guidance (rubric instructions):",
      templatePrompt || "(none)",
      "",
      "Agent context (the prompt the agent used during the call — gives you domain context):",
      agentPrompt || "(none)"
    ].join("\n");

    const schemaHint = headers.reduce((acc, h) => {
      acc[h] = { kind: "rating|boolean|label|text", value: "<the value>", reason: "<= 25 words" };
      return acc;
    }, {} as Record<string, unknown>);

    const userPrompt = [
      `Column headers to evaluate (one cell per header, keys must MATCH the headers exactly):`,
      JSON.stringify(headers),
      "",
      "Expected JSON shape:",
      JSON.stringify({ cells: schemaHint, remarks: "<1-2 sentence overall observation>" }),
      "",
      "Transcript:",
      transcript
    ].join("\n");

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
          // Roomy so Gemini's thinking tokens don't truncate the JSON (this
          // call emits one value per column, so it can be the longest output).
          max_tokens: 4000,
          response_format: { type: "json_object" }
        },
        { signal: abortController.signal as AbortSignal }
      );
    } finally {
      clearTimeout(abortTimeout);
    }

    const raw = completion.choices[0]?.message?.content ?? "{}";
    const parsed = JSON.parse(raw) as {
      cells?: Record<string, { value?: unknown; reason?: unknown; kind?: unknown }>;
      remarks?: unknown;
    };
    const incoming = parsed.cells ?? {};
    const remarks = typeof parsed.remarks === "string" ? parsed.remarks.trim() : "";

    const cells: Record<string, RatingCell> = {};
    let ratingSum = 0;
    let ratingCount = 0;
    for (const header of headers) {
      const raw = incoming[header] ?? {};
      const kind = normalizeCellKind(raw.kind);
      const value = normalizeCellValue(kind, raw.value);
      const reason = typeof raw.reason === "string" ? raw.reason : "";
      cells[header] = { value, reason, kind };
      if (kind === "rating") {
        const n = Number(value);
        if (Number.isFinite(n) && n >= 1 && n <= 5) {
          ratingSum += n;
          ratingCount += 1;
        }
      }
    }

    const overall = ratingCount > 0 ? ratingSum / ratingCount : null;
    return { cells, overall, remarks, model };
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

    // Announcement agents play a one-way message and hang up — there's no
    // candidate response to grade, so rating doesn't apply. Mark as skipped
    // so the call doesn't get re-picked-up on every auto-tick.
    if (call.agent.conversationEngine === "announcement") {
      await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "skipped" } });
      return { status: "skipped", reason: "announcement engine — no rating applicable" };
    }

    const candidatePhone = call.student?.phone ?? call.targetPhone ?? null;
    const candidateName = call.student?.name ?? call.targetName ?? null;

    const transcript =
      call.transcriptText?.trim() ||
      call.turns
        .map((t) => `${t.speaker === "assistant" ? "Agent" : "Candidate"}: ${t.text}`)
        .join("\n");

    // Rate any call where the candidate actually spoke at least once — even a
    // single short turn (e.g. "No"). Skip ONLY when the candidate never
    // responded: structured turns exist but none are the candidate's (an
    // agent-only call). If there are no turns at all, fall through and rate (the
    // transcript is present, per the worker filter). Per-column "N/A" for
    // anything that can't be assessed is left to the rating model.
    const candidateTurns = call.turns.filter((t) => t.speaker !== "assistant").length;
    if (call.turns.length > 0 && candidateTurns === 0) {
      await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "skipped" } });
      return { status: "skipped", reason: "no candidate turns — agent-only call" };
    }

    const slug =
      (call.agent as unknown as { ratingTemplate?: string }).ratingTemplate || "screening";

    // ─── Stage 2: header-based dynamic rating ─────────────────────────────
    // Resolve template by slug. If the slug doesn't resolve (e.g. agent has
    // a stale slug from a deleted template), fall back to a minimal screening
    // shape with sensible default headers so we still produce a usable row.
    const tpl = await resolveTemplateBySlug(call.organizationId, slug);
    const headers =
      tpl?.columnHeaders && tpl.columnHeaders.length > 0
        ? tpl.columnHeaders
        : ["Self Intro", "Communication", "Overall Fit"];
    const templatePrompt = tpl?.prompt ?? "";
    const agentPrompt = call.agent.systemPrompt ?? "";

    try {
      const { cells, overall, remarks, model } = await this.generateCells(
        call.organizationId,
        transcript,
        headers,
        templatePrompt,
        agentPrompt
      );

      await prisma.callRating.upsert({
        where: { callId },
        create: {
          callId,
          organizationId: call.organizationId,
          agentId: call.agentId ?? null,
          candidatePhone,
          candidateName,
          template: slug,
          cells: cells as unknown as object,
          columnHeaders: headers,
          // legacy fields cleared on new ratings
          skillRatings: {} as object,
          templateFields: undefined,
          selfIntroRating: null,
          selfIntroReason: null,
          communicationRating: null,
          communicationReason: null,
          remarks: remarks || null,
          overallRating: overall,
          model,
          status: "rated",
          errorMessage: null
        },
        update: {
          agentId: call.agentId ?? null,
          candidatePhone,
          candidateName,
          template: slug,
          cells: cells as unknown as object,
          columnHeaders: headers,
          skillRatings: {} as object,
          templateFields: undefined,
          selfIntroRating: null,
          selfIntroReason: null,
          communicationRating: null,
          communicationReason: null,
          remarks: remarks || null,
          overallRating: overall,
          model,
          status: "rated",
          errorMessage: null,
          generatedAt: new Date()
        }
      });

      await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "rated" } });

      // Fan-out: notify everyone in the org that a fresh rating has arrived.
      // Silent no-op if no clients are connected.
      publishNotification({
        type: "rating.created",
        orgId: call.organizationId,
        callId,
        candidateName,
        overallRating: overall,
        agentName: call.agent?.name ?? null,
        at: new Date().toISOString()
      });

      // Also deliver to any org-configured outbound webhook subscriptions
      // (separate channel from the in-app notification fan-out above).
      try {
        const { dispatchWebhookEvent } = await import("../webhooks/WebhookDispatcher.js");
        void dispatchWebhookEvent(call.organizationId, "rating.created", {
          callId,
          candidateName,
          overallRating: overall,
          agentName: call.agent?.name ?? null
        });
      } catch {
        /* best-effort */
      }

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
            template: slug,
            columnHeaders: headers,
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
}

export const ratingService = new RatingService();
