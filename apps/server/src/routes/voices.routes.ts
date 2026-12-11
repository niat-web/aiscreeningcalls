import { Router } from "express";
import type { Response } from "express";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  seedSarvamV4VoicesForOrganization,
  seedSarvamVoicesForOrganization
} from "../services/voices/SarvamVoiceSeeder.js";
import { getPlatformOrgId } from "../services/credentials/EnvCredentialSeeder.js";

export const voiceRoutes = Router();

/**
 * Voices — like AI credentials — are CENTRAL. The platform organization (the
 * founding super-admin's org) owns the master voice catalog and EVERY
 * organization reads that same list. The super-admin manages it once in
 * Settings → AI Services → Voice Library; org admins/managers just pick from
 * it in the agent builder.
 *
 * Resolves the platform org and seeds its standard Sarvam voice set on first
 * use.
 */
async function resolvePlatformOrgId(): Promise<string | null> {
  const platformOrgId = await getPlatformOrgId();
  if (!platformOrgId) return null;
  try {
    await seedSarvamVoicesForOrganization(platformOrgId);
  } catch (err) {
    console.error("[voices] Sarvam voice seed failed:", (err as Error).message);
    // Don't block listing — continue with whatever voices already exist.
  }
  try {
    await seedSarvamV4VoicesForOrganization(platformOrgId);
  } catch (err) {
    console.error("[voices] Sarvam v4 voice seed failed:", (err as Error).message);
    // Same as above: listing goes ahead with the voices that exist.
  }
  return platformOrgId;
}

// Mutations are reserved for the platform super-admin and always operate on
// the central platform org. Returns the platform org id, or null after
// sending a 403/503 response.
async function requirePlatformAdmin(
  req: { auth?: { isPlatformAdmin?: boolean } },
  res: Response
): Promise<string | null> {
  if (!req.auth?.isPlatformAdmin) {
    res.status(403).json({ message: "Only the platform administrator can manage voices." });
    return null;
  }
  const platformOrgId = await getPlatformOrgId();
  if (!platformOrgId) {
    res.status(503).json({ message: "Platform organization is not configured." });
    return null;
  }
  return platformOrgId;
}

// List all voices — the central platform catalog, shared by every org.
voiceRoutes.get(
  "/",
  asyncHandler(async (_req, res) => {
    const platformOrgId = await resolvePlatformOrgId();
    if (!platformOrgId) {
      res.json([]);
      return;
    }

    const voices = await prisma.voice.findMany({
      where: { organizationId: platformOrgId },
      orderBy: { createdAt: "desc" }
    });
    res.json(voices);
  })
);

// Create a voice (platform super-admin only)
voiceRoutes.post(
  "/",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = await requirePlatformAdmin(req, res);
    if (!orgId) return;

    const { name, provider, voiceId, language, gender, description, isDefault } = req.body as Record<string, unknown>;

    if (!name || !voiceId) {
      res.status(400).json({ message: "name and voiceId are required." });
      return;
    }

    // If marking as default, unset other defaults for same provider
    if (isDefault) {
      await prisma.voice.updateMany({
        where: {
          organizationId: orgId,
          provider: String(provider || "cartesia").toLowerCase(),
          isDefault: true
        },
        data: { isDefault: false }
      });
    }

    const voice = await prisma.voice.create({
      data: {
        organizationId: orgId,
        name: String(name).trim(),
        provider: String(provider || "cartesia").toLowerCase(),
        voiceId: String(voiceId).trim(),
        language: String(language || "en"),
        gender: gender ? String(gender).trim() : null,
        description: description ? String(description).trim() : null,
        isDefault: Boolean(isDefault)
      }
    });

    res.status(201).json(voice);
  })
);

// Update a voice (platform super-admin only)
voiceRoutes.patch(
  "/:id",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = await requirePlatformAdmin(req, res);
    if (!orgId) return;

    const id = String(req.params.id);
    const existing = await prisma.voice.findUnique({ where: { id } });

    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Voice not found." });
      return;
    }

    const { name, voiceId, language, gender, description, isDefault } = req.body as Record<string, unknown>;

    if (isDefault) {
      await prisma.voice.updateMany({
        where: {
          organizationId: orgId,
          provider: existing.provider,
          isDefault: true,
          id: { not: id }
        },
        data: { isDefault: false }
      });
    }

    const voice = await prisma.voice.update({
      where: { id },
      data: {
        ...(name !== undefined ? { name: String(name).trim() } : {}),
        ...(voiceId !== undefined ? { voiceId: String(voiceId).trim() } : {}),
        ...(language !== undefined ? { language: String(language) } : {}),
        ...(gender !== undefined ? { gender: gender ? String(gender).trim() : null } : {}),
        ...(description !== undefined ? { description: description ? String(description).trim() : null } : {}),
        ...(isDefault !== undefined ? { isDefault: Boolean(isDefault) } : {})
      }
    });

    res.json(voice);
  })
);

// Delete a voice (platform super-admin only)
voiceRoutes.delete(
  "/:id",
  requireRoles(["admin"]),
  asyncHandler(async (req, res) => {
    const orgId = await requirePlatformAdmin(req, res);
    if (!orgId) return;

    const id = String(req.params.id);
    const existing = await prisma.voice.findUnique({ where: { id } });

    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Voice not found." });
      return;
    }

    await prisma.voice.delete({ where: { id } });
    res.status(204).send();
  })
);
