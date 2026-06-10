import { Router } from "express";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getPlatformOrgId } from "../services/credentials/EnvCredentialSeeder.js";
import { ensureStarterTemplatesForOrg } from "../services/ratingTemplate/RatingTemplateSeeder.js";

export const ratingTemplateRoutes = Router();

interface RatingTemplateRow {
  id: string;
  organizationId: string;
  slug: string;
  name: string;
  description: string | null;
  prompt: string;
  columnHeaders: string[];
  isSystem: boolean;
  createdAt: Date;
  updatedAt: Date;
}

function readString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value == null) return fallback;
  return String(value);
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((s) => s.length > 0);
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "template";
}

function mapTemplate(t: RatingTemplateRow) {
  return {
    id: t.id,
    organizationId: t.organizationId,
    slug: t.slug,
    name: t.name,
    description: t.description ?? "",
    prompt: t.prompt,
    columnHeaders: t.columnHeaders,
    isSystem: t.isSystem,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString()
  };
}

/**
 * GET /api/rating-templates
 * Lists only the caller's own templates. On the first call for an org we
 * seed a private copy of each starter template (Screening / Lead
 * Qualification / Sales / Appointment / Feedback) into the org so the org
 * admin gets full Edit/Delete on every card — no cross-org sharing, no
 * read-only system rows.
 */
ratingTemplateRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;

    try {
      await ensureStarterTemplatesForOrg(orgId);
    } catch (err) {
      console.warn(
        `[ratingTemplates] Starter seed failed for org ${orgId}: ${(err as Error).message}`
      );
      // Listing still proceeds — at worst the user sees an empty list and can
      // create templates manually.
    }

    const rows = await prisma.ratingTemplate.findMany({
      where: { organizationId: orgId },
      // Most recently created first (not alphabetical).
      orderBy: [{ createdAt: "desc" }]
    });

    res.json(rows.map((r) => mapTemplate(r as RatingTemplateRow)));
  })
);

/**
 * GET /api/rating-templates/:id — single template detail.
 * Visible if owned by the user's org OR a system template.
 */
ratingTemplateRoutes.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const platformOrgId = await getPlatformOrgId();
    const t = await prisma.ratingTemplate.findUnique({ where: { id: String(req.params.id) } });
    if (!t) {
      res.status(404).json({ message: "Template not found." });
      return;
    }
    const visible =
      t.organizationId === orgId ||
      (t.isSystem && platformOrgId && t.organizationId === platformOrgId);
    if (!visible) {
      res.status(404).json({ message: "Template not found." });
      return;
    }
    res.json(mapTemplate(t as RatingTemplateRow));
  })
);

/**
 * POST /api/rating-templates — create a new org-owned template.
 * System templates can only be created by the platform-admin via the platform
 * routes (not here).
 */
ratingTemplateRoutes.post(
  "/",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const payload = (req.body ?? {}) as Record<string, unknown>;

    const name = readString(payload.name).trim();
    const prompt = readString(payload.prompt).trim();
    const columnHeaders = readStringArray(payload.columnHeaders);

    if (!name) {
      res.status(400).json({ message: "Name is required." });
      return;
    }
    if (!prompt) {
      res.status(400).json({ message: "Prompt is required." });
      return;
    }
    if (columnHeaders.length === 0) {
      res.status(400).json({ message: "At least one column header is required." });
      return;
    }

    // Auto-slugify from name if not provided. Ensure uniqueness within the org
    // (across both org-owned and system templates that this org sees) by
    // appending a numeric suffix.
    const requested = readString(payload.slug).trim();
    const base = requested ? slugify(requested) : slugify(name);
    let slug = base;
    let counter = 2;
    // ts-prune-ignore-next
    while (
      await prisma.ratingTemplate.findFirst({
        where: { organizationId: orgId, slug }
      })
    ) {
      slug = `${base}_${counter++}`;
    }

    const t = await prisma.ratingTemplate.create({
      data: {
        organizationId: orgId,
        slug,
        name,
        description: readString(payload.description).trim() || null,
        prompt,
        columnHeaders,
        isSystem: false
      }
    });
    res.status(201).json(mapTemplate(t as RatingTemplateRow));
  })
);

/**
 * POST /api/rating-templates/:id/clone — copy a system (or any visible)
 * template into the org so the org admin can customize it. Returns the new
 * org-owned template.
 */
ratingTemplateRoutes.post(
  "/:id/clone",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const platformOrgId = await getPlatformOrgId();
    const source = await prisma.ratingTemplate.findUnique({ where: { id: String(req.params.id) } });
    if (!source) {
      res.status(404).json({ message: "Template not found." });
      return;
    }
    const visible =
      source.organizationId === orgId ||
      (source.isSystem && platformOrgId && source.organizationId === platformOrgId);
    if (!visible) {
      res.status(404).json({ message: "Template not found." });
      return;
    }

    const base = `${source.slug}_copy`;
    let slug = base;
    let counter = 2;
    while (
      await prisma.ratingTemplate.findFirst({
        where: { organizationId: orgId, slug }
      })
    ) {
      slug = `${base}_${counter++}`;
    }

    const t = await prisma.ratingTemplate.create({
      data: {
        organizationId: orgId,
        slug,
        name: `${source.name} (copy)`,
        description: source.description,
        prompt: source.prompt,
        columnHeaders: source.columnHeaders,
        isSystem: false
      }
    });
    res.status(201).json(mapTemplate(t as RatingTemplateRow));
  })
);

/**
 * PATCH /api/rating-templates/:id — update an org-owned template.
 * System templates cannot be edited through this endpoint (super-admin uses
 * platform routes for that).
 */
ratingTemplateRoutes.patch(
  "/:id",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const id = String(req.params.id);
    const existing = await prisma.ratingTemplate.findUnique({ where: { id } });
    // Org admin/manager can edit ANY template owned by their org — the
    // `isSystem` flag is now informational only (super-admin uses it to
    // govern the master copies at the platform org).
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Template not found." });
      return;
    }

    const payload = (req.body ?? {}) as Record<string, unknown>;
    const has = (key: string) => key in payload && payload[key] !== undefined;
    const update: Record<string, unknown> = {};

    if (has("name")) {
      const name = readString(payload.name).trim();
      if (!name) {
        res.status(400).json({ message: "Name cannot be empty." });
        return;
      }
      update.name = name;
    }
    if (has("description")) {
      update.description = readString(payload.description).trim() || null;
    }
    if (has("prompt")) {
      const prompt = readString(payload.prompt).trim();
      if (!prompt) {
        res.status(400).json({ message: "Prompt cannot be empty." });
        return;
      }
      update.prompt = prompt;
    }
    if (has("columnHeaders")) {
      const headers = readStringArray(payload.columnHeaders);
      if (headers.length === 0) {
        res.status(400).json({ message: "At least one column header is required." });
        return;
      }
      update.columnHeaders = headers;
    }

    const t = await prisma.ratingTemplate.update({ where: { id }, data: update });
    res.json(mapTemplate(t as RatingTemplateRow));
  })
);

/**
 * DELETE /api/rating-templates/:id — delete an org-owned template.
 * If any agents in this org still reference its slug, the delete is rejected
 * with the list of agents so the user can rebind them first.
 */
ratingTemplateRoutes.delete(
  "/:id",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const id = String(req.params.id);
    const existing = await prisma.ratingTemplate.findUnique({ where: { id } });
    // See PATCH above — org admin can delete any template they own,
    // regardless of the `isSystem` flag.
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Template not found." });
      return;
    }

    const agentsUsing = await prisma.agent.findMany({
      where: { organizationId: orgId, ratingTemplate: existing.slug },
      select: { id: true, name: true }
    });
    if (agentsUsing.length > 0) {
      res.status(400).json({
        message: `Cannot delete — used by ${agentsUsing.length} agent(s): ${agentsUsing.map((a) => a.name).join(", ")}`,
        agentsUsing
      });
      return;
    }

    await prisma.ratingTemplate.delete({ where: { id } });
    res.status(204).send();
  })
);
