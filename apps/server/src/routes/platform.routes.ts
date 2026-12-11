import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { getPlatformConfig, invalidatePlatformConfigCache } from "../utils/platformConfig.js";
import { clampInactivityDays } from "../utils/agentActivity.js";
import { RATING_MODEL_OPTIONS, resolveRatingModel, isRatingModelId } from "../services/rating/ratingModels.js";
import { env } from "../config/env.js";
import { seedTelephonyCredentialsForOrganization } from "../services/credentials/EnvCredentialSeeder.js";
import { syncOrgOutboundNumber } from "../services/telephony/numberSync.js";
import { googleSheetsService } from "../services/google/GoogleSheetsService.js";
import {
  COST_PER_MINUTE,
  istMonthStart,
  istRangeForPeriod,
  minutesFromSeconds,
  type UsagePeriod
} from "../utils/billing.js";

export const platformRoutes = Router();

// ─── Tiny in-memory TTL cache (60s) for the heavy super-admin list views ─────
// GET /organizations and GET /org-stats aggregate calls across EVERY org; the
// platform dashboard polls them. A short TTL collapses repeat hits — staleness
// of up to a minute is fine for these read-only overviews (no invalidation
// needed, entries simply expire).
const PLATFORM_CACHE_TTL_MS = 60_000;
const platformCache = new Map<string, { at: number; payload: unknown }>();

function cacheGet<T>(key: string): T | null {
  const hit = platformCache.get(key);
  if (!hit || Date.now() - hit.at > PLATFORM_CACHE_TTL_MS) {
    platformCache.delete(key);
    return null;
  }
  return hit.payload as T;
}

function cacheSet(key: string, payload: unknown): void {
  platformCache.set(key, { at: Date.now(), payload });
}

// Drop cached list snapshots after any write (org create/update/delete, wallet,
// admin changes). Without this a saved edit keeps returning the pre-edit cached
// list for up to the 60s TTL, so the UI shows the OLD values right after Save
// (e.g. a deselected pacing agent reappears). Clears every list-view cache key
// because a single org change affects the org list, org-stats, and any derived
// snapshot. Note: each machine has its OWN in-memory cache, so a peer machine
// can still serve a stale copy for up to the TTL — the frontend also updates its
// React Query cache from the PATCH response so the editing user sees it instantly.
function invalidatePlatformCache(): void {
  platformCache.clear();
}

// ─── List every organization with usage stats ────────────────────────────────
platformRoutes.get(
  "/organizations",
  asyncHandler(async (_req, res) => {
    const cached = cacheGet<unknown[]>("organizations");
    if (cached) {
      res.json(cached);
      return;
    }

    const monthStart = istMonthStart();

    const [orgs, usage, admins] = await Promise.all([
      prisma.organization.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { users: true, agents: true } } }
      }),
      // DB-side aggregate — previously this loaded EVERY call across ALL orgs
      // for the month into Node memory just to sum durations in a JS Map.
      prisma.call.groupBy({
        by: ["organizationId"],
        where: { startedAt: { gte: monthStart } },
        _sum: { durationSeconds: true }
      }),
      // The primary admin is the earliest-created admin user in each org —
      // the account created alongside the organization.
      prisma.user.findMany({
        where: { role: "admin" },
        orderBy: { createdAt: "asc" },
        select: { organizationId: true, name: true, email: true }
      })
    ]);

    // org → total seconds this month (Map values are seconds, as before).
    const minutesByOrg = new Map<string, number>();
    for (const row of usage) {
      minutesByOrg.set(row.organizationId, row._sum.durationSeconds ?? 0);
    }

    // First admin seen per org (admins are already sorted oldest-first).
    const primaryAdminByOrg = new Map<string, { name: string; email: string }>();
    for (const admin of admins) {
      if (!primaryAdminByOrg.has(admin.organizationId)) {
        primaryAdminByOrg.set(admin.organizationId, { name: admin.name, email: admin.email });
      }
    }

    const payload = orgs.map((org) => ({
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: org.plan,
      status: org.status,
      revenuePaid: org.revenuePaid ?? false,
      primaryAdmin: primaryAdminByOrg.get(org.id) ?? null,
      createdAt: org.createdAt.toISOString(),
      limits: {
        maxAgents: org.maxAgents,
        maxSeats: org.maxSeats,
        monthlyMinuteLimit: org.monthlyMinuteLimit,
        maxConcurrentCalls: org.maxConcurrentCalls,
        announcementCallGapSeconds: org.announcementCallGapSeconds ?? 0,
        announcementMaxConcurrentCalls: org.announcementMaxConcurrentCalls ?? 0,
        announcementPacedAgentIds: org.announcementPacedAgentIds ?? []
      },
      usage: {
        seats: org._count.users,
        agents: org._count.agents,
        monthMinutes: Math.round((minutesByOrg.get(org.id) ?? 0) / 60)
      }
    }));
    cacheSet("organizations", payload);
    res.json(payload);
  })
);

// ─── All Calls — cross-org call list (super-admin) ───────────────────────────
// Every call across EVERY organization, paginated, with the org name, agent
// name, candidate details, the source (batch / campaign / test call), and the
// status. Optional ?search= filters candidate name/phone/email; ?status=
// filters by call status. Names are resolved in bulk (org/agent/campaign/batch
// lookups) to avoid N+1 queries.
platformRoutes.get(
  "/calls",
  asyncHandler(async (req, res) => {
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit ?? "25"), 10) || 25));
    const skip = (page - 1) * limit;
    const search = String(req.query.search ?? "").trim();
    const status = String(req.query.status ?? "").trim();
    // Multi-select filters — comma-separated id lists from the org / agent
    // dropdowns. Empty / absent = no filter (all).
    const filterOrgIds = String(req.query.orgIds ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const filterAgentIds = String(req.query.agentIds ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (filterOrgIds.length > 0) where.organizationId = { in: filterOrgIds };
    if (filterAgentIds.length > 0) where.agentId = { in: filterAgentIds };
    if (search) {
      where.OR = [
        { targetName: { contains: search, mode: "insensitive" } },
        { targetPhone: { contains: search, mode: "insensitive" } },
        { targetEmail: { contains: search, mode: "insensitive" } }
      ];
    }

    const [calls, total] = await Promise.all([
      prisma.call.findMany({
        where,
        orderBy: { startedAt: "desc" },
        skip,
        take: limit,
        select: {
          id: true,
          organizationId: true,
          agentId: true,
          campaignId: true,
          batchId: true,
          targetName: true,
          targetPhone: true,
          targetEmail: true,
          status: true,
          durationSeconds: true,
          startedAt: true
        }
      }),
      prisma.call.count({ where })
    ]);

    // Resolve display names in bulk from the ids present on this page only.
    const orgIds = [...new Set(calls.map((c) => c.organizationId))];
    const agentIds = [...new Set(calls.map((c) => c.agentId).filter(Boolean) as string[])];
    const campaignIds = [...new Set(calls.map((c) => c.campaignId).filter(Boolean) as string[])];
    const batchIds = [...new Set(calls.map((c) => c.batchId).filter(Boolean) as string[])];

    const [orgs, agents, campaigns, batches] = await Promise.all([
      prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }),
      prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } }),
      prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true } }),
      prisma.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, name: true } })
    ]);
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    const agentName = new Map(agents.map((a) => [a.id, a.name]));
    const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));
    const batchName = new Map(batches.map((b) => [b.id, b.name]));

    const rows = calls.map((c) => {
      // Source: a campaign or batch name when linked; otherwise it's a manual
      // dial / test call.
      let sourceType: "campaign" | "batch" | "test";
      let sourceName: string;
      if (c.campaignId) {
        sourceType = "campaign";
        sourceName = campaignName.get(c.campaignId) ?? "Campaign";
      } else if (c.batchId) {
        sourceType = "batch";
        sourceName = batchName.get(c.batchId) ?? "Batch";
      } else {
        sourceType = "test";
        sourceName = "Test call";
      }
      return {
        id: c.id,
        organizationName: orgName.get(c.organizationId) ?? "—",
        agentName: c.agentId ? agentName.get(c.agentId) ?? "—" : "—",
        candidateName: c.targetName ?? "—",
        phone: c.targetPhone ?? "—",
        email: c.targetEmail ?? "—",
        sourceType,
        sourceName,
        status: c.status,
        durationSeconds: c.durationSeconds ?? null,
        startedAt: c.startedAt.toISOString()
      };
    });

    res.json({ rows, total, page, limit });
  })
);

// ─── All Calls CSV export (super-admin) ──────────────────────────────────────
// Same filters as GET /calls (search / status / orgIds / agentIds) but returns
// EVERY matching row (capped) as a downloadable CSV instead of one page.
const CALLS_EXPORT_CAP = 20_000;

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  // Quote when the value contains a delimiter/quote/newline; double inner quotes.
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

platformRoutes.get(
  "/calls/export",
  asyncHandler(async (req, res) => {
    const search = String(req.query.search ?? "").trim();
    const status = String(req.query.status ?? "").trim();
    const filterOrgIds = String(req.query.orgIds ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const filterAgentIds = String(req.query.agentIds ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const where: Record<string, unknown> = {};
    if (status) where.status = status;
    if (filterOrgIds.length > 0) where.organizationId = { in: filterOrgIds };
    if (filterAgentIds.length > 0) where.agentId = { in: filterAgentIds };
    if (search) {
      where.OR = [
        { targetName: { contains: search, mode: "insensitive" } },
        { targetPhone: { contains: search, mode: "insensitive" } },
        { targetEmail: { contains: search, mode: "insensitive" } }
      ];
    }

    const calls = await prisma.call.findMany({
      where,
      orderBy: { startedAt: "desc" },
      take: CALLS_EXPORT_CAP,
      select: {
        id: true,
        organizationId: true,
        agentId: true,
        campaignId: true,
        batchId: true,
        targetName: true,
        targetPhone: true,
        targetEmail: true,
        status: true,
        durationSeconds: true,
        startedAt: true
      }
    });

    // Bulk name resolution — same approach as the list route (no N+1).
    const orgIds = [...new Set(calls.map((c) => c.organizationId))];
    const agentIds = [...new Set(calls.map((c) => c.agentId).filter(Boolean) as string[])];
    const campaignIds = [...new Set(calls.map((c) => c.campaignId).filter(Boolean) as string[])];
    const batchIds = [...new Set(calls.map((c) => c.batchId).filter(Boolean) as string[])];
    const [orgs, agents, campaigns, batches] = await Promise.all([
      prisma.organization.findMany({ where: { id: { in: orgIds } }, select: { id: true, name: true } }),
      prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } }),
      prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true } }),
      prisma.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, name: true } })
    ]);
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    const agentName = new Map(agents.map((a) => [a.id, a.name]));
    const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));
    const batchName = new Map(batches.map((b) => [b.id, b.name]));

    // Public candidate-report base URL. Prefer the browser's own origin (sent as
    // the Origin/Referer header) so exported links point at the same host the
    // super-admin is on (e.g. https://veytrix.dpdns.org). Fall back to the API
    // host if neither header is present.
    const originHeader = req.get("origin") || "";
    let appOrigin = originHeader.replace(/\/+$/, "");
    if (!appOrigin) {
      const ref = req.get("referer") || "";
      try {
        if (ref) appOrigin = new URL(ref).origin;
      } catch {
        /* ignore malformed referer */
      }
    }
    if (!appOrigin) {
      appOrigin = `${req.protocol}://${req.get("host") ?? ""}`.replace(/\/+$/, "");
    }

    const header = "Organization,Agent,Candidate,Mobile,Email,Source Type,Source Name,Status,Duration (s),Started At,Report";
    const lines = calls.map((c) => {
      let sourceType = "test";
      let sourceName = "Test call";
      if (c.campaignId) {
        sourceType = "campaign";
        sourceName = campaignName.get(c.campaignId) ?? "Campaign";
      } else if (c.batchId) {
        sourceType = "batch";
        sourceName = batchName.get(c.batchId) ?? "Batch";
      }
      return [
        csvCell(orgName.get(c.organizationId) ?? ""),
        csvCell(c.agentId ? agentName.get(c.agentId) ?? "" : ""),
        csvCell(c.targetName ?? ""),
        csvCell(c.targetPhone ?? ""),
        csvCell(c.targetEmail ?? ""),
        csvCell(sourceType),
        csvCell(sourceName),
        csvCell(c.status),
        csvCell(c.durationSeconds ?? ""),
        csvCell(c.startedAt.toISOString()),
        csvCell(`${appOrigin}/report/${c.id}`)
      ].join(",");
    });

    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="all-calls-${new Date().toISOString().slice(0, 10)}.csv"`);
    res.send([header, ...lines].join("\r\n"));
  })
);

// ─── All agents (lite) — powers the All Calls agent filter dropdown ──────────
// Every agent across every organization: just id, name and the org name (shown
// as the option hint so same-named agents in different orgs are tellable apart).
platformRoutes.get(
  "/agents",
  asyncHandler(async (_req, res) => {
    const [agents, orgs] = await Promise.all([
      prisma.agent.findMany({
        select: { id: true, name: true, organizationId: true },
        orderBy: { name: "asc" }
      }),
      prisma.organization.findMany({ select: { id: true, name: true } })
    ]);
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    res.json(
      agents.map((a) => ({
        id: a.id,
        name: a.name,
        organizationName: orgName.get(a.organizationId) ?? "—"
      }))
    );
  })
);

// ─── Cross-org executive stats report (Org Stats page) ───────────────────────
// Extends GET /organizations with range-windowed call + revenue analytics so a
// super-admin can export a single platform-wide report. The range (this_month
// / last_month / last_6_months / all_time / custom) drives ALL call/spend
// metrics; "Minutes (month)" stays the current IST calendar-month quota gauge.
const STATS_SUCCESS_STATUSES = ["completed", "timeout", "silence-timeout"];
const STATS_FAILED_STATUSES = ["failed", "no-answer", "busy"];

// Finer-grained buckets for the per-source (batch / campaign) breakdown columns,
// where success / failed / no-answer / queue are each shown separately.
const SUCCESS_SET = new Set(STATS_SUCCESS_STATUSES);
const FAILED_SET = new Set(["failed", "busy"]);
const QUEUE_SET = new Set(["queued", "ringing", "in-progress"]);

type SourceBucket = { success: number; failed: number; noAnswer: number; queue: number };

// Fold per-(org, status) call groups into success/failed/no-answer/queue counts.
function bucketBySource(
  groups: Array<{ organizationId: string; status: string; _count: { _all: number } }>
): Map<string, SourceBucket> {
  const map = new Map<string, SourceBucket>();
  for (const g of groups) {
    const b = map.get(g.organizationId) ?? { success: 0, failed: 0, noAnswer: 0, queue: 0 };
    const n = g._count._all;
    if (SUCCESS_SET.has(g.status)) b.success += n;
    else if (g.status === "no-answer") b.noAnswer += n;
    else if (FAILED_SET.has(g.status)) b.failed += n;
    else if (QUEUE_SET.has(g.status)) b.queue += n;
    map.set(g.organizationId, b);
  }
  return map;
}
const EMPTY_BUCKET: SourceBucket = { success: 0, failed: 0, noAnswer: 0, queue: 0 };

platformRoutes.get(
  "/org-stats",
  asyncHandler(async (req, res) => {
    const rangeParam = String(req.query.range ?? "this_month");
    const startQ = req.query.start ? String(req.query.start) : undefined;
    const endQ = req.query.end ? String(req.query.end) : undefined;

    const cacheKey = `org-stats:${rangeParam}:${startQ ?? ""}:${endQ ?? ""}`;
    const cached = cacheGet<unknown[]>(cacheKey);
    if (cached) {
      res.json(cached);
      return;
    }

    // "all_time" isn't a UsagePeriod — handle it explicitly; everything else
    // reuses the shared IST range helper. Window is half-open [start, end).
    const { start, end } =
      rangeParam === "all_time"
        ? { start: new Date(0), end: new Date() }
        : istRangeForPeriod(rangeParam as UsagePeriod, startQ, endQ);

    const [
      orgs,
      rangeGroups,
      monthGroups,
      admins,
      oneWayAgentGroups,
      ratingGroups,
      batchGroups,
      campaignGroups,
      batchCallGroups,
      campaignCallGroups
    ] = await Promise.all([
      prisma.organization.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { users: true, agents: true } } }
      }),
      // Per-org, per-status call aggregation over the selected window.
      prisma.call.groupBy({
        by: ["organizationId", "status"],
        where: { startedAt: { gte: start, lt: end } },
        _count: { _all: true },
        _sum: { durationSeconds: true }
      }),
      // Current IST calendar-month talk seconds (for the quota gauge column).
      prisma.call.groupBy({
        by: ["organizationId"],
        where: { startedAt: { gte: istMonthStart() } },
        _sum: { durationSeconds: true }
      }),
      prisma.user.findMany({
        where: { role: "admin" },
        orderBy: { createdAt: "asc" },
        select: { organizationId: true, name: true, email: true }
      }),
      // One-way agents = announcement engine (play a message, no conversation).
      // Two-way (conversational) is derived as total agents minus this count.
      prisma.agent.groupBy({
        by: ["organizationId"],
        where: { conversationEngine: "announcement" },
        _count: { _all: true }
      }),
      // Ratings generated within the selected window (CallRating.generatedAt).
      prisma.callRating.groupBy({
        by: ["organizationId"],
        where: { generatedAt: { gte: start, lt: end } },
        _count: { _all: true }
      }),
      // Per-org batch count + total contacts uploaded across all batches.
      prisma.batch.groupBy({
        by: ["organizationId"],
        _count: { _all: true },
        _sum: { totalItems: true }
      }),
      // Per-org campaign count + total students uploaded across all campaigns.
      prisma.campaign.groupBy({
        by: ["organizationId"],
        _count: { _all: true },
        _sum: { totalStudents: true }
      }),
      // Batch-sourced call outcomes (success/failed/no-answer/queue) over the window.
      prisma.call.groupBy({
        by: ["organizationId", "status"],
        where: { startedAt: { gte: start, lt: end }, batchId: { not: null } },
        _count: { _all: true }
      }),
      // Campaign-sourced call outcomes over the window.
      prisma.call.groupBy({
        by: ["organizationId", "status"],
        where: { startedAt: { gte: start, lt: end }, campaignId: { not: null } },
        _count: { _all: true }
      })
    ]);

    const batchMetaByOrg = new Map<string, { count: number; uploaded: number }>();
    for (const g of batchGroups) {
      batchMetaByOrg.set(g.organizationId, { count: g._count._all, uploaded: g._sum.totalItems ?? 0 });
    }
    const campaignMetaByOrg = new Map<string, { count: number; uploaded: number }>();
    for (const g of campaignGroups) {
      campaignMetaByOrg.set(g.organizationId, { count: g._count._all, uploaded: g._sum.totalStudents ?? 0 });
    }
    const batchCallByOrg = bucketBySource(batchCallGroups);
    const campaignCallByOrg = bucketBySource(campaignCallGroups);

    const oneWayByOrg = new Map<string, number>();
    for (const g of oneWayAgentGroups) oneWayByOrg.set(g.organizationId, g._count._all);

    const ratingsByOrg = new Map<string, number>();
    for (const g of ratingGroups) ratingsByOrg.set(g.organizationId, g._count._all);

    const primaryAdminByOrg = new Map<string, { name: string; email: string }>();
    for (const admin of admins) {
      if (!primaryAdminByOrg.has(admin.organizationId)) {
        primaryAdminByOrg.set(admin.organizationId, { name: admin.name, email: admin.email });
      }
    }

    const monthSecByOrg = new Map<string, number>();
    for (const g of monthGroups) monthSecByOrg.set(g.organizationId, g._sum.durationSeconds ?? 0);

    type Agg = { total: number; success: number; failed: number; durationSeconds: number };
    const byOrg = new Map<string, Agg>();
    for (const g of rangeGroups) {
      const agg = byOrg.get(g.organizationId) ?? { total: 0, success: 0, failed: 0, durationSeconds: 0 };
      const n = g._count._all;
      agg.total += n;
      agg.durationSeconds += g._sum.durationSeconds ?? 0;
      if (STATS_SUCCESS_STATUSES.includes(g.status)) agg.success += n;
      else if (STATS_FAILED_STATUSES.includes(g.status)) agg.failed += n;
      byOrg.set(g.organizationId, agg);
    }

    const rows = orgs.map((org) => {
      const agg = byOrg.get(org.id) ?? { total: 0, success: 0, failed: 0, durationSeconds: 0 };
      const pending = Math.max(0, agg.total - agg.success - agg.failed);
      const billedMinutes = minutesFromSeconds(agg.durationSeconds);
      const amountUsed = billedMinutes * COST_PER_MINUTE;
      const amountPaid = org.monthlyMinuteLimit * COST_PER_MINUTE + (org.walletCredits ?? 0);
      return {
        id: org.id,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        status: org.status,
        revenuePaid: org.revenuePaid ?? false,
        primaryAdmin: primaryAdminByOrg.get(org.id) ?? null,
        createdAt: org.createdAt.toISOString(),
        limits: {
          maxAgents: org.maxAgents,
          maxSeats: org.maxSeats,
          monthlyMinuteLimit: org.monthlyMinuteLimit,
          maxConcurrentCalls: org.maxConcurrentCalls
        },
        usage: {
          seats: org._count.users,
          agents: org._count.agents,
          monthMinutes: minutesFromSeconds(monthSecByOrg.get(org.id) ?? 0)
        },
        agentTypes: {
          oneWay: oneWayByOrg.get(org.id) ?? 0,
          twoWay: Math.max(0, org._count.agents - (oneWayByOrg.get(org.id) ?? 0))
        },
        revenue: {
          amountPaid,
          amountUsed,
          walletCredits: org.walletCredits ?? 0
        },
        calls: {
          total: agg.total,
          success: agg.success,
          failed: agg.failed,
          pending,
          durationSeconds: agg.durationSeconds,
          billedMinutes,
          avgCallDurationSeconds: agg.total === 0 ? 0 : Math.round(agg.durationSeconds / agg.total),
          completionRate: agg.total === 0 ? 0 : Math.round((agg.success / agg.total) * 100)
        },
        ratingsGenerated: ratingsByOrg.get(org.id) ?? 0,
        batch: {
          count: batchMetaByOrg.get(org.id)?.count ?? 0,
          uploaded: batchMetaByOrg.get(org.id)?.uploaded ?? 0,
          ...(batchCallByOrg.get(org.id) ?? EMPTY_BUCKET)
        },
        campaign: {
          count: campaignMetaByOrg.get(org.id)?.count ?? 0,
          uploaded: campaignMetaByOrg.get(org.id)?.uploaded ?? 0,
          ...(campaignCallByOrg.get(org.id) ?? EMPTY_BUCKET)
        }
      };
    });

    cacheSet(cacheKey, rows);
    res.json(rows);
  })
);

/**
 * POST /api/platform/export-sheet
 * Creates a Google Sheet from a client-built grid (the same rows/columns the
 * Org Stats table renders) and returns its shareable URL. Mirrors the ratings
 * export-sheet contract. Gated by requirePlatformAdmin at the mount.
 * Body: { title?: string, values: string[][] }  (values[0] = header row)
 */
platformRoutes.post(
  "/export-sheet",
  asyncHandler(async (req, res) => {
    const body = req.body as { title?: unknown; values?: unknown };
    if (!Array.isArray(body.values) || body.values.length === 0) {
      res.status(400).json({ message: "No data to export." });
      return;
    }
    if (body.values.length > 5000) {
      res.status(400).json({ message: "Too many rows to export (limit 5000)." });
      return;
    }
    const maxCols = (body.values as unknown[]).reduce<number>(
      (max, row) => (Array.isArray(row) ? Math.max(max, row.length) : max),
      0
    );
    if (maxCols > 120) {
      res.status(400).json({ message: "Too many columns to export (limit 120)." });
      return;
    }
    const grid: string[][] = (body.values as unknown[]).map((row) =>
      Array.isArray(row) ? (row as unknown[]).map((c) => (c == null ? "" : String(c))) : []
    );
    const title =
      typeof body.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : "Org stats export";

    const { url } = await googleSheetsService.createSheetWithData(title, grid);
    res.json({ url });
  })
);

const VALID_PLANS = ["starter", "growth", "enterprise", "custom"];
const VALID_STATUSES = ["active", "suspended"];

// Custom plan: the admin enters a monthly budget and every quota is derived
// automatically at ₹4 / call-minute. Keep this in sync with the live preview
// in EditOrgModal (apps/web · PlatformPage.tsx).
const CUSTOM_RATE_PER_MIN = 4;
function deriveCustomQuota(monthlyBudget: number) {
  const minutes = Math.max(0, Math.floor(monthlyBudget / CUSTOM_RATE_PER_MIN));
  return {
    monthlyMinuteLimit: minutes,
    maxSeats: Math.max(1, Math.floor(minutes / 100)),
    maxAgents: Math.max(1, Math.floor(minutes / 250)),
    maxConcurrentCalls: Math.max(1, Math.floor(minutes / 800))
  };
}

// ─── Announcement agents for an org (drives the pacing multi-select) ─────────
// Returns just the announcement-engine agents so the super-admin can choose
// which ones the announcement gap applies to.
platformRoutes.get(
  "/organizations/:orgId/announcement-agents",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const agents = await prisma.agent.findMany({
      where: { organizationId: orgId, conversationEngine: "announcement" },
      select: { id: true, name: true },
      orderBy: { name: "asc" }
    });
    res.json(agents.map((a) => ({ id: a.id, name: a.name })));
  })
);

// ─── Update an organization's plan / status / quotas ─────────────────────────
platformRoutes.patch(
  "/organizations/:orgId",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const data: Record<string, unknown> = {};

    if (typeof body.plan === "string" && VALID_PLANS.includes(body.plan)) {
      data.plan = body.plan;
    }
    if (typeof body.status === "string" && VALID_STATUSES.includes(body.status)) {
      data.status = body.status;
    }
    // Organization-detail edit: rename the workspace. The slug is the stable
    // URL identifier and is intentionally left unchanged on rename.
    if (typeof body.name === "string" && body.name.trim().length >= 2) {
      data.name = body.name.trim();
    }
    // Super-admin revenue annotation — whether this org has settled its bill.
    if (typeof body.revenuePaid === "boolean") {
      data.revenuePaid = body.revenuePaid;
    }
    // Prepaid wallet (₹) — additive top-up, the safe way to fulfil an "Add
    // more funds" request (no lost concurrent updates, full ledger trail).
    const addWalletCredits =
      body.addWalletCredits !== undefined ? Math.max(0, Number(body.addWalletCredits) || 0) : null;
    // Absolute wallet set kept for back-compat; ignored when a top-up is sent.
    if (body.walletCredits !== undefined && addWalletCredits === null) {
      data.walletCredits = Math.max(0, Number(body.walletCredits) || 0);
    }

    if (data.plan === "custom" && body.monthlyBudget !== undefined) {
      // Custom plan — derive every quota from the entered monthly budget.
      const derived = deriveCustomQuota(Math.max(0, Number(body.monthlyBudget) || 0));
      data.maxAgents = derived.maxAgents;
      data.maxSeats = derived.maxSeats;
      data.monthlyMinuteLimit = derived.monthlyMinuteLimit;
      data.maxConcurrentCalls = derived.maxConcurrentCalls;
    } else {
      if (body.maxAgents !== undefined) data.maxAgents = Math.max(0, Number(body.maxAgents) || 0);
      if (body.maxSeats !== undefined) data.maxSeats = Math.max(1, Number(body.maxSeats) || 1);
      if (body.monthlyMinuteLimit !== undefined) {
        data.monthlyMinuteLimit = Math.max(0, Number(body.monthlyMinuteLimit) || 0);
      }
      if (body.maxConcurrentCalls !== undefined) {
        data.maxConcurrentCalls = Math.max(1, Number(body.maxConcurrentCalls) || 1);
      }
    }

    // Announcement-only dial pacing (independent of the plan-derived limits
    // above). 0 = no pacing. Clamped to a sane 0–300s band.
    if (body.announcementCallGapSeconds !== undefined) {
      const raw = Math.floor(Number(body.announcementCallGapSeconds));
      data.announcementCallGapSeconds = Number.isFinite(raw) ? Math.min(300, Math.max(0, raw)) : 0;
    }

    // Announcement concurrency ceiling (0 = fall back to maxConcurrentCalls).
    // Clamped 0–100.
    if (body.announcementMaxConcurrentCalls !== undefined) {
      const raw = Math.floor(Number(body.announcementMaxConcurrentCalls));
      data.announcementMaxConcurrentCalls = Number.isFinite(raw) ? Math.min(100, Math.max(0, raw)) : 0;
    }

    // Which announcement agents the gap applies to. [] = all announcement
    // agents; specific ids = only those. Validate the ids actually belong to
    // this org so a stale/foreign id can't be stored.
    if (Array.isArray(body.announcementPacedAgentIds)) {
      const requested = (body.announcementPacedAgentIds as unknown[])
        .filter((v): v is string => typeof v === "string" && v.length > 0);
      if (requested.length === 0) {
        data.announcementPacedAgentIds = [];
      } else {
        const owned = await prisma.agent.findMany({
          where: { id: { in: requested }, organizationId: orgId },
          select: { id: true }
        });
        data.announcementPacedAgentIds = owned.map((a) => a.id);
      }
    }

    if (Object.keys(data).length === 0 && !addWalletCredits) {
      res.status(400).json({ message: "No valid fields to update." });
      return;
    }

    // Wallet changes write an append-only WalletTransaction ledger row inside
    // the same transaction as the balance change, so the audit trail can never
    // miss a movement.
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.organization.update({
        where: { id: orgId },
        data: addWalletCredits ? { ...data, walletCredits: { increment: addWalletCredits } } : data
      });
      if (addWalletCredits) {
        await tx.walletTransaction.create({
          data: {
            organizationId: orgId,
            type: "topup",
            amount: addWalletCredits,
            balanceAfter: row.walletCredits ?? null,
            note: "fund request fulfillment",
            createdById: req.auth?.userId ?? null
          }
        });
      } else if (data.walletCredits !== undefined) {
        await tx.walletTransaction.create({
          data: {
            organizationId: orgId,
            type: "adjustment",
            amount: (data.walletCredits as number) - (org.walletCredits ?? 0),
            balanceAfter: row.walletCredits ?? null,
            note: "absolute wallet set",
            createdById: req.auth?.userId ?? null
          }
        });
      }
      return row;
    });

    // Drop the cached org list so the next fetch reflects this edit immediately
    // (otherwise the drawer re-reads a 60s-stale snapshot and the change looks
    // reverted). See invalidatePlatformCache.
    invalidatePlatformCache();

    res.json({
      id: updated.id,
      name: updated.name,
      plan: updated.plan,
      status: updated.status,
      revenuePaid: updated.revenuePaid ?? false,
      walletCredits: updated.walletCredits ?? 0,
      limits: {
        maxAgents: updated.maxAgents,
        maxSeats: updated.maxSeats,
        monthlyMinuteLimit: updated.monthlyMinuteLimit,
        maxConcurrentCalls: updated.maxConcurrentCalls,
        announcementCallGapSeconds: updated.announcementCallGapSeconds ?? 0,
        announcementMaxConcurrentCalls: updated.announcementMaxConcurrentCalls ?? 0,
        announcementPacedAgentIds: updated.announcementPacedAgentIds ?? []
      }
    });
  })
);

// ─── Full drill-down into one organization (super-admin tracking) ────────────
// Returns everything inside an org: its users & roles, every agent with the
// LLM / STT / TTS / telephony providers it uses, campaigns, batches, recent
// calls, ratings, and the workspace's configured credentials.
platformRoutes.get(
  "/organizations/:orgId",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }

    // IST month boundary — matches the quota gate and analytics (the server
    // runs in UTC, the orgs operate in IST).
    const monthStart = istMonthStart();

    const [
      users,
      agents,
      campaigns,
      batches,
      aiCredentials,
      telephony,
      numbers,
      voices,
      recentCalls,
      monthDurationAgg,
      totalCalls,
      ratingCount,
      recentRatings
    ] = await Promise.all([
      prisma.user.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
      prisma.agent.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" } }),
      prisma.campaign.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" } }),
      prisma.batch.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" } }),
      prisma.aiCredential.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
      prisma.telephonyConfig.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
      prisma.phoneNumber.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
      prisma.voice.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "asc" } }),
      prisma.call.findMany({ where: { organizationId: orgId }, orderBy: { startedAt: "desc" }, take: 60 }),
      // DB-side aggregate — avoids shipping every call row of the month to
      // Node just to sum durations.
      prisma.call.aggregate({
        where: { organizationId: orgId, startedAt: { gte: monthStart } },
        _sum: { durationSeconds: true }
      }),
      prisma.call.count({ where: { organizationId: orgId } }),
      prisma.callRating.count({ where: { organizationId: orgId } }),
      prisma.callRating.findMany({ where: { organizationId: orgId }, orderBy: { generatedAt: "desc" }, take: 60 })
    ]);

    const agentName = new Map(agents.map((a) => [a.id, a.name]));
    const monthMinutes = minutesFromSeconds(monthDurationAgg._sum.durationSeconds);

    res.json({
      id: org.id,
      name: org.name,
      slug: org.slug,
      plan: org.plan,
      status: org.status,
      createdAt: org.createdAt.toISOString(),
      limits: {
        maxAgents: org.maxAgents,
        maxSeats: org.maxSeats,
        monthlyMinuteLimit: org.monthlyMinuteLimit,
        maxConcurrentCalls: org.maxConcurrentCalls,
        announcementCallGapSeconds: org.announcementCallGapSeconds ?? 0,
        announcementMaxConcurrentCalls: org.announcementMaxConcurrentCalls ?? 0,
        announcementPacedAgentIds: org.announcementPacedAgentIds ?? []
      },
      usage: {
        seats: users.length,
        agents: agents.length,
        campaigns: campaigns.length,
        batches: batches.length,
        calls: totalCalls,
        ratings: ratingCount,
        monthMinutes
      },
      users: users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        role: u.role,
        isActive: u.isActive,
        isPlatformAdmin: u.isPlatformAdmin,
        createdAt: u.createdAt.toISOString()
      })),
      agents: agents.map((a) => ({
        id: a.id,
        name: a.name,
        status: a.status,
        conversationEngine: a.conversationEngine,
        language: a.language,
        llmProvider: a.llmProvider,
        llmModel: a.llmModel,
        sttProvider: a.sttProvider,
        sttModel: a.sttModel,
        ttsProvider: a.ttsProvider,
        ttsModel: a.ttsModel,
        ttsVoiceId: a.ttsVoiceId,
        telephonyProvider: a.telephonyProvider,
        ratingTemplate: a.ratingTemplate,
        createdAt: a.createdAt.toISOString()
      })),
      campaigns: campaigns.map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        agentName: agentName.get(c.agentId) ?? "—",
        totalStudents: c.totalStudents,
        createdAt: c.createdAt.toISOString()
      })),
      batches: batches.map((b) => ({
        id: b.id,
        name: b.name,
        status: b.status,
        agentName: agentName.get(b.agentId) ?? "—",
        totalItems: b.totalItems,
        processedItems: b.processedItems,
        successCount: b.successCount,
        failedCount: b.failedCount,
        createdAt: b.createdAt.toISOString()
      })),
      workspace: {
        aiCredentials: aiCredentials.map((c) => ({
          id: c.id,
          provider: c.provider,
          name: c.name,
          isDefault: c.isDefault
        })),
        telephony: telephony.map((t) => ({
          id: t.id,
          provider: t.provider,
          displayName: t.displayName,
          isDefault: t.isDefault,
          status: t.status
        })),
        numbers: numbers.map((n) => ({
          id: n.id,
          phoneNumber: n.phoneNumber,
          label: n.label,
          isActive: n.isActive
        })),
        voices: voices.map((v) => ({
          id: v.id,
          name: v.name,
          provider: v.provider,
          voiceId: v.voiceId,
          language: v.language
        }))
      },
      recentCalls: recentCalls.map((c) => ({
        id: c.id,
        targetName: c.targetName,
        targetPhone: c.targetPhone,
        status: c.status,
        durationSeconds: c.durationSeconds,
        agentName: c.agentId ? agentName.get(c.agentId) ?? "—" : "—",
        startedAt: c.startedAt.toISOString()
      })),
      ratings: recentRatings.map((r) => ({
        id: r.id,
        candidateName: r.candidateName,
        candidatePhone: r.candidatePhone,
        overallRating: r.overallRating,
        template: r.template,
        agentName: r.agentId ? agentName.get(r.agentId) ?? "—" : "—",
        generatedAt: r.generatedAt.toISOString()
      }))
    });
  })
);

// ─── Delete an organization and everything inside it (super-admin) ───────────
platformRoutes.delete(
  "/organizations/:orgId",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);

    if (orgId === req.auth!.organizationId) {
      res.status(400).json({ message: "You cannot delete the organization you belong to." });
      return;
    }

    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }

    // Refuse if a super-admin lives in this org — deleting it would destroy
    // their cross-org account. Revoke or move them first.
    const superAdminHere = await prisma.user.count({
      where: { organizationId: orgId, isPlatformAdmin: true }
    });
    if (superAdminHere > 0) {
      res.status(409).json({
        message: "This organization still has a super-admin account. Revoke it before deleting."
      });
      return;
    }

    // MongoDB has no cascading deletes — remove children before the org,
    // deepest relations first.
    await prisma.$transaction(async (tx) => {
      const calls = await tx.call.findMany({ where: { organizationId: orgId }, select: { id: true } });
      const campaigns = await tx.campaign.findMany({
        where: { organizationId: orgId },
        select: { id: true }
      });
      const callIds = calls.map((c) => c.id);
      const campaignIds = campaigns.map((c) => c.id);

      await tx.keypadResponse.deleteMany({ where: { organizationId: orgId } });
      await tx.callSuppression.deleteMany({ where: { organizationId: orgId } });
      await tx.callTurn.deleteMany({ where: { callId: { in: callIds } } });
      await tx.callRating.deleteMany({ where: { organizationId: orgId } });
      await tx.call.deleteMany({ where: { organizationId: orgId } });
      await tx.student.deleteMany({ where: { campaignId: { in: campaignIds } } });
      await tx.campaign.deleteMany({ where: { organizationId: orgId } });
      await tx.batch.deleteMany({ where: { organizationId: orgId } });
      await tx.agent.deleteMany({ where: { organizationId: orgId } });
      await tx.phoneNumber.deleteMany({ where: { organizationId: orgId } });
      await tx.telephonyConfig.deleteMany({ where: { organizationId: orgId } });
      await tx.aiCredential.deleteMany({ where: { organizationId: orgId } });
      await tx.voice.deleteMany({ where: { organizationId: orgId } });
      await tx.auditEvent.deleteMany({ where: { organizationId: orgId } });
      await tx.apiKey.deleteMany({ where: { organizationId: orgId } });
      await tx.webhookSubscription.deleteMany({ where: { organizationId: orgId } });
      await tx.user.deleteMany({ where: { organizationId: orgId } });
      await tx.organization.delete({ where: { id: orgId } });
    });

    invalidatePlatformCache();
    res.status(204).send();
  })
);

// ─── Platform configuration (super-admin governance toggles) ─────────────────
const BOOLEAN_CONFIG_KEYS = [
  "registrationEnabled",
  "showInfraToOrgs",
  "showDeveloperApiToOrgs",
  "maintenanceMode",
  "ratingsAutoRefreshEnabled"
] as const;

// Clamp the auto-refresh interval to a sane band — too short flogs Groq,
// too long defeats the purpose of automated rating.
const RATINGS_INTERVAL_MIN = 1;
const RATINGS_INTERVAL_MAX = 60;

function shapeConfig(config: {
  registrationEnabled: boolean;
  showInfraToOrgs: boolean;
  showDeveloperApiToOrgs: boolean;
  maintenanceMode: boolean;
  maintenanceUntil?: Date | null;
  ratingsAutoRefreshEnabled: boolean;
  ratingsAutoRefreshIntervalMinutes: number;
  apiKeyDailyLimitDefault: number;
  apiKeyMonthlyLimitDefault: number;
  agentInactivityDays?: number;
  ratingModel?: string | null;
}) {
  return {
    registrationEnabled: config.registrationEnabled,
    showInfraToOrgs: config.showInfraToOrgs,
    showDeveloperApiToOrgs: config.showDeveloperApiToOrgs,
    maintenanceMode: config.maintenanceMode,
    maintenanceUntil: config.maintenanceUntil ? config.maintenanceUntil.toISOString() : null,
    ratingsAutoRefreshEnabled: config.ratingsAutoRefreshEnabled,
    ratingsAutoRefreshIntervalMinutes: config.ratingsAutoRefreshIntervalMinutes,
    apiKeyDailyLimitDefault: config.apiKeyDailyLimitDefault,
    apiKeyMonthlyLimitDefault: config.apiKeyMonthlyLimitDefault,
    agentInactivityDays: clampInactivityDays(config.agentInactivityDays),
    // Model that writes call ratings, and the choices the super-admin has.
    ratingModel: resolveRatingModel(config.ratingModel).id,
    ratingModelOptions: RATING_MODEL_OPTIONS,
    // Claude needs ANTHROPIC_API_KEY in Fly secrets; the page warns when missing.
    anthropicKeyConfigured: Boolean(env.ANTHROPIC_API_KEY)
  };
}

// ─── API Tracking — every API key across EVERY organization (super-admin) ────
// Aggregates all API keys platform-wide with their owning org's name, plus a
// per-org rollup (how many keys total / active each org has). Powers the
// super-admin "API Tracking → API keys" tab. The raw key is NEVER returned
// (only its prefix is stored), matching the org-scoped endpoint.
platformRoutes.get(
  "/api-keys",
  asyncHandler(async (_req, res) => {
    const [keys, orgs] = await Promise.all([
      prisma.apiKey.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          organizationId: true,
          name: true,
          keyPrefix: true,
          lastUsedAt: true,
          revokedAt: true,
          dailyLimit: true,
          monthlyLimit: true,
          createdAt: true
        }
      }),
      prisma.organization.findMany({ select: { id: true, name: true } })
    ]);

    const orgName = new Map(orgs.map((o) => [o.id, o.name]));

    // Per-org rollup: total keys + active (non-revoked) keys.
    const rollup = new Map<string, { total: number; active: number }>();
    for (const k of keys) {
      const r = rollup.get(k.organizationId) ?? { total: 0, active: 0 };
      r.total += 1;
      if (!k.revokedAt) r.active += 1;
      rollup.set(k.organizationId, r);
    }

    res.json({
      keys: keys.map((k) => ({
        id: k.id,
        organizationId: k.organizationId,
        organizationName: orgName.get(k.organizationId) ?? "—",
        name: k.name,
        keyPrefix: k.keyPrefix,
        active: !k.revokedAt,
        lastUsedAt: k.lastUsedAt ? k.lastUsedAt.toISOString() : null,
        createdAt: k.createdAt.toISOString(),
        orgTotalKeys: rollup.get(k.organizationId)?.total ?? 0,
        orgActiveKeys: rollup.get(k.organizationId)?.active ?? 0
      })),
      summary: {
        totalKeys: keys.length,
        activeKeys: keys.filter((k) => !k.revokedAt).length,
        organizations: rollup.size
      }
    });
  })
);

// ─── API Tracking — every webhook across EVERY organization (super-admin) ────
platformRoutes.get(
  "/webhooks",
  asyncHandler(async (_req, res) => {
    const [hooks, orgs] = await Promise.all([
      prisma.webhookSubscription.findMany({
        orderBy: { createdAt: "desc" },
        select: {
          id: true,
          organizationId: true,
          url: true,
          events: true,
          isActive: true,
          createdAt: true
        }
      }),
      prisma.organization.findMany({ select: { id: true, name: true } })
    ]);

    const orgName = new Map(orgs.map((o) => [o.id, o.name]));

    const rollup = new Map<string, { total: number; active: number }>();
    for (const h of hooks) {
      const r = rollup.get(h.organizationId) ?? { total: 0, active: 0 };
      r.total += 1;
      if (h.isActive) r.active += 1;
      rollup.set(h.organizationId, r);
    }

    res.json({
      webhooks: hooks.map((h) => ({
        id: h.id,
        organizationId: h.organizationId,
        organizationName: orgName.get(h.organizationId) ?? "—",
        url: h.url,
        events: h.events,
        isActive: h.isActive,
        createdAt: h.createdAt.toISOString(),
        orgTotalHooks: rollup.get(h.organizationId)?.total ?? 0,
        orgActiveHooks: rollup.get(h.organizationId)?.active ?? 0
      })),
      summary: {
        totalWebhooks: hooks.length,
        activeWebhooks: hooks.filter((h) => h.isActive).length,
        organizations: rollup.size
      }
    });
  })
);

// Super-admin delete of ANY org's API key (revocation is immediate).
platformRoutes.delete(
  "/api-keys/:keyId",
  asyncHandler(async (req, res) => {
    const keyId = String(req.params.keyId);
    const key = await prisma.apiKey.findUnique({ where: { id: keyId } });
    if (!key) {
      res.status(404).json({ message: "API key not found." });
      return;
    }
    await prisma.apiKey.delete({ where: { id: keyId } });
    res.status(204).end();
  })
);

// Super-admin toggle a webhook active/paused for ANY org.
platformRoutes.patch(
  "/webhooks/:hookId",
  asyncHandler(async (req, res) => {
    const hookId = String(req.params.hookId);
    const hook = await prisma.webhookSubscription.findUnique({ where: { id: hookId } });
    if (!hook) {
      res.status(404).json({ message: "Webhook not found." });
      return;
    }
    const body = (req.body ?? {}) as { isActive?: unknown };
    if (typeof body.isActive !== "boolean") {
      res.status(400).json({ message: "isActive (boolean) is required." });
      return;
    }
    const updated = await prisma.webhookSubscription.update({
      where: { id: hookId },
      data: { isActive: body.isActive }
    });
    res.json({ id: updated.id, isActive: updated.isActive });
  })
);

// Super-admin delete of ANY org's webhook.
platformRoutes.delete(
  "/webhooks/:hookId",
  asyncHandler(async (req, res) => {
    const hookId = String(req.params.hookId);
    const hook = await prisma.webhookSubscription.findUnique({ where: { id: hookId } });
    if (!hook) {
      res.status(404).json({ message: "Webhook not found." });
      return;
    }
    await prisma.webhookSubscription.delete({ where: { id: hookId } });
    res.status(204).end();
  })
);

platformRoutes.get(
  "/config",
  asyncHandler(async (_req, res) => {
    const config = await getPlatformConfig();
    res.json(shapeConfig(config));
  })
);

platformRoutes.patch(
  "/config",
  asyncHandler(async (req, res) => {
    const config = await getPlatformConfig();
    const body = req.body as Record<string, unknown>;
    const data: Record<string, boolean | number | string | Date | null> = {};

    for (const key of BOOLEAN_CONFIG_KEYS) {
      if (typeof body[key] === "boolean") data[key] = body[key] as boolean;
    }

    // Maintenance end time: an ISO string sets it, null/"" clears it.
    if ("maintenanceUntil" in body) {
      const raw = body.maintenanceUntil;
      if (raw === null || raw === "") {
        data.maintenanceUntil = null;
      } else if (typeof raw === "string") {
        const d = new Date(raw);
        if (!Number.isNaN(d.getTime())) data.maintenanceUntil = d;
      }
    }

    // Numeric: ratingsAutoRefreshIntervalMinutes — clamp to [1, 60].
    if (body.ratingsAutoRefreshIntervalMinutes !== undefined) {
      const raw = Number(body.ratingsAutoRefreshIntervalMinutes);
      if (Number.isFinite(raw)) {
        data.ratingsAutoRefreshIntervalMinutes = Math.max(
          RATINGS_INTERVAL_MIN,
          Math.min(RATINGS_INTERVAL_MAX, Math.round(raw))
        );
      }
    }

    // Numeric: default API-key limits — whole number ≥ 1 (applies to all orgs).
    for (const key of ["apiKeyDailyLimitDefault", "apiKeyMonthlyLimitDefault"] as const) {
      if (body[key] !== undefined) {
        const raw = Number(body[key]);
        if (Number.isFinite(raw) && raw >= 1) data[key] = Math.round(raw);
      }
    }

    // Rating model — must be one of the offered models.
    if (body.ratingModel !== undefined) {
      if (!isRatingModelId(body.ratingModel)) {
        res.status(400).json({ message: "Unknown rating model." });
        return;
      }
      data.ratingModel = body.ratingModel;
    }

    // Numeric: agent inactivity window — clamped to [1, 365] days.
    if (body.agentInactivityDays !== undefined) {
      data.agentInactivityDays = clampInactivityDays(body.agentInactivityDays);
    }

    if (Object.keys(data).length === 0) {
      res.status(400).json({ message: "No valid config fields to update." });
      return;
    }
    const updated = await prisma.platformConfig.update({ where: { id: config.id }, data });

    // Drop the cached config so the maintenance guard (and every other reader)
    // sees the new flags immediately instead of waiting out the cache TTL.
    invalidatePlatformConfigCache();

    // If the rating-worker tick settings changed, re-arm the BullMQ
    // repeatable job to honor the new state without a server restart.
    if (
      "ratingsAutoRefreshEnabled" in data ||
      "ratingsAutoRefreshIntervalMinutes" in data
    ) {
      const { reconfigureRatingAutoTick } = await import("../workers/ratingWorker.js");
      await reconfigureRatingAutoTick(updated.ratingsAutoRefreshEnabled, updated.ratingsAutoRefreshIntervalMinutes).catch(
        (err) => console.error("[platform/config] failed to re-arm rating tick:", (err as Error).message)
      );
    }

    res.json(shapeConfig(updated));
  })
);

// ─── Create a new organization (super-admin) ─────────────────────────────────
// With public registration disabled, this is how new organizations are added.
const PLAN_QUOTAS: Record<
  string,
  { maxAgents: number; maxSeats: number; monthlyMinuteLimit: number; maxConcurrentCalls: number }
> = {
  starter: { maxAgents: 3, maxSeats: 5, monthlyMinuteLimit: 500, maxConcurrentCalls: 1 },
  growth: { maxAgents: 15, maxSeats: 25, monthlyMinuteLimit: 5000, maxConcurrentCalls: 5 },
  enterprise: { maxAgents: 60, maxSeats: 100, monthlyMinuteLimit: 20000, maxConcurrentCalls: 20 }
};

const createOrgSchema = z.object({
  organizationName: z.string().trim().min(2),
  plan: z.enum(["starter", "growth", "enterprise", "custom"]),
  adminName: z.string().trim().min(2),
  adminEmail: z.string().trim().email(),
  adminPassword: z.string().min(8),
  // Required when plan is "custom" — every quota is derived from this budget.
  monthlyBudget: z.number().min(0).optional(),
  // This org's OWN outbound Plivo caller ID. Each organization has a distinct
  // number — it is never shared. Optional here; the org admin can also add it
  // later on the Phone Numbers page.
  plivoPhoneNumber: z.string().trim().optional()
});

platformRoutes.post(
  "/organizations",
  asyncHandler(async (req, res) => {
    const parsed = createOrgSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message:
          "Provide an organization name, plan, and the first admin's name, email, and an 8+ character password."
      });
      return;
    }
    const email = parsed.data.adminEmail.toLowerCase();
    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      res.status(409).json({ message: "An account with that admin email already exists." });
      return;
    }

    const base =
      parsed.data.organizationName.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") ||
      "workspace";
    let slug = base;
    let n = 2;
    while (await prisma.organization.findUnique({ where: { slug } })) {
      slug = `${base}-${n++}`;
    }

    // Custom plan derives quotas from the entered monthly budget; the named
    // plans use their fixed quota presets.
    const quotas =
      parsed.data.plan === "custom"
        ? deriveCustomQuota(Math.max(0, parsed.data.monthlyBudget ?? 0))
        : PLAN_QUOTAS[parsed.data.plan];
    const passwordHash = await bcrypt.hash(parsed.data.adminPassword, 10);

    const org = await prisma.$transaction(async (tx) => {
      const organization = await tx.organization.create({
        data: { name: parsed.data.organizationName, slug, plan: parsed.data.plan, ...quotas }
      });
      await tx.user.create({
        data: {
          organizationId: organization.id,
          name: parsed.data.adminName,
          email,
          passwordHash,
          role: "admin"
        }
      });
      return organization;
    });

    // AI credentials are central — the new org reads the platform org's
    // shared set live, so nothing is provisioned here. The Plivo auth account
    // is copied; the phone NUMBER is this org's own (never shared) and is set
    // from the optional plivoPhoneNumber field below.
    try {
      const telSeeded = await seedTelephonyCredentialsForOrganization(org.id);
      console.log(`[platform] Auto-provisioned org ${org.id}: ${telSeeded} telephony account(s).`);

      const plivoNumber = parsed.data.plivoPhoneNumber?.trim();
      if (plivoNumber) {
        await prisma.phoneNumber.create({
          data: {
            organizationId: org.id,
            provider: "plivo",
            phoneNumber: plivoNumber,
            label: "Primary",
            isActive: true,
            isDefaultOutbound: true
          }
        });
        // Mirror it onto the org's telephony config so its agents are
        // call-ready immediately.
        await syncOrgOutboundNumber(org.id);
        console.log(`[platform] Assigned Plivo number ${plivoNumber} to org ${org.id}.`);
      }
    } catch (err) {
      console.error(
        "[platform] Telephony auto-provision failed for new org:",
        (err as Error).message
      );
    }

    invalidatePlatformCache();
    res.status(201).json({ id: org.id, name: org.name, slug: org.slug, plan: org.plan });
  })
);

// ─── Landing-page lead / interest responses ─────────────────────────────────
platformRoutes.get(
  "/leads",
  asyncHandler(async (_req, res) => {
    const leads = await prisma.leadResponse.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
    const orgIds = [
      ...new Set(leads.map((l) => l.organizationId).filter((id): id is string => Boolean(id)))
    ];
    const orgs = orgIds.length
      ? await prisma.organization.findMany({
          where: { id: { in: orgIds } },
          select: { id: true, name: true }
        })
      : [];
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));
    res.json(
      leads.map((l) => ({
        id: l.id,
        name: l.name,
        email: l.email,
        company: l.company,
        message: l.message,
        source: l.source,
        status: l.status,
        phone: l.phone ?? null,
        organizationId: l.organizationId ?? null,
        organizationName: l.organizationId ? orgName.get(l.organizationId) ?? null : null,
        requestedAmount: l.requestedAmount ?? null,
        // "fund_request" = existing org adding funds; "new_lead" = brand-new prospect.
        requestType: l.source === "add_more_funds" ? "fund_request" : "new_lead",
        createdAt: l.createdAt.toISOString()
      }))
    );
  })
);

platformRoutes.patch(
  "/leads/:id",
  asyncHandler(async (req, res) => {
    const id = String(req.params.id);
    const status = String((req.body as { status?: unknown }).status ?? "");
    if (status !== "pending" && status !== "verified") {
      res.status(400).json({ message: "Status must be 'pending' or 'verified'." });
      return;
    }
    const lead = await prisma.leadResponse.findUnique({ where: { id } });
    if (!lead) {
      res.status(404).json({ message: "Response not found." });
      return;
    }
    const updated = await prisma.leadResponse.update({ where: { id }, data: { status } });
    res.json({ id: updated.id, status: updated.status });
  })
);

// ─── Platform administrators (super-admins) ──────────────────────────────────
// A super-admin has cross-org access to the whole platform. An org "admin"
// (role) only manages their own organization. Only an existing super-admin
// can promote or revoke another super-admin.
platformRoutes.get(
  "/admins",
  asyncHandler(async (_req, res) => {
    const admins = await prisma.user.findMany({
      where: { isPlatformAdmin: true },
      select: { id: true, name: true, email: true, organizationId: true, createdAt: true },
      orderBy: { createdAt: "asc" }
    });

    const orgIds = [...new Set(admins.map((a) => a.organizationId))];
    const orgs = await prisma.organization.findMany({
      where: { id: { in: orgIds } },
      select: { id: true, name: true }
    });
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));

    res.json(
      admins.map((a) => ({
        id: a.id,
        name: a.name,
        email: a.email,
        organizationName: orgName.get(a.organizationId) ?? "—",
        createdAt: a.createdAt.toISOString()
      }))
    );
  })
);

// List all promotable users (everyone who is NOT already a super-admin) for
// the "Promote existing user" picker. Super-admin only (router-guarded).
platformRoutes.get(
  "/users",
  asyncHandler(async (_req, res) => {
    const users = await prisma.user.findMany({
      where: { isPlatformAdmin: false },
      select: { id: true, name: true, email: true, organizationId: true },
      orderBy: { createdAt: "asc" }
    });

    const orgIds = [...new Set(users.map((u) => u.organizationId))];
    const orgs = await prisma.organization.findMany({
      where: { id: { in: orgIds } },
      select: { id: true, name: true }
    });
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));

    res.json(
      users.map((u) => ({
        id: u.id,
        name: u.name,
        email: u.email,
        organizationName: orgName.get(u.organizationId) ?? "—"
      }))
    );
  })
);

platformRoutes.post(
  "/admins",
  asyncHandler(async (req, res) => {
    const { email } = req.body as { email?: string };
    if (!email || !email.trim()) {
      res.status(400).json({ message: "An email address is required." });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() }
    });
    if (!user) {
      res.status(404).json({ message: "No user found with that email address." });
      return;
    }
    if (user.isPlatformAdmin) {
      res.status(409).json({ message: "That user is already a super-admin." });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { isPlatformAdmin: true }
    });

    res.status(201).json({ id: user.id, name: user.name, email: user.email });
  })
);

// ─── Create a brand-new super-admin account directly ─────────────────────────
// Unlike POST /admins (which promotes an existing user), this creates the login
// from scratch. The new account joins the creating super-admin's organization
// and is flagged isPlatformAdmin so it has cross-org access immediately.
const createAdminSchema = z.object({
  name: z.string().trim().min(2),
  email: z.string().trim().email(),
  password: z.string().min(8)
});

platformRoutes.post(
  "/admins/create",
  asyncHandler(async (req, res) => {
    const parsed = createAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "A name, a valid email, and a password of at least 8 characters are required."
      });
      return;
    }
    const name = parsed.data.name;
    const email = parsed.data.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      res.status(409).json({
        message: "An account with this email already exists — use 'Add super-admin' to promote it instead."
      });
      return;
    }

    // The new super-admin joins the creating super-admin's organization.
    const creator = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: { organizationId: true }
    });
    if (!creator) {
      res.status(400).json({ message: "Could not resolve your organization." });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const user = await prisma.user.create({
      data: {
        organizationId: creator.organizationId,
        name,
        email,
        passwordHash,
        role: "admin",
        isPlatformAdmin: true
      },
      select: { id: true, name: true, email: true }
    });

    res.status(201).json(user);
  })
);

platformRoutes.delete(
  "/admins/:userId",
  asyncHandler(async (req, res) => {
    const userId = String(req.params.userId);

    if (userId === req.auth!.userId) {
      res.status(400).json({ message: "You cannot revoke your own super-admin access." });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isPlatformAdmin) {
      res.status(404).json({ message: "Super-admin not found." });
      return;
    }

    await prisma.user.update({
      where: { id: userId },
      data: { isPlatformAdmin: false }
    });

    res.status(204).send();
  })
);

// ─── Stage 4: Super-admin cross-org Phone Numbers ────────────────────────
// Mirror the org-scoped /api/numbers routes but scoped to any org by URL
// param. All endpoints below are super-admin-only (the platform.routes
// router is mounted behind requirePlatformAdmin).

function platReadString(value: unknown, fallback = ""): string {
  if (typeof value === "string") return value;
  if (value == null) return fallback;
  return String(value);
}
function platReadTrimmed(value: unknown, fallback = ""): string {
  const s = platReadString(value, fallback).trim();
  return s || fallback;
}
function platReadNullable(value: unknown): string | null {
  const s = platReadString(value).trim();
  return s ? s : null;
}
function platReadBool(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return fallback;
}
function platReadStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((v) => (typeof v === "string" ? v.trim() : ""))
    .filter((s) => s.length > 0);
}

platformRoutes.get(
  "/organizations/:orgId/numbers",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }
    const [numbers, agents] = await Promise.all([
      prisma.phoneNumber.findMany({ where: { organizationId: orgId }, orderBy: { createdAt: "desc" } }),
      prisma.agent.findMany({ where: { organizationId: orgId }, select: { id: true, name: true } })
    ]);
    const agentNames = new Map(agents.map((a) => [a.id, a.name] as const));
    res.json(
      numbers.map((n) => ({
        id: n.id,
        provider: n.provider,
        phoneNumber: n.phoneNumber,
        label: n.label,
        isActive: n.isActive,
        isDefaultOutbound: n.isDefaultOutbound,
        assignedAgentId: n.assignedAgentId ?? undefined,
        assignedAgentName: n.assignedAgentId ? agentNames.get(n.assignedAgentId) : undefined
      }))
    );
  })
);

platformRoutes.post(
  "/organizations/:orgId/numbers",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const phoneNumber = platReadTrimmed(payload.phoneNumber, "");
    if (!phoneNumber) {
      res.status(400).json({ message: "Phone number is required." });
      return;
    }
    const created = await prisma.phoneNumber.create({
      data: {
        organizationId: orgId,
        provider: platReadTrimmed(payload.provider, "plivo").toLowerCase(),
        phoneNumber,
        label: platReadTrimmed(payload.label, phoneNumber),
        isActive: platReadBool(payload.isActive, true),
        isDefaultOutbound: platReadBool(payload.isDefaultOutbound, false),
        assignedAgentId: platReadNullable(payload.assignedAgentId)
      }
    });
    await syncOrgOutboundNumber(orgId);
    res.status(201).json({
      id: created.id,
      provider: created.provider,
      phoneNumber: created.phoneNumber,
      label: created.label,
      isActive: created.isActive,
      isDefaultOutbound: created.isDefaultOutbound,
      assignedAgentId: created.assignedAgentId ?? undefined
    });
  })
);

platformRoutes.patch(
  "/organizations/:orgId/numbers/:numberId",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const numberId = String(req.params.numberId);
    const existing = await prisma.phoneNumber.findUnique({ where: { id: numberId } });
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Number not found." });
      return;
    }
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const assignedAgentId = platReadNullable(payload.assignedAgentId);
    if (assignedAgentId) {
      const agent = await prisma.agent.findUnique({ where: { id: assignedAgentId } });
      if (!agent || agent.organizationId !== orgId) {
        res.status(400).json({ message: "Assigned agent is not valid for this organization." });
        return;
      }
    }
    const updated = await prisma.phoneNumber.update({
      where: { id: numberId },
      data: {
        provider: platReadTrimmed(payload.provider, existing.provider).toLowerCase(),
        phoneNumber: platReadTrimmed(payload.phoneNumber, existing.phoneNumber),
        label: platReadTrimmed(payload.label, existing.label),
        isActive: platReadBool(payload.isActive, existing.isActive),
        isDefaultOutbound: platReadBool(payload.isDefaultOutbound, existing.isDefaultOutbound),
        assignedAgentId
      }
    });
    await syncOrgOutboundNumber(orgId);
    res.json({
      id: updated.id,
      provider: updated.provider,
      phoneNumber: updated.phoneNumber,
      label: updated.label,
      isActive: updated.isActive,
      isDefaultOutbound: updated.isDefaultOutbound,
      assignedAgentId: updated.assignedAgentId ?? undefined
    });
  })
);

platformRoutes.delete(
  "/organizations/:orgId/numbers/:numberId",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const numberId = String(req.params.numberId);
    const existing = await prisma.phoneNumber.findUnique({ where: { id: numberId } });
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Number not found." });
      return;
    }
    await prisma.phoneNumber.delete({ where: { id: numberId } });
    await syncOrgOutboundNumber(orgId);
    res.status(204).send();
  })
);

// ─── Stage 4: Super-admin cross-org Rating Templates ────────────────────
// Mirror /api/rating-templates but operate on the org from the URL. Crucial
// difference: the super-admin CAN edit system templates here (org-scoped
// route refused that).

function slugifyPlat(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "template";
}

platformRoutes.get(
  "/organizations/:orgId/rating-templates",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }
    const rows = await prisma.ratingTemplate.findMany({
      where: { organizationId: orgId },
      orderBy: [{ isSystem: "desc" }, { name: "asc" }]
    });
    res.json(
      rows.map((r) => ({
        id: r.id,
        organizationId: r.organizationId,
        slug: r.slug,
        name: r.name,
        description: r.description ?? "",
        prompt: r.prompt,
        columnHeaders: r.columnHeaders,
        isSystem: r.isSystem,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString()
      }))
    );
  })
);

platformRoutes.post(
  "/organizations/:orgId/rating-templates",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const name = platReadString(payload.name).trim();
    const prompt = platReadString(payload.prompt).trim();
    const columnHeaders = platReadStringArray(payload.columnHeaders);
    if (!name) {
      res.status(400).json({ message: "Name is required." });
      return;
    }
    if (!prompt) {
      res.status(400).json({ message: "Prompt is required." });
      return;
    }
    if (columnHeaders.length === 0) {
      res.status(400).json({ message: "At least one column header is required." });
      return;
    }
    const isSystem = typeof payload.isSystem === "boolean" ? payload.isSystem : false;
    const requested = platReadString(payload.slug).trim();
    const base = requested ? slugifyPlat(requested) : slugifyPlat(name);
    let slug = base;
    let counter = 2;
    while (
      await prisma.ratingTemplate.findFirst({ where: { organizationId: orgId, slug } })
    ) {
      slug = `${base}_${counter++}`;
    }
    const created = await prisma.ratingTemplate.create({
      data: {
        organizationId: orgId,
        slug,
        name,
        description: platReadString(payload.description).trim() || null,
        prompt,
        columnHeaders,
        isSystem
      }
    });
    res.status(201).json({
      id: created.id,
      organizationId: created.organizationId,
      slug: created.slug,
      name: created.name,
      description: created.description ?? "",
      prompt: created.prompt,
      columnHeaders: created.columnHeaders,
      isSystem: created.isSystem,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString()
    });
  })
);

platformRoutes.patch(
  "/organizations/:orgId/rating-templates/:id",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const id = String(req.params.id);
    const existing = await prisma.ratingTemplate.findUnique({ where: { id } });
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Template not found." });
      return;
    }
    const payload = (req.body ?? {}) as Record<string, unknown>;
    const has = (key: string) => key in payload && payload[key] !== undefined;
    const update: Record<string, unknown> = {};
    if (has("name")) {
      const name = platReadString(payload.name).trim();
      if (!name) {
        res.status(400).json({ message: "Name cannot be empty." });
        return;
      }
      update.name = name;
    }
    if (has("description")) {
      update.description = platReadString(payload.description).trim() || null;
    }
    if (has("prompt")) {
      const prompt = platReadString(payload.prompt).trim();
      if (!prompt) {
        res.status(400).json({ message: "Prompt cannot be empty." });
        return;
      }
      update.prompt = prompt;
    }
    if (has("columnHeaders")) {
      const headers = platReadStringArray(payload.columnHeaders);
      if (headers.length === 0) {
        res.status(400).json({ message: "At least one column header is required." });
        return;
      }
      update.columnHeaders = headers;
    }
    const updated = await prisma.ratingTemplate.update({ where: { id }, data: update });
    res.json({
      id: updated.id,
      organizationId: updated.organizationId,
      slug: updated.slug,
      name: updated.name,
      description: updated.description ?? "",
      prompt: updated.prompt,
      columnHeaders: updated.columnHeaders,
      isSystem: updated.isSystem,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString()
    });
  })
);

platformRoutes.delete(
  "/organizations/:orgId/rating-templates/:id",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const id = String(req.params.id);
    const existing = await prisma.ratingTemplate.findUnique({ where: { id } });
    if (!existing || existing.organizationId !== orgId) {
      res.status(404).json({ message: "Template not found." });
      return;
    }
    const agentsUsing = await prisma.agent.findMany({
      where: { organizationId: orgId, ratingTemplate: existing.slug },
      select: { id: true, name: true }
    });
    if (agentsUsing.length > 0) {
      res.status(400).json({
        message: `Cannot delete — used by ${agentsUsing.length} agent(s): ${agentsUsing.map((a) => a.name).join(", ")}`,
        agentsUsing
      });
      return;
    }
    await prisma.ratingTemplate.delete({ where: { id } });
    res.status(204).send();
  })
);
