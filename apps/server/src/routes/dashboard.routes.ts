import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { formatDuration, mapCall, mapCampaign } from "../utils/viewModels.js";
import { getOrgUsage } from "../utils/quota.js";

export const dashboardRoutes = Router();

dashboardRoutes.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

    const [totalCalls, completedCount, weekCalls, campaigns, recentCalls] = await Promise.all([
      prisma.call.count({ where: { organizationId } }),
      prisma.call.count({ where: { organizationId, status: "completed" } }),
      prisma.call.count({ where: { organizationId, startedAt: { gte: oneWeekAgo } } }),
      prisma.campaign.findMany({
        where: { organizationId },
        include: { agent: true, students: true },
        orderBy: { createdAt: "desc" },
        take: 5
      }),
      prisma.call.findMany({
        where: { organizationId },
        include: { student: true, campaign: true, agent: true, turns: { orderBy: { sequence: "asc" } } },
        orderBy: { startedAt: "desc" },
        take: 8
      })
    ]);

    // Avg duration / total cost: DB aggregate over ALL completed calls
    // (no 1000-row truncation, no skewed averages).
    const completedAgg = await prisma.call.aggregate({
      where: { organizationId, status: "completed" },
      _avg: { durationSeconds: true },
      _sum: { costEstimate: true }
    });
    const totalCost = completedAgg._sum.costEstimate ?? 0;
    const averageDuration =
      completedAgg._avg.durationSeconds == null
        ? null
        : Math.round(completedAgg._avg.durationSeconds);

    // Call volume: use DB counts per day (bounded)
    const volumeCalls = await prisma.call.findMany({
      where: { organizationId, startedAt: { gte: oneWeekAgo } },
      select: { startedAt: true }
    });
    const callVolume = Array.from({ length: 7 }, (_, index) => {
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - (6 - index));
      const nextDay = new Date(day);
      nextDay.setDate(nextDay.getDate() + 1);
      return {
        day: new Intl.DateTimeFormat("en-IN", { weekday: "short" }).format(day),
        value: volumeCalls.filter((c) => c.startedAt >= day && c.startedAt < nextDay).length
      };
    });

    const activeCampaignCount = campaigns.filter((c) => c.status === "active").length;

    // Plan & minute usage — surfaced so every role sees the quota banner.
    const [org, orgUsage] = await Promise.all([
      prisma.organization.findUnique({ where: { id: organizationId } }),
      getOrgUsage(organizationId)
    ]);

    res.json({
      plan: org?.plan ?? "starter",
      limits: {
        maxAgents: org?.maxAgents ?? 0,
        maxSeats: org?.maxSeats ?? 0,
        monthlyMinuteLimit: org?.monthlyMinuteLimit ?? 0,
        maxConcurrentCalls: org?.maxConcurrentCalls ?? 0
      },
      usage: {
        agents: orgUsage.agents,
        seats: orgUsage.seats,
        monthMinutes: orgUsage.monthMinutes
      },
      stats: [
        {
          label: "Total Calls",
          value: totalCalls.toLocaleString("en-IN"),
          change: `${completedCount.toLocaleString("en-IN")} completed`
        },
        {
          label: "Completion Rate",
          value: totalCalls === 0 ? "0%" : `${Math.round((completedCount / totalCalls) * 100)}%`,
          change: `${activeCampaignCount} active campaigns`
        },
        {
          label: "Avg Duration",
          value: formatDuration(averageDuration),
          change: "Across completed calls"
        },
        {
          label: "Calls This Week",
          value: weekCalls.toLocaleString("en-IN"),
          change: "Rolling 7 day window"
        }
      ],
      totalCost,
      callVolume,
      activeCampaigns: campaigns.map(mapCampaign),
      recentCalls: recentCalls.map(mapCall)
    });
  })
);

dashboardRoutes.get(
  "/call-volume",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    // Bounded: only the last 7 days of calls, not the whole history.
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setHours(0, 0, 0, 0);
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 6);

    const calls = await prisma.call.findMany({
      where: { organizationId, startedAt: { gte: sevenDaysAgo } },
      select: { startedAt: true }
    });

    const data = Array.from({ length: 7 }, (_, index) => {
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - (6 - index));

      const nextDay = new Date(day);
      nextDay.setDate(nextDay.getDate() + 1);

      return {
        day: new Intl.DateTimeFormat("en-IN", { weekday: "short" }).format(day),
        value: calls.filter((call: { startedAt: Date }) => call.startedAt >= day && call.startedAt < nextDay).length
      };
    });

    res.json(data);
  })
);

dashboardRoutes.get(
  "/status-breakdown",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    // Three count queries instead of loading every call row.
    const [completed, noAnswer, failed] = await Promise.all([
      prisma.call.count({ where: { organizationId, status: "completed" } }),
      prisma.call.count({ where: { organizationId, status: "no-answer" } }),
      prisma.call.count({ where: { organizationId, status: "failed" } })
    ]);

    res.json({ completed, noAnswer, failed });
  })
);

dashboardRoutes.get(
  "/recent-calls",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    const calls = await prisma.call.findMany({
      where: { organizationId },
      include: {
        student: true,
        campaign: true,
        agent: true,
        turns: {
          orderBy: { sequence: "asc" }
        }
      },
      orderBy: { startedAt: "desc" },
      take: 8
    });

    res.json(calls.map(mapCall));
  })
);

// ─── Analytics: screening funnel + monthly cost ────────────────────────────────
dashboardRoutes.get(
  "/analytics",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const now = new Date();

    // The Cost card can be viewed for any month/year via ?month=0-11&year=YYYY.
    // Falls back to the current month when params are missing or invalid.
    const yearParam = Number.parseInt(String(req.query.year), 10);
    const monthParam = Number.parseInt(String(req.query.month), 10);
    const year = Number.isInteger(yearParam) ? yearParam : now.getFullYear();
    const month =
      Number.isInteger(monthParam) && monthParam >= 0 && monthParam <= 11
        ? monthParam
        : now.getMonth();
    const monthStart = new Date(year, month, 1);
    const monthEnd = new Date(year, month + 1, 1);

    const [placed, completed, failed, noAnswer, rated, monthCalls] = await Promise.all([
      prisma.call.count({ where: { organizationId } }),
      prisma.call.count({ where: { organizationId, status: "completed" } }),
      prisma.call.count({ where: { organizationId, status: "failed" } }),
      prisma.call.count({ where: { organizationId, status: "no-answer" } }),
      prisma.call.count({ where: { organizationId, ratingStatus: "rated" } }),
      prisma.call.findMany({
        where: { organizationId, startedAt: { gte: monthStart, lt: monthEnd } },
        select: { costEstimate: true, durationSeconds: true, status: true }
      })
    ]);

    // Outcome breakdown scoped to THIS month, so the Cost card footer
    // matches the "calls / minutes / spent" figures above it (those are
    // all month-only). The funnel above still uses all-time counts.
    const monthCompleted = monthCalls.filter((c) => c.status === "completed").length;
    const monthNoAnswer = monthCalls.filter((c) => c.status === "no-answer").length;
    const monthFailed = monthCalls.filter((c) => c.status === "failed").length;

    // "Connected" = the candidate picked up — everything except dial-time failures.
    const connected = Math.max(0, placed - failed - noAnswer);
    const monthMinutes = Math.round(
      monthCalls.reduce((s, c) => s + (c.durationSeconds ?? 0), 0) / 60
    );
    // Cost = minutes used × ₹6/min (the per-minute rate). The per-call
    // costEstimate field is unreliable/zero, so derive spend from minutes.
    const COST_PER_MINUTE = 6;
    const monthCost = monthMinutes * COST_PER_MINUTE;

    const rate = (n: number) => (placed === 0 ? 0 : Math.round((n / placed) * 100));

    res.json({
      funnel: [
        { stage: "Placed", count: placed, pct: 100 },
        { stage: "Connected", count: connected, pct: rate(connected) },
        { stage: "Completed", count: completed, pct: rate(completed) },
        { stage: "Rated", count: rated, pct: rate(rated) }
      ],
      cost: {
        monthLabel: new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric" }).format(monthStart),
        monthCost,
        monthCalls: monthCalls.length,
        monthMinutes,
        costPerCall: monthCalls.length === 0 ? 0 : monthCost / monthCalls.length
      },
      outcomes: { completed: monthCompleted, failed: monthFailed, noAnswer: monthNoAnswer }
    });
  })
);
