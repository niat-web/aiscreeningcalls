import WebSocket from "ws";
import { sarvamModelForVoice } from "./sarvamVoiceFamily.js";

export interface SarvamSynthesisOptions {
  apiKey: string;
  modelId: string;        // "bulbul:v2" | "bulbul:v3" | "bulbul:v4-flash"
  voiceId: string;        // speaker: "simran" (v2/v3) or "simran_en_conversation" (v4)
  speedRate?: number;     // 0.3-3.0 for v2, 0.5-2.0 for v3 and v4
  language?: string;      // BCP-47 code, e.g. "en-IN", "hi-IN"
  sampleRate?: number;    // 8000 | 22050 | 48000 — source quality requested from Sarvam
}

interface SarvamResponse {
  audios?: string[];
  request_id?: string;
  status_code?: number;
  error?: unknown;
}

// Standard PCM16LE → mu-law (G.711) conversion. Matches the format Plivo
// expects on its media-stream WebSocket (audio/x-mulaw at 8000 Hz).
function pcm16ToMulaw(sample: number): number {
  const BIAS = 0x84;
  const CLIP = 32635;
  let sign = (sample >> 8) & 0x80;
  if (sign) sample = -sample;
  if (sample > CLIP) sample = CLIP;
  sample += BIAS;
  let exponent = 7;
  for (let expMask = 0x4000; (sample & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1);
  const mantissa = (sample >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

// Locate the "data" subchunk in a RIFF/WAVE buffer and return the PCM payload.
// Works whether the header is the common 44-byte layout or has extra chunks.
function extractPcmFromWav(wav: Buffer): Buffer {
  if (wav.length < 44 || wav.toString("ascii", 0, 4) !== "RIFF") {
    // Not a WAV — assume raw PCM16LE
    return wav;
  }
  // Scan for "data" chunk id after the 12-byte RIFF header
  let offset = 12;
  while (offset + 8 <= wav.length) {
    const chunkId = wav.toString("ascii", offset, offset + 4);
    const chunkSize = wav.readUInt32LE(offset + 4);
    if (chunkId === "data") {
      return wav.subarray(offset + 8, offset + 8 + chunkSize);
    }
    offset += 8 + chunkSize;
  }
  // Fallback: skip standard 44-byte header
  return wav.subarray(44);
}

function pcm16LeToMulawBuffer(pcm: Buffer): Buffer {
  const sampleCount = Math.floor(pcm.length / 2);
  const out = Buffer.allocUnsafe(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    const sample = pcm.readInt16LE(i * 2);
    out[i] = pcm16ToMulaw(sample);
  }
  return out;
}

/**
 * Resample PCM16LE from `fromRate` Hz to `toRate` Hz using linear interpolation.
 * Plivo's media stream is fixed at 8 kHz mulaw, so any non-8k Sarvam output
 * must be downsampled here before mulaw conversion. Linear resampling is
 * sufficient for telephony-quality voice — Plivo's codec truncates high
 * frequencies anyway so a proper low-pass isn't audible on phone calls.
 */
function resamplePcm16Le(pcm: Buffer, fromRate: number, toRate: number): Buffer {
  if (fromRate === toRate) return pcm;
  const inSamples = Math.floor(pcm.length / 2);
  if (inSamples === 0) return Buffer.alloc(0);
  const outSamples = Math.max(1, Math.floor((inSamples * toRate) / fromRate));
  const out = Buffer.allocUnsafe(outSamples * 2);
  const ratio = inSamples / outSamples;
  for (let i = 0; i < outSamples; i++) {
    const srcIdx = i * ratio;
    const srcIdxFloor = Math.floor(srcIdx);
    const frac = srcIdx - srcIdxFloor;
    const s0 = pcm.readInt16LE(srcIdxFloor * 2);
    const s1 =
      srcIdxFloor + 1 < inSamples ? pcm.readInt16LE((srcIdxFloor + 1) * 2) : s0;
    const interp = Math.round(s0 * (1 - frac) + s1 * frac);
    out.writeInt16LE(Math.max(-32768, Math.min(32767, interp)), i * 2);
  }
  return out;
}

export class SarvamTtsService {
  /**
   * Synthesize text with Sarvam TTS (REST) and return raw mulaw 8kHz audio
   * ready to be streamed to Plivo. Sarvam returns base64-encoded WAV PCM16
   * at the requested sample rate, which we decode and convert.
   */
  async synthesize(text: string, options: SarvamSynthesisOptions): Promise<Buffer> {
    const { apiKey, modelId, voiceId, speedRate, language, sampleRate } = options;

    if (!voiceId) {
      throw new Error("Sarvam voiceId (speaker) is not configured on this agent.");
    }

    // Normally the agent's model; switched only if the voice belongs to the
    // other family (v4 voices are name_language_style), which Sarvam would
    // otherwise reject with no audio.
    const model = sarvamModelForVoice(modelId, voiceId);

    // Request whatever sample rate the agent configured (default 8000).
    // Sarvam accepts 8000 / 22050 / 48000. If it's not 8000 we'll downsample
    // to 8kHz before mulaw encoding for Plivo.
    const requestedSampleRate =
      sampleRate && [8000, 16000, 22050, 24000, 48000].includes(sampleRate)
        ? sampleRate
        : 8000;

    const body: Record<string, unknown> = {
      text,
      target_language_code: language || "en-IN",
      speaker: voiceId,
      model,
      speech_sample_rate: requestedSampleRate,
      enable_preprocessing: true
    };

    if (typeof speedRate === "number" && speedRate !== 1) {
      body.pace = speedRate;
    }

    const response = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(body)
    });

    if (!response.ok) {
      const errBody = await response.text();
      throw new Error(`Sarvam TTS failed (${response.status}): ${errBody}`);
    }

    const json = (await response.json()) as SarvamResponse;
    const first = json.audios?.[0];
    if (!first) {
      throw new Error(`Sarvam TTS returned no audio: ${JSON.stringify(json)}`);
    }

    const wavBuffer = Buffer.from(first, "base64");
    const pcmBuffer = extractPcmFromWav(wavBuffer);

    // Downsample if we asked for anything above telephony rate.
    // Plivo expects 8 kHz mulaw, no exceptions.
    const pcm8k =
      requestedSampleRate === 8000
        ? pcmBuffer
        : resamplePcm16Le(pcmBuffer, requestedSampleRate, 8000);

    return pcm16LeToMulawBuffer(pcm8k);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// SarvamTtsSession — long-lived TTS WebSocket reused for every sentence in a
// single call (wss://api.sarvam.ai/text-to-speech/ws).
//
// Why this exists: `SarvamTtsService.synthesize` above uses the REST endpoint,
// which only answers once the WHOLE sentence has been rendered. On a live phone
// call that is 1-3 s of silence before the candidate hears anything. The
// streaming socket emits audio while it generates, so the first bytes reach
// Plivo in ~200-300 ms, and the handshake is paid once per call rather than
// once per sentence.
//
// Protocol (Sarvam AsyncAPI):
//   client → { type: "config", data: { model, language_code, speaker, … } }
//   client → { type: "text",   data: { text } }
//   client → { type: "flush" }                  forces the buffer to render now
//   client → { type: "ping" }                   socket dies after 60 s idle
//   server → { type: "audio", data: { content_type, audio: <base64> } }
//   server → { type: "event", data: { event_type: "final" } }
//   server → { type: "error", data: { message } }
//
// Unlike Cartesia's socket there is no per-request context id, so exactly one
// synthesis may be in flight at a time. Calls are serialized through a promise
// chain; the media bridge already speaks one sentence at a time.
// ─────────────────────────────────────────────────────────────────────────────

// Rates the streaming config accepts (the REST endpoint additionally allows
// 32k/44.1k/48k). Anything else is snapped to the closest supported rate.
const WS_SAMPLE_RATES = [8000, 16000, 22050, 24000] as const;

function wsSampleRate(requested?: number): number {
  if (!requested) return 8000;
  if ((WS_SAMPLE_RATES as readonly number[]).includes(requested)) return requested;
  // 32k/44.1k/48k are REST-only — fall back to the highest streaming rate so a
  // "high quality" agent setting still gets the best the socket can give.
  return requested > 24000 ? 24000 : 8000;
}

function clampPace(modelId: string, speedRate?: number): number | null {
  if (typeof speedRate !== "number" || speedRate === 1) return null;
  const [min, max] = modelId === "bulbul:v2" ? [0.3, 3.0] : [0.5, 2.0];
  return Math.max(min, Math.min(max, speedRate));
}

export interface SarvamStreamOptions {
  modelId: string;
  voiceId: string;
  speedRate?: number;
  language?: string;
  sampleRate?: number;
}

interface PendingSynthesis {
  onChunk: (chunk: Buffer) => void;
  onDone: () => void;
  onError: (err: Error) => void;
  aborted: boolean;
}

export class SarvamTtsSession {
  private ws: WebSocket | null = null;
  private opening: Promise<void> | null = null;
  private pending: PendingSynthesis | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private pingTimer: NodeJS.Timeout | null = null;
  private closed = false;
  private configured = false;
  private sourceRate = 8000;
  // PCM16 samples are 2 bytes; a socket frame can split one in half. Carry the
  // stray byte into the next chunk instead of dropping it (a dropped byte
  // shifts every following sample by one and turns the audio into static).
  private pcmRemainder: Buffer = Buffer.alloc(0);

  constructor(
    private readonly apiKey: string,
    private readonly options: SarvamStreamOptions
  ) {}

  /**
   * Open the socket and send the config frame. Idempotent — concurrent callers
   * share the in-flight open promise. Call this eagerly once the call session
   * starts so the handshake overlaps with Plivo connecting.
   */
  async ensureOpen(): Promise<void> {
    if (this.closed) throw new Error("SarvamTtsSession is closed");
    if (this.ws && this.ws.readyState === WebSocket.OPEN && this.configured) return;
    if (this.opening) return this.opening;

    this.opening = new Promise<void>((resolve, reject) => {
      if (!this.options.voiceId) {
        reject(new Error("Sarvam voiceId (speaker) is not configured on this agent."));
        return;
      }

      // Same model check as the REST path: a voice from the other family
      // would be refused and leave the call silent.
      const model = sarvamModelForVoice(this.options.modelId, this.options.voiceId);
      const params = new URLSearchParams({
        model,
        send_completion_event: "true"
      });
      const url = `wss://api.sarvam.ai/text-to-speech/ws?${params.toString()}`;
      const handshakeStart = Date.now();

      const ws = new WebSocket(url, {
        headers: { "api-subscription-key": this.apiKey }
      });

      const timeout = setTimeout(() => {
        try { ws.terminate(); } catch { /* ignore */ }
        this.opening = null;
        reject(new Error("Sarvam TTS session WS open timeout (10s)"));
      }, 10_000);

      ws.on("open", () => {
        clearTimeout(timeout);
        const handshakeMs = Date.now() - handshakeStart;
        this.ws = ws;
        this.sourceRate = wsSampleRate(this.options.sampleRate);

        const config: Record<string, unknown> = {
          model,
          language_code: this.options.language || "en-IN",
          speaker: this.options.voiceId.toLowerCase(),
          speech_sample_rate: String(this.sourceRate),
          // linear16 hands back raw PCM16LE, which converts straight to the
          // mulaw Plivo wants. The default (mp3) would need a decoder.
          output_audio_codec: "linear16"
        };
        const pace = clampPace(model, this.options.speedRate);
        if (pace !== null) config.pace = pace;
        // bulbul:v3 always preprocesses; v2 needs it switched on so numbers and
        // English words inside Indic text are spoken correctly.
        if (model === "bulbul:v2") config.enable_preprocessing = true;

        try {
          ws.send(JSON.stringify({ type: "config", data: config }));
        } catch (err) {
          this.opening = null;
          reject(new Error(`Sarvam TTS config send failed: ${(err as Error).message}`));
          return;
        }

        this.configured = true;
        ws.on("message", (data) => this.onMessage(data));
        ws.on("error", (err) => this.onSocketError(err));
        ws.on("close", () => this.onSocketClose());
        this.startPing();

        console.log(
          `[Sarvam] TTS session WS open in ${handshakeMs}ms ` +
          `(${model}, ${this.sourceRate}Hz linear16, speaker=${config.speaker}) — reused for every sentence in this call`
        );
        resolve();
      });

      ws.on("error", (err) => {
        clearTimeout(timeout);
        this.opening = null;
        reject(new Error(`Sarvam TTS session WS error: ${err.message}`));
      });
    });

    try {
      await this.opening;
    } finally {
      this.opening = null;
    }
  }

  /**
   * Synthesize one sentence on this session. Chunks are converted to mulaw
   * 8 kHz and handed to `onChunk` as they arrive; the promise resolves with the
   * full audio once Sarvam reports the final event.
   *
   * Only one synthesis runs at a time — extra calls queue behind the current
   * one because the protocol has no request multiplexing.
   */
  async synthesize(
    text: string,
    onChunk: (chunk: Buffer) => void,
    abortSignal?: AbortSignal
  ): Promise<Buffer> {
    const run = this.queue.then(
      () => this.synthesizeNow(text, onChunk, abortSignal),
      () => this.synthesizeNow(text, onChunk, abortSignal)
    );
    // Keep the chain alive even when a synthesis rejects, so one failure
    // doesn't wedge every later sentence.
    this.queue = run.catch(() => undefined);
    return run;
  }

  private async synthesizeNow(
    text: string,
    onChunk: (chunk: Buffer) => void,
    abortSignal?: AbortSignal
  ): Promise<Buffer> {
    if (!text.trim()) return Buffer.alloc(0);
    if (abortSignal?.aborted) throw abortError();

    await this.ensureOpen();
    // The reply may have been cut off while the socket was opening.
    if (abortSignal?.aborted) throw abortError();
    if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("Sarvam TTS session WS is not open");
    }

    const collected: Buffer[] = [];
    this.pcmRemainder = Buffer.alloc(0);

    return new Promise<Buffer>((resolve, reject) => {
      let settled = false;

      // Sarvam signals completion with an explicit `final` event. The timeout is
      // only a backstop for a socket that goes quiet — whatever audio arrived is
      // still played rather than thrown away.
      const timeout = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.pending = null;
        abortSignal?.removeEventListener("abort", onAbort);
        if (collected.length > 0) {
          console.warn(
            `[Sarvam] TTS stream timed out after ${collected.length} chunks without a final event — playing partial audio`
          );
          resolve(Buffer.concat(collected));
        } else {
          reject(new Error("Sarvam TTS streaming timeout (15s, no audio)"));
        }
      }, 15_000);

      const finish = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.pending = null;
        abortSignal?.removeEventListener("abort", onAbort);
        fn();
      };

      const pending: PendingSynthesis = {
        onChunk: (chunk) => {
          if (settled || pending.aborted) return;
          collected.push(chunk);
          try { onChunk(chunk); } catch { /* swallow handler errors */ }
        },
        onDone: () => finish(() => resolve(Buffer.concat(collected))),
        onError: (err) => finish(() => reject(err)),
        aborted: false
      };

      const onAbort = () => {
        pending.aborted = true;
        finish(() => reject(abortError()));
        // Sarvam keeps rendering the cut-off sentence, and its audio frames
        // carry no request id: on this socket the rest of it would be handed to
        // the NEXT sentence and played (and its `final` would end that sentence
        // early). Drop the socket and start a fresh one instead.
        this.discardInFlightRender();
      };

      this.pending = pending;
      abortSignal?.addEventListener("abort", onAbort, { once: true });

      try {
        this.ws!.send(JSON.stringify({ type: "text", data: { text } }));
        // Without a flush the server waits for `min_buffer_size` characters
        // before rendering, which would stall short replies like "Got it.".
        this.ws!.send(JSON.stringify({ type: "flush" }));
      } catch (err) {
        pending.onError(err as Error);
      }
    });
  }

  /** Close the session, rejecting any in-flight synthesis. */
  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.stopPing();
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      try { pending.onError(new Error("Sarvam TTS session closed")); } catch { /* ignore */ }
    }
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
          this.ws.close();
        }
      } catch { /* ignore */ }
      this.ws = null;
    }
  }

  /**
   * Throw away the socket that is still rendering an aborted sentence and open
   * a new one right away. The reconnect overlaps with the candidate talking and
   * the LLM thinking, so the next sentence normally finds it already open.
   */
  private discardInFlightRender(): void {
    if (this.closed) return;
    const old = this.ws;
    if (!old) return;
    this.stopPing();
    this.ws = null;
    this.opening = null;
    this.configured = false;
    this.pcmRemainder = Buffer.alloc(0);
    // Detach first: the old socket's close/error handlers would otherwise
    // clear the state of the NEW socket.
    old.removeAllListeners("message");
    old.removeAllListeners("close");
    old.removeAllListeners("error");
    old.on("error", () => { /* late errors from the discarded socket */ });
    try { old.terminate(); } catch { /* ignore */ }
    console.log("[Sarvam] TTS reply cut off — discarded its unfinished audio, reopening the session");
    this.ensureOpen().catch((err) => {
      console.error(`[Sarvam] TTS session reopen failed: ${(err as Error).message}`);
    });
  }

  private startPing(): void {
    this.stopPing();
    // The socket is dropped after 60s of inactivity; candidates routinely think
    // for longer than that between questions.
    this.pingTimer = setInterval(() => {
      if (this.closed || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      try {
        this.ws.send(JSON.stringify({ type: "ping" }));
      } catch { /* the close handler cleans up */ }
    }, 20_000);
  }

  private stopPing(): void {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private onMessage(data: WebSocket.RawData): void {
    let msg: { type?: unknown; data?: Record<string, unknown> };
    try {
      msg = JSON.parse(data.toString()) as { type?: unknown; data?: Record<string, unknown> };
    } catch {
      return;
    }

    const pending = this.pending;

    if (msg.type === "error") {
      const message =
        typeof msg.data?.message === "string" ? msg.data.message : JSON.stringify(msg).slice(0, 200);
      if (pending) pending.onError(new Error(`Sarvam TTS error: ${message}`));
      else console.error(`[Sarvam] TTS socket error (no synthesis in flight): ${message}`);
      return;
    }

    if (msg.type === "audio") {
      if (!pending || pending.aborted) return;
      const b64 = typeof msg.data?.audio === "string" ? msg.data.audio : "";
      if (!b64) return;
      const contentType = typeof msg.data?.content_type === "string" ? msg.data.content_type : "";
      const mulaw = this.toMulaw(Buffer.from(b64, "base64"), contentType);
      if (mulaw === null) {
        pending.onError(
          new Error(`Sarvam TTS returned undecodable audio (content_type=${contentType || "unknown"})`)
        );
        return;
      }
      if (mulaw.length > 0) pending.onChunk(mulaw);
      return;
    }

    if (msg.type === "event" && msg.data?.event_type === "final") {
      if (pending) pending.onDone();
    }
  }

  /**
   * Convert one streamed chunk to the mulaw 8 kHz Plivo expects. Returns null
   * for codecs we can't decode inline (e.g. mp3), which makes the caller fall
   * back to the REST path instead of streaming noise onto the call.
   */
  private toMulaw(chunk: Buffer, contentType: string): Buffer | null {
    const ct = contentType.toLowerCase();
    if (ct.includes("mp3") || ct.includes("mpeg") || ct.includes("opus") || ct.includes("aac") || ct.includes("flac")) {
      return null;
    }
    // Already companded by Sarvam — hand it straight through.
    if (ct.includes("mulaw") || ct.includes("pcmu") || ct.includes("ulaw")) return chunk;

    // WAV-wrapped chunks carry the RIFF header on the first frame only.
    let pcm = chunk.length >= 12 && chunk.toString("ascii", 0, 4) === "RIFF"
      ? extractPcmFromWav(chunk)
      : chunk;

    if (this.pcmRemainder.length > 0) {
      pcm = Buffer.concat([this.pcmRemainder, pcm]);
      this.pcmRemainder = Buffer.alloc(0);
    }
    const usableBytes = pcm.length - (pcm.length % 2);
    if (usableBytes < pcm.length) {
      this.pcmRemainder = Buffer.from(pcm.subarray(usableBytes));
      pcm = pcm.subarray(0, usableBytes);
    }
    if (pcm.length === 0) return Buffer.alloc(0);

    const pcm8k = this.sourceRate === 8000 ? pcm : resamplePcm16Le(pcm, this.sourceRate, 8000);
    return pcm16LeToMulawBuffer(pcm8k);
  }

  private onSocketError(err: Error): void {
    console.error(`[Sarvam] TTS session WS error: ${err.message}`);
    const pending = this.pending;
    this.pending = null;
    if (pending) {
      try { pending.onError(err); } catch { /* ignore */ }
    }
  }

  private onSocketClose(): void {
    const pending = this.pending;
    this.pending = null;
    if (!this.closed && pending) {
      console.warn("[Sarvam] TTS session WS closed mid-synthesis");
      try { pending.onError(new Error("Sarvam TTS WS closed mid-synthesis")); } catch { /* ignore */ }
    }
    this.stopPing();
    this.ws = null;
    this.opening = null;
    this.configured = false;
  }
}

function abortError(): Error {
  const err = new Error("Sarvam TTS synthesis aborted");
  (err as Error & { name: string }).name = "AbortError";
  return err;
}
