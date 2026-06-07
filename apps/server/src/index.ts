import { createServer } from "node:http";
import dns from "node:dns";
import { env } from "./config/env.js";
import { createApp } from "./app.js";
import { createMediaBridgeServer, prewarmWelcomeAudio } from "./websocket/MediaBridgeServer.js";
import { mountNotificationHub } from "./websocket/NotificationHub.js";
import { GroqService } from "./services/llm/GroqService.js";
import { GeminiService } from "./services/llm/GeminiService.js";
import { prisma } from "./db/prisma.js";
import { ensurePlatformAiCredentials, getPlatformOrgId } from "./services/credentials/EnvCredentialSeeder.js";
import { ensureSystemRatingTemplates } from "./services/ratingTemplate/RatingTemplateSeeder.js";
import { correctMisclassifiedSilenceTimeouts } from "./workers/ratingWorker.js";
import { syncOrgOutboundNumber } from "./services/telephony/numberSync.js";
import { decryptJson } from "./utils/crypto.js";
import { mapPool } from "./utils/pool.js";
import type { CredentialConfig } from "./routes/aiCredentials.routes.js";
import "./workers/callWorker.js";
import "./workers/ratingWorker.js";
import "./workers/whatsappWorker.js";

// Force IPv4. Indian ISPs sometimes return broken IPv6 routes for AWS-fronted
// APIs (Groq/Cartesia), and Node tries v6 first by default — stalling cold
// connections by several seconds before falling back.
dns.setDefaultResultOrder("ipv4first");

const groqService = new GroqService();
const geminiService = new GeminiService();

const app = createApp();
const server = createServer(app);

createMediaBridgeServer(server);
// Mount the app-level notification hub on the same HTTP server. Each WS
// upgrade handler claims its own URL prefix so they coexist cleanly.
mountNotificationHub(server);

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
  if (envFallback) return envFallback;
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
  return null;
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
      if (provider === "groq") {
        const key = await resolveProviderKey("groq", env.GROQ_API_KEY);
        if (!key) return;
        try {
          await groqService.warmup(key);
        } catch (err) {
          console.warn(`[warmup] Groq SDK warmup failed: ${(err as Error).message}`);
        }
      } else if (provider === "gemini") {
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

// Mark any call left non-terminal from a previous (crashed / restarted) session
// as "failed" so it stops blocking new dials and the dashboard shows accurate
// state. Boundary: anything older than 5 minutes is presumed dead.
async function reapStaleCallsAtBoot(): Promise<void> {
  try {
    const now = Date.now();
    // queued/ringing never legitimately persist for minutes — a 5-minute-old
    // one is dead. Reap aggressively so the queue isn't blocked.
    const shortCutoff = new Date(now - 5 * 60_000);
    // in-progress could be a genuinely long LIVE call (Plivo time_limit is
    // 1 hour) belonging to the OLD process during a rolling redeploy. Only reap
    // ones older than the max possible call duration so we never kill a live
    // call and lose its transcript/rating.
    const longCutoff = new Date(now - 65 * 60_000);

    const [shortReap, longReap] = await Promise.all([
      prisma.call.updateMany({
        where: { status: { in: ["queued", "ringing"] }, createdAt: { lt: shortCutoff } },
        data: { status: "failed", endedAt: new Date() }
      }),
      prisma.call.updateMany({
        where: { status: "in-progress", startedAt: { lt: longCutoff } },
        data: { status: "failed", endedAt: new Date() }
      })
    ]);

    const count = shortReap.count + longReap.count;
    if (count > 0) {
      console.log(`[boot] Reaped ${count} stale non-terminal call(s) from a previous session`);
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
    const agents = await prisma.agent.findMany({
      where: { welcomeMessage: { not: "" }, ttsProvider: "cartesia" },
      select: { id: true, name: true }
    });
    if (agents.length === 0) return;
    console.log(`[warmup] Prewarming ${agents.length} agent welcome(s) at boot…`);
    // Bounded concurrency: prewarm several agents at once to cut cold-start
    // time, but cap it (Cartesia's Startup plan allows only 5 concurrent TTS
    // requests — firing all welcomes at once would hit the rate limit).
    await mapPool(agents, 3, async (a) => {
      try {
        await prewarmWelcomeAudio(a.id);
      } catch (err) {
        console.warn(`[warmup] Welcome prewarm failed for "${a.name}": ${(err as Error).message}`);
      }
    });
  } catch (err) {
    console.warn(`[warmup] Could not enumerate agents for welcome prewarm: ${(err as Error).message}`);
  }
}

function startKeepAlive(): void {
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
  // Bootstrap the platform org's central AI credentials from env (idempotent).
  await ensurePlatformAiCredentials().catch((err) =>
    console.error("[boot] AI credential bootstrap error:", err.message)
  );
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
  void warmConfiguredLlmPools();
  void prewarmAllAgentWelcomes();
  void pruneOldAuditEvents();
  // Re-prune daily so a long-running process keeps the audit log bounded.
  setInterval(() => void pruneOldAuditEvents(), 24 * 60 * 60 * 1000).unref();
  startKeepAlive();
  await seedDefaultNumbers().catch((err) => console.error("Seed error:", err.message));
  await backfillOutboundNumbers();
});
