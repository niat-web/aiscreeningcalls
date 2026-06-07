import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  formatDuration,
  mapCall,
  mapCampaignSummary,
  type CampaignStudentCounts
} from "../utils/viewModels.js";
import { getOrgUsage } from "../utils/quota.js";
import { COST_PER_MINUTE, costFromSeconds, minutesFromSeconds, istMonthRange } from "../utils/billing.js";

export const dashboardRoutes = Router();

dashboardRoutes.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;

    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    // Midnight 29 days ago → 30 daily buckets (today inclusive) for the chart.
    const thirtyDaysAgo = new Date();
    thirtyDaysAgo.setHours(0, 0, 0, 0);
    thirtyDaysAgo.setDate(thirtyDaysAgo.getDate() - 29);

    // Run everything in ONE Promise.all — previously this endpoint waterfalled
    // 11+ DB round trips; now it's one parallel fan-out + a tiny followup for
    // student counts.
    const [
      totalCalls,
      completedCount,
      weekCalls,
      campaigns,
      recentCalls,
      completedAgg,
      volumeCalls,
      org,
      orgUsage
    ] = await Promise.all([
      prisma.call.count({ where: { organizationId } }),
      prisma.call.count({ where: { organizationId, status: "completed" } }),
      prisma.call.count({ where: { organizationId, startedAt: { gte: oneWeekAgo } } }),
      // Slim list of the 5 most recent campaigns — NO inline students[].
      // Counts are computed below in one groupBy.
      prisma.campaign.findMany({
        where: { organizationId },
        include: { agent: true },
        orderBy: { createdAt: "desc" },
        take: 5
      }),
      // 8 most recent calls. NO `turns` include — the dashboard card never
      // shows the transcript inline. Saved ~7 KB × 8 = ~56 KB per request
      // and a join to the CallTurn collection.
      prisma.call.findMany({
        where: { organizationId },
        include: { student: true, campaign: true, agent: true },
        orderBy: { startedAt: "desc" },
        take: 8
      }),
      prisma.call.aggregate({
        where: { organizationId, status: "completed" },
        _avg: { durationSeconds: true },
        _sum: { durationSeconds: true }
      }),
      // Last-7-days call volume: select only startedAt, then bucket in JS.
      // (For very high-volume orgs this could become a groupBy by day; at
      // hundreds of calls/week the select+bucket is faster than groupBy's
      // overhead.)
      prisma.call.findMany({
        where: { organizationId, startedAt: { gte: thirtyDaysAgo } },
        select: { startedAt: true }
      }),
      prisma.organization.findUnique({ where: { id: organizationId } }),
      getOrgUsage(organizationId)
    ]);

    // Derive spend from minutes (the per-call costEstimate column is never
    // populated, so the old sum was always 0). Same rate as the analytics cost
    // card so the two never disagree.
    const totalCost = costFromSeconds(completedAgg._sum.durationSeconds);
    const averageDuration =
      completedAgg._avg.durationSeconds == null
        ? null
        : Math.round(completedAgg._avg.durationSeconds);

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

    // Real last-30-days series for the "30 Days" chart range. Labelled by date
    // (e.g. "5 Jun") so the x-axis stays readable.
    const callVolume30 = Array.from({ length: 30 }, (_, index) => {
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      day.setDate(day.getDate() - (29 - index));
      const nextDay = new Date(day);
      nextDay.setDate(nextDay.getDate() + 1);
      return {
        day: new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short" }).format(day),
        value: volumeCalls.filter((c) => c.startedAt >= day && c.startedAt < nextDay).length
      };
    });

    // Student counts for the 5 dashboard-visible campaigns — one groupBy
    // instead of inlining every student of every campaign.
    const campaignIds = campaigns.map((c) => c.id);
    const grouped = campaignIds.length
      ? await prisma.student.groupBy({
          by: ["campaignId", "latestStatus"],
          where: { campaignId: { in: campaignIds } },
          _count: { _all: true }
        })
      : [];
    const countsByCampaign = new Map<string, CampaignStudentCounts>();
    for (const id of campaignIds) {
      countsByCampaign.set(id, { total: 0, completed: 0, failed: 0, pending: 0 });
    }
    for (const row of grouped) {
      const c = countsByCampaign.get(row.campaignId);
      if (!c) continue;
      const n = row._count._all;
      c.total += n;
      if (["completed", "timeout", "silence-timeout"].includes(row.latestStatus)) c.completed += n;
      else if (["failed", "no-answer", "busy"].includes(row.latestStatus)) c.failed += n;
    }
    for (const c of countsByCampaign.values()) {
      c.pending = Math.max(0, c.total - c.completed - c.failed);
    }

    const activeCampaignCount = campaigns.filter((c) => c.status === "active").length;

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
      callVolume30,
      activeCampaigns: campaigns.map((c) =>
        mapCampaignSummary(
          c,
          countsByCampaign.get(c.id) ?? { total: 0, completed: 0, failed: 0, pending: 0 }
        )
      ),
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

    // No `turns` include — the recent-calls card never renders transcripts
    // inline. Same fix as /api/calls list endpoint.
    const calls = await prisma.call.findMany({
      where: { organizationId },
      include: { student: true, campaign: true, agent: true },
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
    // Use IST (Asia/Kolkata) month boundaries, not the server's local/UTC
    // edges, so a late-night IST call lands in the month the org expects (and
    // matches the quota gate).
    const { start: monthStart, end: monthEnd } = istMonthRange(year, month);

    const monthWhere = { organizationId, startedAt: { gte: monthStart, lt: monthEnd } };
    const [
      placed,
      answered,
      completed,
      failed,
      noAnswer,
      rated,
      monthCallCount,
      monthDurationAgg,
      monthCompleted,
      monthNoAnswer,
      monthFailed
    ] = await Promise.all([
      prisma.call.count({ where: { organizationId } }),
      prisma.call.count({ where: { organizationId, answeredAt: { not: null } } }),
      prisma.call.count({ where: { organizationId, status: "completed" } }),
      prisma.call.count({ where: { organizationId, status: "failed" } }),
      prisma.call.count({ where: { organizationId, status: "no-answer" } }),
      prisma.call.count({ where: { organizationId, ratingStatus: "rated" } }),
      prisma.call.count({ where: monthWhere }),
      // Sum durations via aggregate instead of loading every call row into
      // memory. Previously: an org with 5000 calls this month meant 5000
      // rows shipped JUST to sum durations. Now: one indexed aggregate.
      prisma.call.aggregate({
        where: monthWhere,
        _sum: { durationSeconds: true }
      }),
      prisma.call.count({ where: { ...monthWhere, status: "completed" } }),
      prisma.call.count({ where: { ...monthWhere, status: "no-answer" } }),
      prisma.call.count({ where: { ...monthWhere, status: "failed" } })
    ]);

    // "Connected" = the candidate actually picked up (answeredAt is stamped on
    // pickup). Deriving it by subtraction previously counted queued / ringing /
    // in-progress / paused calls as connected, overstating the funnel.
    const connected = answered;
    const monthMinutes = minutesFromSeconds(monthDurationAgg._sum.durationSeconds);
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
        monthCalls: monthCallCount,
        monthMinutes,
        costPerCall: monthCallCount === 0 ? 0 : monthCost / monthCallCount
      },
      outcomes: { completed: monthCompleted, failed: monthFailed, noAnswer: monthNoAnswer }
    });
  })
);
