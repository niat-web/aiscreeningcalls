import { env } from "../../config/env.js";

/**
 * Decides whether a call's Plivo <Stream> asks for Plivo's noise-cancellation
 * add-on, which is billed on every streamed minute on top of the call itself.
 *
 * Who decides, in this order:
 *   1. PLIVO_NOISE_CANCELLATION=on|off forces it for every call.
 *   2. Otherwise ("agent", the default) each agent's own "Noise Cancellation"
 *      switch in its Call tab decides. That switch defaults to off.
 *
 * Our own background-voice filter (services/audio/NearFieldGate) runs on every
 * call either way, so turning this off only removes Plivo's extra pass.
 *
 * When off, the attributes are left out entirely, which is the exact <Stream>
 * form the app used before noise cancellation was added. When on, level 85 is
 * Plivo's default and recommended balance.
 */
export function plivoNoiseCancellation(agentSetting: boolean | null | undefined): {
  enabled: boolean;
  /** Attributes to splice into the <Stream> tag, with a trailing space, or "". */
  attrs: string;
  /** For logs: what made the decision. */
  decidedBy: "agent setting" | "PLIVO_NOISE_CANCELLATION";
} {
  const mode = env.PLIVO_NOISE_CANCELLATION;
  const enabled = mode === "on" ? true : mode === "off" ? false : agentSetting === true;
  return {
    enabled,
    attrs: enabled ? `noiseCancellation="true" noiseCancellationLevel="85" ` : "",
    decidedBy: mode === "agent" ? "agent setting" : "PLIVO_NOISE_CANCELLATION"
  };
}
