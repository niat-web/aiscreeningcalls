import { prisma } from "../../db/prisma.js";
import { env } from "../../config/env.js";
import { encryptJson } from "../../utils/crypto.js";
import type { TelephonyCredentialConfig } from "../../routes/telephonyCredentials.routes.js";

/**
 * Credential provisioner (telephony only).
 *
 * AI credentials (Gemini / Sarvam / Cartesia) are NOT seeded from env. They are
 * managed entirely from the AI Services UI and read live from the database, so
 * the page always reflects the real configured credentials — nothing is
 * auto-injected from environment variables.
 *
 * Telephony (Plivo) is still bootstrapped from env for the platform org and
 * copied to new tenant orgs (see seedTelephonyCredentialsForOrganization).
 */

// The founding super-admin's organization — the single source of truth for
// every AI credential in the platform. Resolved from the earliest user with
// isPlatformAdmin = true.
export async function getPlatformOrgId(): Promise<string | null> {
  const founder = await prisma.user.findFirst({
    where: { isPlatformAdmin: true },
    orderBy: { createdAt: "asc" },
    select: { organizationId: true }
  });
  return founder?.organizationId ?? null;
}

/**
 * Ensure an organization has a Plivo telephony ACCOUNT. The platform org is
 * bootstrapped from env; every other org copies the platform org's account.
 *
 * The phone NUMBER is never seeded or copied — each organization adds its own
 * on the My Numbers page so two organizations never share a caller-ID.
 */
export async function seedTelephonyCredentialsForOrganization(organizationId: string): Promise<number> {
  const existing = await prisma.telephonyConfig.findMany({
    where: { organizationId },
    select: { provider: true }
  });
  if (existing.some((c) => c.provider === "plivo")) return 0;

  const platformOrgId = await getPlatformOrgId();

  // ─── Platform org (or none yet): bootstrap the Plivo account from env ────
  if (!platformOrgId || platformOrgId === organizationId) {
    if (!env.PLIVO_AUTH_ID || !env.PLIVO_AUTH_TOKEN) return 0;
    const config: TelephonyCredentialConfig = {
      authId: env.PLIVO_AUTH_ID,
      authToken: env.PLIVO_AUTH_TOKEN
    };
    await prisma.telephonyConfig.create({
      data: {
        organizationId,
        provider: "plivo",
        displayName: "Default (from .env)",
        credentialsEncrypted: encryptJson(config),
        defaultFromNumber: null,
        isDefault: true,
        status: "configured"
      }
    });
    console.log(`[Provisioner] Bootstrapped Plivo account from env for platform org ${organizationId}`);
    return 1;
  }

  // ─── Tenant org: copy the platform org's Plivo account (auth only) ───────
  const source = await prisma.telephonyConfig.findFirst({
    where: { organizationId: platformOrgId, provider: "plivo" },
    orderBy: [{ isDefault: "desc" }]
  });
  if (!source) return 0;

  await prisma.telephonyConfig.create({
    data: {
      organizationId,
      provider: "plivo",
      displayName: source.displayName,
      credentialsEncrypted: source.credentialsEncrypted,
      defaultFromNumber: null, // each org adds its own number in My Numbers
      isDefault: true,
      status: "configured"
    }
  });
  console.log(`[Provisioner] Copied Plivo account from platform org → ${organizationId}`);
  return 1;
}
