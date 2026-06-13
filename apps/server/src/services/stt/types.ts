// Shared streaming-STT callback types used by the kept STT services
// (Sarvam, Cartesia) and the media bridge. Kept provider-neutral so they
// don't live inside any one provider's service file.

export type TranscriptCallback = (
  text: string,
  isFinal: boolean,
  speechFinal: boolean
) => void;

/** Fired when the provider's VAD detects the speaker truly stopped talking. */
export type UtteranceEndCallback = () => void;

/**
 * Fired when the provider's VAD detects the speaker JUST STARTED talking.
 * The earliest signal we can get — fires BEFORE any transcript text is
 * available. Used for preemptive barge-in: stop the agent's audio the moment
 * the human opens their mouth.
 */
export type SpeechStartedCallback = () => void;
