import cors from "cors";
import express from "express";
import { authMiddleware, requireRoles, requirePlatformAdmin } from "./middleware/auth.middleware.js";
import { auditMiddleware } from "./middleware/audit.middleware.js";
import { errorHandler } from "./middleware/errorHandler.js";
import { requestLogger } from "./middleware/requestLogger.js";
import { authRoutes } from "./routes/auth.routes.js";
import { dashboardRoutes } from "./routes/dashboard.routes.js";
import { agentRoutes } from "./routes/agents.routes.js";
import { campaignRoutes } from "./routes/campaigns.routes.js";
import { batchRoutes } from "./routes/batches.routes.js";
import { callRoutes } from "./routes/calls.routes.js";
import { numberRoutes } from "./routes/numbers.routes.js";
import { settingsRoutes } from "./routes/settings.routes.js";
import { voiceRoutes } from "./routes/voices.routes.js";
import { webhookRoutes } from "./routes/webhooks.routes.js";
import { aiCredentialRoutes } from "./routes/aiCredentials.routes.js";
import { telephonyCredentialRoutes } from "./routes/telephonyCredentials.routes.js";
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
import { env } from "./config/env.js";

export function createApp() {
  const app = express();

  const isProduction = env.NODE_ENV === "production";
  // Normalize once so the runtime comparison is a single equality check, never
  // a substring or prefix match (that was the source of the prefix-bypass
  // bug — "https://yoursite.com.evil.com".startsWith("https://yoursite.com")
  // would have passed).
  const allowedOrigins = new Set(
    ["http://localhost:5173", "http://localhost:3000", env.SERVER_URL]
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
  app.use(express.json({ verify: captureRawBody }));
  app.use(express.urlencoded({ extended: true, verify: captureRawBody }));
  app.use(requestLogger);

  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  app.use("/api/auth", authRoutes);
  app.use("/api/webhooks", webhookRoutes);
  app.use("/api/inbound", inboundRoutes);
  app.use("/api/dashboard", authMiddleware, dashboardRoutes);
  app.use("/api/agents", authMiddleware, auditMiddleware, agentRoutes);
  app.use("/api/campaigns", authMiddleware, auditMiddleware, campaignRoutes);
  app.use("/api/batches", authMiddleware, auditMiddleware, batchRoutes);
  app.use("/api/calls", authMiddleware, auditMiddleware, callRoutes);
  app.use("/api/whatsapp", authMiddleware, auditMiddleware, whatsappRoutes);
  app.use("/api/recordings", authMiddleware, auditMiddleware, recordingsRoutes);
  app.use("/api/ratings", authMiddleware, ratingRoutes);
  app.use("/api/numbers", authMiddleware, auditMiddleware, numberRoutes);
  app.use("/api/knowledge-base", authMiddleware, auditMiddleware, knowledgeBaseRoutes);
  app.use("/api/rating-templates", authMiddleware, auditMiddleware, ratingTemplateRoutes);
  app.use("/api/wallet", authMiddleware, walletRoutes);
  app.use("/api/invoices", authMiddleware, requireRoles(["admin"]), invoiceRoutes);
  app.use("/api/voices", authMiddleware, auditMiddleware, voiceRoutes);
  app.use("/api/ai-credentials", authMiddleware, requireRoles(["admin", "manager"]), auditMiddleware, aiCredentialRoutes);
  app.use("/api/telephony-credentials", authMiddleware, requireRoles(["admin", "manager"]), auditMiddleware, telephonyCredentialRoutes);
  app.use("/api/settings", authMiddleware, requireRoles(["admin"]), auditMiddleware, settingsRoutes);
  app.use("/api/balances", authMiddleware, balanceRoutes);
  app.use("/api/platform", authMiddleware, requirePlatformAdmin, auditMiddleware, platformRoutes);

  app.use(errorHandler);

  return app;
}
