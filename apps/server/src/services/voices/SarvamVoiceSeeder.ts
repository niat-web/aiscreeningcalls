import { prisma } from "../../db/prisma.js";
import { SARVAM_V4_VOICE_IDS } from "./sarvamV4Voices.js";

interface SeedVoice {
  name: string;
  voiceId: string;
  language: "en" | "hi";
  gender: "male" | "female";
  description: string;
}

// Sarvam bulbul:v3 speakers — taken directly from Sarvam's live playground
// at dashboard.sarvam.ai/text-to-speech (as of April 2026).
// Language-agnostic: the same speaker can produce English or Hindi audio
// (controlled by target_language_code at API call time).
interface SarvamSpeaker {
  displayName: string;
  voiceId: string;     // lowercase API identifier
  gender: "male" | "female";
  tagline: string;
}

const SARVAM_V3_SPEAKERS: SarvamSpeaker[] = [
  { displayName: "Sumit",   voiceId: "sumit",   gender: "male",   tagline: "Balanced warmth with professionalism" },
  { displayName: "Ritu",    voiceId: "ritu",    gender: "female", tagline: "Soft, approachable voice for customer interactions" },
  { displayName: "Shubh",   voiceId: "shubh",   gender: "male",   tagline: "Friendly default voice for IVR and support" },
  { displayName: "Amit",    voiceId: "amit",    gender: "male",   tagline: "Formal voice for business communications" },
  { displayName: "Pooja",   voiceId: "pooja",   gender: "female", tagline: "Encouraging voice for assistance flows" },
  { displayName: "Manan",   voiceId: "manan",   gender: "male",   tagline: "Consistent voice for automated systems" },
  { displayName: "Simran",  voiceId: "simran",  gender: "female", tagline: "Warm voice for conversational interfaces" },
  { displayName: "Rahul",   voiceId: "rahul",   gender: "male",   tagline: "Composed voice that builds trust" },
  { displayName: "Kavya",   voiceId: "kavya",   gender: "female", tagline: "Everyday conversational tone" },
  { displayName: "Ratan",   voiceId: "ratan",   gender: "male",   tagline: "Sharp articulation for clarity" },
  { displayName: "Priya",   voiceId: "priya",   gender: "female", tagline: "Upbeat voice with personality" },
  { displayName: "Ishita",  voiceId: "ishita",  gender: "female", tagline: "Polished voice for enterprise use" },
  { displayName: "Shreya",  voiceId: "shreya",  gender: "female", tagline: "Precise pronunciation and enunciation" },
  { displayName: "Shruti",  voiceId: "shruti",  gender: "female", tagline: "Sweet and melodious voice" }
];

// Build one English and one Hindi entry per speaker so both show up in
// the agent's Voice dropdown depending on the agent's language setting.
const SARVAM_VOICES: SeedVoice[] = SARVAM_V3_SPEAKERS.flatMap((s) => [
  {
    name: `${s.displayName} (English)`,
    voiceId: s.voiceId,
    language: "en" as const,
    gender: s.gender,
    description: `${s.tagline} — English (bulbul:v3)`
  },
  {
    name: `${s.displayName} (Hindi)`,
    voiceId: s.voiceId,
    language: "hi" as const,
    gender: s.gender,
    description: `${s.tagline} — Hindi (bulbul:v3)`
  }
]);

/**
 * Auto-seeds Sarvam bulbul:v3 voices (English + Hindi) for an organization.
 * Runs lazily on the first GET /api/voices call per org.
 *
 * Per-voice idempotent: only adds voices keyed by (voiceId, language) that
 * are missing. Adding new entries to SARVAM_V3_SPEAKERS will backfill
 * existing orgs on the next /api/voices load.
 *
 * Shreya (English) is marked as default on a fresh seed.
 */
export async function seedSarvamVoicesForOrganization(organizationId: string): Promise<number> {
  const existing = await prisma.voice.findMany({
    where: { organizationId, provider: "sarvam" },
    select: { voiceId: true, language: true }
  });
  const existingKeys = new Set(existing.map((v) => `${v.voiceId}::${v.language}`));
  const hasAnyVoices = existing.length > 0;

  let seeded = 0;
  for (const v of SARVAM_VOICES) {
    const key = `${v.voiceId}::${v.language}`;
    if (existingKeys.has(key)) continue;

    await prisma.voice.create({
      data: {
        organizationId,
        name: v.name,
        provider: "sarvam",
        voiceId: v.voiceId,
        language: v.language,
        gender: v.gender,
        description: v.description,
        isDefault: !hasAnyVoices && v.voiceId === "shreya" && v.language === "en"
      }
    });
    seeded++;
  }

  if (seeded > 0) {
    console.log(`[SarvamVoiceSeeder] Seeded ${seeded} Sarvam voices for org ${organizationId}`);
  }
  return seeded;
}

// ─── bulbul:v4-flash voices ──────────────────────────────────────────────────
// v4 voices are named name_language_style ("simran_en_conversation") and only
// work with a bulbul:v4 model; the agent's Audio tab shows them only when the
// agent's model is bulbul:v4-flash.

// The Voice Library language each v4 language code is listed under. Hinglish
// ("enhi") voices are listed under both English and Hindi. Assamese ("as") is
// left out: the app does not offer Assamese calls.
const V4_LIBRARY_LANGUAGES: Record<string, string[]> = {
  en: ["en"],
  hi: ["hi"],
  enhi: ["en", "hi"],
  bn: ["bn"],
  gu: ["gu"],
  kn: ["kn"],
  mr: ["mr"],
  pa: ["pa"],
  ta: ["ta"],
  te: ["te"]
};

const LIBRARY_LANGUAGE_NAMES: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  bn: "Bengali",
  gu: "Gujarati",
  kn: "Kannada",
  mr: "Marathi",
  pa: "Punjabi",
  ta: "Tamil",
  te: "Telugu"
};

const STYLE_WORDS: Record<string, string> = {
  latenight: "Late Night",
  edtech: "EdTech",
  ecomm: "E-commerce",
  kyc: "KYC"
};

function titleWord(word: string): string {
  return STYLE_WORDS[word] ?? word.charAt(0).toUpperCase() + word.slice(1);
}

// "customer" → "Customer", "sports_energetic" → "Sports (Energetic)".
function styleLabel(style: string): string {
  const [main, ...rest] = style.split("_");
  return rest.length ? `${titleWord(main)} (${rest.map(titleWord).join(", ")})` : titleWord(main);
}

// Sarvam publishes no gender for v4 voices. Only the people who are also v3
// speakers (whose gender Sarvam does publish) get one; the rest stay blank
// rather than guessed, and still show under the "All" gender filter.
const KNOWN_GENDERS: Record<string, "male" | "female"> = Object.fromEntries(
  SARVAM_V3_SPEAKERS.map((s) => [s.voiceId, s.gender])
);

interface V4SeedVoice {
  name: string;
  voiceId: string;
  language: string;
  gender: "male" | "female" | null;
  description: string;
}

function buildV4SeedVoices(): V4SeedVoice[] {
  const rows: V4SeedVoice[] = [];
  for (const voiceId of SARVAM_V4_VOICE_IDS) {
    const [person, code, ...styleParts] = voiceId.split("_");
    const libraryLanguages = V4_LIBRARY_LANGUAGES[code];
    if (!libraryLanguages || styleParts.length === 0) continue;
    const style = styleLabel(styleParts.join("_"));
    const hinglish = code === "enhi";
    for (const language of libraryLanguages) {
      rows.push({
        name: `${titleWord(person)} – ${style}${hinglish ? " (Hinglish)" : ""}`,
        voiceId,
        language,
        gender: KNOWN_GENDERS[person] ?? null,
        description:
          `${style} style${hinglish ? ", Hinglish" : ""} — ` +
          `${LIBRARY_LANGUAGE_NAMES[language] ?? language} (bulbul:v4-flash)`
      });
    }
  }
  return rows;
}

// Orgs this process has already seen with v4 voices, so later page loads
// skip the check. Concurrent loads on one machine share a single run.
const v4SeededOrgs = new Set<string>();
const v4SeedsInFlight = new Map<string, Promise<number>>();

/**
 * Adds the bulbul:v4-flash voices to an organization's Voice Library, ONCE:
 * only when it holds no v4 voice at all. Unlike the v3 list above, nothing is
 * backfilled afterwards, so v4 voices the admin deletes stay deleted (unless
 * every single one is deleted, which counts as a fresh library).
 *
 * Two machines can both see "none yet" and both add the set. Each one then
 * removes duplicates, keeping the oldest copy of every voice and language, so
 * the library always ends up with exactly one of each.
 */
export async function seedSarvamV4VoicesForOrganization(organizationId: string): Promise<number> {
  if (v4SeededOrgs.has(organizationId)) return 0;
  const inFlight = v4SeedsInFlight.get(organizationId);
  if (inFlight) return inFlight;

  const run = (async () => {
    const existing = await prisma.voice.count({
      where: { organizationId, provider: "sarvam", voiceId: { contains: "_" } }
    });
    if (existing > 0) {
      v4SeededOrgs.add(organizationId);
      return 0;
    }

    const created = await prisma.voice.createMany({
      data: buildV4SeedVoices().map((v) => ({
        organizationId,
        provider: "sarvam",
        isDefault: false,
        ...v
      }))
    });
    await removeDuplicateV4Voices(organizationId);
    v4SeededOrgs.add(organizationId);
    console.log(
      `[SarvamVoiceSeeder] Added ${created.count} bulbul:v4-flash voices for org ${organizationId}`
    );
    return created.count;
  })().finally(() => {
    v4SeedsInFlight.delete(organizationId);
  });

  v4SeedsInFlight.set(organizationId, run);
  return run;
}

async function removeDuplicateV4Voices(organizationId: string): Promise<void> {
  const rows = await prisma.voice.findMany({
    where: { organizationId, provider: "sarvam", voiceId: { contains: "_" } },
    select: { id: true, voiceId: true, language: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }]
  });
  const kept = new Set<string>();
  const duplicates: string[] = [];
  for (const row of rows) {
    const key = `${row.voiceId}::${row.language}`;
    if (kept.has(key)) duplicates.push(row.id);
    else kept.add(key);
  }
  if (duplicates.length > 0) {
    await prisma.voice.deleteMany({ where: { id: { in: duplicates } } });
    console.log(
      `[SarvamVoiceSeeder] Removed ${duplicates.length} duplicate v4 voices for org ${organizationId}`
    );
  }
}
