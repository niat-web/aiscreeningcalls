/**
 * Models the super-admin can pick for post-call rating generation
 * (Platform Config → Ratings). The choice is stored in
 * PlatformConfig.ratingModel; null or an unknown value falls back to the
 * default below.
 *
 * Gemini models use the org's Gemini credential (or GEMINI_API_KEY), exactly
 * as calls do. Claude models use ANTHROPIC_API_KEY from the server's
 * environment (Fly secrets).
 */
export interface RatingModelOption {
  id: string;
  label: string;
  provider: "gemini" | "anthropic";
}

export const RATING_MODEL_OPTIONS: RatingModelOption[] = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", provider: "gemini" },
  { id: "gemini-3.5-flash", label: "Gemini 3.5 Flash", provider: "gemini" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite", provider: "gemini" },
  // 2.5 models answer only for Google keys from projects created before the
  // 2.5 cutoff; newer keys get a 404 on them.
  { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash (older Google keys only)", provider: "gemini" },
  { id: "gemini-2.5-flash-lite", label: "Gemini 2.5 Flash-Lite (older Google keys only)", provider: "gemini" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", provider: "anthropic" }
];

export const DEFAULT_RATING_MODEL = "gemini-3.5-flash-lite";

/** The option for a stored value, falling back to the default. */
export function resolveRatingModel(stored: string | null | undefined): RatingModelOption {
  return (
    RATING_MODEL_OPTIONS.find((m) => m.id === stored) ??
    (RATING_MODEL_OPTIONS.find((m) => m.id === DEFAULT_RATING_MODEL) as RatingModelOption)
  );
}

export function isRatingModelId(value: unknown): value is string {
  return typeof value === "string" && RATING_MODEL_OPTIONS.some((m) => m.id === value);
}
