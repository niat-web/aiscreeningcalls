/**
 * Server-side call audio recorder.
 *
 * Plivo's outbound-call `record: true` parameter is silently ignored for
 * Stream-based calls (audio flows through our WebSocket, not Plivo's voice
 * path). So we capture audio ourselves while the conversation runs — same
 * approach used by Bland, Vapi, Retell.
 *
 * Two parallel μ-law buffers are accumulated, one per speaker. On finalize:
 *   1. Each μ-law buffer is decoded to 16-bit PCM (G.711, ITU-T).
 *   2. The two tracks are interleaved into a stereo WAV (candidate=left,
 *      agent=right). Listeners can solo each channel for QA.
 *   3. The WAV is uploaded to S3 via the per-org S3 service.
 *   4. Caller persists the returned URL to Call.recordingUrl.
 */

import { resolveS3Service } from "../storage/S3StorageService.js";

// ITU-T G.711 μ-law → 16-bit linear PCM. Same table format the Plivo Play
// path uses. Built once at module load; called potentially millions of
// times for a long call.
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

// Per-channel cap so a runaway call (stuck heartbeat, never-ending stream)
// can't OOM a 512MB machine. At μ-law 8kHz, 60 MB ≈ 2 hours of speech per
// channel. Calls longer than this are extremely rare for our use case.
const MAX_MULAW_BYTES_PER_CHANNEL = 60 * 1024 * 1024;

export class CallRecorder {
  private candidateChunks: Buffer[] = [];
  private agentChunks: Buffer[] = [];
  private candidateBytes = 0;
  private agentBytes = 0;
  private finalized = false;

  constructor(
    private readonly callId: string,
    private readonly organizationId: string
  ) {}

  /** Append μ-law audio bytes coming FROM Plivo (the candidate). */
  pushCandidate(chunk: Buffer): void {
    if (this.finalized) return;
    if (this.candidateBytes + chunk.length > MAX_MULAW_BYTES_PER_CHANNEL) return;
    this.candidateChunks.push(chunk);
    this.candidateBytes += chunk.length;
  }

  /** Append μ-law audio bytes WE sent TO Plivo (the agent / TTS). */
  pushAgent(chunk: Buffer): void {
    if (this.finalized) return;
    if (this.agentBytes + chunk.length > MAX_MULAW_BYTES_PER_CHANNEL) return;
    this.agentChunks.push(chunk);
    this.agentBytes += chunk.length;
  }

  /** True if anything's been captured (skip upload on empty calls). */
  hasAudio(): boolean {
    return this.candidateBytes > 0 || this.agentBytes > 0;
  }

  /**
   * Finalize: mix to stereo WAV, upload to S3, return the URL (or null on
   * failure). Idempotent — second call is a no-op. Caller persists the URL
   * to Call.recordingUrl.
   */
  async finalize(): Promise<string | null> {
    if (this.finalized) return null;
    this.finalized = true;

    if (!this.hasAudio()) return null;

    try {
      const wav = buildStereoWav(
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
        `${wav.length}B (candidate=${this.candidateBytes}B agent=${this.agentBytes}B) → ${url}`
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

// Pad the shorter track with silence so both channels are the same length —
// otherwise the WAV would either be truncated (if we use min) or have a
// trailing single-channel section (if we use max with one zero-padded).
// Padding with silence is the correct behaviour.
function padToLength(buf: Buffer, length: number): Buffer {
  if (buf.length >= length) return buf.subarray(0, length);
  // μ-law silence byte is 0xFF (decodes to 0 PCM).
  const padded = Buffer.alloc(length, 0xff);
  buf.copy(padded, 0);
  return padded;
}

/**
 * Interleave two μ-law mono 8kHz tracks into a stereo 16-bit PCM WAV.
 * Candidate goes to left channel, agent to right — same convention every
 * call-center QA tool uses.
 */
function buildStereoWav(candidateMulaw: Buffer, agentMulaw: Buffer): Buffer {
  const sampleRate = 8000;
  const channels = 2;
  const bitsPerSample = 16;
  const byteRate = sampleRate * channels * (bitsPerSample / 8);
  const blockAlign = channels * (bitsPerSample / 8);

  const length = Math.max(candidateMulaw.length, agentMulaw.length);
  const left = padToLength(candidateMulaw, length);
  const right = padToLength(agentMulaw, length);

  // Interleave: [L0_lo, L0_hi, R0_lo, R0_hi, L1_lo, ...]
  const interleaved = Buffer.alloc(length * 2 * 2);
  for (let i = 0; i < length; i++) {
    interleaved.writeInt16LE(MULAW_DECODE_TABLE[left[i]], i * 4);
    interleaved.writeInt16LE(MULAW_DECODE_TABLE[right[i]], i * 4 + 2);
  }

  const dataSize = interleaved.length;
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);              // PCM
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, interleaved]);
}
