import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { minutesFromSeconds, costFromSeconds } from "../utils/billing.js";

export const analyticsRoutes = Router();

// ─── GET /api/analytics/overview ───────────────────────────────────────────
// Org-wide call + ratings analytics for the Analytics page. Optional filters:
//   ?agentId=<id>   scope to one agent
//   ?from=ISO&to=ISO   date range (omit both for all-time)
// Returns totals, status outcomes, duration "engagement" buckets (≤15s / ≤30s
// / 60s+), a per-agent breakdown table, and the 1–5 rating distribution.
// All read-only aggregates — no schema/behavior change.
analyticsRoutes.get(
  "/overview",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const agentId = req.query.agentId ? String(req.query.agentId) : undefined;

    const fromRaw = req.query.from ? new Date(String(req.query.from)) : undefined;
    const toRaw = req.query.to ? new Date(String(req.query.to)) : undefined;
    const from = fromRaw && !Number.isNaN(fromRaw.getTime()) ? fromRaw : undefined;
    const to = toRaw && !Number.isNaN(toRaw.getTime()) ? toRaw : undefined;

    // Base filter shared by every call query.
    const base: Record<string, unknown> = { organizationId };
    if (agentId) base.agentId = agentId;
    if (from || to) {
      base.startedAt = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
    }
    // "Connected" = the candidate actually picked up (answeredAt stamped).
    const connectedWhere = { ...base, answeredAt: { not: null } };
    const ratingWhere: Record<string, unknown> = {
      organizationId,
      ...(agentId ? { agentId } : {}),
      status: "rated",
      overallRating: { not: null },
      // Scope ratings to the SAME date window as every other metric. CallRating
      // has no startedAt of its own (only generatedAt), so we window through the
      // parent call's startedAt via the relation. This keeps the per-agent
      // Rated/Avg-rating columns and the rating distribution consistent with the
      // call-derived columns, and prevents phantom rows (an in-range rating
      // implies its call is in-range, so the agent row already exists).
      ...(from || to
        ? { call: { startedAt: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } }
        : {})
    };

    const [
      total,
      connected,
      completed,
      failed,
      noAnswer,
      busy,
      durAgg,
      ratedCount,
      ratingAvg,
      le15,
      le30,
      over60,
      statusGroups,
      agentStatusGroups,
      agentDurGroups,
      agentOver15,
      agentOver30,
      agentOver60,
      ratingByAgent,
      ratingScores,
      agents
    ] = await Promise.all([
      prisma.call.count({ where: base }),
      prisma.call.count({ where: connectedWhere }),
      prisma.call.count({ where: { ...base, status: "completed" } }),
      prisma.call.count({ where: { ...base, status: "failed" } }),
      prisma.call.count({ where: { ...base, status: "no-answer" } }),
      prisma.call.count({ where: { ...base, status: "busy" } }),
      prisma.call.aggregate({
        where: connectedWhere,
        _avg: { durationSeconds: true },
        _sum: { durationSeconds: true }
      }),
      prisma.call.count({ where: { ...base, ratingStatus: "rated" } }),
      prisma.callRating.aggregate({ where: ratingWhere, _avg: { overallRating: true } }),
      // Engagement buckets for the duration chart: calls that lasted up to
      // 15s / 30s (short / likely dropped) and 60s+ (real conversation).
      prisma.call.count({ where: { ...base, durationSeconds: { lte: 15 } } }),
      prisma.call.count({ where: { ...base, durationSeconds: { lte: 30 } } }),
      prisma.call.count({ where: { ...base, durationSeconds: { gte: 60 } } }),
      // Full status distribution (completed/failed/no-answer/busy/timeout/…).
      prisma.call.groupBy({ by: ["status"], where: base, _count: { _all: true } }),
      // Per-agent breakdown pieces.
      prisma.call.groupBy({ by: ["agentId", "status"], where: base, _count: { _all: true } }),
      prisma.call.groupBy({ by: ["agentId"], where: connectedWhere, _avg: { durationSeconds: true } }),
      prisma.call.groupBy({ by: ["agentId"], where: { ...base, durationSeconds: { gte: 15 } }, _count: { _all: true } }),
      prisma.call.groupBy({ by: ["agentId"], where: { ...base, durationSeconds: { gte: 30 } }, _count: { _all: true } }),
      prisma.call.groupBy({ by: ["agentId"], where: { ...base, durationSeconds: { gte: 60 } }, _count: { _all: true } }),
      prisma.callRating.groupBy({
        by: ["agentId"],
        where: ratingWhere,
        _avg: { overallRating: true },
        _count: { _all: true }
      }),
      prisma.callRating.findMany({ where: ratingWhere, select: { overallRating: true } }),
      prisma.agent.findMany({ where: { organizationId }, select: { id: true, name: true } })
    ]);

    const round2 = (n: number | null | undefined) =>
      n == null ? null : Math.round(n * 100) / 100;

    // ── Per-agent table ──────────────────────────────────────────────────
    const nameById = new Map(agents.map((a) => [a.id, a.name]));
    type AgentRow = {
      agentId: string | null;
      agentName: string;
      total: number;
      completed: number;
      failed: number;
      noAnswer: number;
      avgDurationSeconds: number | null;
      over15: number;
      over30: number;
      over60: number;
      rated: number;
      avgRating: number | null;
    };
    const byAgent = new Map<string, AgentRow>();
    const keyOf = (id: string | null) => id ?? "__unassigned__";
    const ensure = (id: string | null): AgentRow => {
      const k = keyOf(id);
      let row = byAgent.get(k);
      if (!row) {
        row = {
          agentId: id,
          agentName: id ? nameById.get(id) ?? "—" : "Unassigned",
          total: 0,
          completed: 0,
          failed: 0,
          noAnswer: 0,
          avgDurationSeconds: null,
          over15: 0,
          over30: 0,
          over60: 0,
          rated: 0,
          avgRating: null
        };
        byAgent.set(k, row);
      }
      return row;
    };

    for (const g of agentStatusGroups) {
      const row = ensure(g.agentId);
      const n = g._count._all;
      row.total += n;
      if (g.status === "completed") row.completed += n;
      else if (g.status === "failed") row.failed += n;
      else if (g.status === "no-answer") row.noAnswer += n;
    }
    for (const g of agentDurGroups) ensure(g.agentId).avgDurationSeconds =
      g._avg.durationSeconds == null ? null : Math.round(g._avg.durationSeconds);
    for (const g of agentOver15) ensure(g.agentId).over15 = g._count._all;
    for (const g of agentOver30) ensure(g.agentId).over30 = g._count._all;
    for (const g of agentOver60) ensure(g.agentId).over60 = g._count._all;
    for (const g of ratingByAgent) {
      const row = ensure(g.agentId);
      row.rated = g._count._all;
      row.avgRating = round2(g._avg.overallRating);
    }

    const perAgent = Array.from(byAgent.values()).sort((a, b) => b.total - a.total);

    // ── Status outcomes (for the breakdown chart) ────────────────────────
    const outcomes = statusGroups
      .map((g) => ({
        status: g.status,
        count: g._count._all,
        pct: total === 0 ? 0 : Math.round((g._count._all / total) * 100)
      }))
      .sort((a, b) => b.count - a.count);

    // ── Rating distribution 1–5 ──────────────────────────────────────────
    const ratingDistribution = [1, 2, 3, 4, 5].map((bucket) => ({
      bucket,
      count: ratingScores.filter((r) => Math.round(r.overallRating ?? 0) === bucket).length
    }));

    const totalSeconds = durAgg._sum.durationSeconds ?? 0;

    res.json({
      range: {
        from: from ? from.toISOString() : null,
        to: to ? to.toISOString() : null
      },
      totals: {
        total,
        connected,
        connectedPct: total === 0 ? 0 : Math.round((connected / total) * 100),
        completed,
        completedPct: total === 0 ? 0 : Math.round((completed / total) * 100),
        failed,
        noAnswer,
        busy,
        avgDurationSeconds:
          durAgg._avg.durationSeconds == null ? null : Math.round(durAgg._avg.durationSeconds),
        totalMinutes: minutesFromSeconds(totalSeconds),
        totalCost: costFromSeconds(totalSeconds),
        rated: ratedCount,
        avgRating: round2(ratingAvg._avg.overallRating)
      },
      // Engagement buckets for the duration chart: ≤15s and ≤30s (bounded,
      // so ≤15 is a subset of ≤30) plus 60s+ (real conversation).
      durationBuckets: { le15, le30, over60 },
      outcomes,
      perAgent,
      ratingDistribution
    });
  })
);
