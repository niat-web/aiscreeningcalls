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
// Both services OMIT the parameter entirely when the value is exactly 1, which
// is why Sarvam at 1 runs at its native pace rather than being explicitly told
// to slow down.
//
// Shared by the new-agent draft and the Audio tab's provider switch — keeping
// the value in one place is what stops a new agent and a switched agent
// disagreeing about what "default speed" means.
// ─────────────────────────────────────────────────────────────────────────────

/** Sarvam's own pace is already natural for telephony; slowing it further made
 *  replies drag. Cartesia reads faster at parity, so it keeps the 0.85 trim. */
const TTS_SPEED_BY_PROVIDER: Record<string, number> = {
  sarvam: 1,
  cartesia: 0.85
};

/** Fallback for any provider not listed above. 1 = "leave it alone", which is
 *  the only sane default for an engine whose scale we don't know. */
export const DEFAULT_TTS_SPEED_RATE = 1;

export function defaultTtsSpeedRate(provider: string): number {
  return TTS_SPEED_BY_PROVIDER[provider.trim().toLowerCase()] ?? DEFAULT_TTS_SPEED_RATE;
}
