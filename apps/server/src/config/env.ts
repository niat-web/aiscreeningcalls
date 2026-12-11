import path from "node:path";
import dotenv from "dotenv";
import { z } from "zod";

dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

// An on/off switch read from an env var: "true"/"1"/"yes"/"on" is on,
// "false"/"0"/"no"/"off" is off, and unset, empty or anything else gives the
// default. Needed because z.coerce.boolean() turns the string "false" into
// true, so a flag built with it can never be switched off from the env.
function envFlag(defaultValue: boolean) {
  return z
    .string()
    .optional()
    .transform((value) => {
      const v = (value ?? "").trim().toLowerCase();
      if (["true", "1", "yes", "on"].includes(v)) return true;
      if (["false", "0", "no", "off"].includes(v)) return false;
      return defaultValue;
    });
}

const envSchema = z.object({
  NODE_ENV: z.string().default("development"),
  PORT: z.coerce.number().default(3000),
  SERVER_URL: z.string().default("http://localhost:3000"),
  // Frontend (SPA) base URL — where the Google full-page redirect login returns
  // the browser to. Set to the production web origin (e.g. https://veytrix.dpdns.org).
  APP_URL: z.string().default("http://localhost:5173"),
  // Comma-separated EXTRA browser origins allowed through CORS in production,
  // on top of APP_URL and SERVER_URL. Use for a *.vercel.app preview URL, a
  // "www." variant, or a second custom domain. Empty by default.
  ALSO_ALLOWED_ORIGINS: z.string().default(""),
  // ─── Voicemail / IVR fast-path ────────────────────────────────────────────
  // When the candidate's FIRST utterance is an unmistakable voicemail or carrier
  // announcement ("at the tone, please record your message"), end the call
  // immediately instead of letting the agent deliver its whole pitch to a
  // recording. Observed cost per missed detection: ~60s of billed Plivo time
  // plus ~2000 Cartesia credits, and a transcript the rating engine then grades
  // as a real conversation.
  // Set to false to restore the previous behaviour (agent talks to voicemail;
  // the system prompt usually notices and excuses itself several seconds later).
  VOICEMAIL_HANGUP_ENABLED: z.coerce.boolean().default(true),
  // ─── Eager-LLM speculation churn cap ──────────────────────────────────────
  // startSpeculation() runs on EVERY STT fragment, and each new fragment aborts
  // the in-flight speculation and starts another — every one of which has
  // already paid a full Gemini prefill. Production logs show the buffered-
  // sentence count is 0 essentially every time, so the later restarts buy
  // nothing but cost a request each. This caps how many speculations a single
  // turn may start; the FIRST one (which carries the entire measured head start)
  // is never affected, so reply latency is unchanged.
  EAGER_LLM_MAX_PER_TURN: z.coerce.number().int().min(1).default(2),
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
  // Plivo's noise-cancellation add-on on the call's audio stream (billed per
  // streamed minute). "agent" (default) follows each agent's own "Noise
  // Cancellation" switch in its Call tab, which is off unless someone turns it
  // on. "on" or "off" forces it for every call, whatever the agents say. Our
  // own background-voice filter (NEARFIELD_GATE) runs on every call either way.
  // Any other value is read as "agent".
  PLIVO_NOISE_CANCELLATION: z
    .string()
    .default("agent")
    .transform((value): "agent" | "on" | "off" => {
      const v = value.trim().toLowerCase();
      if (["on", "true", "1", "yes"].includes(v)) return "on";
      if (["off", "false", "0", "no"].includes(v)) return "off";
      return "agent";
    }),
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
  GEMINI_API_KEY: z.string().optional(),
  // Used only when the super-admin picks a Claude model for call ratings
  // (Platform Config → Ratings). Set it in Fly secrets.
  ANTHROPIC_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  GEMINI_VOICE: z.string().optional(),
  // ─── Explicit Gemini context caching (pipeline LLM) ──────────────────────
  // OFF by default (production turns it on in fly.toml). When true, the
  // pipeline's Gemini path uses the native @google/genai SDK with explicit
  // context caching: the static system prompt + knowledge base are cached
  // server-side and reused across turns, so they aren't re-billed at full
  // price every turn (cached input costs a tenth). A cache is created while the
  // welcome plays and kept 20 minutes; a reply never waits for one. Falls back
  // automatically to the OpenAI-compat path if caching is unavailable or fails
  // before any audio is produced, so a live call is never affected. Measured
  // cost: about 0.1s slower to the first sentence of each reply. Logs show
  // "cached=… [explicit-cache]" on cached replies. Set "false" to turn it off.
  GEMINI_EXPLICIT_CACHE: envFlag(false),
  // OFF by default. When true, every machine re-pings each configured LLM
  // provider every 30s to keep its HTTP connection pool warm. This was on
  // unconditionally and turned out to be the ONLY Gemini traffic the app
  // produced while idle: 2 ticks/min x machine count, and the SDK's own 429
  // retry doubles each tick into 2 HTTP requests (~8/min at 2 machines,
  // ~11.5k/day). Those pings burn the same per-day request quota real calls
  // and the rating worker need, so once it was exhausted EVERYTHING 429'd.
  // The latency it bought is already covered: the dial path primes Gemini
  // while the phone rings (see prewarm/primeCache in MediaBridgeServer), and
  // warmConfiguredLlmPools() still runs once per machine at boot, which keeps
  // the "is this key still valid?" signal. Leave off unless you are debugging
  // cold-connection latency.
  LLM_KEEPALIVE_ENABLED: z.coerce.boolean().default(false),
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
  // Short acknowledgements over the agent ("okay", "hmm", "yes", "haan") must
  // not stop it. When the candidate starts talking over the agent, it keeps
  // talking until EITHER the candidate has spoken this many ms at their own
  // volume (an "okay" is about 300-400 ms) OR no words have come back this
  // many ms after Sarvam heard them start (only a short word is back that
  // fast). If the words are just an acknowledgement, the agent never stops.
  // Set BARGE_CONFIRM_VOICE_MS=0 to stop on the first sound, as before.
  BARGE_CONFIRM_VOICE_MS: z.coerce.number().int().min(0).default(600),
  BARGE_CONFIRM_WAIT_MS: z.coerce.number().int().min(0).default(800),
  // Background-voice filter (services/audio/NearFieldGate): audio more than
  // this many dB quieter than the candidate's own voice is replaced with
  // silence before speech-to-text. Lower (10-12) cuts more of the room but
  // risks clipping a soft-spoken candidate; higher (16-18) is gentler. The
  // filter itself is switched off with NEARFIELD_GATE=0.
  NEARFIELD_MARGIN_DB: z.coerce.number().min(6).max(30).default(14),
  // ─── Call concurrency ─────────────────────────────────────────────────────
  // Platform-wide ceiling on simultaneous live calls per worker process. Bounds
  // RAM (each call holds warm LLM/STT/TTS sessions) and the telephony account's
  // total channel limit. Per-org fairness within this cap is enforced by each
  // Organization.maxConcurrentCalls. Default 1 = the old strictly-sequential
  // behaviour; raise (e.g. 5) once RAM is sized and the telephony plan allows it.
  CALL_WORKER_CONCURRENCY: z.coerce.number().int().min(1).default(1),
  // ─── Provider dial-rate gate (Plivo calls-per-second) ─────────────────────
  // Plivo caps calls STARTED per second per account (2 CPS here) and REJECTS
  // the overflow rather than queueing it — a rejected dial surfaces as a bare
  // "failed" call with no duration and no hangup cause. This is separate from
  // the 50-call concurrency ceiling: one is a rate, the other a stock.
  //
  // Until this gate existed, Organization.maxConcurrentCalls=2 was accidentally
  // enforcing the rate too (only 2 workers could dial at once). Raising the org
  // ceiling removes that, so this gate must be in place BEFORE concurrency goes
  // up. 600ms ≈ 1.67 calls/sec, deliberately under the 2 CPS ceiling: the limit
  // is measured at the carrier across a window that will not line up with ours,
  // so dialling at exactly 2/s would clip it on any jitter. Raise the CPS with
  // Plivo first, then lower this — in that order.
  DIAL_MIN_INTERVAL_MS: z.coerce.number().int().min(0).default(600),
  // How long a worker will wait for its turn at the gate before deferring the
  // call back to the queue. Bounds how long one worker slot is pinned; the
  // orphaned-queue reconciler re-enqueues a deferred call within ~15s.
  DIAL_MAX_WAIT_MS: z.coerce.number().int().min(0).default(20_000),
  // ─── Per-org concurrency wait ─────────────────────────────────────────────
  // How long a worker holds its slot waiting for one of the org's concurrency
  // slots to free before giving the call back to the queue. Was a hardcoded
  // 60s, which pinned most of the fleet: with 16 workers against an org ceiling
  // of 2, fourteen workers sat spinning for a full minute each while the 15s
  // reconciler re-enqueued the calls they had just deferred — a livelock that
  // burned the whole fleet to run 2 calls. 15s keeps a genuinely-about-to-free
  // slot catchable while freeing the worker fast enough that the fleet keeps
  // cycling. Env-tunable so it can be dialled without a deploy.
  ORG_CONCURRENCY_MAX_WAIT_MS: z.coerce.number().int().min(0).default(15_000),
  // Google service-account JSON (Sheets + Drive API enabled) used to create the
  // "Export to Sheet" spreadsheets from the Ratings page.
  GOOGLE_SERVICE_ACCOUNT_JSON: z.string().optional(),
  // Google OAuth Web Client ID for "Sign in with Google" on the login page.
  // When unset, the Google login button is hidden and email/password login is
  // unchanged. The backend verifies the Google ID token's audience against this.
  GOOGLE_OAUTH_CLIENT_ID: z.string().optional(),
  // Shared Drive ID the exported sheets are created in (the service account
  // must be a member). Service accounts can't create files in "My Drive".
  // Defaults to the NxtDial ratings-exports Shared Drive; override via env if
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
