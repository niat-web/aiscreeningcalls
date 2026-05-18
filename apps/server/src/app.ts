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
import { walletRoutes } from "./routes/wallet.routes.js";
import { platformRoutes } from "./routes/platform.routes.js";
import { env } from "./config/env.js";

export function createApp() {
  const app = express();

  const isProduction = env.NODE_ENV === "production";
  const allowedOrigins = [
    "http://localhost:5173",
    "http://localhost:3000",
    env.SERVER_URL
  ].filter(Boolean);

  app.use(cors({
    origin: isProduction
      ? (origin, callback) => {
          if (!origin || allowedOrigins.some((o) => origin!.startsWith(o))) {
            callback(null, true);
          } else {
            callback(null, false);
          }
        }
      : true,
    credentials: true
  }));
  app.use(express.json());
  // urlencoded needed for Plivo webhook form-posts
  app.use(express.urlencoded({ extended: true }));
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
  app.use("/api/ratings", authMiddleware, ratingRoutes);
  app.use("/api/numbers", authMiddleware, auditMiddleware, numberRoutes);
  app.use("/api/knowledge-base", authMiddleware, auditMiddleware, knowledgeBaseRoutes);
  app.use("/api/wallet", authMiddleware, walletRoutes);
  app.use("/api/voices", authMiddleware, auditMiddleware, voiceRoutes);
  app.use("/api/ai-credentials", authMiddleware, requireRoles(["admin", "manager"]), auditMiddleware, aiCredentialRoutes);
  app.use("/api/telephony-credentials", authMiddleware, requireRoles(["admin", "manager"]), auditMiddleware, telephonyCredentialRoutes);
  app.use("/api/settings", authMiddleware, requireRoles(["admin"]), auditMiddleware, settingsRoutes);
  app.use("/api/balances", authMiddleware, balanceRoutes);
  app.use("/api/platform", authMiddleware, requirePlatformAdmin, platformRoutes);

  app.use(errorHandler);

  return app;
}
