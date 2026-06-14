/**
 * Server-side call audio recorder.
 *
 * Plivo's outbound-call `record: true` parameter is silently ignored for
 * Stream-based calls (audio flows through our WebSocket, not Plivo's voice
 * path). So we capture both legs ourselves while the conversation runs — same
 * approach used by Bland, Vapi, Retell.
 *
 * Two μ-law buffers are accumulated, one per speaker (candidate FROM Plivo,
 * agent TO Plivo). Each leg is placed on a SHARED wall-clock timeline: before
 * appending, the channel is silence-padded up to "now", so every byte lands at
 * the real moment it occurred.
 *   - The candidate leg arrives in real time (Plivo paces it), so its padding is
 *     a near no-op.
 *   - The agent leg arrives in BURSTS (a cached welcome is dumped at once; TTS
 *     streams faster than playback). Padding fills the gaps between the agent's
 *     utterances, which stops the agent track from bunching at the front — the
 *     sync drift that used to make the agent run ahead of the candidate.
 *
 * On finalize the two aligned legs are MIXED into a single MONO WAV so BOTH
 * voices are audible on any device. (A hard-panned stereo file — candidate left,
 * agent right — plays only one speaker on a single earbud / mono output, which
 * is why callers heard "only the agent".) The WAV is uploaded to S3 and the
 * caller persists the returned URL to Call.recordingUrl.
 */

import { resolveS3Service } from "../storage/S3StorageService.js";

// ITU-T G.711 μ-law → 16-bit linear PCM. Built once at module load; called
// potentially millions of times for a long call.
const MULAW_DECODE_TABLE: Int16Array = (() => {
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

// μ-law silence byte (decodes to ~0 PCM) — used to pad the gaps in each leg.
const MULAW_SILENCE = 0xff;
// μ-law telephony is 8000 bytes/sec (1 byte = 1 sample = 1/8000 s).
const SAMPLE_RATE = 8000;

// Per-channel cap so a runaway call can't OOM a 512MB machine. At μ-law 8kHz,
// 60 MB ≈ 2 hours per channel. Calls longer than this are extremely rare.
const MAX_MULAW_BYTES_PER_CHANNEL = 60 * 1024 * 1024;

export class CallRecorder {
  private candidateChunks: Buffer[] = [];
  private agentChunks: Buffer[] = [];
  private candidateBytes = 0;
  private agentBytes = 0;
  private finalized = false;
  // Shared timeline anchor (epoch ms), set on the first push of EITHER leg so
  // both legs are positioned against the same clock.
  private startedAt = 0;

  constructor(
    private readonly callId: string,
    private readonly organizationId: string
  ) {}

  // Silence-pad a leg up to its wall-clock position before new audio is appended,
  // so the two legs stay time-aligned with each other.
  private padToClock(isAgent: boolean, nowMs: number): void {
    if (this.startedAt === 0) this.startedAt = nowMs;
    const elapsedMs = nowMs - this.startedAt;
    if (elapsedMs <= 0) return;
    let target = Math.floor((elapsedMs / 1000) * SAMPLE_RATE);
    if (target > MAX_MULAW_BYTES_PER_CHANNEL) target = MAX_MULAW_BYTES_PER_CHANNEL;
    const current = isAgent ? this.agentBytes : this.candidateBytes;
    if (target <= current) return; // already caught up (e.g. mid-burst) — no pad
    const pad = Buffer.alloc(target - current, MULAW_SILENCE);
    if (isAgent) {
      this.agentChunks.push(pad);
      this.agentBytes += pad.length;
    } else {
      this.candidateChunks.push(pad);
      this.candidateBytes += pad.length;
    }
  }

  /** Append μ-law audio bytes coming FROM Plivo (the candidate). */
  pushCandidate(chunk: Buffer): void {
    if (this.finalized || this.candidateBytes >= MAX_MULAW_BYTES_PER_CHANNEL) return;
    this.padToClock(false, Date.now());
    if (this.candidateBytes + chunk.length > MAX_MULAW_BYTES_PER_CHANNEL) return;
    this.candidateChunks.push(chunk);
    this.candidateBytes += chunk.length;
  }

  /** Append μ-law audio bytes WE sent TO Plivo (the agent / TTS). */
  pushAgent(chunk: Buffer): void {
    if (this.finalized || this.agentBytes >= MAX_MULAW_BYTES_PER_CHANNEL) return;
    this.padToClock(true, Date.now());
    if (this.agentBytes + chunk.length > MAX_MULAW_BYTES_PER_CHANNEL) return;
    this.agentChunks.push(chunk);
    this.agentBytes += chunk.length;
  }

  /** True if anything's been captured (skip upload on empty calls). */
  hasAudio(): boolean {
    return this.candidateBytes > 0 || this.agentBytes > 0;
  }

  /**
   * Finalize: mix both legs to a mono WAV, upload to S3, return the URL (or null
   * on failure). Idempotent — second call is a no-op. Caller persists the URL.
   */
  async finalize(): Promise<string | null> {
    if (this.finalized) return null;
    this.finalized = true;

    if (!this.hasAudio()) return null;

    try {
      const wav = buildMixedWav(
        Buffer.concat(this.candidateChunks, this.candidateBytes),
        Buffer.concat(this.agentChunks, this.agentBytes)
      );

      const s3 = await resolveS3Service(this.organizationId);
      if (!s3) {
        console.warn(
          `[CallRecorder] Org ${this.organizationId} has no S3 config — recording for call ${this.callId} discarded`
        );
        return null;
      }

      const url = await s3.uploadBuffer(
        `recordings/${this.callId}.wav`,
        wav,
        "audio/wav"
      );
      console.log(
        `[CallRecorder] Uploaded recording for call ${this.callId}: ` +
        `${wav.length}B (candidate=${this.candidateBytes}B agent=${this.agentBytes}B, mono mix) → ${url}`
      );
      return url;
    } catch (err) {
      console.error(
        `[CallRecorder] Failed to finalize recording for call ${this.callId}: ${(err as Error).message}`
      );
      return null;
    }
  }
}

/**
 * Mix two time-aligned μ-law mono 8kHz legs into ONE mono 16-bit PCM WAV.
 * Each output sample = candidate + agent (clamped to int16). Out-of-range
 * positions (one leg shorter than the other) are treated as silence. Mono so
 * both voices play on every device — no left/right channel to miss.
 */
function buildMixedWav(candidateMulaw: Buffer, agentMulaw: Buffer): Buffer {
  const channels = 1;
  const bitsPerSample = 16;
  const byteRate = SAMPLE_RATE * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  const length = Math.max(candidateMulaw.length, agentMulaw.length);
  const pcm = Buffer.alloc(length * 2);
  for (let i = 0; i < length; i++) {
    const c = i < candidateMulaw.length ? MULAW_DECODE_TABLE[candidateMulaw[i]] : 0;
    const a = i < agentMulaw.length ? MULAW_DECODE_TABLE[agentMulaw[i]] : 0;
    let mix = c + a;
    if (mix > 32767) mix = 32767;
    else if (mix < -32768) mix = -32768;
    pcm.writeInt16LE(mix, i * 2);
  }

  const dataSize = pcm.length;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(SAMPLE_RATE, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcm]);
}
