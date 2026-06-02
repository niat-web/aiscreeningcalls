import { prisma } from "../db/prisma.js";
import { istMonthStart } from "./billing.js";

export interface OrgUsage {
  agents: number;
  seats: number;
  monthMinutes: number;
}

// Current resource usage for an organization, used to enforce plan quotas.
export async function getOrgUsage(organizationId: string): Promise<OrgUsage> {
  // IST month boundary (org operates in IST, server in UTC) so usage resets at
  // the right local midnight and matches the analytics cost card.
  const monthStart = istMonthStart();

  // Aggregate the duration sum on the database side instead of loading every
  // call row into Node memory. Previously: an org with 5000 calls this month
  // shipped 5000 records over the wire JUST to .reduce() them. Now: one
  // indexed aggregate.
  const [agents, seats, durationAgg] = await Promise.all([
    prisma.agent.count({ where: { organizationId } }),
    prisma.user.count({ where: { organizationId } }),
    prisma.call.aggregate({
      where: { organizationId, startedAt: { gte: monthStart } },
      _sum: { durationSeconds: true }
    })
  ]);

  const monthMinutes = Math.round((durationAgg._sum.durationSeconds ?? 0) / 60);

  return { agents, seats, monthMinutes };
}

export interface QuotaCheck {
  ok: boolean;
  message?: string;
}

// Returns { ok: false, message } when adding one more of `resource` would
// exceed the organization's plan limit.
//
// "minutes" is the hard cap that gates call placement: once the org has used
// up its monthly minute allowance, no new calls (test, campaign or batch) may
// be queued until the plan is upgraded or more credits are added.
export async function checkQuota(
  organizationId: string,
  resource: "agents" | "seats" | "minutes"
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
  if (
    resource === "minutes" &&
    org.monthlyMinuteLimit > 0 &&
    usage.monthMinutes >= org.monthlyMinuteLimit
  ) {
    return {
      ok: false,
      message:
        `You've used all ${org.monthlyMinuteLimit.toLocaleString("en-IN")} minutes on the ` +
        `${org.plan} plan this month. Upgrade your plan or add more credits to continue placing calls.`
    };
  }

  return { ok: true };
}
