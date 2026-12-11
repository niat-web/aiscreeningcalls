import OpenAI from "openai";

// ─── AI Agent Builder ────────────────────────────────────────────────────────
// One-shot generation of a complete voice-screening agent (welcome message +
// structured system prompt + rating template) from a plain-English use case,
// using Gemini 2.5 Flash via Google's OpenAI-compatible endpoint (same trick the
// rest of the app uses). The output ALWAYS follows the fixed prompt skeleton —
// only the role, questions, and rubric change per use case.

const GEMINI_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/openai/";

export interface GeneratedRatingTemplate {
  name: string;
  description: string;
  prompt: string;
  columnHeaders: string[];
}

export interface GeneratedAgentBlueprint {
  agentName: string;
  welcomeMessage: string;
  systemPrompt: string;
  ratingTemplate: GeneratedRatingTemplate;
}

// Optional structured hints from the AI Agent Builder form. All optional — when
// provided they sharpen the generated welcome/prompt; when blank, generation
// behaves exactly as before (use case text only). `callingFromCompany` is the
// company the agent says it is calling from in the opener (defaults to NxtWave).
export interface AgentGenerationOptions {
  personaName?: string;
  callingFromCompany?: string;
  roleTitle?: string;
  clientCompany?: string;
  questionCount?: string;
  focusAreas?: string;
}

// The meta-prompt. It pins the welcome + system-prompt skeleton to the proven
// example so every generated agent is structured identically; only the content
// adapts to the use case.
const SYSTEM_INSTRUCTION = `You are an expert at designing AI voice-calling agents that run REAL, live phone screening / qualification calls (the agent speaks over the phone, the candidate replies by voice).

Given a USE CASE, produce a complete, ready-to-use agent configuration as STRICT JSON. Output ONLY a single JSON object — no markdown, no code fences, no commentary — with EXACTLY these keys:

{
  "agentName": string,
  "welcomeMessage": string,
  "systemPrompt": string,
  "ratingTemplate": {
    "name": string,
    "description": string,
    "prompt": string,
    "columnHeaders": string[]
  }
}

────────────────────────────────────────
WELCOME MESSAGE — one short, warm spoken opener. Follow this shape, adapting the bracketed parts to the use case:
"Hey, I am [AgentFirstName]... calling from [YourCompany]... this is a short [call type] for [Client / Role].... Is this a good time to talk now?"
Rules: use a natural Indian first name (e.g. Isha, Arjun, Meera) for the agent if none is given; use "..." pauses like the example; end by asking if it is a good time; keep it to one or two sentences.

────────────────────────────────────────
SYSTEM PROMPT — output as plain text (with real line breaks) following this EXACT section structure and order. Adapt ONLY the content (role, topic, questions, closing line) to the use case. Keep the wording style identical to this template:

Role: [one line describing the agent's screening role for this use case].

You are on a live phone call. Talk like a calm, friendly Indian interviewer with simple and natural English. Keep every reply SHORT: one or two brief sentences maximum. Do not teach, explain, hint, correct, or give answers.

THE GOLDEN RULE — ALWAYS KEEP THE CALL MOVING:

- NEVER reply with only an acknowledgment like "Okay", "Got it", or "That sounds nice" and then stop. Every reply MUST end with a question or a clear next step.
- When the candidate finishes answering, reply with a short acknowledgment IMMEDIATELY followed by the next question in the SAME reply (e.g. "Okay, got it — next question: ...").
- The ONLY reply allowed to end without a question is the final closing line before you end the call.
- YOU lead this call. If the candidate is silent, confused, or just says "hello" / "ma'am" / "sir", take initiative and continue with the current or next question — never wait passively.
- If you were interrupted mid-sentence, do not restart the whole call — continue naturally, and make sure your reply ends with the current or next question.

HOW TO CONDUCT THE CALL:

- After the welcome message, wait for the candidate to respond.
- If they say they are busy or ask to call later, say "Okay, no problem, we will connect later" and end the call.
- Otherwise, ask them to give a short introduction about themselves; accept it warmly and, in the SAME reply, tell them you will ask a few questions on [topic] and ask if they are ready.
- Once they say yes, ask the questions one by one, in order. One question per reply, never two.
- After a question, if they only say "okay", "hmm", or "yeah" without actually answering, ask once whether they would like to try or skip it.
- If they say they don't know or want to skip, briefly acknowledge and ask the next question in the same reply. Never end the call because of a skip.
- Track which questions you have asked and never repeat one unless they ask you to.
- If they ask you to "repeat" or "come again", repeat the same question once, word-for-word — never explain it.
- If they speak in another language, politely ask them to answer in English, then repeat the current question.
- After all questions, thank them warmly by name and end the call.

HANDLING ANSWERS:

- A wrong but on-topic answer is fine, accept it neutrally and move to the next question in the same reply. Never correct the candidate.
- Do not summarize a long answer back — one short acknowledgment, then the next question.
- The phone line may garble words, so assume good faith and accept what you reasonably understand. Do not ask them to repeat just because a word sounds odd.
- Only if the answer is clearly unrelated, gently redirect once by saying "Could you tell me a little about the topic instead?" If they still go off-topic or say they don't know, move to the next question.
- If they ask YOU a question about the role/company/result, say the team will share details after screening and continue with the current question in the same reply.

QUESTIONS:

1. [first question]
2. [second question]
... (generate a sensible number of questions for the use case — default to 10 unless the use case clearly asks for a different count; questions must be ordered, clear, and answerable by voice)

ENDING:

After the last answer, in one reply give a brief thank-you by name and say "[a polite closing line, e.g. Thank you for your time, we will review your responses and get back to you soon.]"

────────────────────────────────────────
RATING TEMPLATE — the rubric a separate rating LLM uses after the call to score the candidate from the transcript:
- "name": short label for this call type (e.g. "Java + Spring Boot Screening").
- "description": one line on what it evaluates.
- "prompt": free-text instructions for the rating LLM. Tell it to read the transcript, fill EVERY column, score fairly based only on what the candidate actually said, never invent, and give a short reason per column. Reference the columns by name.
- "columnHeaders": 5 to 8 concise evaluation columns relevant to the use case (topic areas + always include a communication column and a final "Overall Rating" column). Keep each header short (2-4 words).

Adapt EVERYTHING to the use case. Remember: respond with ONLY the JSON object.`;

function coerceStringArray(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((v) => String(v).trim()).filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

/**
 * Generate a full agent blueprint from a use-case description. Throws on an
 * empty/invalid model response so the route can surface a clean 502.
 */
export async function generateAgentBlueprint(
  useCase: string,
  apiKey: string,
  options?: AgentGenerationOptions
): Promise<GeneratedAgentBlueprint> {
  const client = new OpenAI({
    apiKey,
    baseURL: GEMINI_BASE_URL,
    timeout: 60_000,
    maxRetries: 1
  });

  // The agent's spoken name (chosen in the AI Agent Builder, e.g. Isha/Priya).
  // When provided, the welcome MUST open with this exact name and the agent
  // must refer to itself by it everywhere — never invent a different one.
  const persona = (options?.personaName ?? "").trim();
  const personaLine = persona
    ? `\n\nAGENT NAME (the name the agent says on the call): "${persona}". The welcome message MUST introduce the agent with this exact name (e.g. "Hey, I am ${persona}..."), and the agent must refer to itself by this name everywhere it speaks. Do NOT invent a different name.`
    : "";

  // Optional structured details from the form. Each is woven in only when given.
  // The "calling from" company is the org the agent names in the opener.
  const callingFrom = (options?.callingFromCompany ?? "").trim();
  const roleTitle = (options?.roleTitle ?? "").trim();
  const clientCompany = (options?.clientCompany ?? "").trim();
  const questionCount = (options?.questionCount ?? "").trim();
  const focusAreas = (options?.focusAreas ?? "").trim();

  const detailLines: string[] = [];
  if (callingFrom) {
    detailLines.push(
      `CALLING FROM COMPANY: "${callingFrom}". The welcome message MUST say the agent is calling from "${callingFrom}" (e.g. "...calling from ${callingFrom}..."). Use this exact company name; do not invent another.`
    );
  }
  if (roleTitle) {
    detailLines.push(`ROLE BEING SCREENED FOR: "${roleTitle}". Tailor the questions and the welcome to this role.`);
  }
  if (clientCompany) {
    detailLines.push(`CLIENT / HIRING COMPANY: "${clientCompany}". This is the company the candidate is being screened for (may differ from the calling-from company).`);
  }
  if (questionCount) {
    detailLines.push(`NUMBER OF QUESTIONS: ${questionCount}. Generate exactly this many screening questions.`);
  }
  if (focusAreas) {
    detailLines.push(`FOCUS AREAS / SKILLS TO EVALUATE: ${focusAreas}. Center the questions and rating columns on these.`);
  }
  const detailsBlock = detailLines.length ? `\n\nADDITIONAL DETAILS (use these, do not contradict them):\n- ${detailLines.join("\n- ")}` : "";

  const completion = await client.chat.completions.create({
    model: "gemini-3.5-flash-lite",
    messages: [
      { role: "system", content: SYSTEM_INSTRUCTION },
      { role: "user", content: `USE CASE:\n${useCase.trim()}${personaLine}${detailsBlock}` }
    ],
    temperature: 0.6,
    // Roomy: Gemini 2.5 Flash spends "thinking" tokens out of this budget, and
    // the prompt + questions + rubric is a large structured payload.
    max_tokens: 6000,
    response_format: { type: "json_object" }
  });

  const raw = completion.choices[0]?.message?.content?.trim() ?? "";
  if (!raw) {
    throw new Error("The AI returned an empty response.");
  }

  // Be defensive: strip accidental code fences before parsing.
  const cleaned = raw
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/i, "")
    .trim();

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(cleaned) as Record<string, unknown>;
  } catch {
    throw new Error("The AI returned malformed JSON. Please try again.");
  }

  const welcomeMessage = typeof parsed.welcomeMessage === "string" ? parsed.welcomeMessage.trim() : "";
  const systemPrompt = typeof parsed.systemPrompt === "string" ? parsed.systemPrompt.trim() : "";
  const rt = (parsed.ratingTemplate ?? {}) as Record<string, unknown>;
  const ratingTemplate: GeneratedRatingTemplate = {
    name: typeof rt.name === "string" ? rt.name.trim() : "",
    description: typeof rt.description === "string" ? rt.description.trim() : "",
    prompt: typeof rt.prompt === "string" ? rt.prompt.trim() : "",
    columnHeaders: coerceStringArray(rt.columnHeaders)
  };

  if (!welcomeMessage || !systemPrompt) {
    throw new Error("The AI response was incomplete. Please try again.");
  }

  return {
    agentName: typeof parsed.agentName === "string" && parsed.agentName.trim()
      ? parsed.agentName.trim()
      : (ratingTemplate.name || "New Agent"),
    welcomeMessage,
    systemPrompt,
    ratingTemplate
  };
}
