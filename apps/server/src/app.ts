import cors from "cors";
import express from "express";
import helmet from "helmet";
import rateLimit from "express-rate-limit";
import { authMiddleware, requireRoles, requirePlatformAdmin } from "./middleware/auth.middleware.js";
import { auditMiddleware } from "./middleware/audit.middleware.js";
import { maintenanceGuard } from "./middleware/maintenance.middleware.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { authRoutes } from "./routes/auth.routes.js";
import { dashboardRoutes } from "./routes/dashboard.routes.js";
import { agentRoutes } from "./routes/agents.routes.js";
import { campaignRoutes } from "./routes/campaigns.routes.js";
import { batchRoutes } from "./routes/batches.routes.js";
import { callRoutes } from "./routes/calls.routes.js";
import { alertRoutes } from "./routes/alert.routes.js";
import { numberRoutes } from "./routes/numbers.routes.js";
import { settingsRoutes } from "./routes/settings.routes.js";
import { voiceRoutes } from "./routes/voices.routes.js";
import { webhookRoutes } from "./routes/webhooks.routes.js";
import { aiCredentialRoutes } from "./routes/aiCredentials.routes.js";
import { telephonyCredentialRoutes } from "./routes/telephonyCredentials.routes.js";
import { integrationCredentialRoutes } from "./routes/integrationCredentials.routes.js";
import { ratingRoutes } from "./routes/ratings.routes.js";
import { balanceRoutes } from "./routes/balances.routes.js";
import { inboundRoutes } from "./routes/inbound.routes.js";
import { knowledgeBaseRoutes } from "./routes/knowledgeBase.routes.js";
import { ratingTemplateRoutes } from "./routes/ratingTemplates.routes.js";
import { walletRoutes } from "./routes/wallet.routes.js";
import { invoiceRoutes } from "./routes/invoices.routes.js";
import { platformRoutes } from "./routes/platform.routes.js";
import { whatsappRoutes } from "./routes/whatsapp.routes.js";
import { recordingsRoutes } from "./routes/recordings.routes.js";
import { analyticsRoutes } from "./routes/analytics.routes.js";
import { publicRoutes } from "./routes/public.routes.js";
import { keypadRoutes } from "./routes/keypad.routes.js";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { callQueue } from "./queues/callQueue.js";

export function createApp() {
  const app = express();

  // Behind Fly's proxy every request carries X-Forwarded-For. Trust the first
  // proxy hop so req.ip is the real client IP — without this, express-rate-limit
  // throws ERR_ERL_UNEXPECTED_X_FORWARDED_FOR and keys every user on the proxy
  // IP (one shared bucket). Value 1 = trust exactly one hop (Fly's edge).
  app.set("trust proxy", 1);

  const isProduction = env.NODE_ENV === "production";
  // Normalize once so the runtime comparison is a single equality check, never
  // a substring or prefix match (that was the source of the prefix-bypass
  // bug — "https://yoursite.com.evil.com".startsWith("https://yoursite.com")
  // would have passed).
  // APP_URL is the SPA's own origin (e.g. https://veytrix.dpdns.org). It was
  // missing, so enabling the allowlist would have CORS-blocked the entire
  // dashboard — which is why NODE_ENV had to stay "development" in production,
  // leaving `origin: true` (every origin on the internet) as the effective
  // policy. Adding it here is the prerequisite for flipping NODE_ENV.
  //
  // ALSO_ALLOWED_ORIGINS is a comma-separated escape hatch for any additional
  // browser origin that must reach the API — a *.vercel.app preview URL, a www.
  // variant, or a second custom domain. Empty by default.
  const extraOrigins = env.ALSO_ALLOWED_ORIGINS.split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const allowedOrigins = new Set(
    ["http://localhost:5173", "http://localhost:3000", env.SERVER_URL, env.APP_URL, ...extraOrigins]
      .filter(Boolean)
      .map((u) => {
        try {
          return new URL(u as string).origin;
        } catch {
          return null;
        }
      })
      .filter((u): u is string => !!u)
  );

  // Security headers. This API serves JSON + WebSocket upgrades only (no HTML
  // pages), so helmet's defaults are safe. We leave contentSecurityPolicy on
  // (the default) because nothing here renders markup a CSP could break.
  app.use(helmet());

  app.use(
    cors({
      origin: isProduction
        ? (origin, callback) => {
            // No Origin header (server-to-server / curl) → allow.
            if (!origin) {
              callback(null, true);
              return;
            }
            try {
              const incoming = new URL(origin).origin;
              callback(null, allowedOrigins.has(incoming));
            } catch {
              callback(null, false);
            }
          }
        : true,
      credentials: true
    })
  );
  // Preserve the raw body on Plivo webhook routes — we need the exact bytes
  // for HMAC-SHA256 signature verification. Express's urlencoded parser
  // re-encodes after parsing, which can subtly change ordering / escaping and
  // break signature comparison.
  const captureRawBody = (req: import("express").Request, _res: import("express").Response, buf: Buffer): void => {
    if (buf && buf.length > 0) {
      (req as unknown as { rawBody?: string }).rawBody = buf.toString("utf8");
    }
  };
  // Explicit body-size cap so a single oversized request can't exhaust memory.
  // 1mb comfortably covers our largest JSON payloads (rating grids, CSV-derived
  // recipient lists) while rejecting abuse.
  app.use(express.json({ limit: "1mb", verify: captureRawBody }));
  app.use(express.urlencoded({ extended: true, limit: "1mb", verify: captureRawBody }));
  app.use(requestLogger);

  // ─── Rate limiting ─────────────────────────────────────────────────────────
  // standardHeaders surfaces the RateLimit-* headers so clients can back off.
  // Auth endpoints are the most-attacked surface (credential stuffing), so they
  // get the strictest limiter; lead capture is moderate; everything else falls
  // under a generous global ceiling that only trips on clearly abusive traffic.
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many attempts. Please try again later." }
  });
  const leadsLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: { message: "Too many submissions. Please try again later." }
  });
  const globalApiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 600,
    standardHeaders: true,
    legacyHeaders: false,
    // Provider webhooks (Plivo) all originate from a small set of provider IPs
    // and can legitimately burst past a per-IP ceiling on a busy campaign.
    // Throttling them would drop call-status / recording / delivery callbacks,
    // so they are exempt from the global limiter (they're signature-verified
    // instead).
    skip: (req) => req.path.startsWith("/webhooks/") || req.path.startsWith("/inbound/"),
    message: { message: "Too many requests. Please slow down." }
  });

  // Global ceiling across the whole API. Mounted before the routes so every
  // /api/* path is covered; the tighter per-path limiters below run first.
  app.use("/api", globalApiLimiter);

  // Real readiness probe. Fly's health check (and any external monitor) hits
  // this; it must reflect whether we can actually serve traffic, not just that
  // the process is up. We ping Mongo and check the Bull/Redis client state, but
  // cap the whole thing at ~3s so a hung dependency can't make the probe hang
  // (which would itself look like a healthy-but-slow node to the load balancer).
  app.get("/health", async (_req, res) => {
    const HEALTH_TIMEOUT_MS = 3000;

    // Mongo: a cheap ping command. Race it against a timeout so a stalled
    // connection surfaces as "degraded" rather than blocking the handler.
    const mongoOk = await Promise.race([
      prisma
        .$runCommandRaw({ ping: 1 })
        .then(() => true)
        .catch(() => false),
      new Promise<boolean>((resolve) => setTimeout(() => resolve(false), HEALTH_TIMEOUT_MS))
    ]);

    // Redis: the Bull queue holds a long-lived ioredis client. "ready" means it
    // has connected and finished its handshake; anything else (connecting,
    // reconnecting, end) means we can't enqueue work.
    let redisOk = false;
    try {
      redisOk = callQueue.client.status === "ready";
    } catch {
      redisOk = false;
    }

    const healthy = mongoOk && redisOk;
    res.status(healthy ? 200 : 503).json({
      status: healthy ? "ok" : "degraded",
      mongo: mongoOk ? "up" : "down",
      redis: redisOk ? "up" : "down"
    });
  });

  // Strict per-IP limiters on the credential + lead-capture endpoints. Mounted
  // on the exact sub-paths before the auth router so only these handlers are
  // throttled — /me, /logout, /theme stay on the global limiter.
  app.use("/api/auth/login", authLimiter);
  app.use("/api/auth/register", authLimiter);
  app.use("/api/auth/leads", leadsLimiter);

  app.use("/api/auth", authRoutes);
  app.use("/api/webhooks", webhookRoutes);
  app.use("/api/inbound", inboundRoutes);
  // Public candidate report — NO authentication. Reachable only by the call's
  // unguessable UUID; returns curated, report-facing fields only.
  app.use("/api/public", publicRoutes);
  app.use("/api/dashboard", authMiddleware, maintenanceGuard, dashboardRoutes);
  app.use("/api/analytics", authMiddleware, maintenanceGuard, analyticsRoutes);
  app.use("/api/agents", authMiddleware, maintenanceGuard, auditMiddleware, agentRoutes);
  app.use("/api/campaigns", authMiddleware, maintenanceGuard, auditMiddleware, campaignRoutes);
  app.use("/api/batches", authMiddleware, maintenanceGuard, auditMiddleware, batchRoutes);
  app.use("/api/calls", authMiddleware, maintenanceGuard, auditMiddleware, callRoutes);
  // Instant multi-number alert dial (single round trip) — for real-time alert
  // integrations. API-key reachable (see API_KEY_ALLOWED_PREFIXES).
  app.use("/api/alert", authMiddleware, maintenanceGuard, auditMiddleware, alertRoutes);
  app.use("/api/whatsapp", authMiddleware, maintenanceGuard, auditMiddleware, whatsappRoutes);
  app.use("/api/recordings", authMiddleware, maintenanceGuard, auditMiddleware, recordingsRoutes);
  app.use("/api/keypad", authMiddleware, maintenanceGuard, auditMiddleware, keypadRoutes);
  // auditMiddleware added to match the other audited org-facing mounts.
  app.use("/api/ratings", authMiddleware, maintenanceGuard, auditMiddleware, ratingRoutes);
  app.use("/api/numbers", authMiddleware, maintenanceGuard, auditMiddleware, numberRoutes);
  app.use("/api/knowledge-base", authMiddleware, maintenanceGuard, auditMiddleware, knowledgeBaseRoutes);
  app.use("/api/rating-templates", authMiddleware, maintenanceGuard, auditMiddleware, ratingTemplateRoutes);
  app.use("/api/wallet", authMiddleware, maintenanceGuard, walletRoutes);
  app.use("/api/invoices", authMiddleware, maintenanceGuard, requireRoles(["admin"]), invoiceRoutes);
  app.use("/api/voices", authMiddleware, maintenanceGuard, auditMiddleware, voiceRoutes);
  app.use("/api/ai-credentials", authMiddleware, maintenanceGuard, requireRoles(["admin", "manager"]), auditMiddleware, aiCredentialRoutes);
  app.use("/api/telephony-credentials", authMiddleware, maintenanceGuard, requireRoles(["admin", "manager"]), auditMiddleware, telephonyCredentialRoutes);
  app.use("/api/integrations", authMiddleware, maintenanceGuard, requireRoles(["admin", "manager"]), auditMiddleware, integrationCredentialRoutes);
  app.use("/api/settings", authMiddleware, maintenanceGuard, requireRoles(["admin"]), auditMiddleware, settingsRoutes);
  app.use("/api/balances", authMiddleware, maintenanceGuard, balanceRoutes);
  // Platform admins bypass the maintenance guard (it short-circuits for them),
  // so they retain full access to run the platform during maintenance.
  app.use("/api/platform", authMiddleware, requirePlatformAdmin, auditMiddleware, platformRoutes);

  app.use(errorHandler);

  return app;
}
