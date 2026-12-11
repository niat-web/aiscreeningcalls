/**
 * Helpers for what the candidate says WHILE the agent is talking.
 *
 * 1. isBackchannel — "okay", "hmm", "yes", "haan", "achha"… said over the
 *    agent is a listener's acknowledgement, not an interruption. The agent
 *    should keep talking instead of stopping and restarting its line.
 *
 * 2. heardPrefix — when the agent IS cut off, estimate how much of the
 *    sentence it was saying actually reached the candidate, so the AI can
 *    continue from there instead of starting the line over.
 *
 * Both are pure functions so they can be tested without a call.
 */

// Words that, on their own or together, only acknowledge. "No", "wait",
// "hello", "sorry", "what" and anything with content are deliberately NOT
// here: those must still stop the agent.
const BACKCHANNEL_WORDS = new Set([
  // English
  "ok", "okay", "okey", "okk", "okkay", "k", "kay",
  "yes", "yeah", "yea", "yep", "yup", "ya", "yah", "yas",
  "right", "alright", "allright", "sure", "fine", "correct", "exactly", "true",
  "got", "it", "see", "i", "understood", "understand", "noted",
  "hmm", "hm", "hmmm", "mm", "mmm", "mhm", "mmhmm", "uh", "huh", "uhhuh", "ah", "aha", "oh", "ohh", "oho",
  "go", "on", "ahead", "carry", "continue", "please", "tell", "me", "listening", "i'm", "im",
  "sir", "madam", "mam", "ma'am", "good", "great", "nice", "cool", "wow",
  // Hindi (romanised)
  "haan", "han", "haa", "ha", "haanji", "hanji", "ji", "jee", "achha", "accha", "acha", "achcha",
  "theek", "thik", "hai", "sahi", "bilkul", "boliye", "bolo", "batao", "bataiye",
  // Telugu / Tamil / Kannada (romanised)
  "avunu", "avnu", "sare", "sari", "seri", "cheppandi", "cheppu", "andi", "aa", "aama", "sollunga", "houdu", "heli",
  // Devanagari forms the recogniser sometimes returns
  "हाँ", "हां", "हा", "जी", "अच्छा", "ठीक", "है", "ओके"
]);

const MAX_BACKCHANNEL_WORDS = 4;

function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[.,!?;:"“”()\[\]{}…।-]+/g, " ")
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

/** True when the whole utterance is only an acknowledgement ("okay", "hmm, yes", "haan ji"). */
export function isBackchannel(text: string): boolean {
  // "Okay?" / "Huh?" / "Yes?" ask something — the agent must stop and answer.
  if (text.includes("?")) return false;
  const words = tokens(text);
  if (words.length === 0 || words.length > MAX_BACKCHANNEL_WORDS) return false;
  // These only count inside a real acknowledgement ("got it", "tell me",
  // "go ahead", "theek hai"), never as the whole utterance.
  const fillerOnly = new Set(["i", "it", "me", "hai", "i'm", "im", "please", "ahead"]);
  if (words.every((w) => fillerOnly.has(w))) return false;
  return words.every((w) => BACKCHANNEL_WORDS.has(w));
}

export interface HeardEstimate {
  /** The whole sentence was (practically) heard. */
  whole: boolean;
  /** Words heard when not whole, without trailing punctuation. Empty = too little to matter. */
  prefix: string;
}

/**
 * How much of `sentence` the candidate heard after `heardMs` of playback, at
 * this voice's measured speed (`msPerChar`). Rounds DOWN to a word boundary so
 * the AI never assumes a word was heard that was not.
 */
export function heardPrefix(sentence: string, heardMs: number, msPerChar: number): HeardEstimate {
  const text = sentence.trim();
  if (!text || heardMs <= 0 || msPerChar <= 0) return { whole: false, prefix: "" };
  const chars = Math.floor(heardMs / msPerChar);
  if (chars >= Math.floor(text.length * 0.85)) return { whole: true, prefix: "" };
  const cut = text.lastIndexOf(" ", chars);
  if (cut <= 0) return { whole: false, prefix: "" };
  const prefix = text.slice(0, cut).trim().replace(/[\s,;:–—-]+$/g, "");
  if (prefix.split(/\s+/).length < 2) return { whole: false, prefix: "" };
  return { whole: false, prefix };
}
