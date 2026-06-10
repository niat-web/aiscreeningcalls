import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getOrgUsage } from "../utils/quota.js";
import { COST_PER_MINUTE, computeOrgBalance, istMonthStart } from "../utils/billing.js";

export const walletRoutes = Router();

// ₹ charged to an organization per call-minute (the enterprise selling rate).
// Single source of truth lives in billing.ts so every surface stays in sync.
export const WALLET_RATE_PER_MIN = COST_PER_MINUTE;

/**
 * GET /api/wallet — the current organization's balance.
 *
 *   amountPaid = (plan's monthly minute allowance × rate) + super-admin top-ups
 *   spent      = minutes used this month × rate
 *   balance    = amountPaid − spent
 *
 * Recomputed on every request, so refreshing the page reflects calls made
 * since the last load. Available to every org role.
 */
walletRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const [org, usage] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: orgId },
        select: { walletCredits: true, monthlyMinuteLimit: true }
      }),
      getOrgUsage(orgId)
    ]);

    const rate = WALLET_RATE_PER_MIN;
    const minutesLimit = org?.monthlyMinuteLimit ?? 0;
    const walletCredits = org?.walletCredits ?? 0;

    // Single source of truth shared with the quota gate, so the balance shown
    // here can never drift from what dialing is actually gated on.
    const { amountPaid, spentMinutes, spent, balance } = computeOrgBalance(
      { monthlyMinuteLimit: minutesLimit, walletCredits },
      usage.monthSeconds
    );

    res.json({
      walletCredits,
      amountPaid,
      minutesUsed: spentMinutes,
      minutesLimit,
      ratePerMin: rate,
      spent,
      balance,
      currency: "INR"
    });
  })
);

/**
 * GET /api/wallet/usage — F8: a billing/usage breakdown for the org's billing
 * page. Wallet balance burn-down, this-month minutes/cost, spend per agent and
 * per campaign, a projected days-remaining at the current burn rate, and a
 * low-balance flag. All DB-side aggregates.
 */
walletRoutes.get(
  "/usage",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const rate = WALLET_RATE_PER_MIN;
    const monthStart = istMonthStart();

    const [org, usage, byAgentGroups, byCampaignGroups] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: orgId },
        select: { walletCredits: true, monthlyMinuteLimit: true }
      }),
      getOrgUsage(orgId),
      prisma.call.groupBy({
        by: ["agentId"],
        where: { organizationId: orgId, startedAt: { gte: monthStart } },
        _sum: { durationSeconds: true }
      }),
      prisma.call.groupBy({
        by: ["campaignId"],
        where: { organizationId: orgId, startedAt: { gte: monthStart } },
        _sum: { durationSeconds: true }
      })
    ]);

    const minutesLimit = org?.monthlyMinuteLimit ?? 0;
    const walletCredits = org?.walletCredits ?? 0;
    // Same shared computation as the quota gate — no drift.
    const { amountPaid, spentMinutes: minutesUsed, spent, balance } = computeOrgBalance(
      { monthlyMinuteLimit: minutesLimit, walletCredits },
      usage.monthSeconds
    );

    const agentIds = byAgentGroups.map((g) => g.agentId).filter((id): id is string => !!id);
    const campaignIds = byCampaignGroups.map((g) => g.campaignId).filter((id): id is string => !!id);
    const [agents, campaigns] = await Promise.all([
      agentIds.length ? prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } }) : [],
      campaignIds.length ? prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true } }) : []
    ]);
    const agentName = new Map(agents.map((a) => [a.id, a.name]));
    const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));

    const byAgent = byAgentGroups
      .map((g) => {
        const minutes = Math.round((g._sum.durationSeconds ?? 0) / 60);
        return {
          agentId: g.agentId,
          name: g.agentId ? agentName.get(g.agentId) ?? "—" : "Unassigned",
          minutes,
          cost: minutes * rate
        };
      })
      .sort((a, b) => b.minutes - a.minutes);

    const byCampaign = byCampaignGroups
      .filter((g) => g.campaignId)
      .map((g) => {
        const minutes = Math.round((g._sum.durationSeconds ?? 0) / 60);
        return {
          campaignId: g.campaignId,
          name: g.campaignId ? campaignName.get(g.campaignId) ?? "—" : "—",
          minutes,
          cost: minutes * rate
        };
      })
      .sort((a, b) => b.minutes - a.minutes);

    // Projected runway: at the current average daily burn, days until balance
    // reaches zero. Null when nothing has been spent yet.
    const dayOfMonth = Math.max(
      1,
      Math.ceil((Date.now() - monthStart.getTime()) / (24 * 60 * 60 * 1000))
    );
    const dailySpend = spent / dayOfMonth;
    const projectedDaysRemaining = dailySpend > 0 ? Math.floor(Math.max(0, balance) / dailySpend) : null;
    const lowBalance = amountPaid > 0 && balance / amountPaid < 0.15;

    res.json({
      currency: "INR",
      ratePerMin: rate,
      walletCredits,
      amountPaid,
      spent,
      balance,
      minutesUsed,
      minutesLimit,
      byAgent,
      byCampaign,
      projectedDaysRemaining,
      lowBalance,
      monthStart: monthStart.toISOString()
    });
  })
);

/**
 * POST /api/wallet/fund-request — submit an "Add more funds" request.
 * Always made by a logged-in org user, so it is recorded as an existing-org
 * top-up (source = "add_more_funds") with the organization attached. A
 * super-admin reviews it on the Responses page and credits the wallet.
 */
const fundRequestSchema = z.object({
  name: z.string().trim().min(1).max(120),
  email: z.string().trim().email(),
  phone: z.string().trim().max(40).optional(),
  requestedAmount: z.coerce.number().min(0).max(10_000_000).optional(),
  message: z.string().trim().max(2000).optional()
});

walletRoutes.post(
  "/fund-request",
  asyncHandler(async (req, res) => {
    const parsed = fundRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "A name and a valid email are required." });
      return;
    }
    const orgId = req.auth!.organizationId;
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { name: true }
    });

    await prisma.leadResponse.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        company: org?.name ?? null,
        message: parsed.data.message || null,
        phone: parsed.data.phone || null,
        source: "add_more_funds",
        organizationId: orgId,
        requestedAmount: parsed.data.requestedAmount ?? null
      }
    });

    res.status(201).json({ message: "Thanks — our team will reach out within one business day." });
  })
);
