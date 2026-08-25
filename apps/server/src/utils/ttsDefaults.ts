// ─────────────────────────────────────────────────────────────────────────────
// Per-provider TTS speed defaults.
//
// The two engines read `ttsSpeedRate` on different scales, so one flat number
// cannot suit both:
//
//   Sarvam    passes it straight through as `pace` (1 = the model's own pace).
//   Cartesia  remaps it to its own -1…+1 slider as `speedRate - 1`, so 0.85
//             arrives as -0.15.
//
// Both services OMIT the parameter entirely when the value is exactly 1, so
// Sarvam at 1 runs at its native pace rather than being told to slow down.
//
// Mirrors apps/web/src/lib/ttsDefaults.ts. Duplicated rather than shared
// because the server cannot import from the web bundle; the web copy governs
// what the UI proposes, this one governs agents created straight off the API.
// Keep the two tables in step.
// ─────────────────────────────────────────────────────────────────────────────

const TTS_SPEED_BY_PROVIDER: Record<string, number> = {
  sarvam: 1,
  cartesia: 0.85
};

/** Fallback for any provider not listed above. 1 = "leave it alone", the only
 *  safe default for an engine whose scale we don't know. */
export const DEFAULT_TTS_SPEED_RATE = 1;

export function defaultTtsSpeedRate(provider: string): number {
  return TTS_SPEED_BY_PROVIDER[provider.trim().toLowerCase()] ?? DEFAULT_TTS_SPEED_RATE;
}
