import { prisma } from "../../db/prisma.js";

/**
 * Keep an organization's default Plivo telephony config in sync with the
 * outbound number it has chosen on the Phone Numbers page.
 *
 * Every organization has its OWN distinct phone number — numbers are never
 * shared or copied between organizations (only the Plivo auth account is).
 * This helper simply mirrors the org's chosen number onto its telephony
 * config so the agent-builder telephony badge, the Telephony readiness
 * check, and outbound call placement all read one consistent value.
 *
 * Call it after any change to the org's PhoneNumber rows.
 */
export async function syncOrgOutboundNumber(organizationId: string): Promise<void> {
  const telephony = await prisma.telephonyConfig.findFirst({
    where: { organizationId, provider: "plivo" },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }]
  });
  // No Plivo account for this org yet — nothing to sync onto.
  if (!telephony) return;

  // The org's preferred outbound number: an active number flagged as the
  // default outbound, otherwise the oldest active number.
  const chosen = await prisma.phoneNumber.findFirst({
    where: { organizationId, provider: "plivo", isActive: true },
    orderBy: [{ isDefaultOutbound: "desc" }, { createdAt: "asc" }]
  });
  const nextNumber = chosen?.phoneNumber ?? null;

  if (telephony.defaultFromNumber === nextNumber) return;
  await prisma.telephonyConfig.update({
    where: { id: telephony.id },
    data: { defaultFromNumber: nextNumber }
  });
}
