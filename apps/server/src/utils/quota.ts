import { prisma } from "../db/prisma.js";

export interface OrgUsage {
  agents: number;
  seats: number;
  monthMinutes: number;
}

// Current resource usage for an organization, used to enforce plan quotas.
export async function getOrgUsage(organizationId: string): Promise<OrgUsage> {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

  const [agents, seats, monthCalls] = await Promise.all([
    prisma.agent.count({ where: { organizationId } }),
    prisma.user.count({ where: { organizationId } }),
    prisma.call.findMany({
      where: { organizationId, startedAt: { gte: monthStart } },
      select: { durationSeconds: true }
    })
  ]);

  const monthMinutes = Math.round(
    monthCalls.reduce((s, c) => s + (c.durationSeconds ?? 0), 0) / 60
  );

  return { agents, seats, monthMinutes };
}

export interface QuotaCheck {
  ok: boolean;
  message?: string;
}

// Returns { ok: false, message } when adding one more of `resource` would
// exceed the organization's plan limit.
export async function checkQuota(
  organizationId: string,
  resource: "agents" | "seats"
): Promise<QuotaCheck> {
  const org = await prisma.organization.findUnique({ where: { id: organizationId } });
  if (!org) return { ok: false, message: "Organization not found." };

  if (org.status === "suspended") {
    return { ok: false, message: "This workspace is suspended. Contact your administrator." };
  }

  const usage = await getOrgUsage(organizationId);

  if (resource === "agents" && usage.agents >= org.maxAgents) {
    return {
      ok: false,
      message: `Agent limit reached (${org.maxAgents} on the ${org.plan} plan). Upgrade to add more.`
    };
  }
  if (resource === "seats" && usage.seats >= org.maxSeats) {
    return {
      ok: false,
      message: `Team seat limit reached (${org.maxSeats} on the ${org.plan} plan). Upgrade to add more.`
    };
  }

  return { ok: true };
}
