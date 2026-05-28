/**
 * WhatsApp campaign routes — completely isolated from voice campaign/batch
 * routes. Mounted at /api/whatsapp.
 */

import { Router } from "express";
import multer from "multer";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { parseWhatsappCsv } from "../utils/csv.js";
import { whatsappQueue } from "../queues/whatsappQueue.js";
import { plivoWhatsappService } from "../services/whatsapp/PlivoWhatsappService.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";

export const whatsappRoutes = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 }
});

// Resolve the WhatsApp source number for this org. Reads from the per-org
// Plivo TelephonyConfig.defaultWhatsappFrom column. Caller may pass an
// override (e.g. when an org has multiple Plivo configs), which wins if set.
async function resolveFromNumber(orgId: string, input?: string): Promise<string> {
  const override = input?.trim();
  if (override) return override;
  const cfg = await prisma.telephonyConfig.findFirst({
    where: { organizationId: orgId, provider: "plivo", isDefault: true },
    select: { defaultWhatsappFrom: true }
  }) ?? await prisma.telephonyConfig.findFirst({
    where: { organizationId: orgId, provider: "plivo" },
    select: { defaultWhatsappFrom: true }
  });
  return cfg?.defaultWhatsappFrom?.trim() || "";
}

// ─── List approved Plivo templates ─────────────────────────────────────────
// Best-effort: tries Plivo's template-list endpoint, but External/BYON WhatsApp
// accounts don't expose it (returns 404). On any failure we return an empty
// list so the UI falls back to letting the user type the template name
// manually — sending still works because we have the name.
whatsappRoutes.get(
  "/templates",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const category = (req.query.category as string | undefined)?.toUpperCase();
    const filter = (category === "UTILITY" || category === "MARKETING" || category === "AUTHENTICATION")
      ? category
      : undefined;

    const cred = await resolveTelephonyCredential(orgId, "plivo");
    if (!cred.authId || !cred.authToken) {
      res.json({ templates: [], reason: "plivo-not-configured" });
      return;
    }

    try {
      const templates = await plivoWhatsappService.listApprovedTemplates(
        { authId: cred.authId, authToken: cred.authToken },
        { category: filter }
      );
      res.json({ templates });
    } catch (err) {
      // 404 (BYON), permission errors, etc. — return empty so UI falls back
      // to manual template name entry. The send path doesn't need this list.
      res.json({ templates: [], reason: (err as Error).message });
    }
  })
);

// ─── List campaigns for this org ───────────────────────────────────────────
whatsappRoutes.get(
  "/campaigns",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const list = await prisma.whatsappCampaign.findMany({
      where: { organizationId: orgId },
      orderBy: { createdAt: "desc" }
    });
    res.json({ rows: list });
  })
);

// ─── Get one campaign ──────────────────────────────────────────────────────
whatsappRoutes.get(
  "/campaigns/:id",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }
    res.json(campaign);
  })
);

// ─── Quick send: 1+ recipients inline, no CSV, no draft ────────────────────
// Creates a hidden one-off WhatsappCampaign + WhatsappRecipient rows and
// enqueues them on the same whatsappQueue used by full campaigns, so the
// existing worker, delivery webhook, and status tracking all "just work".
whatsappRoutes.post(
  "/quick-send",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const body = req.body as {
      templateName?: string;
      templateLanguage?: string;
      campaignName?: string;
      fromNumber?: string;
      recipients?: Array<{
        name?: string;
        phone?: string;
        variables?: string[];
      }>;
    };

    const templateName = body.templateName?.trim();
    if (!templateName) {
      res.status(400).json({ message: "templateName is required." });
      return;
    }
    const recipients = Array.isArray(body.recipients) ? body.recipients : [];
    if (recipients.length === 0) {
      res.status(400).json({ message: "At least one recipient is required." });
      return;
    }
    if (recipients.length > 200) {
      res.status(400).json({ message: "Quick send is limited to 200 recipients at once. Use a CSV campaign for larger sends." });
      return;
    }

    // Clean recipients — drop blank rows, require phone, default name to "—".
    const cleaned = recipients
      .map((r) => ({
        name: (r.name ?? "").trim() || "—",
        phone: (r.phone ?? "").trim(),
        variables: Array.isArray(r.variables) ? r.variables.map((v) => String(v ?? "")) : []
      }))
      .filter((r) => r.phone.length > 0);
    if (cleaned.length === 0) {
      res.status(400).json({ message: "No recipient has a phone number." });
      return;
    }

    const fromNumber = await resolveFromNumber(orgId, body.fromNumber);
    if (!fromNumber) {
      res.status(400).json({
        message:
          "WhatsApp source number is not configured. Open Settings → Providers, edit the Plivo credential, and set the WhatsApp number."
      });
      return;
    }

    // The campaign worker reads `variables` out of recipient.metadataJson via
    // a campaign.variableMap of { "1": "_v1", "2": "_v2", ... }. We mirror
    // that contract here so the same worker handles quick sends unchanged.
    const maxVarCount = cleaned.reduce(
      (m, r) => Math.max(m, r.variables.length),
      0
    );
    const variableMap: Record<string, string> = {};
    for (let i = 1; i <= maxVarCount; i++) {
      variableMap[String(i)] = `_v${i}`;
    }

    const stamp = new Date().toISOString().replace(/[-:.TZ]/g, "").slice(0, 14);
    const campaignName =
      body.campaignName?.trim() ||
      `Quick send · ${templateName} · ${stamp}`;

    const campaign = await prisma.whatsappCampaign.create({
      data: {
        organizationId: orgId,
        name: campaignName,
        templateName,
        templateLanguage: body.templateLanguage?.trim() || "en",
        variableMap: variableMap as object,
        fromNumber,
        status: "active",
        totalRecipients: cleaned.length
      }
    });

    const recipientRows = [];
    for (const r of cleaned) {
      // Pack the per-recipient variable values into metadataJson keyed
      // _v1, _v2, ... matching variableMap.
      const meta: Record<string, string> = {};
      r.variables.forEach((v, idx) => {
        meta[`_v${idx + 1}`] = v;
      });

      const row = await prisma.whatsappRecipient.create({
        data: {
          organizationId: orgId,
          campaignId: campaign.id,
          name: r.name,
          phone: r.phone,
          metadataJson: meta as object,
          status: "queued"
        }
      });
      recipientRows.push(row);
    }

    for (const r of recipientRows) {
      await whatsappQueue.add(
        { recipientId: r.id, campaignId: campaign.id, organizationId: orgId },
        { attempts: 1, removeOnComplete: 200, removeOnFail: 200 }
      );
    }

    res.json({
      message: `Queued ${recipientRows.length} message(s).`,
      campaignId: campaign.id,
      queued: recipientRows.length
    });
  })
);

// ─── Create draft campaign ─────────────────────────────────────────────────
whatsappRoutes.post(
  "/campaigns",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const body = req.body as {
      name?: string;
      templateName?: string;
      templateLanguage?: string;
      variableMap?: Record<string, string>;
      fromNumber?: string;
    };

    if (!body.name?.trim() || !body.templateName?.trim()) {
      res.status(400).json({ message: "name and templateName are required." });
      return;
    }
    const fromNumber = await resolveFromNumber(orgId, body.fromNumber);
    if (!fromNumber) {
      res.status(400).json({
        message:
          "WhatsApp source number is not configured. Open Settings → Providers, edit the Plivo credential, and set the WhatsApp number."
      });
      return;
    }

    const created = await prisma.whatsappCampaign.create({
      data: {
        organizationId: orgId,
        name: body.name.trim(),
        templateName: body.templateName.trim(),
        templateLanguage: body.templateLanguage?.trim() || "en",
        variableMap: (body.variableMap ?? {}) as object,
        fromNumber,
        status: "draft"
      }
    });
    res.json(created);
  })
);

// ─── Upload recipients (CSV) ───────────────────────────────────────────────
// Replaces any prior queued recipients for this campaign. Doesn't send —
// that's a separate /send call.
whatsappRoutes.post(
  "/campaigns/:id/recipients/upload",
  requireRoles(["admin", "manager", "recruiter"]),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }
    if (!["draft", "completed"].includes(campaign.status)) {
      res.status(400).json({
        message: `Recipients can only be uploaded while the campaign is draft or completed. Current: '${campaign.status}'.`
      });
      return;
    }

    const file = (req as unknown as { file?: Express.Multer.File }).file;
    if (!file) {
      res.status(400).json({ message: "No CSV file uploaded." });
      return;
    }

    const parsed = parseWhatsappCsv(file.buffer);
    if (parsed.error) {
      res.status(400).json({ message: parsed.error, columns: parsed.columns });
      return;
    }
    if (parsed.rows.length === 0) {
      res.status(400).json({ message: "CSV contains no valid rows." });
      return;
    }

    // Wipe and rebuild — only queued rows so already-sent runs are kept.
    await prisma.whatsappRecipient.deleteMany({
      where: { campaignId: campaign.id, status: "queued" }
    });

    for (const row of parsed.rows) {
      await prisma.whatsappRecipient.create({
        data: {
          organizationId: orgId,
          campaignId: campaign.id,
          name: row.name,
          phone: row.phone,
          email: row.email,
          metadataJson: row.metadata as object,
          status: "queued"
        }
      });
    }

    await prisma.whatsappCampaign.update({
      where: { id: campaign.id },
      data: { totalRecipients: parsed.rows.length }
    });

    res.json({
      message: `${parsed.rows.length} recipient(s) uploaded.`,
      count: parsed.rows.length,
      columns: parsed.columns
    });
  })
);

// ─── List recipients of a campaign ─────────────────────────────────────────
whatsappRoutes.get(
  "/campaigns/:id/recipients",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }
    const rows = await prisma.whatsappRecipient.findMany({
      where: { campaignId: campaign.id },
      orderBy: { createdAt: "asc" },
      take: 1000
    });
    res.json({ rows });
  })
);

// ─── Start sending ─────────────────────────────────────────────────────────
whatsappRoutes.post(
  "/campaigns/:id/send",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    const queued = await prisma.whatsappRecipient.findMany({
      where: { campaignId: campaign.id, status: "queued" },
      select: { id: true }
    });
    if (queued.length === 0) {
      res.status(400).json({
        message: "No queued recipients. Upload a CSV first or retry failed ones."
      });
      return;
    }

    await prisma.whatsappCampaign.update({
      where: { id: campaign.id },
      data: { status: "active" }
    });

    for (const r of queued) {
      await whatsappQueue.add(
        {
          recipientId: r.id,
          campaignId: campaign.id,
          organizationId: orgId
        },
        {
          attempts: 1,
          removeOnComplete: 200,
          removeOnFail: 200
        }
      );
    }

    res.json({ message: `Sending ${queued.length} message(s).`, queued: queued.length });
  })
);

// ─── Manually retry failed recipients ──────────────────────────────────────
whatsappRoutes.post(
  "/campaigns/:id/retry",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }
    const failed = await prisma.whatsappRecipient.findMany({
      where: { campaignId: campaign.id, status: "failed" },
      select: { id: true }
    });
    if (failed.length === 0) {
      res.status(400).json({ message: "Nothing to retry — no failed recipients." });
      return;
    }

    // Reset to queued so the worker picks them up again.
    await prisma.whatsappRecipient.updateMany({
      where: { campaignId: campaign.id, status: "failed" },
      data: {
        status: "queued",
        errorMessage: null,
        errorCode: null,
        failedAt: null
      }
    });

    // Decrement the failedCount so the dashboard math stays right after a retry.
    await prisma.whatsappCampaign.update({
      where: { id: campaign.id },
      data: {
        status: "active",
        failedCount: { decrement: failed.length }
      }
    });

    for (const r of failed) {
      await whatsappQueue.add(
        { recipientId: r.id, campaignId: campaign.id, organizationId: orgId },
        { attempts: 1, removeOnComplete: 200, removeOnFail: 200 }
      );
    }

    res.json({ message: `Retrying ${failed.length} message(s).`, requeued: failed.length });
  })
);

// ─── Pause / resume ────────────────────────────────────────────────────────
whatsappRoutes.post(
  "/campaigns/:id/pause",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }
    await prisma.whatsappCampaign.update({
      where: { id: campaign.id },
      data: { status: "paused" }
    });
    res.json({ message: "Campaign paused." });
  })
);

whatsappRoutes.post(
  "/campaigns/:id/resume",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }
    await prisma.whatsappCampaign.update({
      where: { id: campaign.id },
      data: { status: "active" }
    });
    res.json({ message: "Campaign resumed." });
  })
);

// ─── Delete campaign ───────────────────────────────────────────────────────
whatsappRoutes.delete(
  "/campaigns/:id",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const campaign = await prisma.whatsappCampaign.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!campaign || campaign.organizationId !== orgId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }
    if (campaign.status === "active") {
      res.status(409).json({ message: "Pause the campaign before deleting." });
      return;
    }
    await prisma.whatsappRecipient.deleteMany({ where: { campaignId: campaign.id } });
    await prisma.whatsappCampaign.delete({ where: { id: campaign.id } });
    res.status(204).send();
  })
);

// ─── Super-admin: list all WhatsApp campaigns across orgs ─────────────────
whatsappRoutes.get(
  "/platform/campaigns",
  requireRoles(["admin"]),
  asyncHandler(async (req, res) => {
    // The requireRoles guard above gives org-admins access; the actual
    // platform-admin check below restricts to super-admins only.
    const u = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: { isPlatformAdmin: true }
    });
    if (!u?.isPlatformAdmin) {
      res.status(403).json({ message: "Super-admin only." });
      return;
    }
    const rows = await prisma.whatsappCampaign.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      include: { organization: { select: { id: true, name: true, slug: true } } }
    });
    res.json({ rows });
  })
);
