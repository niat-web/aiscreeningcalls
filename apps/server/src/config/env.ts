import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(3000),
  SERVER_URL: z.string().default("http://localhost:3000"),
  // Frontend (SPA) base URL — where the Google full-page redirect login returns
  // the browser to. Set to the production web origin (e.g. https://veytrix.dpdns.org).
  APP_URL: z.string().default("http://localhost:5173"),
  DATABASE_URL: z
    .string()
    .default("mongodb+srv://username:password@cluster.mongodb.net/voice_screening?appName=Screening"),
  REDIS_URL: z.string().default("redis://localhost:6379"),
  JWT_SECRET: z.string().default("replace-me"),
  ENCRYPTION_KEY: z.string().default("dev-encryption-key-change-this"),
  PLIVO_AUTH_ID: z.string().optional(),
  PLIVO_AUTH_TOKEN: z.string().optional(),
  PLIVO_DEFAULT_NUMBER: z.string().optional(),
  // Plivo webhook signature verification fails CLOSED by default. Set to true
  // ONLY for local dev against a tunnel where Plivo's signing differs. Never
  // enable in production.
  PLIVO_SIGNATURE_INSECURE: z.coerce.boolean().default(false),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_MODEL: z.string().optional(),
  GROQ_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().optional(),
  CEREBRAS_API_KEY: z.string().optional(),
  CEREBRAS_MODEL: z.string().optional(),
  CARTESIA_API_KEY: z.string().optional(),
  CARTESIA_DEFAULT_VOICE_ID: z.string().optional(),
  CARTESIA_STT_MODEL: z.string().optional(),
  CARTESIA_TTS_MODEL: z.string().optional(),
  DEEPGRAM_API_KEY: z.string().optional(),
  DEEPGRAM_MODEL: z.string().optional(),
  ELEVENLABS_API_KEY: z.string().optional(),
  ELEVENLABS_DEFAULT_VOICE_ID: z.string().optional(),
  ELEVENLABS_DEFAULT_MODEL: z.string().optional(),
  SARVAM_API_KEY: z.string().optional(),
  SARVAM_DEFAULT_VOICE_ID: z.string().optional(),
  SARVAM_TTS_MODEL: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_REGION: z.string().optional(),
  AWS_BUCKET_NAME: z.string().optional(),
  AWS_BUCKET_PREFIX: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  GEMINI_VOICE: z.string().optional(),
  // ─── Explicit Gemini context caching (pipeline LLM) ──────────────────────
  // OFF by default. When true, the pipeline's Gemini path uses the native
  // @google/genai SDK with explicit context caching: the static system prompt
  // + knowledge base are cached server-side and reused across turns/calls, so
  // they aren't re-sent (or re-billed at full price) every turn. Falls back
  // automatically to the OpenAI-compat path if caching is unavailable or fails
  // before any audio is produced, so a live call is never affected. Flip on to
  // validate on a test call (watch logs for "cached=… [explicit-cache]" with a
  // non-zero cached count), then enable in production.
  GEMINI_EXPLICIT_CACHE: z.coerce.boolean().default(false),
  // ─── Conversation latency tuning (all optional, hot-dialable via Fly secrets
  // without a code change) ─────────────────────────────────────────────────
  // Sarvam end-of-speech VAD. At 8kHz one frame = 64ms, so Sarvam's default of
  // 18 silence frames ≈ 1.15s before it emits the transcript. 12 ≈ 0.77s —
  // faster, WITHOUT the sentence-splitting of the high_vad_sensitivity preset.
  // Raise back toward 18 if Sarvam starts cutting sentences in half.
  SARVAM_NEGATIVE_FRAMES_COUNT: z.coerce.number().int().default(12),
  SARVAM_NEGATIVE_FRAMES_WINDOW: z.coerce.number().int().default(16),
  // App-side end-of-turn silence wait after the candidate's last word. COMPLETE
  // is used ONLY for short confirmations ("yes", "okay", "done") so they reply
  // snappily; every substantive ANSWER uses INCOMPLETE so a candidate who pauses
  // 1-2s mid-thought is never chopped (the teacher waits for the student). Lower
  // INCOMPLETE for snappier answers; raise if the agent still cuts people off.
  TURN_SILENCE_COMPLETE_MS: z.coerce.number().int().default(400),
  TURN_SILENCE_INCOMPLETE_MS: z.coerce.number().int().default(1100),
  // ─── Welcome <Play> fast-path (opt-in per agent) ──────────────────────────
  // Comma-separated agent IDs (or "*") whose ANNOUNCEMENT welcome is played by
  // Plivo's <Play> element straight from the answer XML — no waiting for the
  // media-WebSocket bootstrap, so the candidate hears the message ~1s sooner.
  // Only applies to conversationEngine="announcement" agents with a cached,
  // non-templated welcome; every other case falls back to the proven <Stream>
  // path automatically. Empty (default) = off for everyone.
  WELCOME_PLAY_FASTPATH_AGENT_IDS: z.string().default(""),
  // ─── Eager-LLM speculation (opt-in per agent) ─────────────────────────────
  // Comma-separated agent IDs (or "*" for every agent) whose replies are
  // pre-generated DURING the end-of-turn silence window instead of after it,
  // so Gemini's first-token latency overlaps the wait (~0.7-1s faster
  // perceived response per turn). Audio is still gated on the exact same
  // silence window, and the speculation is discarded whenever the candidate
  // keeps talking — nothing can ever play early. Empty (default) = off.
  EAGER_LLM_AGENT_IDS: z.string().default(""),
  // ─── Strict barge-in (Sarvam) ────────────────────────────────────────────
  // Sarvam emits no interim words, so a barge-in fires on its VAD speech-start.
  // A speech-start WITHIN this window after the agent's first audio is treated
  // as the agent's own echo looping down the phone line and ignored; a real
  // interruption AFTER it instantly kills the agent's voice. Lower = stricter,
  // faster barge-in, but a too-low value risks the agent cutting ITSELF off on
  // echo. 1500 was very conservative; 600 stops the agent ~0.9s sooner while
  // still filtering the echo burst (which fires in the first ~0.1s). Hot-dial
  // via Fly secret on a live test: raise to 900/1200 if the agent talks over
  // itself, lower to 400 if it still feels slow to stop.
  SARVAM_BARGE_PROTECT_MS: z.coerce.number().int().default(600),
  // Minimum word count for a transcript heard WHILE the agent is speaking to
  // count as a real barge-in (vs an STT phantom). 1 = strictest: any single
  // word ("Hello", "stop", "wait") aborts the agent. Echo words are still
  // filtered separately by agent-echo word-overlap matching. Raise to 2 if
  // phantom single words start cutting the agent off.
  BARGE_MIN_WORDS: z.coerce.number().int().default(1),
  // ─── Call concurrency ─────────────────────────────────────────────────────
  // Platform-wide ceiling on simultaneous live calls per worker process. Bounds
  // RAM (each call holds warm LLM/STT/TTS sessions) and the telephony account's
  // total channel limit. Per-org fairness within this cap is enforced by each
  // Organization.maxConcurrentCalls. Default 1 = the old strictly-sequential
  // behaviour; raise (e.g. 5) once RAM is sized and the telephony plan allows it.
  CALL_WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(1),
  // Google service-account JSON (Sheets + Drive API enabled) used to create the
  // "Export to Sheet" spreadsheets from the Ratings page.
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  // Google OAuth Web Client ID for "Sign in with Google" on the login page.
  // When unset, the Google login button is hidden and email/password login is
  // unchanged. The backend verifies the Google ID token's audience against this.
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  // Shared Drive ID the exported sheets are created in (the service account
  // must be a member). Service accounts can't create files in "My Drive".
  // Defaults to the Veytrix ratings-exports Shared Drive; override via env if
  // you ever move it.
  GOOGLE_SHEETS_SHARED_DRIVE_ID: z.string().default("0AB-aqhxZ51IjUk9PVA"),
  // Default per-API-key rate limits (DB-enforced, IST calendar windows). A key
  // with its own dailyLimit/monthlyLimit overrides these. Tune up/down per your
  // tolerance; these are generous defaults sized for ATS/CRM integration usage.
  API_KEY_DAILY_LIMIT: z.coerce.number().int().min(1).default(5000),
  API_KEY_MONTHLY_LIMIT: z.coerce.number().int().min(1).default(100000)
});

export const env = envSchema.parse(process.env);

// Safety checks: in production, crash hard on weak secrets. In development we
// warn loudly so devs don't ship the defaults by accident.
// Weak/default secrets are tolerated (warn-only) ONLY in explicit local dev or
// test. Any other NODE_ENV (production, staging, preview, or an unexpected
// value) hard-fails so a real deployment can never boot with a guessable key.
const weakSecretsAllowed = env.NODE_ENV === "development" || env.NODE_ENV === "test";
const DEV_ENCRYPTION_KEY = "dev-encryption-key-change-this";
const DEV_JWT_SECRET = "replace-me";

function enforceEncryptionKey(): void {
  if (env.ENCRYPTION_KEY === DEV_ENCRYPTION_KEY) {
    const msg =
      "ENCRYPTION_KEY is still set to the development default. " +
      "Generate a strong 32+ byte random value (e.g. `openssl rand -hex 32`) " +
      "and set it in your environment before running in production.";
    if (!weakSecretsAllowed) throw new Error(msg);
    console.warn(`[env] WARNING: ${msg}`);
  }
  // ENCRYPTION_KEY drives AES-256, which needs a 32-byte derived key. Require
  // at least 32 chars of input to make brute-force pointless.
  if (env.ENCRYPTION_KEY.length < 32) {
    const msg = `ENCRYPTION_KEY must be at least 32 characters (got ${env.ENCRYPTION_KEY.length}).`;
    if (!weakSecretsAllowed) throw new Error(msg);
    console.warn(`[env] WARNING: ${msg}`);
  }
}

function enforceJwtSecret(): void {
  if (env.JWT_SECRET === DEV_JWT_SECRET) {
    const msg =
      "JWT_SECRET is still set to the development default. " +
      "Generate a strong random value before running in production.";
    if (!weakSecretsAllowed) throw new Error(msg);
    console.warn(`[env] WARNING: ${msg}`);
  }
  if (env.JWT_SECRET.length < 32) {
    const msg = `JWT_SECRET should be at least 32 characters (got ${env.JWT_SECRET.length}).`;
    if (!weakSecretsAllowed) throw new Error(msg);
    console.warn(`[env] WARNING: ${msg}`);
  }
}

enforceEncryptionKey();
enforceJwtSecret();
