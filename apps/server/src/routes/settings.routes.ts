import { Router } from "express";
import type { Request, Response } from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import { prisma } from "../db/prisma.js";
import { env } from "../config/env.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { invalidateUserCache } from "../middleware/auth.middleware.js";
import { maskSecret } from "../utils/viewModels.js";
import { getOrgUsage, checkQuota } from "../utils/quota.js";
import { encryptJson, decryptJson } from "../utils/crypto.js";
import { S3StorageService } from "../services/storage/S3StorageService.js";
import { INVOICE_RATE_PER_MIN, istRangeForPeriod, minutesFromSeconds, type UsagePeriod } from "../utils/billing.js";
import { istDateKey, istMonthRange } from "../utils/apiUsage.js";
import { getPlatformConfig } from "../utils/platformConfig.js";

export const settingsRoutes = Router();

const WEBHOOK_EVENTS = ["call.completed", "call.failed", "rating.created"];

// The workspace "owner" is the earliest-created member of the organization
// (the founder). Only the owner may change member roles or remove members;
// other admins can only add new users.
async function getOrgOwnerId(organizationId: string): Promise<string | null> {
  const owner = await prisma.user.findFirst({
    where: { organizationId },
    orderBy: { createdAt: "asc" },
    select: { id: true }
  });
  return owner?.id ?? null;
}

function deriveActiveProvider() {
  if (env.PLIVO_AUTH_ID || env.PLIVO_AUTH_TOKEN) {
    return "plivo";
  }
  return "";
}

// Webhook signing secrets are shown in FULL only once — in the POST create
// response. Every later read (GET list / PATCH) returns a masked form
// (first 6 chars + '…' + last 4) so the secret can't be re-harvested from the
// settings page while still being recognizable. Kept a string so the frontend
// type doesn't change.
function maskWebhookSecret(secret: string): string {
  if (!secret) return "";
  if (secret.length <= 10) return "…";
  return `${secret.slice(0, 6)}…${secret.slice(-4)}`;
}

// Helper to safely update env values at runtime
function setEnv(key: string, value: string | undefined) {
  if (value !== undefined && value !== "") {
    (env as Record<string, unknown>)[key] = value;
    process.env[key] = value;
  }
}

// These provider/AI keys live in PROCESS-GLOBAL env (shared by every tenant),
// so only the platform super-admin may change them — otherwise any one org's
// admin could overwrite the keys that bill and run calls for all orgs. Returns
// false (after sending 403) for everyone else.
function requirePlatformAdminForGlobalEnv(req: Request, res: Response): boolean {
  if (!req.auth?.isPlatformAdmin) {
    res.status(403).json({ message: "Only the platform administrator can change global provider/AI keys." });
    return false;
  }
  return true;
}

// ─── GET all settings ────────────────────────────────────────────────────────
settingsRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const teamRows = await prisma.user.findMany({
      where: {
        organizationId: orgId
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true
      },
      orderBy: { createdAt: "asc" }
    });
    // The earliest-created member is the workspace owner.
    const team = teamRows.map((m, i) => ({ ...m, isOwner: i === 0 }));

    // Load the org's saved S3 config (DB) — fall back to env so first-time UX
    // isn't blank. Same logic the dedicated /storage GET uses, kept in sync
    // so refreshing the Storage tab shows whatever was last saved.
    const storageRow = await prisma.storageConfig.findFirst({
      where: { organizationId: orgId, provider: "s3" },
      orderBy: { updatedAt: "desc" }
    });
    let storageView = {
      accessKeyId: maskSecret(env.AWS_ACCESS_KEY_ID),
      secretAccessKey: maskSecret(env.AWS_SECRET_ACCESS_KEY),
      region: env.AWS_REGION ?? "",
      bucketName: env.AWS_BUCKET_NAME ?? ""
    };
    if (storageRow) {
      const creds = decryptJson<{ accessKeyId?: string; secretAccessKey?: string }>(
        storageRow.credentialsEncrypted
      ) ?? {};
      storageView = {
        accessKeyId: maskSecret(creds.accessKeyId),
        secretAccessKey: maskSecret(creds.secretAccessKey),
        region: storageRow.region,
        bucketName: storageRow.bucketName
      };
    }

    res.json({
      providers: {
        activeProvider: deriveActiveProvider(),
        plivo: {
          authId: env.PLIVO_AUTH_ID ?? "",
          authToken: maskSecret(env.PLIVO_AUTH_TOKEN),
          defaultNumber: env.PLIVO_DEFAULT_NUMBER ?? ""
        }
      },
      aiServices: {
        gemini: {
          apiKey: maskSecret(env.GEMINI_API_KEY),
          defaultModel: env.GEMINI_MODEL ?? "gemini-2.0-flash-live-001",
          defaultVoice: env.GEMINI_VOICE ?? "Kore"
        },
        cartesia: {
          apiKey: maskSecret(env.CARTESIA_API_KEY),
          defaultVoiceId: env.CARTESIA_DEFAULT_VOICE_ID ?? "",
          sttModel: env.CARTESIA_STT_MODEL ?? "ink-whisper",
          ttsModel: env.CARTESIA_TTS_MODEL ?? "sonic-2"
        }
      },
      storage: storageView,
      team
    });
  })
);

// ─── GET providers ───────────────────────────────────────────────────────────
settingsRoutes.get(
  "/providers",
  asyncHandler(async (_req, res) => {
    res.json({
      activeProvider: deriveActiveProvider(),
      plivo: {
        authId: env.PLIVO_AUTH_ID ?? "",
        authToken: maskSecret(env.PLIVO_AUTH_TOKEN),
        defaultNumber: env.PLIVO_DEFAULT_NUMBER ?? ""
      }
    });
  })
);

// ─── PUT providers ───────────────────────────────────────────────────────────
settingsRoutes.put(
  "/providers",
  asyncHandler(async (req, res) => {
    if (!requirePlatformAdminForGlobalEnv(req, res)) return;
    const { plivo } = req.body as Record<string, Record<string, string>>;

    if (plivo) {
      setEnv("PLIVO_AUTH_ID", plivo.authId);
      setEnv("PLIVO_AUTH_TOKEN", plivo.authToken);
      setEnv("PLIVO_DEFAULT_NUMBER", plivo.defaultNumber);
    }

    res.json({
      message: "Provider settings updated for this session.",
      activeProvider: deriveActiveProvider()
    });
  })
);

// ─── GET AI services ─────────────────────────────────────────────────────────
settingsRoutes.get(
  "/ai-services",
  asyncHandler(async (_req, res) => {
    res.json({
      gemini: {
        apiKey: maskSecret(env.GEMINI_API_KEY),
        defaultModel: env.GEMINI_MODEL ?? "gemini-2.0-flash-live-001",
        defaultVoice: env.GEMINI_VOICE ?? "Kore"
      },
      cartesia: {
        apiKey: maskSecret(env.CARTESIA_API_KEY),
        defaultVoiceId: env.CARTESIA_DEFAULT_VOICE_ID ?? "",
        sttModel: env.CARTESIA_STT_MODEL ?? "ink-whisper",
        ttsModel: env.CARTESIA_TTS_MODEL ?? "sonic-2"
      }
    });
  })
);

// ─── PUT Gemini ─────────────────────────────────────────────────────────────
settingsRoutes.put(
  "/gemini",
  asyncHandler(async (req, res) => {
    if (!requirePlatformAdminForGlobalEnv(req, res)) return;
    const { apiKey, defaultModel, defaultVoice } = req.body as Record<string, string>;
    setEnv("GEMINI_API_KEY", apiKey);
    setEnv("GEMINI_MODEL", defaultModel);
    setEnv("GEMINI_VOICE", defaultVoice);
    res.json({ message: "Gemini settings updated for this session." });
  })
);

// ─── PUT Cartesia ────────────────────────────────────────────────────────
settingsRoutes.put(
  "/cartesia",
  asyncHandler(async (req, res) => {
    if (!requirePlatformAdminForGlobalEnv(req, res)) return;
    const { apiKey, defaultVoiceId, sttModel, ttsModel } = req.body as Record<string, string>;
    setEnv("CARTESIA_API_KEY", apiKey);
    setEnv("CARTESIA_DEFAULT_VOICE_ID", defaultVoiceId);
    setEnv("CARTESIA_STT_MODEL", sttModel);
    setEnv("CARTESIA_TTS_MODEL", ttsModel);
    res.json({ message: "Cartesia settings updated for this session." });
  })
);

// ─── GET storage (per-org) ──────────────────────────────────────────────────
// Returns the org's S3 config — credentials masked. Falls back to env-level
// values for orgs that haven't saved yet, so first-time UX isn't blank.
settingsRoutes.get(
  "/storage",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const row = await prisma.storageConfig.findFirst({
      where: { organizationId: orgId, provider: "s3" },
      orderBy: { updatedAt: "desc" }
    });

    if (row) {
      const creds = decryptJson<{ accessKeyId?: string; secretAccessKey?: string }>(
        row.credentialsEncrypted
      ) ?? {};
      res.json({
        accessKeyId: maskSecret(creds.accessKeyId),
        secretAccessKey: maskSecret(creds.secretAccessKey),
        region: row.region,
        bucketName: row.bucketName
      });
      return;
    }

    res.json({
      accessKeyId: maskSecret(env.AWS_ACCESS_KEY_ID),
      secretAccessKey: maskSecret(env.AWS_SECRET_ACCESS_KEY),
      region: env.AWS_REGION ?? "",
      bucketName: env.AWS_BUCKET_NAME ?? ""
    });
  })
);

// ─── PUT storage (per-org, persisted + encrypted) ───────────────────────────
// Stores the org's S3 credentials in the StorageConfig table with the secret
// access key encrypted via encryptJson (same crypto as Plivo auth tokens).
// Idempotent — upserts the single per-org row. Survives restarts, deploys,
// and multi-machine scale-out (unlike the previous env-only path).
settingsRoutes.put(
  "/storage",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const body = (req.body ?? {}) as Record<string, string>;
    const accessKeyId = (body.accessKeyId ?? "").trim();
    const secretAccessKey = (body.secretAccessKey ?? "").trim();
    const region = (body.region ?? "").trim();
    const bucketName = (body.bucketName ?? "").trim();

    if (!region || !bucketName) {
      res.status(400).json({ message: "Region and bucket name are required." });
      return;
    }

    const existing = await prisma.storageConfig.findFirst({
      where: { organizationId: orgId, provider: "s3" }
    });

    // Preserve existing keys when the field comes in masked (•••) or empty.
    const existingCreds = existing
      ? decryptJson<{ accessKeyId?: string; secretAccessKey?: string }>(existing.credentialsEncrypted) ?? {}
      : {};

    const nextAccessKeyId =
      accessKeyId && !accessKeyId.includes("•") ? accessKeyId : (existingCreds.accessKeyId ?? "");
    const nextSecretAccessKey =
      secretAccessKey && !secretAccessKey.includes("•")
        ? secretAccessKey
        : (existingCreds.secretAccessKey ?? "");

    if (!nextAccessKeyId || !nextSecretAccessKey) {
      res.status(400).json({ message: "Access key ID and secret access key are required." });
      return;
    }

    const credentialsEncrypted = encryptJson({
      accessKeyId: nextAccessKeyId,
      secretAccessKey: nextSecretAccessKey
    });

    if (existing) {
      await prisma.storageConfig.update({
        where: { id: existing.id },
        data: { region, bucketName, credentialsEncrypted }
      });
    } else {
      await prisma.storageConfig.create({
        data: {
          organizationId: orgId,
          provider: "s3",
          region,
          bucketName,
          credentialsEncrypted
        }
      });
    }

    res.json({ message: "Storage settings saved." });
  })
);

// ─── GET team ────────────────────────────────────────────────────────────────
settingsRoutes.get(
  "/team",
  asyncHandler(async (req, res) => {
    const team = await prisma.user.findMany({
      where: {
        organizationId: req.auth!.organizationId
      },
      select: {
        id: true,
        name: true,
        email: true,
        role: true
      },
      orderBy: { createdAt: "asc" }
    });

    // The earliest-created member is the workspace owner.
    res.json(team.map((m, i) => ({ ...m, isOwner: i === 0 })));
  })
);

// ─── Per-agent usage breakdown ───────────────────────────────────────────────
// Returns one row per agent owned by this organization, showing how many
// calls + minutes + ₹ that agent has consumed in the SELECTED period (default
// the current calendar month). Powers the Settings → Usage page's "Usage by
// agent" table + its period dropdown. Sorted by total minutes descending so the
// biggest-spend agents float to the top. Amounts use INVOICE_RATE_PER_MIN (₹4),
// matching the invoices — NOT the wallet rate.
const VALID_PERIODS: UsagePeriod[] = ["this_month", "last_month", "last_6_months", "custom"];

settingsRoutes.get(
  "/agent-usage",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;

    const periodRaw = String(req.query.period ?? "this_month");
    const period: UsagePeriod = (VALID_PERIODS as string[]).includes(periodRaw)
      ? (periodRaw as UsagePeriod)
      : "this_month";
    const from = typeof req.query.from === "string" ? req.query.from : undefined;
    const to = typeof req.query.to === "string" ? req.query.to : undefined;
    const { start, end } = istRangeForPeriod(period, from, to);

    // List every agent in this workspace so agents with zero calls in the
    // period still appear in the table (helps the user see which agents
    // are idle).
    const agents = await prisma.agent.findMany({
      where: { organizationId: orgId },
      select: { id: true, name: true }
    });

    const meta = {
      period,
      from: from ?? null,
      to: to ?? null,
      rangeStart: start.toISOString(),
      rangeEnd: end.toISOString()
    };

    if (agents.length === 0) {
      res.json({ rows: [], totalCalls: 0, totalMinutes: 0, totalAmount: 0, ...meta });
      return;
    }

    // One groupBy aggregates calls + duration per agent for the period —
    // avoids N+1 queries. `lt: end` keeps the range half-open so adjacent
    // periods never double-count a boundary call.
    const groups = await prisma.call.groupBy({
      by: ["agentId"],
      where: {
        organizationId: orgId,
        agentId: { in: agents.map((a) => a.id) },
        startedAt: { gte: start, lt: end }
      },
      _count: { _all: true },
      _sum: { durationSeconds: true }
    });

    const byAgent = new Map<string, { calls: number; durationSeconds: number }>();
    for (const g of groups) {
      if (!g.agentId) continue;
      byAgent.set(g.agentId, {
        calls: g._count._all,
        durationSeconds: g._sum.durationSeconds ?? 0
      });
    }

    const rows = agents
      .map((agent) => {
        const usage = byAgent.get(agent.id) ?? { calls: 0, durationSeconds: 0 };
        const totalMinutes = Math.round(usage.durationSeconds / 60);
        return {
          agentId: agent.id,
          agentName: agent.name,
          calls: usage.calls,
          totalSeconds: usage.durationSeconds,
          totalMinutes,
          amount: totalMinutes * INVOICE_RATE_PER_MIN
        };
      })
      .sort((a, b) => b.totalMinutes - a.totalMinutes);

    const totalCalls = rows.reduce((s, r) => s + r.calls, 0);
    // Billed total: convert the summed SECONDS once (the single rounding
    // policy) instead of summing per-agent rounded minutes — per-agent rows
    // stay display values, but the total matches the invoices/wallet exactly.
    const totalSeconds = rows.reduce((s, r) => s + r.totalSeconds, 0);
    const totalMinutes = minutesFromSeconds(totalSeconds);
    const totalAmount = totalMinutes * INVOICE_RATE_PER_MIN;

    res.json({ rows, totalCalls, totalMinutes, totalAmount, ...meta });
  })
);

// ─── Create team member ──────────────────────────────────────────────────────
settingsRoutes.post(
  "/team",
  asyncHandler(async (req, res) => {
    const { name, email, password, role } = req.body as Record<string, string>;

    if (!name?.trim() || !email?.trim() || !password?.trim()) {
      res.status(400).json({ message: "name, email, and password are required." });
      return;
    }

    const quota = await checkQuota(req.auth!.organizationId, "seats");
    if (!quota.ok) {
      res.status(403).json({ message: quota.message });
      return;
    }

    const validRoles = ["admin", "manager", "recruiter", "viewer"];
    const userRole = validRoles.includes(role) ? role : "viewer";

    const existing = await prisma.user.findUnique({ where: { email: email.toLowerCase().trim() } });
    if (existing) {
      res.status(409).json({ message: "A user with this email already exists." });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: {
        organizationId: req.auth!.organizationId,
        name: name.trim(),
        email: email.toLowerCase().trim(),
        passwordHash,
        role: userRole
      },
      select: { id: true, name: true, email: true, role: true, isActive: true }
    });

    res.status(201).json(user);
  })
);

// ─── Update team member role / status ────────────────────────────────────────
settingsRoutes.patch(
  "/team/:userId",
  asyncHandler(async (req, res) => {
    const userId = String(req.params.userId);
    const user = await prisma.user.findUnique({ where: { id: userId } });

    if (!user || user.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "User not found." });
      return;
    }

    // Only the workspace owner can change member roles.
    const ownerId = await getOrgOwnerId(req.auth!.organizationId);
    if (req.auth!.userId !== ownerId) {
      res.status(403).json({ message: "Only the workspace owner can change member roles." });
      return;
    }
    if (userId === ownerId) {
      res.status(400).json({ message: "The workspace owner's role cannot be changed." });
      return;
    }

    const { role, name, isActive } = req.body as Record<string, unknown>;
    const validRoles = ["admin", "manager", "recruiter", "viewer"];

    const roleChange = typeof role === "string" && validRoles.includes(role);
    const activeChange = typeof isActive === "boolean";

    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(typeof name === "string" && name.trim() ? { name: name.trim() } : {}),
        ...(roleChange ? { role: role as string } : {}),
        ...(activeChange ? { isActive: isActive as boolean } : {}),
        // A role change or (de)activation is security-sensitive — bump
        // tokenVersion so every outstanding JWT for this member is invalidated
        // (forces re-auth with the new privileges / deactivated state). A pure
        // rename leaves existing sessions intact.
        ...(roleChange || activeChange ? { tokenVersion: { increment: 1 } } : {})
      },
      select: { id: true, name: true, email: true, role: true, isActive: true }
    });

    // Role/active change must take effect immediately, not after the 30s auth
    // cache TTL — drop the cached record now.
    invalidateUserCache(userId);

    res.json(updated);
  })
);

// ─── Delete team member ──────────────────────────────────────────────────────
settingsRoutes.delete(
  "/team/:userId",
  asyncHandler(async (req, res) => {
    const userId = String(req.params.userId);
    const user = await prisma.user.findUnique({ where: { id: userId } });

    if (!user || user.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "User not found." });
      return;
    }

    // Only the workspace owner can remove members, and the owner cannot be removed.
    const ownerId = await getOrgOwnerId(req.auth!.organizationId);
    if (req.auth!.userId !== ownerId) {
      res.status(403).json({ message: "Only the workspace owner can remove members." });
      return;
    }
    if (userId === ownerId) {
      res.status(400).json({ message: "The workspace owner cannot be removed." });
      return;
    }

    await prisma.user.delete({ where: { id: userId } });
    invalidateUserCache(userId);
    res.status(204).send();
  })
);

// ─── Test provider credentials ───────────────────────────────────────────────
settingsRoutes.post(
  "/providers/test",
  asyncHandler(async (_req, res) => {
    const provider = deriveActiveProvider();

    if (provider === "plivo") {
      if (!env.PLIVO_AUTH_ID || !env.PLIVO_AUTH_TOKEN) {
        res.json({ success: false, message: "Plivo credentials are not configured." });
        return;
      }

      const authHeader = `Basic ${Buffer.from(`${env.PLIVO_AUTH_ID}:${env.PLIVO_AUTH_TOKEN}`).toString("base64")}`;
      const response = await fetch(`https://api.plivo.com/v1/Account/${env.PLIVO_AUTH_ID}/`, {
        headers: { Authorization: authHeader }
      });

      if (response.ok) {
        res.json({ success: true, message: "Plivo credentials are valid." });
      } else {
        res.json({ success: false, message: `Plivo auth failed (${response.status}).` });
      }
      return;
    }

    res.json({ success: false, message: "No telephony provider configured." });
  })
);

// ─── Test AI service credentials ─────────────────────────────────────────────
settingsRoutes.post(
  "/ai-services/test",
  asyncHandler(async (_req, res) => {
    if (!env.GEMINI_API_KEY) {
      res.json({ success: false, message: "Gemini API key is not configured." });
      return;
    }

    // Gemini exposes an OpenAI-compatible endpoint — hit its models list to
    // validate the key.
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/openai/models", {
      headers: { Authorization: `Bearer ${env.GEMINI_API_KEY}` }
    });

    if (response.ok) {
      res.json({ success: true, message: "Gemini API key is valid." });
    } else {
      res.json({ success: false, message: `Gemini auth failed (${response.status}).` });
    }
  })
);

// ─── Test storage credentials (per-org, DB-backed) ──────────────────────────
// Resolves the org's saved S3 config (with env fallback for first-time UX),
// then does a HeadBucket against the bucket. Used by the "Test Connection"
// button in Settings → Storage so admins can validate without making a real
// call.
settingsRoutes.post(
  "/storage/test",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const row = await prisma.storageConfig.findFirst({
      where: { organizationId: orgId, provider: "s3" },
      orderBy: { updatedAt: "desc" }
    });

    let region = env.AWS_REGION ?? "us-east-1";
    let bucket = env.AWS_BUCKET_NAME ?? "";
    let accessKeyId = env.AWS_ACCESS_KEY_ID;
    let secretAccessKey = env.AWS_SECRET_ACCESS_KEY;

    if (row) {
      const creds = decryptJson<{ accessKeyId?: string; secretAccessKey?: string }>(
        row.credentialsEncrypted
      ) ?? {};
      region = row.region;
      bucket = row.bucketName;
      accessKeyId = creds.accessKeyId;
      secretAccessKey = creds.secretAccessKey;
    }

    if (!accessKeyId || !secretAccessKey || !bucket) {
      res.json({ success: false, message: "AWS S3 credentials are not fully configured." });
      return;
    }

    try {
      const { S3Client, HeadBucketCommand } = await import("@aws-sdk/client-s3");
      const s3 = new S3Client({
        region,
        credentials: { accessKeyId, secretAccessKey }
      });

      await s3.send(new HeadBucketCommand({ Bucket: bucket }));
      res.json({ success: true, message: `S3 bucket "${bucket}" is accessible.` });
    } catch (err) {
      const error = err as Error;
      res.json({ success: false, message: `S3 test failed: ${error.message}` });
    }
  })
);

// ─── Audit log ───────────────────────────────────────────────────────────────
settingsRoutes.get(
  "/audit",
  asyncHandler(async (req, res) => {
    const events = await prisma.auditEvent.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { createdAt: "desc" },
      take: 200
    });

    res.json(
      events.map((e) => ({
        id: e.id,
        action: e.action,
        method: e.method,
        path: e.path,
        statusCode: e.statusCode,
        userEmail: e.userEmail ?? "—",
        userRole: e.userRole ?? "—",
        createdAt: e.createdAt.toISOString()
      }))
    );
  })
);

// ─── API keys ────────────────────────────────────────────────────────────────
settingsRoutes.get(
  "/api-keys",
  asyncHandler(async (req, res) => {
    const keys = await prisma.apiKey.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { createdAt: "desc" }
    });
    res.json(
      keys.map((k) => ({
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
        revokedAt: k.revokedAt ? k.revokedAt.toISOString() : null,
        dailyLimit: k.dailyLimit ?? null,
        monthlyLimit: k.monthlyLimit ?? null,
        createdAt: k.createdAt.toISOString()
      }))
    );
  })
);

settingsRoutes.post(
  "/api-keys",
  asyncHandler(async (req, res) => {
    const { name } = req.body as Record<string, unknown>;
    if (!name || !String(name).trim()) {
      res.status(400).json({ message: "A key name is required." });
      return;
    }

    // Full key shown exactly once. Store only its SHA-256 hash.
    const raw = `acai_${crypto.randomBytes(24).toString("hex")}`;
    const keyHash = crypto.createHash("sha256").update(raw).digest("hex");
    const keyPrefix = raw.slice(0, 13);

    const created = await prisma.apiKey.create({
      data: {
        organizationId: req.auth!.organizationId,
        name: String(name).trim(),
        keyPrefix,
        keyHash
      }
    });

    res.status(201).json({
      id: created.id,
      name: created.name,
      keyPrefix: created.keyPrefix,
      createdAt: created.createdAt.toISOString(),
      // returned ONCE — never retrievable again
      key: raw
    });
  })
);

// Update an API key. The key value itself is immutable (and only shown once);
// the label and the per-key rate limits can change. Limits accept a positive
// integer (override) or null (inherit the org/env default).
settingsRoutes.patch(
  "/api-keys/:keyId",
  asyncHandler(async (req, res) => {
    const keyId = String(req.params.keyId);
    const key = await prisma.apiKey.findUnique({ where: { id: keyId } });
    if (!key || key.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "API key not found." });
      return;
    }
    const body = (req.body ?? {}) as { name?: string; dailyLimit?: unknown; monthlyLimit?: unknown };

    // Normalize a limit field: undefined = leave unchanged; null/""/0 = inherit
    // default; positive number = override. Reject anything else.
    function parseLimit(v: unknown, label: string): number | null | undefined {
      if (v === undefined) return undefined;
      if (v === null || v === "") return null;
      const n = Number(v);
      if (!Number.isFinite(n) || !Number.isInteger(n) || n < 1) {
        throw new Error(`${label} must be a whole number of at least 1, or empty to use the default.`);
      }
      return n;
    }

    const data: { name?: string; dailyLimit?: number | null; monthlyLimit?: number | null } = {};
    if (typeof body.name === "string") {
      if (!body.name.trim()) {
        res.status(400).json({ message: "A key name is required." });
        return;
      }
      data.name = body.name.trim();
    }

    // Rate limits are platform-governance: only a super-admin may change them.
    // Org admins can rename a key but not alter its caps.
    const wantsLimitChange = body.dailyLimit !== undefined || body.monthlyLimit !== undefined;
    if (wantsLimitChange && !req.auth!.isPlatformAdmin) {
      res.status(403).json({
        message: "Only a platform administrator can change API rate limits."
      });
      return;
    }

    try {
      const daily = parseLimit(body.dailyLimit, "Daily limit");
      const monthly = parseLimit(body.monthlyLimit, "Monthly limit");
      if (daily !== undefined) data.dailyLimit = daily;
      if (monthly !== undefined) data.monthlyLimit = monthly;
    } catch (err) {
      res.status(400).json({ message: (err as Error).message });
      return;
    }

    const updated = await prisma.apiKey.update({ where: { id: keyId }, data });
    res.json({
      id: updated.id,
      name: updated.name,
      keyPrefix: updated.keyPrefix,
      lastUsedAt: updated.lastUsedAt ? updated.lastUsedAt.toISOString() : null,
      revokedAt: updated.revokedAt ? updated.revokedAt.toISOString() : null,
      dailyLimit: updated.dailyLimit ?? null,
      monthlyLimit: updated.monthlyLimit ?? null,
      createdAt: updated.createdAt.toISOString()
    });
  })
);

settingsRoutes.delete(
  "/api-keys/:keyId",
  asyncHandler(async (req, res) => {
    const keyId = String(req.params.keyId);
    const key = await prisma.apiKey.findUnique({ where: { id: keyId } });
    if (!key || key.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "API key not found." });
      return;
    }
    await prisma.apiKey.delete({ where: { id: keyId } });
    res.status(204).send();
  })
);

// ─── API usage analytics (Developer → API Usage) ───────────────────────────────
// Aggregates the ApiUsageDaily counters for the org into: range totals, a
// date-bucketed series for the bar chart, and a per-key breakdown with effective
// limits + remaining quota (today / this month). All windows are IST.
const USAGE_RANGES: Record<string, { days: number; bucket: "day" | "month" }> = {
  today: { days: 1, bucket: "day" },
  "24h": { days: 2, bucket: "day" },
  "7d": { days: 7, bucket: "day" },
  "30d": { days: 30, bucket: "day" },
  year: { days: 365, bucket: "month" }
};

function shiftDateKey(daysBack: number): string {
  return istDateKey(new Date(Date.now() - daysBack * 24 * 60 * 60 * 1000));
}

/** All IST "YYYY-MM-DD" keys from `from` to `to` inclusive. */
function dayKeysBetween(from: string, to: string): string[] {
  const keys: string[] = [];
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  for (let t = start.getTime(); t <= end.getTime(); t += 24 * 60 * 60 * 1000) {
    keys.push(new Date(t).toISOString().slice(0, 10));
  }
  return keys;
}

settingsRoutes.get(
  "/api-usage",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const rangeKey = String(req.query.range ?? "7d");
    const range = USAGE_RANGES[rangeKey] ?? USAGE_RANGES["7d"];

    const today = istDateKey();
    const from = range.days <= 1 ? today : shiftDateKey(range.days - 1);
    const { from: monthFrom, to: monthTo } = istMonthRange(today);

    // Super-admin defaults (apply to all orgs unless a key overrides them).
    const cfg = await getPlatformConfig();
    const defaultDaily = cfg.apiKeyDailyLimitDefault ?? env.API_KEY_DAILY_LIMIT;
    const defaultMonthly = cfg.apiKeyMonthlyLimitDefault ?? env.API_KEY_MONTHLY_LIMIT;

    // Pull keys + the usage docs we need (selected range, and the current month
    // for today/month remaining — which may sit outside the range).
    const [keys, rangeDocs, monthDocs, endpointDocs] = await Promise.all([
      prisma.apiKey.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" }
      }),
      prisma.apiUsageDaily.findMany({
        where: { organizationId: orgId, date: { gte: from, lte: today } }
      }),
      prisma.apiUsageDaily.findMany({
        where: { organizationId: orgId, date: { gte: monthFrom, lte: monthTo } }
      }),
      // Per-endpoint breakdown over the selected range (which endpoints each key
      // is hitting). Bounded doc set — same IST daily buckets as above.
      prisma.apiUsageEndpointDaily.findMany({
        where: { organizationId: orgId, date: { gte: from, lte: today } }
      })
    ]);

    // Fold endpoint docs into per-key, per-(method+route) totals, then keep the
    // top 5 endpoints per key by request count.
    const TOP_ENDPOINTS_PER_KEY = 5;
    const endpointsByKey = new Map<
      string,
      Map<string, { method: string; route: string; total: number; success: number; failed: number; rateLimited: number }>
    >();
    for (const d of endpointDocs) {
      let perKey = endpointsByKey.get(d.apiKeyId);
      if (!perKey) {
        perKey = new Map();
        endpointsByKey.set(d.apiKeyId, perKey);
      }
      const mapKey = `${d.method} ${d.route}`;
      const row = perKey.get(mapKey) ?? {
        method: d.method,
        route: d.route,
        total: 0,
        success: 0,
        failed: 0,
        rateLimited: 0
      };
      row.total += d.total;
      row.success += d.success;
      row.failed += d.failed;
      row.rateLimited += d.rateLimited;
      perKey.set(mapKey, row);
    }
    const topEndpointsFor = (keyId: string) =>
      Array.from(endpointsByKey.get(keyId)?.values() ?? [])
        .sort((a, b) => b.total - a.total)
        .slice(0, TOP_ENDPOINTS_PER_KEY);

    // ── Series (bar chart) ──────────────────────────────────────────────────
    const blank = () => ({ total: 0, success: 0, failed: 0, rateLimited: 0 });
    const byBucket = new Map<string, ReturnType<typeof blank>>();
    const bucketOf = (date: string) => (range.bucket === "month" ? date.slice(0, 7) : date);

    // Seed buckets so the chart shows empty days/months too.
    if (range.bucket === "month") {
      for (let i = 11; i >= 0; i--) {
        const d = new Date();
        d.setUTCMonth(d.getUTCMonth() - i);
        byBucket.set(d.toISOString().slice(0, 7), blank());
      }
    } else {
      for (const k of dayKeysBetween(from, today)) byBucket.set(k, blank());
    }

    for (const doc of rangeDocs) {
      const key = bucketOf(doc.date);
      // Add the bucket if it wasn't seeded (e.g. a partial month at the edge of
      // the year window) so no usage is ever silently dropped from the chart or
      // the totals below.
      let b = byBucket.get(key);
      if (!b) {
        b = blank();
        byBucket.set(key, b);
      }
      b.total += doc.total;
      b.success += doc.success;
      b.failed += doc.failed;
      b.rateLimited += doc.rateLimited;
    }

    const series = Array.from(byBucket.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([label, v]) => ({ label, ...v }));

    const totals = series.reduce(
      (acc, s) => {
        acc.total += s.total;
        acc.success += s.success;
        acc.failed += s.failed;
        acc.rateLimited += s.rateLimited;
        return acc;
      },
      blank()
    );

    // ── Per-key breakdown ───────────────────────────────────────────────────
    const sumFor = (docs: typeof rangeDocs, keyId: string, field: "total" | "success" | "failed" | "rateLimited") =>
      docs.reduce((n, d) => (d.apiKeyId === keyId ? n + d[field] : n), 0);

    const keyRows = keys.map((k) => {
      const dailyLimit = k.dailyLimit ?? defaultDaily;
      const monthlyLimit = k.monthlyLimit ?? defaultMonthly;
      const usedToday = monthDocs
        .filter((d) => d.apiKeyId === k.id && d.date === today)
        .reduce((n, d) => n + d.total, 0);
      const usedMonth = sumFor(monthDocs, k.id, "total");
      return {
        id: k.id,
        name: k.name,
        keyPrefix: k.keyPrefix,
        revoked: Boolean(k.revokedAt),
        lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
        dailyLimit,
        monthlyLimit,
        hasCustomDaily: k.dailyLimit != null,
        hasCustomMonthly: k.monthlyLimit != null,
        usedToday,
        usedMonth,
        remainingToday: Math.max(0, dailyLimit - usedToday),
        remainingMonth: Math.max(0, monthlyLimit - usedMonth),
        // In selected range:
        total: sumFor(rangeDocs, k.id, "total"),
        success: sumFor(rangeDocs, k.id, "success"),
        failed: sumFor(rangeDocs, k.id, "failed"),
        rateLimited: sumFor(rangeDocs, k.id, "rateLimited"),
        // Top endpoints this key hit in the selected range.
        endpoints: topEndpointsFor(k.id)
      };
    });

    res.json({
      range: rangeKey,
      bucket: range.bucket,
      from,
      to: today,
      defaults: { dailyLimit: defaultDaily, monthlyLimit: defaultMonthly },
      totals: {
        ...totals,
        successRate: totals.total > 0 ? Math.round((totals.success / totals.total) * 1000) / 10 : null
      },
      series,
      keys: keyRows
    });
  })
);

// ─── Webhook subscriptions ───────────────────────────────────────────────────
settingsRoutes.get(
  "/webhooks",
  asyncHandler(async (req, res) => {
    const hooks = await prisma.webhookSubscription.findMany({
      where: { organizationId: req.auth!.organizationId },
      orderBy: { createdAt: "desc" }
    });
    res.json(
      hooks.map((h) => ({
        id: h.id,
        url: h.url,
        events: h.events,
        isActive: h.isActive,
        // Masked — the full secret is only ever returned from POST create.
        secret: maskWebhookSecret(h.secret),
        createdAt: h.createdAt.toISOString()
      }))
    );
  })
);

settingsRoutes.post(
  "/webhooks",
  asyncHandler(async (req, res) => {
    const { url, events } = req.body as { url?: string; events?: string[] };
    if (!url || !/^https?:\/\//.test(url)) {
      res.status(400).json({ message: "A valid https URL is required." });
      return;
    }
    const cleanEvents = Array.isArray(events)
      ? events.filter((e) => WEBHOOK_EVENTS.includes(e))
      : [];
    if (cleanEvents.length === 0) {
      res.status(400).json({ message: "Select at least one event to subscribe to." });
      return;
    }

    const created = await prisma.webhookSubscription.create({
      data: {
        organizationId: req.auth!.organizationId,
        url,
        events: cleanEvents,
        secret: `whsec_${crypto.randomBytes(16).toString("hex")}`,
        isActive: true
      }
    });

    res.status(201).json({
      id: created.id,
      url: created.url,
      events: created.events,
      isActive: created.isActive,
      secret: created.secret,
      createdAt: created.createdAt.toISOString()
    });
  })
);

settingsRoutes.patch(
  "/webhooks/:hookId",
  asyncHandler(async (req, res) => {
    const hookId = String(req.params.hookId);
    const hook = await prisma.webhookSubscription.findUnique({ where: { id: hookId } });
    if (!hook || hook.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Webhook not found." });
      return;
    }
    const { isActive, url, events } = req.body as {
      isActive?: boolean;
      url?: string;
      events?: string[];
    };
    const data: Record<string, unknown> = {};
    if (typeof isActive === "boolean") data.isActive = isActive;
    if (typeof url === "string") {
      if (!/^https?:\/\//.test(url)) {
        res.status(400).json({ message: "A valid https URL is required." });
        return;
      }
      data.url = url;
    }
    if (Array.isArray(events)) {
      const cleanEvents = events.filter((e) => WEBHOOK_EVENTS.includes(e));
      if (cleanEvents.length === 0) {
        res.status(400).json({ message: "Select at least one event to subscribe to." });
        return;
      }
      data.events = cleanEvents;
    }
    const updated = await prisma.webhookSubscription.update({
      where: { id: hookId },
      data
    });
    res.json({
      id: updated.id,
      url: updated.url,
      events: updated.events,
      isActive: updated.isActive,
      // Masked — the full secret is only ever returned from POST create.
      secret: maskWebhookSecret(updated.secret),
      createdAt: updated.createdAt.toISOString()
    });
  })
);

settingsRoutes.delete(
  "/webhooks/:hookId",
  asyncHandler(async (req, res) => {
    const hookId = String(req.params.hookId);
    const hook = await prisma.webhookSubscription.findUnique({ where: { id: hookId } });
    if (!hook || hook.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Webhook not found." });
      return;
    }
    await prisma.webhookSubscription.delete({ where: { id: hookId } });
    res.status(204).send();
  })
);

// ─── Organization plan, quota & usage ────────────────────────────────────────
settingsRoutes.get(
  "/organization",
  asyncHandler(async (req, res) => {
    const org = await prisma.organization.findUnique({
      where: { id: req.auth!.organizationId }
    });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }

    const usage = await getOrgUsage(org.id);

    res.json({
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: org.plan,
      status: org.status,
      limits: {
        maxAgents: org.maxAgents,
        maxSeats: org.maxSeats,
        monthlyMinuteLimit: org.monthlyMinuteLimit,
        maxConcurrentCalls: org.maxConcurrentCalls
      },
      usage: {
        agents: usage.agents,
        seats: usage.seats,
        monthMinutes: usage.monthMinutes
      }
    });
  })
);
