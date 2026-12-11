/**
 * NearFieldGate — keeps the candidate's own voice and silences quieter voices
 * behind them, before the audio reaches speech-to-text.
 *
 * WHY: a phone picks up everyone in the room. The candidate holds the phone at
 * their mouth, so their voice arrives far louder than a colleague two metres
 * away — typically 20-35 dB louder. Speech-to-text cannot tell the two apart:
 * it transcribed the background talker too, and its voice-activity signal
 * fired on them. That is what kept a finished turn open ("the candidate is
 * still speaking") and what cut the agent off mid-sentence in noisy rooms.
 *
 * HOW: the gate learns the level of the loudest sustained talker on the line
 * (the candidate) and replaces every frame that is more than `marginDb` quieter
 * than that with digital silence. Speech-to-text then sees silence where the
 * background voice was, so its transcripts and its voice-activity events only
 * follow the candidate.
 *
 * It is deliberately conservative — it fails OPEN:
 *   - Until it has heard enough speech to know the candidate's level, every
 *     frame passes untouched (exactly the old behaviour).
 *   - A hangover keeps the gate open after each loud frame so quiet consonants
 *     and trailing syllables of the candidate's own words are never clipped.
 *   - If it is the candidate's turn and only "quiet" speech has been heard for
 *     a while, it assumes the candidate themselves got quieter (speakerphone,
 *     moved away), re-learns the level and REPLAYS the audio it held back, so
 *     those words are delayed rather than lost.
 *
 * Pure and synchronous: no timers, no I/O. All time is audio time (8 kHz
 * mu-law, 8 samples per millisecond), so it behaves identically in tests.
 */

// mu-law byte → linear 16-bit sample (ITU-T G.711).
const MULAW_TO_LINEAR: Int16Array = (() => {
  const expLut = [0, 132, 396, 924, 1980, 4092, 8316, 16764];
  const table = new Int16Array(256);
  for (let i = 0; i < 256; i++) {
    const u = ~i & 0xff;
    const sign = u & 0x80;
    const exponent = (u >> 4) & 0x07;
    const mantissa = u & 0x0f;
    let sample = expLut[exponent] + (mantissa << (exponent + 3));
    if (sign !== 0) sample = -sample;
    table[i] = sample;
  }
  return table;
})();

const MULAW_SILENCE = 0xff;
const SAMPLES_PER_MS = 8;
const FULL_SCALE = 32768;

export interface NearFieldGateOptions {
  /** Frames quieter than (candidate level − marginDb) are silenced. */
  marginDb?: number;
  /** Keep passing audio this long after the last loud frame (word tails). */
  hangoverMs?: number;
  /** Speech needed before the gate starts cutting anything. */
  calibrationMs?: number;
  /** Audio replayed from just before the gate opens (soft word onsets). */
  prerollMs?: number;
  /** Candidate's turn with no loud speech for this long → consider a rescue. */
  rescueWindowMs?: number;
  /** …and this much quiet speech heard in that window → rescue. */
  rescueSpeechMs?: number;
  /** How much held-back audio a rescue replays. */
  rescueReplayMs?: number;
}

export interface NearFieldGateStats {
  calibrated: boolean;
  candidateLevelDb: number | null;
  noiseFloorDb: number | null;
  totalMs: number;
  silencedMs: number;
  silencedSpeechMs: number;
  rescues: number;
  /** Loudest value the learned candidate level reached during the call. */
  peakCandidateLevelDb: number | null;
  /** Audio time heard in each loudness band, quietest band first. */
  levelHistogram: Array<{ fromDb: number; ms: number }>;
}

/** Loudness of the audio heard since the previous `takeSegment()` call. */
export interface NearFieldSegment {
  /** Loudest single frame, before any silencing. */
  peakDb: number;
  /** Time at the candidate's own volume (passed as their voice). */
  candidateVoiceMs: number;
  /** Time that sounded like speech but was quieter, and was silenced. */
  silencedVoiceMs: number;
}

/** Lowest level treated as possible speech at all (below this is line hiss). */
const ABS_SPEECH_MIN_DB = -55;
/** A frame must rise this far above the noise floor to count as speech. */
const SPEECH_OVER_FLOOR_DB = 9;
/** Level estimate follows louder speech quickly… */
const LEVEL_RISE_TAU_MS = 300;
/** …and quieter speech slowly, so one soft word does not lower the bar. */
const LEVEL_FALL_TAU_MS = 4000;
/**
 * Frames this close to the learned level (or above it) are the candidate at
 * speaking volume; only they move the level at the normal speeds above.
 */
const LEVEL_CORE_BAND_DB = 6;
/**
 * Passing frames below that band are the candidate's soft syllables — or some
 * other sound that happens to sit inside the margin (music, a nearby talker,
 * the agent's echo on a speakerphone). They lower the level only very slowly.
 * Without this, a steady background sound a few dB inside the margin walked
 * the level down to itself within seconds, the cutoff followed it down, and
 * the gate ended up passing everything.
 */
const LEVEL_SOFT_FALL_TAU_MS = 25_000;
/** Loudness bands for the per-call histogram: -60, -54 … -12 dB and above. */
const HIST_START_DB = -60;
const HIST_STEP_DB = 6;
const HIST_BANDS = 9;
/** Noise floor creeps up this fast; it drops immediately on a quieter frame. */
const FLOOR_RISE_DB_PER_S = 0.8;

export class NearFieldGate {
  private readonly marginDb: number;
  private readonly hangoverMs: number;
  private readonly calibrationMs: number;
  private readonly prerollMs: number;
  private readonly rescueWindowMs: number;
  private readonly rescueSpeechMs: number;
  private readonly rescueReplayMs: number;

  private floorDb: number | null = null;
  private levelDb: number | null = null;
  private calibrated = false;
  private calibrationHeardMs = 0;

  private openLeftMs = 0;
  private wasOpen = true;

  /** Original audio of the frames most recently silenced (oldest first). */
  private held: Buffer[] = [];
  private heldMs = 0;

  private listenNoLoudMs = 0;
  private quietSpeechMs = 0;
  private quietLevelDb: number | null = null;

  private lastLoudAtWallMs = 0;
  /** Wall-clock times and lengths of recent frames at the candidate's volume (last few seconds). */
  private recentVoiceAt: number[] = [];
  private recentVoiceMs: number[] = [];

  private totalMs = 0;
  private silencedMs = 0;
  private silencedSpeechMs = 0;
  private rescues = 0;
  private peakLevelDb: number | null = null;
  private readonly histogramMs = new Array<number>(HIST_BANDS).fill(0);

  private segPeakDb = -96;
  private segCandidateMs = 0;
  private segSilencedVoiceMs = 0;

  constructor(options: NearFieldGateOptions = {}) {
    this.marginDb = options.marginDb ?? 14;
    this.hangoverMs = options.hangoverMs ?? 300;
    this.calibrationMs = options.calibrationMs ?? 240;
    this.prerollMs = options.prerollMs ?? 80;
    this.rescueWindowMs = options.rescueWindowMs ?? 6000;
    this.rescueSpeechMs = options.rescueSpeechMs ?? 1500;
    this.rescueReplayMs = options.rescueReplayMs ?? 6500;
  }

  /** True once the gate knows the candidate's level and may silence audio. */
  isCalibrated(): boolean {
    return this.calibrated;
  }

  /**
   * Wall-clock milliseconds since the candidate's own (loud) voice was last
   * heard, or Infinity if never. Lets the turn logic ask "is the candidate
   * really still talking?" without trusting a remote voice-activity signal.
   */
  msSinceCandidateVoice(now: number = Date.now()): number {
    return this.lastLoudAtWallMs > 0 ? now - this.lastLoudAtWallMs : Number.POSITIVE_INFINITY;
  }

  /**
   * Milliseconds of audio at the candidate's own volume heard since the given
   * wall-clock time (looks back at most a few seconds). Tells a short "okay"
   * (about 0.3-0.4 s of voice) from someone who keeps talking.
   */
  candidateVoiceMsSince(sinceWallMs: number): number {
    let total = 0;
    for (let i = this.recentVoiceAt.length - 1; i >= 0; i--) {
      if (this.recentVoiceAt[i] < sinceWallMs) break;
      total += this.recentVoiceMs[i];
    }
    return total;
  }

  private noteVoiceFrame(now: number, frameMs: number): void {
    this.recentVoiceAt.push(now);
    this.recentVoiceMs.push(frameMs);
    // Keep about the last 5 seconds.
    let drop = 0;
    while (drop < this.recentVoiceAt.length && now - this.recentVoiceAt[drop] > 5000) drop++;
    if (drop > 0) {
      this.recentVoiceAt.splice(0, drop);
      this.recentVoiceMs.splice(0, drop);
    }
  }

  getStats(): NearFieldGateStats {
    return {
      calibrated: this.calibrated,
      candidateLevelDb: this.levelDb === null ? null : Math.round(this.levelDb * 10) / 10,
      noiseFloorDb: this.floorDb === null ? null : Math.round(this.floorDb * 10) / 10,
      totalMs: Math.round(this.totalMs),
      silencedMs: Math.round(this.silencedMs),
      silencedSpeechMs: Math.round(this.silencedSpeechMs),
      rescues: this.rescues,
      peakCandidateLevelDb: this.peakLevelDb === null ? null : Math.round(this.peakLevelDb * 10) / 10,
      levelHistogram: this.histogramMs.map((ms, i) => ({
        fromDb: HIST_START_DB + i * HIST_STEP_DB,
        ms: Math.round(ms)
      }))
    };
  }

  /** How many times the gate re-learned a quieter candidate (see process). */
  getRescueCount(): number {
    return this.rescues;
  }

  /** Current cutoff: frames quieter than this are silenced. Null while learning. */
  getCutoffDb(): number | null {
    if (!this.calibrated || this.levelDb === null) return null;
    return Math.round(Math.max(this.levelDb - this.marginDb, ABS_SPEECH_MIN_DB) * 10) / 10;
  }

  /**
   * Loudness of everything heard since the last call, then start a new
   * segment. Called once per transcript, so a log can show whether the words
   * just transcribed came in at the candidate's volume or from further away.
   */
  takeSegment(): NearFieldSegment {
    const segment: NearFieldSegment = {
      peakDb: Math.round(this.segPeakDb * 10) / 10,
      candidateVoiceMs: Math.round(this.segCandidateMs),
      silencedVoiceMs: Math.round(this.segSilencedVoiceMs)
    };
    this.segPeakDb = -96;
    this.segCandidateMs = 0;
    this.segSilencedVoiceMs = 0;
    return segment;
  }

  /**
   * Feed one mu-law chunk from the phone line. Returns the chunks to forward
   * to speech-to-text, in order: usually one (the original, or silence of the
   * same length), occasionally more when held-back audio is replayed.
   *
   * @param candidatesTurn true while the agent is silent and waiting for the
   *   candidate. The rescue only runs then — while the agent is talking, quiet
   *   speech is exactly the background/echo the gate exists to remove.
   */
  process(mulaw: Buffer, candidatesTurn: boolean, now: number = Date.now()): Buffer[] {
    const frameMs = mulaw.length / SAMPLES_PER_MS;
    if (frameMs <= 0) return [mulaw];
    this.totalMs += frameMs;

    const db = frameLevelDb(mulaw);
    if (db > this.segPeakDb) this.segPeakDb = db;
    if (db >= HIST_START_DB) {
      const band = Math.min(HIST_BANDS - 1, Math.floor((db - HIST_START_DB) / HIST_STEP_DB));
      this.histogramMs[band] += frameMs;
    }

    // Noise floor: drop to a quieter frame at once, creep up slowly otherwise.
    if (this.floorDb === null || db < this.floorDb) {
      this.floorDb = this.floorDb === null ? db : this.floorDb + (db - this.floorDb) * 0.5;
    } else {
      this.floorDb = Math.min(db, this.floorDb + (FLOOR_RISE_DB_PER_S * frameMs) / 1000);
    }

    const speechLike = db >= ABS_SPEECH_MIN_DB && db >= this.floorDb + SPEECH_OVER_FLOOR_DB;

    // ── Learning phase: pass everything, just listen. ──────────────────────
    if (!this.calibrated) {
      if (speechLike) {
        this.followLevel(db, frameMs);
        this.segCandidateMs += frameMs;
        this.calibrationHeardMs += frameMs;
        this.lastLoudAtWallMs = now;
        this.noteVoiceFrame(now, frameMs);
        if (this.calibrationHeardMs >= this.calibrationMs) this.calibrated = true;
      }
      return [mulaw];
    }

    // "Loud" is judged against the candidate's level only — NOT against the
    // noise floor. On a very noisy line (traffic nearly as loud as the voice)
    // nothing clears the floor by much; requiring that here would close the
    // gate on the candidate for good. This way steady loud noise simply keeps
    // the gate open, i.e. the old pass-through behaviour.
    const threshold = (this.levelDb as number) - this.marginDb;
    const loud = db >= threshold && db >= ABS_SPEECH_MIN_DB;

    if (loud) {
      this.followLevel(db, frameMs);
      this.segCandidateMs += frameMs;
      this.openLeftMs = this.hangoverMs;
      this.lastLoudAtWallMs = now;
      this.noteVoiceFrame(now, frameMs);
      this.listenNoLoudMs = 0;
      this.quietSpeechMs = 0;
      this.quietLevelDb = null;
    }

    const open = this.openLeftMs > 0;

    if (open) {
      if (!loud) this.openLeftMs -= frameMs;
      const out: Buffer[] = [];
      if (!this.wasOpen) {
        // Gate just opened: replay the last few held frames so a soft onset
        // ("h…", "s…") of the candidate's word is not lost.
        out.push(...this.takeHeld(this.prerollMs));
      }
      this.wasOpen = true;
      out.push(mulaw);
      return out;
    }

    // ── Gate closed: this frame is quieter than the candidate. ─────────────
    this.wasOpen = false;
    this.silencedMs += frameMs;
    this.hold(mulaw, frameMs);

    if (speechLike) {
      this.silencedSpeechMs += frameMs;
      this.segSilencedVoiceMs += frameMs;
      this.quietLevelDb = this.quietLevelDb === null ? db : Math.max(this.quietLevelDb - 0.05, db);
    }

    if (candidatesTurn) {
      this.listenNoLoudMs += frameMs;
      if (speechLike) this.quietSpeechMs += frameMs;

      if (this.listenNoLoudMs >= this.rescueWindowMs && this.quietSpeechMs >= this.rescueSpeechMs) {
        // It is the candidate's turn, nobody loud has spoken, yet someone
        // quieter keeps talking. Assume it is the candidate, now quieter:
        // re-learn the level from what we heard and hand back the audio we
        // held, so their answer arrives late instead of never.
        this.rescues++;
        this.levelDb = (this.quietLevelDb ?? db) + 3;
        this.segCandidateMs += this.quietSpeechMs;
        this.openLeftMs = this.hangoverMs;
        this.listenNoLoudMs = 0;
        this.quietSpeechMs = 0;
        this.quietLevelDb = null;
        this.lastLoudAtWallMs = now;
        this.wasOpen = true;
        return this.takeHeld(this.rescueReplayMs);
      }
    } else {
      this.listenNoLoudMs = 0;
      this.quietSpeechMs = 0;
    }

    return [silenceOf(mulaw.length)];
  }

  private followLevel(db: number, frameMs: number): void {
    if (this.levelDb === null) {
      this.levelDb = db;
    } else {
      const tau =
        db > this.levelDb
          ? LEVEL_RISE_TAU_MS
          : db >= this.levelDb - LEVEL_CORE_BAND_DB
            ? LEVEL_FALL_TAU_MS
            : LEVEL_SOFT_FALL_TAU_MS;
      const alpha = Math.min(1, frameMs / tau);
      this.levelDb += (db - this.levelDb) * alpha;
    }
    if (this.peakLevelDb === null || this.levelDb > this.peakLevelDb) this.peakLevelDb = this.levelDb;
  }

  private hold(mulaw: Buffer, frameMs: number): void {
    this.held.push(mulaw);
    this.heldMs += frameMs;
    while (this.heldMs > this.rescueReplayMs && this.held.length > 1) {
      const dropped = this.held.shift() as Buffer;
      this.heldMs -= dropped.length / SAMPLES_PER_MS;
    }
  }

  /** Remove and return the most recent `ms` of held audio; forget the rest. */
  private takeHeld(ms: number): Buffer[] {
    const out: Buffer[] = [];
    let taken = 0;
    for (let i = this.held.length - 1; i >= 0 && taken < ms; i--) {
      out.unshift(this.held[i]);
      taken += this.held[i].length / SAMPLES_PER_MS;
    }
    this.held = [];
    this.heldMs = 0;
    return out;
  }
}

/** RMS level of a mu-law frame in dB relative to full scale (0 = loudest). */
export function frameLevelDb(mulaw: Buffer): number {
  if (mulaw.length === 0) return -96;
  let sumSquares = 0;
  for (let i = 0; i < mulaw.length; i++) {
    const s = MULAW_TO_LINEAR[mulaw[i]];
    sumSquares += s * s;
  }
  const rms = Math.sqrt(sumSquares / mulaw.length);
  if (rms < 1) return -96;
  return 20 * Math.log10(rms / FULL_SCALE);
}

const silenceCache = new Map<number, Buffer>();
function silenceOf(length: number): Buffer {
  let buf = silenceCache.get(length);
  if (!buf) {
    buf = Buffer.alloc(length, MULAW_SILENCE);
    if (silenceCache.size < 16) silenceCache.set(length, buf);
  }
  return buf;
}
