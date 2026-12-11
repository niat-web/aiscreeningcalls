import { createServer } from "node:http";
import dns from "node:dns";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { createMediaBridgeServer, prewarmWelcomeAudio } from "./websocket/MediaBridgeServer.js";
import { mountNotificationHub } from "./websocket/NotificationHub.js";
import { GeminiService } from "./services/llm/GeminiService.js";
import { prisma } from "./db/prisma.js";
import { getPlatformOrgId } from "./services/credentials/EnvCredentialSeeder.js";
import { ensureSystemRatingTemplates } from "./services/ratingTemplate/RatingTemplateSeeder.js";
import { correctMisclassifiedSilenceTimeouts, settleUnratableCalls } from "./workers/ratingWorker.js";
import { startCampaignScheduler } from "./workers/campaignScheduler.js";
import { startBatchScheduler } from "./workers/batchScheduler.js";
import { startCallbackScheduler } from "./workers/callbackScheduler.js";
import { startCallQueueReconciler } from "./workers/callQueueReconciler.js";
import { syncOrgOutboundNumber } from "./services/telephony/numberSync.js";
import { decryptJson } from "./utils/crypto.js";
import { mapPool } from "./utils/pool.js";
import { getPlatformConfig } from "./utils/platformConfig.js";
import { clampInactivityDays, isAgentInactive } from "./utils/agentActivity.js";
import type { CredentialConfig } from "./routes/aiCredentials.routes.js";
import { callQueue } from "./queues/callQueue.js";
import { warmRedisLock } from "./utils/redisLock.js";
import { ratingQueue } from "./queues/ratingQueue.js";
import { whatsappQueue } from "./queues/whatsappQueue.js";
import "./workers/callWorker.js";
import "./workers/ratingWorker.js";
import "./workers/whatsappWorker.js";
import "./workers/calendarWorker.js";

// Force IPv4. Indian ISPs sometimes return broken IPv6 routes for AWS-fronted
// APIs (Groq/Cartesia), and Node tries v6 first by default — stalling cold
// connections by several seconds before falling back.
dns.setDefaultResultOrder("ipv4first");

// ─── Process-level safety nets ───────────────────────────────────────────────
// This is a single process that runs LIVE calls. A crash mid-call drops every
// in-flight conversation and loses its transcript/rating, so we deliberately
// log loudly and stay up rather than exiting. An error monitor (e.g. Sentry)
// should hook these handlers to capture the reason/stack for triage.
process.on("unhandledRejection", (reason) => {
  console.error("[fatal] Unhandled rejection:", reason);
  // Sentry.captureException(reason) — wire up an error monitor here.
});
process.on("uncaughtException", (err) => {
  console.error("[fatal] Uncaught exception:", err);
  // Sentry.captureException(err) — wire up an error monitor here.
  // Intentionally NOT calling process.exit(): this single process is serving
  // live calls, and exiting would drop all of them. Log and soldier on.
});

const geminiService = new GeminiService();

const app = createApp();
const server = createServer(app);

// Hold the WebSocketServer instances so graceful shutdown can close them.
const mediaBridgeWss = createMediaBridgeServer(server);
// Mount the app-level notification hub on the same HTTP server. Each WS
// upgrade handler claims its own URL prefix so they coexist cleanly.
const notificationWss = mountNotificationHub(server);

// Last-resort upgrade guard. The media-bridge and notification handlers each
// early-return (WITHOUT closing the socket) for paths they don't own, so an
// upgrade to any OTHER path would leak the raw TCP socket / file descriptor —
// an unauthenticated FD-exhaustion vector. Registered last so the real handlers
// claim their prefixes first; this destroys anything neither of them owns.
server.on("upgrade", (req, socket) => {
  let pathname = req.url ?? "/";
  try {
    pathname = new URL(req.url ?? "/", "http://placeholder").pathname;
  } catch {
    /* keep raw url */
  }
  const claimed = pathname.startsWith("/ws/media/") || pathname.startsWith("/ws/notifications");
  if (!claimed) {
    try {
      socket.destroy();
    } catch {
      /* ignore */
    }
  }
});

// Bootstrap the platform org's default phone number from env.
//
// Numbers are per-org and DISTINCT — they are never shared between orgs. Only
// the platform (super-admin) org is bootstrapped from PLIVO_DEFAULT_NUMBER;
// tenant orgs get their own number at creation time or via the Phone Numbers
// page.
async function seedDefaultNumbers() {
  if (!env.PLIVO_DEFAULT_NUMBER) return;

  const platformOrgId = await getPlatformOrgId();
  if (!platformOrgId) return;

  const exists = await prisma.phoneNumber.findFirst({
    where: { organizationId: platformOrgId, phoneNumber: env.PLIVO_DEFAULT_NUMBER }
  });
  if (exists) return;

  await prisma.phoneNumber.create({
    data: {
      organizationId: platformOrgId,
      provider: "plivo",
      phoneNumber: env.PLIVO_DEFAULT_NUMBER,
      label: "Plivo Default",
      isActive: true,
      isDefaultOutbound: true
    }
  });
  await syncOrgOutboundNumber(platformOrgId);
  console.log(`Seeded Plivo default number for platform org ${platformOrgId}`);
}

async function resolveProviderKey(provider: string, envFallback?: string): Promise<string | null> {
  // DB FIRST: warm with the same credential real calls use. The env var is only
  // a last-resort fallback — the platform's env GEMINI_API_KEY can be stale/
  // invalid while every org's stored key is valid, which made the old
  // env-first order warm with a bad key and 401 on every keep-alive tick.
  try {
    const cred =
      (await prisma.aiCredential.findFirst({ where: { provider, isDefault: true } })) ||
      (await prisma.aiCredential.findFirst({ where: { provider } }));
    if (cred) {
      const config = decryptJson<CredentialConfig>(cred.credentialsEncrypted);
      if (config?.apiKey) return config.apiKey;
    }
  } catch (err) {
    console.warn(`[warmup] Could not resolve ${provider} key from DB: ${(err as Error).message}`);
  }
  return envFallback ?? null;
}

async function getProvidersInUse(): Promise<Set<string>> {
  try {
    const rows = await prisma.agent.findMany({ select: { llmProvider: true } });
    return new Set(rows.map((r) => r.llmProvider).filter(Boolean));
  } catch (err) {
    console.warn(`[warmup] Could not enumerate agent providers: ${(err as Error).message}`);
    return new Set();
  }
}

async function warmConfiguredLlmPools(): Promise<void> {
  const providers = await getProvidersInUse();
  if (providers.size === 0) return;
  await Promise.allSettled(
    Array.from(providers).map(async (provider) => {
      if (provider === "gemini") {
        const key = await resolveProviderKey("gemini", env.GEMINI_API_KEY);
        if (!key) return;
        try {
          await geminiService.warmup(key);
        } catch (err) {
          console.warn(`[warmup] Gemini SDK warmup failed: ${(err as Error).message}`);
        }
      }
    })
  );
}

// Mark calls left mid-DIAL from a previous (crashed / restarted) session as
// "failed" so a dead provider call doesn't block the dashboard. Boundary: older
// than the cutoffs below.
//
// IMPORTANT: we deliberately do NOT reap "queued" calls here. A "queued" call
// just means "waiting to be dialed" — on a sequential batch that legitimately
// takes hours, and every `fly deploy` is a rolling restart, so failing queued
// calls at boot would silently kill the whole pending queue mid-batch. Orphaned
// "queued" calls (DB says queued but the Bull job was dropped) are instead
// RE-ENQUEUED automatically by the callQueueReconciler — recovered, not failed.
async function reapStaleCallsAtBoot(): Promise<void> {
  try {
    const now = Date.now();
    // "ringing" means a dial was placed but never reached a terminal webhook —
    // from a crashed process that's almost certainly dead. 5 min is safe.
    const ringingCutoff = new Date(now - 5 * 60_000);
    // "in-progress" could be a genuinely long LIVE call (Plivo time_limit is
    // 1 hour) belonging to the OLD process during a rolling redeploy. Only reap
    // ones older than the max possible call duration so we never kill a live
    // call and lose its transcript/rating.
    const longCutoff = new Date(now - 65 * 60_000);

    const [ringingReap, longReap] = await Promise.all([
      prisma.call.updateMany({
        where: { status: "ringing", createdAt: { lt: ringingCutoff } },
        data: { status: "failed", endedAt: new Date() }
      }),
      prisma.call.updateMany({
        where: { status: "in-progress", startedAt: { lt: longCutoff } },
        data: { status: "failed", endedAt: new Date() }
      })
    ]);

    const count = ringingReap.count + longReap.count;
    if (count > 0) {
      console.log(`[boot] Reaped ${count} stale in-flight call(s) from a previous session`);
    }
  } catch (err) {
    console.warn(`[boot] Stale-call reap failed: ${(err as Error).message}`);
  }
}

// AuditEvent grows by one row per mutation forever. Prune anything older than
// the retention window so the collection stays bounded. (Prisma's Mongo
// connector can't model a TTL index, so we sweep periodically instead.)
const AUDIT_RETENTION_DAYS = 180;
async function pruneOldAuditEvents(): Promise<void> {
  try {
    const cutoff = new Date(Date.now() - AUDIT_RETENTION_DAYS * 24 * 60 * 60 * 1000);
    const result = await prisma.auditEvent.deleteMany({ where: { createdAt: { lt: cutoff } } });
    if (result.count > 0) {
      console.log(`[boot] Pruned ${result.count} audit event(s) older than ${AUDIT_RETENTION_DAYS} days`);
    }
  } catch (err) {
    console.warn(`[boot] Audit prune failed: ${(err as Error).message}`);
  }
}

async function prewarmAllAgentWelcomes(): Promise<void> {
  try {
    const candidates = await prisma.agent.findMany({
      where: { welcomeMessage: { not: "" }, ttsProvider: "cartesia" },
      select: { id: true, name: true, lastActiveAt: true, updatedAt: true, createdAt: true }
    });
    if (candidates.length === 0) return;

    // Skip agents idle past the platform inactivity window — dormant agents
    // shouldn't consume Cartesia renders or Fly cache slots at boot. They warm
    // on demand the first time they're used again (the dial path prewarms while
    // the phone rings) or when reactivated from Agent Setup.
    const cfg = await getPlatformConfig();
    const thresholdDays = clampInactivityDays(
      (cfg as unknown as { agentInactivityDays?: number }).agentInactivityDays
    );
    const agents = candidates.filter((a) => !isAgentInactive(a, thresholdDays));
    const skipped = candidates.length - agents.length;
    if (agents.length === 0) {
      console.log(`[warmup] All ${candidates.length} agents inactive (>${thresholdDays}d) — nothing to prewarm`);
      return;
    }
    console.log(
      `[warmup] Restoring ${agents.length} active agent welcome(s) from Redis at boot` +
      (skipped > 0 ? ` (skipped ${skipped} inactive >${thresholdDays}d)` : "") +
      " — no Cartesia renders at startup…"
    );
    // renderIfMissing:false — boot NEVER spends Cartesia credits. Welcomes that
    // were rendered before load back from the persistent Redis store for free;
    // an agent never rendered yet simply renders ONCE on its first real dial
    // (the dial-time prewarm runs while the phone rings) and is then persisted.
    // This is what makes deploys/restarts cost ₹0 in TTS even at 100s of agents.
    await mapPool(agents, 6, async (a) => {
      try {
        await prewarmWelcomeAudio(a.id, { renderIfMissing: false });
      } catch (err) {
        console.warn(`[warmup] Welcome restore failed for "${a.name}": ${(err as Error).message}`);
      }
    });
  } catch (err) {
    console.warn(`[warmup] Could not enumerate agents for welcome prewarm: ${(err as Error).message}`);
  }
}

// Periodic re-warm of the LLM connection pools. OFF by default — see
// LLM_KEEPALIVE_ENABLED in config/env.ts for why (it was silently burning the
// Gemini per-day request quota that live calls and ratings share). The boot
// warm below still runs unconditionally, so an invalid key is still caught on
// every deploy.
function startKeepAlive(): void {
  if (!env.LLM_KEEPALIVE_ENABLED) {
    console.log("[warmup] LLM keep-alive disabled (LLM_KEEPALIVE_ENABLED=false) — boot warm only");
    return;
  }
  const KEEPALIVE_MS = 30_000;
  setInterval(() => {
    void warmConfiguredLlmPools();
  }, KEEPALIVE_MS).unref();
}

// Align every org's telephony config with the number it already has on the
// Phone Numbers page. Heals orgs created before per-org number-sync existed
// (their telephony config had an empty defaultFromNumber). Idempotent.
async function backfillOutboundNumbers(): Promise<void> {
  try {
    const orgs = await prisma.organization.findMany({ select: { id: true } });
    // Bounded parallel backfill — faster boot without spiking DB connections.
    await mapPool(orgs, 8, async (org) => {
      try {
        await syncOrgOutboundNumber(org.id);
      } catch (err) {
        console.warn(`[boot] Number backfill failed for org ${org.id}: ${(err as Error).message}`);
      }
    });
  } catch (err) {
    console.warn(`[boot] Telephony number backfill failed: ${(err as Error).message}`);
  }
}

server.listen(env.PORT, async () => {
  console.log(`Server running on ${env.SERVER_URL}`);
  // Connect the call-limit counter now, so the first dial never finds it
  // still connecting.
  warmRedisLock();
  // Seed the five system rating templates at the platform org (idempotent).
  await ensureSystemRatingTemplates().catch((err) =>
    console.error("[boot] Rating template seed error:", err.message)
  );
  void reapStaleCallsAtBoot();
  // One-shot back-fill: heal historical calls that were stamped "no-answer"
  // despite a real conversation (silence-timeout mis-classification). After
  // this, those rows resurface in the Ratings page and get queued for rating.
  void correctMisclassifiedSilenceTimeouts()
    .then((n) => {
      if (n > 0) console.log(`[boot] Healed ${n} mis-stamped silence-timeout call(s)`);
    })
    .catch((err) =>
      console.warn(`[boot] Silence-timeout back-fill failed: ${(err as Error).message}`)
    );
  // One-shot sweep: settle calls stranded at ratingStatus "pending" with no
  // transcript. The auto-tick can never select them (it filters on a non-null
  // transcript), so without this they inflate the Ratings pending counter
  // permanently. finalizeCallRecord now prevents new ones.
  void settleUnratableCalls()
    .then((n) => {
      if (n > 0) console.log(`[boot] Settled ${n} unratable call(s) stuck in "pending"`);
    })
    .catch((err) =>
      console.warn(`[boot] Unratable-call sweep failed: ${(err as Error).message}`)
    );
  void warmConfiguredLlmPools();
  void prewarmAllAgentWelcomes();
  void pruneOldAuditEvents();
  // Re-prune daily so a long-running process keeps the audit log bounded.
  setInterval(() => void pruneOldAuditEvents(), 24 * 60 * 60 * 1000).unref();
  startKeepAlive();
  // Poll every 60s for campaigns with a due scheduledStartAt and auto-launch
  // them via the same start logic the POST /:id/start route uses.
  startCampaignScheduler();
  // Poll every 60s for batches with a due scheduledStartAt and auto-launch their
  // pending items via the same start logic the POST /:batchId/start route uses.
  startBatchScheduler();
  // Poll every 60s for due auto-callbacks (candidate asked to be called back at a
  // specific time) and place the dial automatically.
  startCallbackScheduler();
  // Poll every 60s to re-enqueue orphaned "queued" calls (DB says queued but the
  // Bull job was dropped by a Redis/worker blip) so batches self-heal instead of
  // stranding calls.
  startCallQueueReconciler();
  await seedDefaultNumbers().catch((err) => console.error("Seed error:", err.message));
  await backfillOutboundNumbers();
});

// ─── Graceful shutdown ───────────────────────────────────────────────────────
// On SIGTERM/SIGINT (Fly redeploy, scale-down, or local Ctrl-C) we stop
// accepting NEW work and drain cleanly: close the HTTP listener, pause the Bull
// queues so no new jobs start, close the WebSocket servers, then disconnect
// Prisma and exit 0. Fly's kill_timeout (see fly.toml) gives us ~60s; we add a
// 30s self-imposed force-exit so a wedged dependency can't hang the box.
let shuttingDown = false;
async function gracefulShutdown(signal: string): Promise<void> {
  if (shuttingDown) return; // ignore a second signal mid-drain
  shuttingDown = true;
  console.log(`[shutdown] Received ${signal} — draining…`);

  // Hard backstop: if any of the steps below wedge, force-exit so the platform
  // doesn't SIGKILL us at an arbitrary point. unref'd so it never keeps the
  // loop alive on its own.
  const forceExit = setTimeout(() => {
    console.error("[shutdown] Force-exit after 30s drain timeout");
    process.exit(1);
  }, 30_000);
  forceExit.unref();

  try {
    // 1) Stop accepting new HTTP connections (existing ones finish).
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });

    // 2) Pause the Bull queues so no new jobs are picked up. pause(true) is
    //    local-only (this worker stops processing) — exactly what we want
    //    during a rolling redeploy where another machine keeps serving.
    await Promise.allSettled([
      callQueue.pause(true).catch((err) => console.warn(`[shutdown] callQueue pause failed: ${err.message}`)),
      ratingQueue.pause(true).catch((err) => console.warn(`[shutdown] ratingQueue pause failed: ${err.message}`)),
      whatsappQueue.pause(true).catch((err) => console.warn(`[shutdown] whatsappQueue pause failed: ${err.message}`))
    ]);

    // 3) Close the WebSocket servers (media bridge + notification hub).
    await Promise.allSettled([
      new Promise<void>((resolve) => mediaBridgeWss.close(() => resolve())),
      new Promise<void>((resolve) => notificationWss.close(() => resolve()))
    ]);

    // 4) Disconnect Prisma last so the steps above can still touch the DB.
    await prisma.$disconnect();

    console.log("[shutdown] Drain complete — exiting cleanly");
    clearTimeout(forceExit);
    process.exit(0);
  } catch (err) {
    console.error(`[shutdown] Error during drain: ${(err as Error).message}`);
    clearTimeout(forceExit);
    process.exit(1);
  }
}

process.on("SIGTERM", () => void gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => void gracefulShutdown("SIGINT"));
