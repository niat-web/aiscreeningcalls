import type { VoiceRecord } from "@/hooks/useVoices";

// ─────────────────────────────────────────────────────────────────────────────
// Sarvam voices come in two families that do not mix (same rules as the
// server's services/tts/sarvamVoiceFamily.ts):
//   - bulbul:v2 / bulbul:v3 speak with plain names ("simran", "shreya").
//   - bulbul:v4-flash speaks only with voices named name_language_style
//     ("simran_en_conversation"). Sarvam refuses a voice from the other family.
// The Audio tab shows only the voices that fit the agent's model, and swaps
// the voice when the model moves between families.
// ─────────────────────────────────────────────────────────────────────────────

const V4_VOICE_PATTERN = /^[a-z]+_[a-z]+_[a-z_]+$/i;

export function isSarvamV4Model(model: string | null | undefined): boolean {
  return /^bulbul:v4/i.test((model ?? "").trim());
}

export function isSarvamV4Voice(voiceId: string | null | undefined): boolean {
  return V4_VOICE_PATTERN.test((voiceId ?? "").trim());
}

/** The person behind a voice: "simran" for both "simran" and "simran_en_conversation". */
function personOf(voiceId: string): string {
  return voiceId.trim().toLowerCase().split("_")[0];
}

// v4 styles that suit a screening call, best first. Others rank after these.
const PREFERRED_V4_STYLES = ["conversational", "conversation", "customer", "companion", "assistant"];

function styleRank(voiceId: string): number {
  const style = voiceId.toLowerCase().split("_").slice(2).join("_");
  const rank = PREFERRED_V4_STYLES.indexOf(style);
  return rank === -1 ? PREFERRED_V4_STYLES.length : rank;
}

/** The best of several voices: for v4 the most conversational style, else the default or the first. */
function bestOf(list: VoiceRecord[], v4: boolean): VoiceRecord {
  if (!v4) return list.find((v) => v.isDefault) ?? list[0];
  return [...list].sort(
    (a, b) => styleRank(a.voiceId) - styleRank(b.voiceId) || a.name.localeCompare(b.name)
  )[0];
}

/**
 * The voice to switch to when an agent's Sarvam model moves between v4 and
 * the older models. `family` holds only the voices that fit the new model.
 * In order of preference, within `language` when it has any voices:
 *   1. the same person (for v4, in their most conversational style),
 *   2. someone of the same gender,
 *   3. the library's default, then the best remaining voice.
 */
export function pickVoiceForSarvamModel(
  family: VoiceRecord[],
  currentVoiceId: string,
  language: string,
  currentGender: string | null | undefined,
  toV4: boolean
): VoiceRecord | null {
  if (family.length === 0) return null;
  const inLanguage = family.filter((v) => v.language === language);
  const pool = inLanguage.length > 0 ? inLanguage : family;

  const person = personOf(currentVoiceId);
  const samePerson = pool.filter((v) => personOf(v.voiceId) === person);
  if (samePerson.length > 0) return bestOf(samePerson, toV4);

  if (currentGender) {
    const sameGender = pool.filter((v) => v.gender === currentGender);
    if (sameGender.length > 0) return bestOf(sameGender, toV4);
  }

  return pool.find((v) => v.isDefault) ?? bestOf(pool, toV4);
}
