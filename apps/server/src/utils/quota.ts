import { prisma } from "../db/prisma.js";
import { computeOrgBalance, istMonthStart, minutesFromSeconds } from "./billing.js";

export interface OrgUsage {
  agents: number;
  seats: number;
  monthMinutes: number;
  monthSeconds: number;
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

  const monthSeconds = durationAgg._sum.durationSeconds ?? 0;
  // minutesFromSeconds = the single billing rounding policy (ceil) so the
  // gate, wallet and invoices all agree on billed minutes.
  const monthMinutes = minutesFromSeconds(monthSeconds);

  return { agents, seats, monthMinutes, monthSeconds };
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
  if (resource === "minutes") {
    // Balance-aware gate: wallet top-ups extend the plan's minute allowance
    // (effectiveMinuteAllowance), so paid-for credits are actually dialable.
    const { amountPaid, spent, effectiveMinuteAllowance } = computeOrgBalance(org, usage.monthSeconds);

    if (org.monthlyMinuteLimit === 0) {
      // monthlyMinuteLimit === 0 keeps its "unlimited" semantics — EXCEPT for
      // wallet-only orgs, whose finite prepaid balance must not overspend.
      if ((org.walletCredits ?? 0) > 0 && spent >= amountPaid) {
        return {
          ok: false,
          message:
            "You've used your entire prepaid balance this month. " +
            "Add more credits to continue placing calls."
        };
      }
    } else if (usage.monthMinutes >= effectiveMinuteAllowance) {
      return {
        ok: false,
        message:
          `You've used all ${effectiveMinuteAllowance.toLocaleString("en-IN")} minutes on the ` +
          `${org.plan} plan this month. Upgrade your plan or add more credits to continue placing calls.`
      };
    }
  }

  return { ok: true };
}
