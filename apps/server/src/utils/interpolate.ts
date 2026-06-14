/**
 * Personalized-call variable substitution.
 *
 * Replaces {placeholders} like {name}, {role}, {date} in an agent's welcome
 * message and system prompt with per-call values sourced from the uploaded CSV
 * columns (Call.metadataJson) plus the built-in name / phone / email fields.
 *
 * Design guarantees (so the existing no-variable flow is never affected):
 *   - A text with NO {placeholders} is returned UNCHANGED (pure no-op).
 *   - An unknown placeholder (no matching variable) is left LITERAL — exactly
 *     how an agent behaved before this feature existed. Nothing is silently
 *     removed. (A known variable whose value is empty resolves to "".)
 */

// Matches {name}, { role }, {interview_date}, {interview slot}. The inner token
// is letters/digits/underscore/space/hyphen only — so JSON-ish braces in a
// prompt (e.g. { "key": "value" }) are NOT matched, because their content has
// quotes/colons outside this class. The captured name is trimmed by the caller.
const TOKEN_SOURCE = "\\{([A-Za-z0-9_ -]+)\\}";

/** True if the text contains at least one {variable}-style placeholder. */
export function hasTemplateVariables(text: string | null | undefined): boolean {
  if (!text) return false;
  return new RegExp(TOKEN_SOURCE).test(text);
}

/**
 * Build the case-insensitive variable map for one call. CSV columns
 * (metadataJson) load first; the built-in name / phone / email win over a
 * same-named CSV column so they are always correct.
 */
export function buildCallVariables(call: {
  targetName?: string | null;
  targetPhone?: string | null;
  targetEmail?: string | null;
  metadataJson?: unknown;
}): Record<string, string> {
  const vars: Record<string, string> = {};

  const meta = call.metadataJson;
  if (meta && typeof meta === "object" && !Array.isArray(meta)) {
    for (const [k, v] of Object.entries(meta as Record<string, unknown>)) {
      const key = k.toLowerCase().trim();
      if (key) vars[key] = v == null ? "" : String(v);
    }
  }

  if (call.targetName) vars.name = call.targetName;
  if (call.targetPhone) vars.phone = call.targetPhone;
  if (call.targetEmail) vars.email = call.targetEmail;

  return vars;
}

export interface InterpolateResult {
  /** The text with every KNOWN {placeholder} replaced by its value. */
  text: string;
  /** Lower-cased tokens that had no matching variable (left literal). */
  missing: string[];
}

/**
 * Replace {placeholders} in `text` using `vars` (keys are lower-cased). Unknown
 * placeholders are left untouched and reported in `missing`. Returns the input
 * unchanged when there are no placeholders.
 */
export function interpolateVariables(
  text: string | null | undefined,
  vars: Record<string, string>
): InterpolateResult {
  if (!text) return { text: text ?? "", missing: [] };
  const missing: string[] = [];
  const out = text.replace(new RegExp(TOKEN_SOURCE, "g"), (match: string, rawName: string) => {
    const key = String(rawName).toLowerCase().trim();
    if (Object.prototype.hasOwnProperty.call(vars, key)) {
      return vars[key] ?? "";
    }
    if (!missing.includes(key)) missing.push(key);
    return match; // leave unknown placeholder literal — preserves prior behavior
  });
  return { text: out, missing };
}
