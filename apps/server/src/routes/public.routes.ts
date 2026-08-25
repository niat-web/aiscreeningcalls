import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mapRatedCall, type RatedCallEntity } from "../utils/viewModels.js";

export const publicRoutes = Router();

// ─── GET /api/public/reports/:callId ───────────────────────────────────────
// PUBLIC (no authentication) candidate call report, looked up by the call's
// UUID. The UUID is the unguessable access key — there is NO list/enumeration
// endpoint, so a report is only reachable by someone who already has its link.
//
// Only report-facing fields are returned (candidate, agent, ratings, summary,
// transcript) — never credentials, org internals, or the raw audio recording
// URL (audio is the most sensitive PII; it is intentionally NOT exposed here).
publicRoutes.get(
  "/reports/:callId",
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
    if (!call) {
      res.status(404).json({ message: "Report not found." });
      return;
    }

    // Reuse the same mapping the in-app rating drawer uses, so the public report
    // matches exactly — then curate down to safe, public fields.
    const m = mapRatedCall(call as unknown as RatedCallEntity);

    res.json({
      callId: call.id,
      candidateName: m.candidateName,
      phone: m.phone,
      agentName: m.agentName,
      source: m.source,
      startedAt: m.startedAt,
      startedAtIso: m.startedAtIso,
      duration: m.duration,
      callStatus: m.callStatus,
      endReason: m.endReason,
      ratingStatus: m.ratingStatus,
      overallRating: m.overallRating,
      columnHeaders: m.columnHeaders,
      cells: m.cells,
      remarks: m.remarks,
      ratingTemplate: m.ratingTemplate,
      summary: call.summaryText ?? "",
      transcript: call.turns.map((t) => ({
        speaker: t.speaker === "assistant" ? "Agent" : "Candidate",
        text: t.text
      }))
    });
  })
);

// ─── GET /api/public/agent-reports/:agentId ─────────────────────────────────
// PUBLIC (no authentication) per-agent report, looked up by the agent's UUID.
// Section 1: the agent's configuration (type, welcome, prompt). Section 2: a
// live table of that agent's calls (same shape as the All Calls table). The
// UUID is the access key — no enumeration endpoint exists. Only report-facing
// fields are returned; never credentials, org internals, or recording URLs.
function agentTypeLabel(engine: string): string {
  if (engine === "announcement") return "Announcement — plays a message, then ends";
  if (engine === "gemini-live") return "Real-time voice (Gemini Live)";
  return "Two-way conversation";
}

function fmtDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return "--";
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

// Rows per page. An agent's full history can run to tens of thousands of calls
// (the busiest in production has ~14k), which is far too much to serialise into
// one response — the page is public and unauthenticated, so an unbounded query
// here is also a free way to hammer the DB. The client pages through instead.
const AGENT_REPORT_PAGE_SIZE = 100;
const AGENT_REPORT_MAX_PAGE_SIZE = 500;
// Cap on rows scanned to build the filter option lists + summary aggregates.
// These need to see the whole history, but only two small scalar fields each.
const AGENT_REPORT_FACET_SCAN = 20_000;

publicRoutes.get(
  "/agent-reports/:agentId",
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);

    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    if (!agent) {
      res.status(404).json({ message: "Agent report not found." });
      return;
    }

    // ─── Query params: paging, search, filters ──────────────────────────
    const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
    const page = Math.max(1, Number(req.query.page) || 1);
    const pageSize = Math.min(
      AGENT_REPORT_MAX_PAGE_SIZE,
      Math.max(1, Number(req.query.pageSize) || AGENT_REPORT_PAGE_SIZE)
    );
    const csv = (v: unknown): string[] =>
      typeof v === "string" && v.trim()
        ? v.split(",").map((s) => s.trim()).filter(Boolean)
        : [];
    const fStatus = csv(req.query.status);
    const fRating = csv(req.query.ratingStatus);
    const fSource = csv(req.query.source);
    // The Stats table is a RESULTS view, so ungraded calls are excluded by
    // default — a row with no duration, no score and every rating column empty
    // is noise there. An explicit `ratingStatus=pending` filter still opts them
    // back in, so the filter drawer keeps working.
    const includePending = fRating.includes("pending");
    // Marked filter: "marked", "unmarked", or both (= no constraint). Selecting
    // neither is treated as no constraint too, so the table never silently
    // empties itself when a user clears both checkboxes.
    const fMarked = csv(req.query.marked);
    const wantMarked = fMarked.includes("marked");
    const wantUnmarked = fMarked.includes("unmarked");
    // Every existing Call was backfilled to isMarked=false and @default(false)
    // covers new ones, so a plain equality check is enough. (Prisma's
    // `not: true` would NOT work here — it doesn't match documents where the
    // field is absent, which is how all pre-backfill rows were stored.)
    const markedWhere =
      wantMarked && !wantUnmarked
        ? { isMarked: true }
        : wantUnmarked && !wantMarked
          ? { isMarked: false }
          : {};
    // Duration bucket, set when the user drills in from a Stats tile
    // (e.g. "1 – 2 min"). Bounds match the Stats endpoint's buckets exactly so
    // the row count the tile advertised is the row count they land on.
    const DURATION_BUCKETS: Record<string, { gte: number; lt?: number }> = {
      "under-1m": { gte: 0, lt: 60 },
      "1-2m": { gte: 60, lt: 120 },
      "2-3m": { gte: 120, lt: 180 },
      "3-4m": { gte: 180, lt: 240 },
      "over-4m": { gte: 240 }
    };
    const fDuration = typeof req.query.duration === "string" ? req.query.duration : "";
    // Transcripts are big and only the export needs them, so they are opt-in.
    // Including them on every page load would multiply the payload for data the
    // table never renders.
    const includeTranscript = req.query.transcript === "1";
    // Date-range filter for the export ("YYYY-MM-DD"). `to` is pushed to the end
    // of that day so a same-day from/to still returns that day's calls.
    // Accepts a plain date ("2026-08-14") or a date with time
    // ("2026-08-14T13:30"). A bare date widens to the whole day so a same-day
    // from/to still returns that day; a date+time is used exactly as given.
    const parseDay = (v: unknown, endOfDay = false): Date | null => {
      if (typeof v !== "string") return null;
      const s = v.trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
        const d = new Date(`${s}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
        return Number.isNaN(d.getTime()) ? null : d;
      }
      if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(s)) {
        const withSecs = s.length === 16 ? `${s}:${endOfDay ? "59.999" : "00.000"}` : s;
        const d = new Date(`${withSecs}Z`);
        return Number.isNaN(d.getTime()) ? null : d;
      }
      return null;
    };
    const fromDate = parseDay(req.query.from);
    const toDate = parseDay(req.query.to, true);
    const dateWhere =
      fromDate || toDate
        ? { startedAt: { ...(fromDate ? { gte: fromDate } : {}), ...(toDate ? { lte: toDate } : {}) } }
        : {};
    const durationWhere = DURATION_BUCKETS[fDuration]
      ? {
          status: { in: ["completed", "silence-timeout"] },
          durationSeconds: DURATION_BUCKETS[fDuration]
        }
      : {};

    // Rating-cell filters arrive as `cell.<Header>=<Value>` pairs. A single
    // header may carry several comma-separated values ("Yes,Unclear"), which
    // match as OR within that column while separate columns still AND together
    // — the behaviour people expect from a multi-select facet.
    const fCells: Array<{ header: string; values: string[] }> = [];
    for (const [k, v] of Object.entries(req.query)) {
      if (!k.startsWith("cell.") || typeof v !== "string" || !v.trim()) continue;
      const values = v.split(",").map((s) => s.trim()).filter(Boolean);
      if (values.length) fCells.push({ header: k.slice(5), values });
    }

    // Rating values live inside CallRating.cells, a JSON blob. Prisma's Mongo
    // connector has no `path` filter for JSON, so resolve the matching callIds
    // with a raw dotted-path query and feed them back as an `id IN (...)`.
    // Doing this server-side is what makes rating filters apply to the WHOLE
    // history rather than just the rows already loaded in the browser.
    let cellCallIds: string[] | null = null;
    if (fCells.length > 0) {
      // Scoped to this agent — without it the dotted-path query would match
      // ratings belonging to every other agent on the platform.
      const mongoQuery: Record<string, unknown> = { agentId: agent.id };
      for (const { header, values } of fCells) {
        // One value → equality; several → $in, so the column matches any of them.
        mongoQuery[`cells.${header}.value`] =
          values.length === 1 ? values[0] : { $in: values };
      }
      try {
        // `find` returns only the FIRST cursor batch (~101 docs) and ignores a
        // large `limit` unless the cursor is drained — which silently truncated
        // the filter. `aggregate` with an explicit large cursor batchSize
        // returns the whole result set in one response.
        const raw = (await prisma.$runCommandRaw({
          aggregate: "CallRating",
          pipeline: [{ $match: mongoQuery }, { $project: { callId: 1, _id: 0 } }],
          cursor: { batchSize: AGENT_REPORT_FACET_SCAN }
        } as unknown as Parameters<typeof prisma.$runCommandRaw>[0])) as unknown as {
          cursor?: { firstBatch?: Array<{ callId?: string }> };
        };
        cellCallIds = (raw?.cursor?.firstBatch ?? [])
          .map((d) => d.callId)
          .filter((v): v is string => typeof v === "string");
      } catch (err) {
        console.error("[public/agent-reports] cell filter failed:", (err as Error).message);
        cellCallIds = [];
      }
    }

    // Source filter arrives as batch/campaign NAMES (that's what the table
    // shows), so resolve them back to ids before querying.
    let sourceWhere: Record<string, unknown> | null = null;
    if (fSource.length) {
      const [mb, mc] = await Promise.all([
        prisma.batch.findMany({
          where: { organizationId: agent.organizationId, name: { in: fSource } },
          select: { id: true }
        }),
        prisma.campaign.findMany({
          where: { organizationId: agent.organizationId, name: { in: fSource } },
          select: { id: true }
        })
      ]);
      const or: Array<Record<string, unknown>> = [];
      if (mb.length) or.push({ batchId: { in: mb.map((b) => b.id) } });
      if (mc.length) or.push({ campaignId: { in: mc.map((c) => c.id) } });
      if (fSource.includes("Test call")) or.push({ batchId: null, campaignId: null });
      // No name matched → force an empty result rather than silently ignoring.
      // Uses batchId (not id) so it can't collide with the cell-filter's
      // `id: { in: [...] }` clause below.
      sourceWhere = or.length ? { OR: or } : { batchId: "__no_match__" };
    }

    // Everything the table can show for this agent, before the user's own
    // filters. Header totals and facets are counted against this so they always
    // agree with what paging can actually reach.
    const baseScope: Record<string, unknown> = {
      agentId: agent.id,
      ...(includePending ? {} : { ratingStatus: { not: "pending" } })
    };

    // Search, source and marked each need their own OR group. Spreading them
    // into one object would make the last `OR` key silently overwrite the
    // others, so every OR-shaped clause goes into AND as a separate entry.
    const andClauses: Array<Record<string, unknown>> = [];
    if (sourceWhere) andClauses.push(sourceWhere);
    if (Object.keys(markedWhere).length > 0) andClauses.push(markedWhere);
    if (q) {
      andClauses.push({
        OR: [
          { targetName: { contains: q, mode: "insensitive" } },
          { targetPhone: { contains: q, mode: "insensitive" } },
          { targetEmail: { contains: q, mode: "insensitive" } }
        ]
      });
    }

    const where: Record<string, unknown> = {
      agentId: agent.id,
      ...(fStatus.length ? { status: { in: fStatus } } : {}),
      ...(fRating.length
        ? { ratingStatus: { in: fRating } }
        : includePending
          ? {}
          : { ratingStatus: { not: "pending" } }),
      ...(cellCallIds ? { id: { in: cellCallIds } } : {}),
      ...dateWhere,
      // Duration goes through AND: it carries its own `status` constraint
      // (answered calls only), which would otherwise overwrite a user-selected
      // status filter spread into the same object.
      ...(andClauses.length || Object.keys(durationWhere).length
        ? { AND: [...andClauses, ...(Object.keys(durationWhere).length ? [durationWhere] : [])] }
        : {})
    };

    // ─── Sorting ────────────────────────────────────────────────────────
    // Only scalar Call columns can be sorted in the DB. Rating-derived columns
    // live in a JSON blob and are deliberately not offered as sort keys.
    const SORTABLE: Record<string, string> = {
      Date: "startedAt",
      Candidate: "targetName",
      Mobile: "targetPhone",
      Email: "targetEmail",
      Duration: "durationSeconds",
      Status: "status"
    };
    const sortKey = typeof req.query.sort === "string" ? req.query.sort : "";
    const sortDir = req.query.dir === "asc" ? "asc" : "desc";
    const orderBy =
      sortKey && SORTABLE[sortKey]
        ? { [SORTABLE[sortKey]]: sortDir }
        : { startedAt: "desc" as const };

    const [org, calls, matching, statusGroups, ratingGroups, totalAll, completedAll, ratedAll, markedAll, unmarkedAll, avgAgg] =
      await Promise.all([
        prisma.organization.findUnique({ where: { id: agent.organizationId }, select: { name: true } }),
        prisma.call.findMany({
          where,
          orderBy: orderBy as never,
          skip: (page - 1) * pageSize,
          take: pageSize,
          // `rating` is included so mapRatedCall can normalise BOTH the current
          // `cells`/`columnHeaders` shape and the legacy skillRatings shape.
          //
          // student/campaign/agent are deliberately NOT included: `agent: true`
          // would repeat the full system prompt on every row, and mapRatedCall
          // only reads them for fields this endpoint already resolves itself.
          include: { rating: true }
        }),
        prisma.call.count({ where }),
        // groupBy counts in the DB across the agent's ENTIRE history. The old
        // approach pulled up to 20k rows and tallied them in JS, which silently
        // undercounted once an agent passed that many calls.
        //
        // `baseScope` carries the same ungraded-call exclusion as the row query,
        // so the header totals and the filter facets describe exactly the set
        // the table can actually show. Without it the toolbar would advertise
        // 16,771 calls the user could never page to.
        prisma.call.groupBy({
          by: ["status"],
          where: baseScope,
          _count: { _all: true }
        }),
        prisma.call.groupBy({
          by: ["ratingStatus"],
          where: { agentId: agent.id },
          _count: { _all: true }
        }),
        prisma.call.count({ where: baseScope }),
        prisma.call.count({ where: { ...baseScope, status: "completed" } }),
        prisma.call.count({ where: { ...baseScope, ratingStatus: "rated" } }),
        prisma.call.count({ where: { ...baseScope, isMarked: true } }),
        prisma.call.count({ where: { ...baseScope, isMarked: false } }),
        prisma.callRating.aggregate({
          where: { call: { agentId: agent.id }, status: "rated", overallRating: { not: null } },
          _avg: { overallRating: true }
        })
      ]);

    // Resolve source (batch/campaign) names in bulk (no N+1).
    const campaignIds = [...new Set(calls.map((c) => c.campaignId).filter(Boolean) as string[])];
    const batchIds = [...new Set(calls.map((c) => c.batchId).filter(Boolean) as string[])];
    const [campaigns, batches] = await Promise.all([
      prisma.campaign.findMany({ where: { id: { in: campaignIds } }, select: { id: true, name: true } }),
      prisma.batch.findMany({ where: { id: { in: batchIds } }, select: { id: true, name: true } })
    ]);
    const campaignName = new Map(campaigns.map((c) => [c.id, c.name]));
    const batchName = new Map(batches.map((b) => [b.id, b.name]));

    // Summary strip — whole-history aggregates, computed in the DB so they stay
    // correct regardless of which page is being viewed.
    const avgOverall =
      avgAgg._avg.overallRating != null
        ? Math.round(avgAgg._avg.overallRating * 100) / 100
        : null;

    // Project this page's calls through the shared rating mapper, keyed by id.
    const rated_ = new Map(
      calls.map((c) => [c.id, mapRatedCall(c as unknown as RatedCallEntity)])
    );

    // Rating column headers. The table must keep a STABLE column set across
    // pages, so these come from the agent's bound template rather than from
    // whichever rows this page happens to contain. Any header a page's rows use
    // but the template doesn't list is appended, so legacy ratings written under
    // an older template still render.
    const tplSlug =
      (agent as unknown as { ratingTemplate?: string }).ratingTemplate || "screening";
    const tpl = await prisma.ratingTemplate.findFirst({
      where: { organizationId: agent.organizationId, slug: tplSlug },
      select: { columnHeaders: true }
    });
    const headerOrder: string[] = [...(tpl?.columnHeaders ?? [])];
    for (const c of calls) {
      for (const h of rated_.get(c.id)?.columnHeaders ?? []) {
        if (h && !headerOrder.includes(h)) headerOrder.push(h);
      }
    }

    // Filter facets over the agent's full history, so the drawer's options and
    // counts describe everything — not just the page in view.
    // Source facet. Counting by batch/campaign ID in the DB and then mapping to
    // names gives real numbers — listing batch names alone reported 0 for every
    // source because nothing was ever counted.
    const [batchGroups, campaignGroups, testCount] = await Promise.all([
      prisma.call.groupBy({
        by: ["batchId"],
        where: { agentId: agent.id, batchId: { not: null } },
        _count: { _all: true }
      }),
      prisma.call.groupBy({
        by: ["campaignId"],
        where: { agentId: agent.id, campaignId: { not: null } },
        _count: { _all: true }
      }),
      prisma.call.count({ where: { agentId: agent.id, batchId: null, campaignId: null } })
    ]);
    const [allBatches, allCampaigns] = await Promise.all([
      prisma.batch.findMany({
        where: { id: { in: batchGroups.map((g) => g.batchId).filter(Boolean) as string[] } },
        select: { id: true, name: true }
      }),
      prisma.campaign.findMany({
        where: { id: { in: campaignGroups.map((g) => g.campaignId).filter(Boolean) as string[] } },
        select: { id: true, name: true }
      })
    ]);
    const bName = new Map(allBatches.map((b) => [b.id, b.name]));
    const cName = new Map(allCampaigns.map((c) => [c.id, c.name]));
    // Two batches can share a name, so counts are merged by name.
    const sourceCounts = new Map<string, number>();
    for (const g of batchGroups) {
      const n = g.batchId ? bName.get(g.batchId) : null;
      if (n) sourceCounts.set(n, (sourceCounts.get(n) ?? 0) + g._count._all);
    }
    for (const g of campaignGroups) {
      const n = g.campaignId ? cName.get(g.campaignId) : null;
      if (n) sourceCounts.set(n, (sourceCounts.get(n) ?? 0) + g._count._all);
    }
    if (testCount > 0) sourceCounts.set("Test call", testCount);
    // Distinct values for each rating column, across the agent's whole history.
    // One raw aggregation per column would be N round-trips, so instead sample
    // the rating docs once and tally client-side in the handler.
    const cellFacets: Record<string, Array<{ value: string; count: number }>> = {};
    if (headerOrder.length > 0) {
      try {
        // One $group per column via $facet — counting happens in Mongo, so this
        // reflects the agent's ENTIRE rating history rather than a sampled page.
        const facetSpec: Record<string, unknown> = {};
        for (const h of headerOrder) {
          facetSpec[h] = [
            { $match: { [`cells.${h}.value`]: { $exists: true, $ne: "N/A" } } },
            { $group: { _id: `$cells.${h}.value`, n: { $sum: 1 } } },
            { $sort: { n: -1 } },
            { $limit: 50 }
          ];
        }
        const raw = (await prisma.$runCommandRaw({
          aggregate: "CallRating",
          pipeline: [{ $match: { agentId: agent.id } }, { $facet: facetSpec }],
          cursor: {}
        } as unknown as Parameters<typeof prisma.$runCommandRaw>[0])) as unknown as {
          cursor?: {
            firstBatch?: Array<Record<string, Array<{ _id?: string; n?: number }>>>;
          };
        };
        const grouped = raw?.cursor?.firstBatch?.[0] ?? {};
        for (const h of headerOrder) {
          const rows = (grouped[h] ?? [])
            .filter((r) => typeof r._id === "string" && r._id)
            .map((r) => ({ value: String(r._id), count: Number(r.n ?? 0) }));
          if (rows.length) cellFacets[h] = rows;
        }
      } catch (err) {
        console.error("[public/agent-reports] cell facets failed:", (err as Error).message);
      }
    }

    const fromGroups = (
      rows: Array<{ _count: { _all: number } } & Record<string, unknown>>,
      key: string
    ) =>
      rows
        .map((r) => ({ value: String(r[key] ?? "").trim(), count: r._count._all }))
        .filter((r) => r.value)
        .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value));

    const facets = {
      status: fromGroups(statusGroups, "status"),
      ratingStatus: fromGroups(ratingGroups, "ratingStatus"),
      source: Array.from(sourceCounts, ([value, count]) => ({ value, count })).sort(
        (a, b) => b.count - a.count || a.value.localeCompare(b.value)
      ),
      // Counted directly rather than as (total - marked): the two counts run
      // concurrently, so a mark landing between them made the subtraction drift
      // by one. Counts span the agent's whole history, so "Unmarked" correctly
      // includes calls dialled long after the marks were made.
      marked: [
        { value: "marked", count: markedAll },
        { value: "unmarked", count: unmarkedAll }
      ],
      cells: cellFacets
    };

    res.json({
      agentId: agent.id,
      agentName: agent.name,
      organizationName: org?.name ?? "—",
      agentType: agentTypeLabel(agent.conversationEngine),
      conversationEngine: agent.conversationEngine,
      welcomeMessage: agent.welcomeMessage ?? "",
      prompt: agent.systemPrompt ?? "",
      language: agent.language ?? "English",
      stats: { total: totalAll, completed: completedAll, rated: ratedAll, marked: markedAll, avgOverall },
      // Paging metadata for the Stats table.
      page,
      pageSize,
      matching,
      totalPages: Math.max(1, Math.ceil(matching / pageSize)),
      ratingColumns: headerOrder,
      facets,
      calls: calls.map((c) => {
        let sourceType: "campaign" | "batch" | "test" = "test";
        let sourceName = "Test call";
        if (c.campaignId) {
          sourceType = "campaign";
          sourceName = campaignName.get(c.campaignId) ?? "Campaign";
        } else if (c.batchId) {
          sourceType = "batch";
          sourceName = batchName.get(c.batchId) ?? "Batch";
        }
        const m = rated_.get(c.id);
        return {
          id: c.id,
          candidateName: c.targetName ?? "—",
          phone: c.targetPhone ?? "—",
          email: c.targetEmail ?? "—",
          sourceType,
          sourceName,
          status: c.status,
          duration: fmtDuration(c.durationSeconds),
          startedAtIso: c.startedAt.toISOString(),
          isMarked: c.isMarked === true,
          ...(includeTranscript ? { transcript: c.transcriptText ?? "" } : {}),
          // ─── rating fields (Stats tab) ───────────────────────────────────
          ratingStatus: c.ratingStatus ?? "pending",
          overallRating: m?.overallRating ?? null,
          endReason: m?.endReason ?? "",
          remarks: m?.remarks ?? "",
          followUpStatus: m?.followUpStatus ?? "",
          callBack: m?.callBack ?? "",
          cells: m?.cells ?? {}
        };
      })
    });
  })
);

// ─── POST /api/public/agent-reports/:agentId/mark ───────────────────────────
// Toggle the manual shortlist flag on one or more of THIS agent's calls.
//
// Scoped by agentId in the update filter, so a caller holding one agent's
// report link can never flip marks on another agent's calls. Ids that don't
// belong to this agent are silently ignored rather than erroring, which keeps
// a partially-stale client page from failing the whole request.
//
// Marks are shared team state: this page is public, so anyone with the link can
// change them and there is no per-user attribution.
publicRoutes.post(
  "/agent-reports/:agentId/mark",
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);
    const body = req.body as { callIds?: unknown; marked?: unknown };

    const callIds = Array.isArray(body.callIds)
      ? body.callIds.filter((v): v is string => typeof v === "string").slice(0, 5_000)
      : [];
    const marked = body.marked === true;

    if (callIds.length === 0) {
      res.status(400).json({ message: "callIds is required." });
      return;
    }

    const agent = await prisma.agent.findUnique({ where: { id: agentId }, select: { id: true } });
    if (!agent) {
      res.status(404).json({ message: "Agent report not found." });
      return;
    }

    const result = await prisma.call.updateMany({
      where: { id: { in: callIds }, agentId: agent.id },
      data: { isMarked: marked, markedAt: marked ? new Date() : null }
    });

    const markedTotal = await prisma.call.count({ where: { agentId: agent.id, isMarked: true } });
    res.json({ updated: result.count, marked, markedTotal });
  })
);

// ─── GET /api/public/agent-reports/:agentId/stats ───────────────────────────
// Aggregate dashboard for the agent report's Stats tab. Every number is counted
// in the database over the agent's FULL history — nothing is derived from a
// page of rows, so the totals stay correct however large the agent gets.
//
// `range` narrows to today / this week / this month; omitted means all time.
publicRoutes.get(
  "/agent-reports/:agentId/stats",
  asyncHandler(async (req, res) => {
    const agentId = String(req.params.agentId);
    const agent = await prisma.agent.findUnique({
      where: { id: agentId },
      select: { id: true, name: true, organizationId: true }
    });
    if (!agent) {
      res.status(404).json({ message: "Agent report not found." });
      return;
    }

    // Range filter. Boundaries are computed from "now" on the server so the
    // numbers can't drift with the viewer's clock.
    const range = typeof req.query.range === "string" ? req.query.range : "all";
    const now = new Date();
    let since: Date | null = null;
    if (range === "today") {
      since = new Date(now); since.setHours(0, 0, 0, 0);
    } else if (range === "week") {
      since = new Date(now); since.setDate(since.getDate() - 7);
    } else if (range === "month") {
      since = new Date(now); since.setDate(since.getDate() - 30);
    }
    const base: Record<string, unknown> = {
      agentId: agent.id,
      ...(since ? { startedAt: { gte: since } } : {})
    };

    const ANSWERED = ["completed", "silence-timeout"];

    // Duration buckets are inclusive-low / exclusive-high so a call is counted
    // exactly once. Only answered calls have a meaningful duration.
    const bucket = (lo: number, hi: number | null) =>
      prisma.call.count({
        where: {
          ...base,
          status: { in: ANSWERED },
          durationSeconds: hi === null ? { gte: lo } : { gte: lo, lt: hi }
        }
      });

    const [
      total, completed, busy, noAnswer, failed, queued, paused, silenceTimeout,
      rated, ratingPending, ratingSkipped, ratingFailed,
      under1m, min1to2, min2to3, min3to4, over4m,
      avgAgg, durAgg
    ] = await Promise.all([
      prisma.call.count({ where: base }),
      prisma.call.count({ where: { ...base, status: "completed" } }),
      prisma.call.count({ where: { ...base, status: "busy" } }),
      prisma.call.count({ where: { ...base, status: "no-answer" } }),
      prisma.call.count({ where: { ...base, status: "failed" } }),
      prisma.call.count({ where: { ...base, status: "queued" } }),
      prisma.call.count({ where: { ...base, status: "paused" } }),
      prisma.call.count({ where: { ...base, status: "silence-timeout" } }),
      prisma.call.count({ where: { ...base, ratingStatus: "rated" } }),
      prisma.call.count({ where: { ...base, ratingStatus: "pending" } }),
      prisma.call.count({ where: { ...base, ratingStatus: "skipped" } }),
      prisma.call.count({ where: { ...base, ratingStatus: "failed" } }),
      bucket(0, 60), bucket(60, 120), bucket(120, 180), bucket(180, 240), bucket(240, null),
      prisma.callRating.aggregate({
        where: {
          call: { agentId: agent.id, ...(since ? { startedAt: { gte: since } } : {}) },
          status: "rated",
          overallRating: { not: null }
        },
        _avg: { overallRating: true }
      }),
      prisma.call.aggregate({
        where: { ...base, status: { in: ANSWERED }, durationSeconds: { gt: 0 } },
        _sum: { durationSeconds: true },
        _avg: { durationSeconds: true }
      })
    ]);

    const answered = completed + silenceTimeout;
    const unanswered = busy + noAnswer + failed;

    // Daily trend for the chart. Grouping by day in Mongo via Prisma is awkward,
    // so pull just the two scalar fields for the window and bucket in memory —
    // bounded by ONE call per row and capped, unlike shipping full rows.
    const trendSince = since ?? new Date(now.getTime() - 30 * 864e5);
    const trendRows = await prisma.call.findMany({
      where: { agentId: agent.id, startedAt: { gte: trendSince } },
      select: { startedAt: true, status: true },
      take: 20_000
    });
    const byDay = new Map<string, { total: number; answered: number }>();
    for (const r of trendRows) {
      const key = r.startedAt.toISOString().slice(0, 10);
      const e = byDay.get(key) ?? { total: 0, answered: 0 };
      e.total++;
      if (ANSWERED.includes(r.status)) e.answered++;
      byDay.set(key, e);
    }
    const trend = Array.from(byDay, ([date, v]) => ({ date, ...v })).sort((a, b) =>
      a.date.localeCompare(b.date)
    );

    res.json({
      agentId: agent.id,
      agentName: agent.name,
      range,
      totals: {
        total, answered, unanswered,
        answerRate: total > 0 ? Math.round((answered / total) * 1000) / 10 : 0,
        totalMinutes: Math.round((durAgg._sum.durationSeconds ?? 0) / 60),
        avgDurationSeconds: Math.round(durAgg._avg.durationSeconds ?? 0)
      },
      status: [
        { key: "completed", label: "Completed", count: completed },
        { key: "busy", label: "Busy", count: busy },
        { key: "no-answer", label: "No answer", count: noAnswer },
        { key: "silence-timeout", label: "Went silent", count: silenceTimeout },
        { key: "failed", label: "Failed", count: failed },
        { key: "queued", label: "Queued", count: queued },
        { key: "paused", label: "Paused", count: paused }
      ].filter((s) => s.count > 0),
      ratings: {
        rated, pending: ratingPending, skipped: ratingSkipped, failed: ratingFailed,
        avgOverall:
          avgAgg._avg.overallRating != null
            ? Math.round(avgAgg._avg.overallRating * 100) / 100
            : null,
        // Of the calls that were answered, how many actually produced a rating.
        coverage: answered > 0 ? Math.round((rated / answered) * 1000) / 10 : 0
      },
      duration: [
        { key: "under-1m", label: "Under 1 min", count: under1m },
        { key: "1-2m", label: "1 – 2 min", count: min1to2 },
        { key: "2-3m", label: "2 – 3 min", count: min2to3 },
        { key: "3-4m", label: "3 – 4 min", count: min3to4 },
        { key: "over-4m", label: "Over 4 min", count: over4m }
      ],
      trend
    });
  })
);
