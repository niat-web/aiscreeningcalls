import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { encryptJson, decryptJson } from "../utils/crypto.js";
import { parseServiceAccount, googleCalendarService } from "../services/google/GoogleCalendarService.js";

// Per-org third-party integration credentials. Today the only provider is
// "google_calendar": the encrypted blob holds a Google service-account JSON used
// (with domain-wide delegation) to auto-create calendar events. Org-scoped,
// admin/manager only. The service-account JSON is a SECRET and is never returned
// to the client — only non-secret display fields (email, project id) are.
export const integrationCredentialRoutes = Router();

const VALID_PROVIDERS = new Set(["google_calendar"]);

interface IntegrationCredentialBlob {
  serviceAccountJson?: string;
}

function toViewModel(c: {
  id: string;
  provider: string;
  name: string;
  isDefault: boolean;
  status: string;
  serviceAccountEmail: string | null;
  projectId: string | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: c.id,
    provider: c.provider,
    name: c.name,
    isDefault: c.isDefault,
    status: c.status,
    serviceAccountEmail: c.serviceAccountEmail ?? "",
    projectId: c.projectId ?? "",
    // Never expose the raw key material; the UI only needs to know one exists.
    hasCredentials: true,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString()
  };
}

function readStr(v: unknown, fallback = ""): string {
  return typeof v === "string" ? v : fallback;
}

// ─── GET /api/integrations?provider=google_calendar ───────────────────────────
integrationCredentialRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const provider = typeof req.query.provider === "string" ? req.query.provider : undefined;

    const where: { organizationId: string; provider?: string } = { organizationId: orgId };
    if (provider) where.provider = provider;

    const credentials = await prisma.integrationCredential.findMany({
      where,
      orderBy: [{ provider: "asc" }, { createdAt: "asc" }]
    });

    // Annotate each credential with how many agents currently use it, so the UI
    // can show "Used by N agents" and warn before edit/delete.
    const withUsage = await Promise.all(
      credentials.map(async (c) => {
        const agentsUsing = await prisma.agent.count({
          where: { organizationId: orgId, calendarCredentialId: c.id }
        });
        return { ...toViewModel(c), agentsUsing };
      })
    );

    res.json({ credentials: withUsage });
  })
);

// ─── POST /api/integrations ───────────────────────────────────────────────────
integrationCredentialRoutes.post(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const body = (req.body ?? {}) as Record<string, unknown>;

    const provider = readStr(body.provider, "google_calendar").toLowerCase();
    const name = readStr(body.name).trim();
    const serviceAccountJson = readStr(body.serviceAccountJson).trim();

    if (!VALID_PROVIDERS.has(provider)) {
      res.status(400).json({ message: `Invalid provider. Must be one of: ${Array.from(VALID_PROVIDERS).join(", ")}` });
      return;
    }
    if (!name) {
      res.status(400).json({ message: "Name is required." });
      return;
    }
    if (!serviceAccountJson) {
      res.status(400).json({ message: "Service account JSON is required." });
      return;
    }

    let creds;
    try {
      creds = parseServiceAccount(serviceAccountJson);
    } catch (err) {
      res.status(400).json({ message: (err as Error).message });
      return;
    }

    const existingCount = await prisma.integrationCredential.count({
      where: { organizationId: orgId, provider }
    });
    const isDefault = existingCount === 0 || body.isDefault === true;

    if (isDefault) {
      await prisma.integrationCredential.updateMany({
        where: { organizationId: orgId, provider, isDefault: true },
        data: { isDefault: false }
      });
    }

    const blob: IntegrationCredentialBlob = { serviceAccountJson };
    const created = await prisma.integrationCredential.create({
      data: {
        organizationId: orgId,
        provider,
        name,
        credentialsEncrypted: encryptJson(blob),
        serviceAccountEmail: creds.client_email,
        projectId: creds.project_id ?? null,
        isDefault,
        status: "active",
        createdById: req.auth!.userId ?? null
      }
    });

    res.status(201).json({ credential: toViewModel(created) });
  })
);

// ─── PATCH /api/integrations/:id ──────────────────────────────────────────────
integrationCredentialRoutes.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const existing = await prisma.integrationCredential.findUnique({
      where: { id: String(req.params.id) }
    });

    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Credential not found." });
      return;
    }

    const body = (req.body ?? {}) as Record<string, unknown>;
    const newName = "name" in body ? readStr(body.name).trim() || existing.name : existing.name;

    // Only replace the service-account JSON if a new, non-blank one is supplied.
    let credentialsEncrypted = existing.credentialsEncrypted;
    let serviceAccountEmail = existing.serviceAccountEmail;
    let projectId = existing.projectId;
    const newJson = readStr(body.serviceAccountJson).trim();
    if (newJson) {
      let creds;
      try {
        creds = parseServiceAccount(newJson);
      } catch (err) {
        res.status(400).json({ message: (err as Error).message });
        return;
      }
      credentialsEncrypted = encryptJson({ serviceAccountJson: newJson } as IntegrationCredentialBlob);
      serviceAccountEmail = creds.client_email;
      projectId = creds.project_id ?? null;
    }

    const newIsDefault = typeof body.isDefault === "boolean" ? body.isDefault : existing.isDefault;
    if (newIsDefault && !existing.isDefault) {
      await prisma.integrationCredential.updateMany({
        where: { organizationId: orgId, provider: existing.provider, isDefault: true },
        data: { isDefault: false }
      });
    }

    const updated = await prisma.integrationCredential.update({
      where: { id: existing.id },
      data: { name: newName, credentialsEncrypted, serviceAccountEmail, projectId, isDefault: newIsDefault }
    });

    res.json({ credential: toViewModel(updated) });
  })
);

// ─── POST /api/integrations/:id/set-default ──────────────────────────────────
integrationCredentialRoutes.post(
  "/:id/set-default",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const credential = await prisma.integrationCredential.findUnique({
      where: { id: String(req.params.id) }
    });

    if (!credential || credential.organizationId !== orgId) {
      res.status(404).json({ message: "Credential not found." });
      return;
    }

    await prisma.integrationCredential.updateMany({
      where: { organizationId: orgId, provider: credential.provider, isDefault: true },
      data: { isDefault: false }
    });

    const updated = await prisma.integrationCredential.update({
      where: { id: credential.id },
      data: { isDefault: true }
    });

    res.json({ credential: toViewModel(updated) });
  })
);

// ─── POST /api/integrations/:id/test ──────────────────────────────────────────
// Non-destructive verification that a stored credential actually works: decrypts
// the service-account key and does a read-only call to the given host's calendar
// via domain-wide delegation. Returns { ok: true } or { ok: false, message }
// with the exact Google error so admins can fix setup without running a real call.
integrationCredentialRoutes.post(
  "/:id/test",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const credential = await prisma.integrationCredential.findUnique({
      where: { id: String(req.params.id) }
    });
    if (!credential || credential.organizationId !== orgId) {
      res.status(404).json({ message: "Credential not found." });
      return;
    }

    const hostEmail = readStr((req.body as Record<string, unknown>)?.hostEmail).trim();
    if (!hostEmail) {
      res.status(400).json({ message: "Enter a host email (a user in your Workspace) to test against." });
      return;
    }

    const blob = decryptJson<IntegrationCredentialBlob>(credential.credentialsEncrypted);
    const serviceAccountJson = blob?.serviceAccountJson ?? "";
    if (!serviceAccountJson) {
      res.status(400).json({ ok: false, message: "Stored credential could not be decrypted." });
      return;
    }

    try {
      const result = await googleCalendarService.testConnection({ serviceAccountJson, hostEmail });
      res.json({ ok: true, message: `Connection OK — reached ${hostEmail}'s calendar.`, calendarId: result.calendarId });
    } catch (err) {
      // Surface Google's exact message (delegation not authorized, host not found,
      // key invalid, etc.) so the admin knows precisely what to fix.
      res.json({ ok: false, message: (err as Error).message?.slice(0, 400) || "Connection test failed." });
    }
  })
);

// ─── DELETE /api/integrations/:id ─────────────────────────────────────────────
integrationCredentialRoutes.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const credential = await prisma.integrationCredential.findUnique({
      where: { id: String(req.params.id) }
    });

    if (!credential || credential.organizationId !== orgId) {
      res.status(404).json({ message: "Credential not found." });
      return;
    }

    const inUseBy = await prisma.agent.findMany({
      where: { organizationId: orgId, calendarCredentialId: credential.id },
      select: { id: true, name: true }
    });

    if (inUseBy.length > 0) {
      res.status(400).json({
        message: `Cannot delete — used by ${inUseBy.length} agent(s): ${inUseBy.map((a) => a.name).join(", ")}`,
        agentsUsing: inUseBy
      });
      return;
    }

    await prisma.integrationCredential.delete({ where: { id: credential.id } });
    res.json({ success: true });
  })
);
