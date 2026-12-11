import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { requireRoles } from "../middleware/auth.middleware.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mapRatedCall, type RatedCallEntity } from "../utils/viewModels.js";
import { ratingQueue } from "../queues/ratingQueue.js";
import { enqueuePendingRatings } from "../workers/ratingWorker.js";
import { ratingService } from "../services/rating/RatingService.js";
import { googleSheetsService } from "../services/google/GoogleSheetsService.js";
import {
  buildRatingsWhere,
  hasColumnQuery,
  isColumnKey,
  parseColumnFilters,
  parseColumnSort,
  parseIstDateTime,
  queryColumnValues,
  queryRatingsIds,
  queryRatingsPage,
  type RatingsScope
} from "../services/rating/ratingsTable.js";

export const ratingRoutes = Router();

/**
 * POST /api/ratings/export-sheet
 * Creates a Google Sheet from a pre-built grid (same columns/rows the front-end
 * uses for "Export CSV") and returns its shareable URL. The grid is built
 * client-side so the sheet matches the CSV export exactly, including the
 * active agent filter.
 * Body: { title?: string, values: string[][] }  (values[0] = header row)
 */
ratingRoutes.post(
  "/export-sheet",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const body = req.body as { title?: unknown; values?: unknown };
    if (!Array.isArray(body.values) || body.values.length === 0) {
      res.status(400).json({ message: "No data to export." });
      return;
    }
    // Server-side size cap — reject obviously abusive payloads before we hand
    // anything to the Sheets API. (Client builds these from the visible grid;
    // a real export is well under these bounds.)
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
    // Normalise to string[][] — never trust client types for the Sheets payload.
    const grid: string[][] = (body.values as unknown[]).map((row) =>
      Array.isArray(row) ? (row as unknown[]).map((c) => (c == null ? "" : String(c))) : []
    );
    const title =
      typeof body.title === "string" && body.title.trim()
        ? body.title.trim().slice(0, 120)
        : "Ratings export";

    const { url } = await googleSheetsService.createSheetWithData(title, grid);
    res.json({ url });
  })
);

/**
 * GET /api/ratings
 * List all calls with their ratings, filtered by source / agent / campaign / date.
 * Query params: source=test|campaign, agentId, campaignId, from, to, search
 */
/** Toolbar scope shared by the list, export and column-value endpoints. */
function scopeFromQuery(
  query: Record<string, unknown>,
  organizationId: string,
  parseDate: (raw: string | undefined) => Date | null
): RatingsScope {
  return {
    organizationId,
    source: String(query.source ?? "all"),
    agentId: query.agentId ? String(query.agentId) : undefined,
    campaignId: query.campaignId ? String(query.campaignId) : undefined,
    batchId: query.batchId ? String(query.batchId) : undefined,
    search: query.search ? String(query.search).trim() : "",
    from: parseDate(query.from ? String(query.from) : undefined),
    to: parseDate(query.to ? String(query.to) : undefined)
  };
}

function parsePlainDate(raw: string | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

const RATED_CALL_INCLUDE = { student: true, campaign: true, agent: true, rating: true } as const;

/** Load full rows for `ids` and return them in that order. */
async function loadCallsInOrder(ids: string[]) {
  if (ids.length === 0) return [];
  const rows = await prisma.call.findMany({ where: { id: { in: ids } }, include: RATED_CALL_INCLUDE });
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.map((id) => byId.get(id)).filter((r): r is NonNullable<typeof r> => !!r);
}

ratingRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const scope = scopeFromQuery(req.query, req.auth!.organizationId, parsePlainDate);
    // Column filters / sort from the table headers (?filters=<json>&sort=key:dir).
    const filters = parseColumnFilters(req.query.filters);
    const sort = parseColumnSort(req.query.sort);

    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10) || 1);
    // Page size is selectable in the UI — 50 / 100 / 200 rows.
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? "50"), 10) || 50));

    let calls: Awaited<ReturnType<typeof loadCallsInOrder>>;
    let total: number;
    let pendingCount: number;
    if (hasColumnQuery(filters, sort)) {
      // Filter + sort the whole set in Mongo, then load just this page.
      const result = await queryRatingsPage(scope, filters, sort, page, limit);
      calls = await loadCallsInOrder(result.ids);
      total = result.total;
      pendingCount = result.pendingCount;
    } else {
      // Plain newest-first listing. Search, pagination, `total` and
      // `pendingCount` are all computed over the FULL filtered set.
      const where = buildRatingsWhere(scope);
      [calls, total, pendingCount] = await Promise.all([
        prisma.call.findMany({
          where,
          include: RATED_CALL_INCLUDE,
          orderBy: [{ startedAt: "desc" }, { id: "asc" }],
          skip: (page - 1) * limit,
          take: limit
        }),
        prisma.call.count({ where }),
        prisma.call.count({ where: { ...where, ratingStatus: "pending" } })
      ]);
    }

    const mapped = calls.map((c) => mapRatedCall(c as unknown as RatedCallEntity));

    // Stage 2: the Ratings table now renders one dynamic column per template
    // header. We send back the UNION of columnHeaders across visible rows so
    // mixed-agent views still get a stable, complete set of columns. We also
    // keep `skillColumns` populated (= union of legacy skill keys) so anything
    // still consuming the old field doesn't break.
    const columnHeadersSet = new Set<string>();
    const skillColumnsSet = new Set<string>();
    for (const row of mapped) {
      for (const h of row.columnHeaders) columnHeadersSet.add(h);
      for (const s of row.agentSkills) skillColumnsSet.add(s);
      for (const s of Object.keys(row.skillRatings)) skillColumnsSet.add(s);
    }

    res.json({
      rows: mapped,
      columnHeaders: Array.from(columnHeadersSet),
      skillColumns: Array.from(skillColumnsSet).sort(),
      pendingCount,
      total
    });
  })
);

/**
 * GET /api/ratings/stats — counts for filter chips.
 */
ratingRoutes.get(
  "/stats",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const [total, rated, pending, failed, skipped, avgAgg] = await Promise.all([
      prisma.call.count({ where: { organizationId: orgId, status: { in: ["completed", "timeout", "silence-timeout"] } } }),
      prisma.call.count({ where: { organizationId: orgId, ratingStatus: "rated" } }),
      prisma.call.count({ where: { organizationId: orgId, ratingStatus: "pending", status: { in: ["completed", "timeout", "silence-timeout"] } } }),
      prisma.call.count({ where: { organizationId: orgId, ratingStatus: "failed" } }),
      prisma.call.count({ where: { organizationId: orgId, ratingStatus: "skipped" } }),
      // Full-dataset mean overall rating (org-wide), so the stat card matches
      // the analytics avg without paging through every row.
      prisma.callRating.aggregate({
        where: { organizationId: orgId, status: "rated", overallRating: { not: null } },
        _avg: { overallRating: true }
      })
    ]);
    const avgOverall =
      avgAgg._avg.overallRating != null ? Math.round(avgAgg._avg.overallRating * 100) / 100 : null;
    res.json({ total, rated, pending, failed, skipped, avgOverall });
  })
);

/**
 * GET /api/ratings/analytics — F2: aggregate intelligence across the org's
 * ratings. Agent leaderboard (avg overall + count), score distribution, and
 * org totals. Declared BEFORE /:callId so the literal path wins over the param.
 */
ratingRoutes.get(
  "/analytics",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;

    const [grouped, scored] = await Promise.all([
      prisma.callRating.groupBy({
        by: ["agentId"],
        where: { organizationId: orgId, status: "rated", overallRating: { not: null } },
        _avg: { overallRating: true },
        _count: { _all: true }
      }),
      prisma.callRating.findMany({
        where: { organizationId: orgId, status: "rated", overallRating: { not: null } },
        select: { overallRating: true }
      })
    ]);

    const agentIds = grouped.map((g) => g.agentId).filter((id): id is string => !!id);
    const agents = agentIds.length
      ? await prisma.agent.findMany({ where: { id: { in: agentIds } }, select: { id: true, name: true } })
      : [];
    const nameById = new Map(agents.map((a) => [a.id, a.name]));

    const leaderboard = grouped
      .map((g) => ({
        agentId: g.agentId,
        agentName: g.agentId ? nameById.get(g.agentId) ?? "—" : "Unassigned",
        avgRating: g._avg.overallRating != null ? Math.round(g._avg.overallRating * 100) / 100 : null,
        ratedCount: g._count._all
      }))
      .sort((a, b) => (b.avgRating ?? 0) - (a.avgRating ?? 0));

    // Distribution across 1–5 buckets (rounded overall rating).
    const distribution = [1, 2, 3, 4, 5].map((bucket) => ({
      bucket,
      count: scored.filter((r) => Math.round(r.overallRating ?? 0) === bucket).length
    }));

    const totalRated = scored.length;
    const avgOverall =
      totalRated > 0
        ? Math.round((scored.reduce((s, r) => s + (r.overallRating ?? 0), 0) / totalRated) * 100) / 100
        : null;

    res.json({ leaderboard, distribution, totalRated, avgOverall });
  })
);

/**
 * POST /api/ratings/reload
 * Immediately enqueues all pending ratings (bypasses the 5-min auto-tick).
 */
ratingRoutes.post(
  "/reload",
  asyncHandler(async (req, res) => {
    const enqueued = await enqueuePendingRatings(req.auth!.organizationId);
    res.json({ enqueued });
  })
);

/**
 * POST /api/ratings/bulk-regenerate { callIds: string[] }
 * Reset each call back to pending (clearing the attempt counter) and enqueue it,
 * so admins/managers can re-run a selection of ratings in one shot. Capped at
 * 500 calls per request; only calls in the caller's org are touched.
 */
ratingRoutes.post(
  "/bulk-regenerate",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const body = req.body as { callIds?: unknown };
    const callIds = Array.isArray(body.callIds)
      ? Array.from(new Set(body.callIds.filter((id): id is string => typeof id === "string" && id.length > 0)))
      : [];
    if (callIds.length === 0) {
      res.status(400).json({ message: "No callIds provided." });
      return;
    }
    if (callIds.length > 500) {
      res.status(400).json({ message: "Too many calls to regenerate (limit 500)." });
      return;
    }

    // Only operate on calls that actually belong to this org — never trust the
    // client-supplied id list to be in-scope.
    const owned = await prisma.call.findMany({
      where: { id: { in: callIds }, organizationId: orgId },
      select: { id: true }
    });
    const ownedIds = owned.map((c) => c.id);
    if (ownedIds.length === 0) {
      res.status(404).json({ message: "No matching calls found." });
      return;
    }

    // Reset status + attempts so the worker treats them as fresh, then enqueue
    // each via the rating queue (same options as the single-call regenerate).
    await prisma.call.updateMany({
      where: { id: { in: ownedIds }, organizationId: orgId },
      data: { ratingStatus: "pending", ratingAttempts: 0 }
    });
    for (const callId of ownedIds) {
      await ratingQueue.add(
        { callId },
        { jobId: `rating:${callId}`, attempts: 2, removeOnComplete: 100, removeOnFail: 200 }
      );
    }

    res.json({ queued: ownedIds.length });
  })
);

/**
 * GET /api/ratings/column-values?column=<key>&<same filters as the list>
 * The distinct values of one table column, with how many calls have each,
 * under the toolbar filters and every OTHER column filter — the checklist a
 * column's filter menu shows. Declared BEFORE /:callId.
 */
ratingRoutes.get(
  "/column-values",
  asyncHandler(async (req, res) => {
    const column = String(req.query.column ?? "");
    if (!isColumnKey(column)) {
      res.status(400).json({ message: "Unknown column." });
      return;
    }
    const scope = scopeFromQuery(req.query, req.auth!.organizationId, parsePlainDate);
    const values = await queryColumnValues(scope, parseColumnFilters(req.query.filters), column);
    res.json({ values });
  })
);

/**
 * GET /api/ratings/export-all
 * Same filters as the list endpoint (agentId, source, campaignId, batchId,
 * search) but with NO pagination cap — returns the full filtered set shaped
 * exactly like the list response ({ rows, columnHeaders }) so the client can
 * build the same export grid. Collected internally in pages of 500 with a hard
 * 20000-row ceiling so a runaway export can't exhaust memory.
 *
 * Additionally accepts an OPTIONAL `from` / `to` IST date-time range (see
 * parseIstDateTime) filtering on `startedAt` — the same timestamp the export's
 * "date" column prints — so an operator can export exactly the window they
 * picked. Both bounds are inclusive and independently optional: `from` alone
 * means "everything since", `to` alone means "everything up to". Omitting both
 * preserves the previous behaviour exactly (full filtered set).
 * Declared BEFORE /:callId so the literal path wins over the param.
 */
ratingRoutes.get(
  "/export-all",
  asyncHandler(async (req, res) => {
    // Same scope as the list (the range is IST and swapped if inverted), plus
    // the table's column filters and sort, so the export matches the screen.
    const scope = scopeFromQuery(req.query, req.auth!.organizationId, parseIstDateTime);
    const filters = parseColumnFilters(req.query.filters);
    const sort = parseColumnSort(req.query.sort);

    const PAGE = 500;
    const HARD_CAP = 20_000;
    const mapped: ReturnType<typeof mapRatedCall>[] = [];
    if (hasColumnQuery(filters, sort)) {
      const ids = await queryRatingsIds(scope, filters, sort, HARD_CAP);
      for (let i = 0; i < ids.length; i += PAGE) {
        const calls = await loadCallsInOrder(ids.slice(i, i + PAGE));
        for (const c of calls) mapped.push(mapRatedCall(c as unknown as RatedCallEntity));
      }
    } else {
      const where = buildRatingsWhere(scope);
      let skip = 0;
      while (mapped.length < HARD_CAP) {
        const calls = await prisma.call.findMany({
          where,
          include: RATED_CALL_INCLUDE,
          orderBy: [{ startedAt: "desc" }, { id: "asc" }],
          skip,
          take: PAGE
        });
        if (calls.length === 0) break;
        for (const c of calls) {
          if (mapped.length >= HARD_CAP) break;
          mapped.push(mapRatedCall(c as unknown as RatedCallEntity));
        }
        skip += calls.length;
        if (calls.length < PAGE) break;
      }
    }

    // Union of column headers across all exported rows — same logic as the list
    // endpoint so the client builds an identical export grid.
    const columnHeadersSet = new Set<string>();
    for (const row of mapped) {
      for (const h of row.columnHeaders) columnHeadersSet.add(h);
    }

    res.json({ rows: mapped, columnHeaders: Array.from(columnHeadersSet) });
  })
);

/**
 * GET /api/ratings/by-phone/:phone
 * Returns all rating rows across all calls for a given candidate phone number,
 * newest first — shows the full history of attempts for one candidate.
 */
ratingRoutes.get(
  "/by-phone/:phone",
  asyncHandler(async (req, res) => {
    const phone = String(req.params.phone);
    const ratings = await prisma.callRating.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        candidatePhone: phone
      },
      include: {
        call: {
          include: {
            student: true,
            campaign: true,
            agent: true
          }
        }
      },
      orderBy: { generatedAt: "desc" }
    });

    const rows = ratings
      .filter((r) => r.call)
      .map((r) =>
        mapRatedCall({
          ...r.call,
          rating: r
        } as unknown as RatedCallEntity)
      );

    res.json({ phone, rows, total: rows.length });
  })
);

/**
 * GET /api/ratings/:callId — full rating detail for one call.
 */
ratingRoutes.get(
  "/:callId",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);
    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: {
        student: true,
        campaign: true,
        agent: true,
        rating: true,
        turns: { orderBy: { sequence: "asc" } }
      }
    });
    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }
    const mapped = mapRatedCall(call as unknown as RatedCallEntity);
    res.json({
      ...mapped,
      transcript: call.turns.map((t) => ({
        speaker: t.speaker === "assistant" ? "Agent" : "Candidate",
        text: t.text
      })),
      summary: call.summaryText ?? ""
    });
  })
);

/**
 * POST /api/ratings/:callId/regenerate — force re-run the rating for one call.
 */
ratingRoutes.post(
  "/:callId/regenerate",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);
    const call = await prisma.call.findUnique({ where: { id: callId }, select: { organizationId: true } });
    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }
    // Reset status so the worker picks it up, and enqueue immediately.
    await prisma.call.update({ where: { id: callId }, data: { ratingStatus: "pending" } });
    await ratingQueue.add(
      { callId },
      { attempts: 2, removeOnComplete: 100, removeOnFail: 200 }
    );
    res.json({ message: "Rating queued for regeneration." });
  })
);

/**
 * POST /api/ratings/:callId/rate-now — synchronous (blocking) regeneration for
 * testing / manual use. Avoid in high-volume paths.
 */
ratingRoutes.post(
  "/:callId/rate-now",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);
    const call = await prisma.call.findUnique({ where: { id: callId }, select: { organizationId: true } });
    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }
    const result = await ratingService.rateCall(callId);
    res.json(result);
  })
);
