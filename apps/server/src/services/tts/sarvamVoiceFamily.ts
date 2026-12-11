/**
 * Sarvam voices come in two families that do not mix:
 *   - bulbul:v2 / bulbul:v3 speak with plain names ("simran", "shreya").
 *   - bulbul:v4 (bulbul:v4-flash) speaks only with voices named
 *     name_language_style ("simran_en_conversation", "ritu_hi_customer").
 * Sarvam rejects a voice from the wrong family with a 400 ("Speaker 'simran'
 * is not compatible with model bulbul:v4-flash"), which on a live call means
 * the candidate hears nothing.
 */

export const SARVAM_V4_FLASH_MODEL = "bulbul:v4-flash";

/** The v4 voice a new v4 agent starts on when none is chosen. */
export const DEFAULT_SARVAM_V4_VOICE_ID = "simran_en_conversation";

const V4_VOICE_PATTERN = /^[a-z]+_[a-z]+_[a-z_]+$/i;

export function isSarvamV4Model(modelId: string | null | undefined): boolean {
  return /^bulbul:v4/i.test((modelId ?? "").trim());
}

export function isSarvamV4Voice(voiceId: string | null | undefined): boolean {
  return V4_VOICE_PATTERN.test((voiceId ?? "").trim());
}

const warnedPairs = new Set<string>();

/**
 * The model to actually request for this voice. Normally the agent's own
 * model. If the pair does not fit (a v4 model with a v3 voice, or the other
 * way round), it picks the model that fits the voice so the call still has
 * sound, and logs a warning once per pair so the agent can be fixed.
 */
export function sarvamModelForVoice(modelId: string | null | undefined, voiceId: string): string {
  const model = (modelId ?? "").trim() || "bulbul:v3";
  const v4Model = isSarvamV4Model(model);
  const v4Voice = isSarvamV4Voice(voiceId);
  if (v4Model === v4Voice) return model;

  const fallback = v4Voice ? SARVAM_V4_FLASH_MODEL : "bulbul:v3";
  const pair = `${model}|${voiceId}`;
  if (!warnedPairs.has(pair)) {
    warnedPairs.add(pair);
    console.warn(
      `[Sarvam] voice "${voiceId}" does not work with ${model} — using ${fallback} instead. ` +
      `Pick a matching voice in the agent's Audio tab.`
    );
  }
  return fallback;
}
