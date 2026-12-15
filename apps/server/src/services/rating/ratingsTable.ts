import { prisma } from "../../db/prisma.js";

/**
 * Column filters and sorting for the Ratings tables (the /ratings page and the
 * table embedded in a batch / campaign overview).
 *
 * The tables are paginated on the server, so a filter or sort must cover the
 * WHOLE filtered set — sorting one page of 50 would be wrong. Everything runs
 * as a single MongoDB aggregation that hands back only the ids of the page
 * being viewed plus the counts; the full rows for those ids are then loaded the
 * usual way. Doing it in Mongo (not by loading every rating into Node) keeps
 * the server's event loop free, so live calls never stutter while someone
 * filters a 30,000-row table.
 *
 * Column keys (shared with the web app):
 *   date, candidate, phone, source, agent, duration, endReason, overall,
 *   callStatus, callBack, remarks, and "cell:<template header>".
 * Every computed value mirrors what mapRatedCall shows in the table, so a
 * filter matches exactly what the operator sees.
 */

export type ColumnFilter =
  | { type: "text"; contains: string }
  | { type: "values"; values: string[] }
  | { type: "range"; min?: number; max?: number }
  | { type: "date"; from?: string; to?: string };

export interface ColumnSort {
  key: string;
  dir: 1 | -1;
}

/** The table's base scope: the toolbar filters, before any column filter. */
export interface RatingsScope {
  organizationId: string;
  source: string;
  agentId?: string;
  campaignId?: string;
  batchId?: string;
  search: string;
  from?: Date | null;
  to?: Date | null;
}

export const RATED_CALL_STATUSES = ["completed", "timeout", "silence-timeout"];

const FIXED_KEYS = new Set([
  "date",
  "candidate",
  "phone",
  "source",
  "agent",
  "duration",
  "endReason",
  "overall",
  "callStatus",
  "callBack",
  "remarks"
]);
const CELL_PREFIX = "cell:";
// Values the table renders as an empty / muted cell. They sort to the bottom
// in both directions, like blanks in a spreadsheet.
const BLANK_VALUES = [null, "", "N/A", "Unknown", "Unclear", "--"];

export function isColumnKey(key: string): boolean {
  return (
    FIXED_KEYS.has(key) ||
    (key.startsWith(CELL_PREFIX) && key.length > CELL_PREFIX.length && key.length <= 200)
  );
}

// India Standard Time is a fixed UTC+5:30 offset (no DST), so a plain shift is
// exact. The tables show IST, so date filters are entered and read as IST.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Parse an `<input type="datetime-local">` value ("YYYY-MM-DDTHH:mm", optional
 * ":ss") interpreted as IST, and return the matching UTC instant. A bare date
 * anchors to 00:00 IST. Returns null on anything unparseable, which callers
 * treat as "no bound" — a malformed value must never narrow a result to zero.
 */
export function parseIstDateTime(raw: string | undefined): Date | null {
  if (!raw) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(raw.trim());
  if (!m) return null;
  const [, y, mo, d, hh, mm, ss] = m;
  const utcMs = Date.UTC(
    Number(y),
    Number(mo) - 1,
    Number(d),
    Number(hh ?? "0"),
    Number(mm ?? "0"),
    Number(ss ?? "0")
  );
  const instant = new Date(utcMs - IST_OFFSET_MS);
  return Number.isNaN(instant.getTime()) ? null : instant;
}

function finiteOrUndefined(v: unknown): number | undefined {
  if (v === null || v === undefined || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

/** Parse the `filters` query param (JSON). Anything malformed is dropped. */
export function parseColumnFilters(raw: unknown): Record<string, ColumnFilter> {
  if (typeof raw !== "string" || !raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  const out: Record<string, ColumnFilter> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>).slice(0, 40)) {
    if (!isColumnKey(key) || !value || typeof value !== "object") continue;
    const f = value as Record<string, unknown>;
    if (f.type === "text" && typeof f.contains === "string" && f.contains.trim()) {
      out[key] = { type: "text", contains: f.contains.trim().slice(0, 200) };
    } else if (f.type === "values" && Array.isArray(f.values)) {
      const values = f.values
        .filter((v): v is string => typeof v === "string")
        .slice(0, 500)
        .map((v) => v.slice(0, 300));
      // An empty list would match nothing; the UI never sends one.
      if (values.length > 0) out[key] = { type: "values", values };
    } else if (f.type === "range") {
      let min = finiteOrUndefined(f.min);
      let max = finiteOrUndefined(f.max);
      if (min !== undefined && max !== undefined && min > max) [min, max] = [max, min];
      if (min !== undefined || max !== undefined) out[key] = { type: "range", min, max };
    } else if (f.type === "date") {
      const from = typeof f.from === "string" && parseIstDateTime(f.from) ? f.from : undefined;
      const to = typeof f.to === "string" && parseIstDateTime(f.to) ? f.to : undefined;
      if (from || to) out[key] = { type: "date", from, to };
    }
  }
  return out;
}

/** Parse the `sort` query param: "<columnKey>:asc" | "<columnKey>:desc". */
export function parseColumnSort(raw: unknown): ColumnSort | null {
  if (typeof raw !== "string") return null;
  const i = raw.lastIndexOf(":");
  if (i <= 0) return null;
  const key = raw.slice(0, i);
  const dir = raw.slice(i + 1);
  if (!isColumnKey(key) || (dir !== "asc" && dir !== "desc")) return null;
  return { key, dir: dir === "asc" ? 1 : -1 };
}

export function hasColumnQuery(filters: Record<string, ColumnFilter>, sort: ColumnSort | null): boolean {
  return Object.keys(filters).length > 0 || sort !== null;
}

/**
 * Prisma `where` for the toolbar scope — used when no column filter or sort is
 * active (the plain newest-first listing). Same rules as the aggregation's
 * base match, so both paths return the same set.
 */
export function buildRatingsWhere(scope: RatingsScope): Record<string, unknown> {
  const where: Record<string, unknown> = {
    organizationId: scope.organizationId,
    status: { in: RATED_CALL_STATUSES }
  };
  const and: Record<string, unknown>[] = [];
  if (scope.agentId) where.agentId = scope.agentId;
  if (scope.campaignId) {
    where.campaignId = scope.campaignId;
  } else if (scope.source === "campaign") {
    where.campaignId = { not: null };
  } else if (scope.source === "test") {
    // The table labels a call "test" whenever it has no campaign. In Prisma's
    // Mongo connector `null` alone matches only an explicit null, not a field
    // that was never written (batch calls), so match both.
    and.push({ OR: [{ campaignId: null }, { campaignId: { isSet: false } }] });
  }
  if (scope.batchId) where.batchId = scope.batchId;
  const { lo, hi } = orderedRange(scope.from, scope.to);
  if (lo || hi) {
    where.startedAt = { ...(lo ? { gte: lo } : {}), ...(hi ? { lte: hi } : {}) };
  }
  if (scope.search) {
    const search = scope.search;
    and.push({
      OR: [
        { targetName: { contains: search, mode: "insensitive" } },
        { targetPhone: { contains: search } },
        {
          student: {
            is: {
              OR: [{ name: { contains: search, mode: "insensitive" } }, { phone: { contains: search } }]
            }
          }
        },
        { agent: { is: { name: { contains: search, mode: "insensitive" } } } }
      ]
    });
  }
  if (and.length > 0) where.AND = and;
  return where;
}

// If a range was given in the wrong order, use the window clearly meant
// instead of returning nothing.
function orderedRange(from?: Date | null, to?: Date | null): { lo: Date | null; hi: Date | null } {
  const lo = from ?? null;
  const hi = to ?? null;
  if (lo && hi && lo > hi) return { lo: hi, hi: lo };
  return { lo, hi };
}

// ─── Aggregation ──────────────────────────────────────────────────────────

/**
 * What a column reads beyond the Call document:
 *   rating   — the CallRating document (cells, overall, follow-up fields)
 *   student  — the linked Student (name / phone)
 *   fallback — CallRating only for calls missing targetName / targetPhone
 *              (the last resort for the candidate column), so the join is
 *              skipped for everyone else
 */
type Lookup = "rating" | "student" | "fallback";

interface FieldSpec {
  expr: unknown;
  needs: Lookup[];
  /** "number": numeric column. "cell": a template cell (string that may hold a number). */
  kind: "number" | "string" | "cell" | "date";
}

/** Per-request facts the pipeline needs, read once up front. */
interface PipelineContext {
  agentIds: string[];
  agentNames: string[];
  /** Whether any call in scope links a Student (else that join is skipped). */
  hasStudents: boolean;
  /** Toolbar search, resolved to ids so it needs no join. */
  searchStudentIds: string[];
  searchAgentIds: string[];
}

async function loadContext(scope: RatingsScope): Promise<PipelineContext> {
  const [agents, studentCall] = await Promise.all([
    prisma.agent.findMany({ where: { organizationId: scope.organizationId }, select: { id: true, name: true } }),
    prisma.call.findFirst({
      where: { ...buildRatingsWhere({ ...scope, search: "" }), studentId: { not: null } },
      select: { id: true }
    })
  ]);
  let searchStudentIds: string[] = [];
  let searchAgentIds: string[] = [];
  if (scope.search) {
    const s = scope.search.toLowerCase();
    searchAgentIds = agents.filter((a) => a.name.toLowerCase().includes(s)).map((a) => a.id);
    if (studentCall) {
      const students = await prisma.student.findMany({
        where: {
          campaign: { organizationId: scope.organizationId },
          OR: [{ name: { contains: scope.search, mode: "insensitive" } }, { phone: { contains: scope.search } }]
        },
        select: { id: true },
        take: 5000
      });
      searchStudentIds = students.map((st) => st.id);
    }
  }
  return {
    agentIds: agents.map((a) => a.id),
    agentNames: agents.map((a) => a.name),
    hasStudents: !!studentCall,
    searchStudentIds,
    searchAgentIds
  };
}

const END_REASON_EXPR = {
  $switch: {
    branches: [
      { case: { $eq: ["$subStatus", "callback-requested"] }, then: "Callback requested" },
      // Same rules as presentEndReason in viewModels.ts: "completed" status
      // only means the candidate took part; endReason says how it ended.
      { case: { $and: [{ $eq: ["$status", "completed"] }, { $in: [{ $ifNull: ["$endReason", ""] }, ["stop", "disconnected"]] }] }, then: "Partial — ended midway" },
      { case: { $and: [{ $eq: ["$status", "completed"] }, { $in: [{ $ifNull: ["$endReason", ""] }, ["timeout"]] }] }, then: "Call time limit reached" },
      { case: { $and: [{ $eq: ["$status", "completed"] }, { $in: [{ $ifNull: ["$endReason", ""] }, ["silence-timeout"]] }] }, then: "Candidate went silent" },
      { case: { $and: [{ $eq: ["$status", "completed"] }, { $in: [{ $ifNull: ["$endReason", ""] }, ["voicemail"]] }] }, then: "Voicemail" },
      { case: { $eq: ["$status", "completed"] }, then: "Completed all questions" },
      { case: { $eq: ["$status", "silence-timeout"] }, then: "Candidate went silent" },
      { case: { $eq: ["$status", "timeout"] }, then: "Call time limit reached" }
    ],
    default: "$status"
  }
};

function fieldSpec(key: string, ctx: PipelineContext): FieldSpec {
  switch (key) {
    case "date":
      return { expr: "$startedAt", needs: [], kind: "date" };
    case "candidate":
      return {
        expr: { $ifNull: ["$_st.name", "$targetName", "$_r.candidateName", "Test Caller"] },
        needs: ["student", "fallback"],
        kind: "string"
      };
    case "phone":
      return {
        expr: { $ifNull: ["$_st.phone", "$targetPhone", "$_r.candidatePhone", "--"] },
        needs: ["student", "fallback"],
        kind: "string"
      };
    case "source":
      return { expr: { $cond: [{ $ifNull: ["$campaignId", false] }, "campaign", "test"] }, needs: [], kind: "string" };
    case "agent":
      // Name from the org's agent list (a join would drag every agent's whole
      // prompt through the pipeline once per call).
      return {
        expr: {
          $let: {
            vars: { i: { $indexOfArray: [{ $literal: ctx.agentIds }, "$agentId"] } },
            in: { $cond: [{ $gte: ["$$i", 0] }, { $arrayElemAt: [{ $literal: ctx.agentNames }, "$$i"] }, "--"] }
          }
        },
        needs: [],
        kind: "string"
      };
    case "duration":
      return { expr: { $ifNull: ["$durationSeconds", 0] }, needs: [], kind: "number" };
    case "endReason":
      return { expr: END_REASON_EXPR, needs: [], kind: "string" };
    case "overall":
      return { expr: { $ifNull: ["$_r.overallRating", null] }, needs: ["rating"], kind: "number" };
    case "callStatus":
      return { expr: { $ifNull: ["$_r.followUpStatus", ""] }, needs: ["rating"], kind: "string" };
    case "callBack":
      return { expr: { $ifNull: ["$_r.callBack", ""] }, needs: ["rating"], kind: "string" };
    case "remarks":
      return { expr: { $ifNull: ["$_r.remarks", ""] }, needs: ["rating"], kind: "string" };
    default: {
      const header = key.slice(CELL_PREFIX.length);
      // A plain field path is much faster; headers containing "." or "$"
      // can't be written as a path, so those go through $getField.
      const value = /^[^.$][^.]*$/.test(header)
        ? `$_r.cells.${header}.value`
        : {
            $getField: {
              field: "value",
              input: { $getField: { field: { $literal: header }, input: { $ifNull: ["$_r.cells", {}] } } }
            }
          };
      return {
        expr: { $convert: { input: value, to: "string", onError: "", onNull: "" } },
        needs: ["rating"],
        kind: "cell"
      };
    }
  }
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const ejsonDate = (d: Date) => ({ $date: d.toISOString() });

interface PipelineOptions {
  scope: RatingsScope;
  filters: Record<string, ColumnFilter>;
  sort?: ColumnSort | null;
  /** Column whose own filter is ignored (its value list is being built). */
  excludeFilterKey?: string;
  /** Columns that must be computed even without a filter/sort (value lists). */
  extraKeys?: string[];
}

interface BuiltPipeline {
  stages: Record<string, unknown>[];
  /** Name of the computed field for each column key. */
  field: Map<string, string>;
  /** Stages that order the rows (newest first when no column sort). */
  sortStages: Record<string, unknown>[];
}

function buildPipeline(opts: PipelineOptions, ctx: PipelineContext): BuiltPipeline {
  const { scope, sort } = opts;
  const filters = Object.fromEntries(
    Object.entries(opts.filters).filter(([k]) => k !== opts.excludeFilterKey)
  );

  // 1) Toolbar scope — indexed fields first.
  const match: Record<string, unknown> = {
    organizationId: scope.organizationId,
    status: { $in: RATED_CALL_STATUSES }
  };
  if (scope.agentId) match.agentId = scope.agentId;
  if (scope.campaignId) match.campaignId = scope.campaignId;
  else if (scope.source === "campaign") match.campaignId = { $ne: null };
  else if (scope.source === "test") match.campaignId = null; // null or never set
  if (scope.batchId) match.batchId = scope.batchId;
  const startedAt: Record<string, unknown> = {};
  const { lo, hi } = orderedRange(scope.from, scope.to);
  if (lo) startedAt.$gte = ejsonDate(lo);
  if (hi) startedAt.$lte = ejsonDate(hi);
  // The Date column filter is a plain range on startedAt — apply it here too.
  const dateFilter = filters.date;
  if (dateFilter?.type === "date") {
    const r = orderedRange(parseIstDateTime(dateFilter.from), parseIstDateTime(dateFilter.to));
    if (r.lo) startedAt.$gte = ejsonDate(lo && lo > r.lo ? lo : r.lo);
    if (r.hi) startedAt.$lte = ejsonDate(hi && hi < r.hi ? hi : r.hi);
  }
  if (Object.keys(startedAt).length > 0) match.startedAt = startedAt;

  const stages: Record<string, unknown>[] = [
    { $match: match },
    // Carry only what the filters / sort read — never the transcript.
    {
      $project: {
        _id: 1,
        startedAt: 1,
        durationSeconds: 1,
        status: 1,
        subStatus: 1,
        endReason: 1,
        campaignId: 1,
        targetName: 1,
        targetPhone: 1,
        studentId: 1,
        agentId: 1,
        ratingStatus: 1
      }
    }
  ];

  // 2) Toolbar search (candidate name / phone / agent), same rules as the
  //    list. Student and agent matches were resolved to ids up front.
  if (scope.search) {
    const or: Record<string, unknown>[] = [
      { targetName: { $regex: escapeRegex(scope.search), $options: "i" } },
      { targetPhone: { $regex: escapeRegex(scope.search) } }
    ];
    if (ctx.searchStudentIds.length > 0) or.push({ studentId: { $in: ctx.searchStudentIds } });
    if (ctx.searchAgentIds.length > 0) or.push({ agentId: { $in: ctx.searchAgentIds } });
    stages.push({ $match: { $or: or } });
  }

  // 3) Which columns need computing, and which joins they need.
  const keys = new Set<string>();
  for (const k of Object.keys(filters)) if (k !== "date") keys.add(k);
  if (sort) keys.add(sort.key);
  for (const k of opts.extraKeys ?? []) keys.add(k);
  const needs = new Set<Lookup>();
  for (const k of keys) for (const n of fieldSpec(k, ctx).needs) needs.add(n);

  // Plain localField/foreignField joins: a sub-pipeline here is ~7x slower.
  if (needs.has("rating") || needs.has("fallback")) {
    stages.push(
      { $lookup: { from: "CallRating", localField: "_id", foreignField: "callId", as: "_r" } },
      { $set: { _r: { $first: "$_r" } } }
    );
  }
  if (needs.has("student") && ctx.hasStudents) {
    stages.push(
      { $lookup: { from: "Student", localField: "studentId", foreignField: "_id", as: "_st" } },
      { $set: { _st: { $first: "$_st" } } }
    );
  }

  // 4) Computed column values.
  const field = new Map<string, string>();
  const numField = new Map<string, string>();
  const computed: Record<string, unknown> = {};
  let i = 0;
  for (const k of keys) {
    const name = `_f${i++}`;
    field.set(k, name);
    computed[name] = fieldSpec(k, ctx).expr;
  }
  if (Object.keys(computed).length > 0) stages.push({ $set: computed });
  // Cells hold strings; derive a number for range filters and numeric sort.
  const numeric: Record<string, unknown> = {};
  for (const k of keys) {
    if (fieldSpec(k, ctx).kind !== "cell") continue;
    const name = `${field.get(k)}n`;
    numField.set(k, name);
    // Only convert text that looks like a number: a failed $convert (on "Yes",
    // "N/A"…) is costly enough to triple the query time.
    const f = `$${field.get(k)}`;
    numeric[name] = {
      $cond: [{ $regexMatch: { input: f, regex: "^\\s*-?[0-9]+(\\.[0-9]+)?\\s*$" } }, { $toDouble: { $trim: { input: f } } }, null]
    };
  }
  if (Object.keys(numeric).length > 0) stages.push({ $set: numeric });
  // The joined documents have served their purpose; don't carry them (cells,
  // remarks…) through the filter, sort and counts.
  const joined = ["_r", "_st"].filter((f) =>
    stages.some((s) => JSON.stringify(s).includes(`"${f}"`))
  );
  if (joined.length > 0) stages.push({ $unset: joined });

  // 5) Column filters.
  const conds: Record<string, unknown>[] = [];
  for (const [k, f] of Object.entries(filters)) {
    if (k === "date") continue;
    const name = field.get(k)!;
    const spec = fieldSpec(k, ctx);
    if (f.type === "text") {
      conds.push({ [name]: { $regex: escapeRegex(f.contains), $options: "i" } });
    } else if (f.type === "values") {
      const values: (string | null)[] = [...f.values];
      if (f.values.includes("")) values.push(null);
      conds.push({ [name]: { $in: values } });
    } else if (f.type === "range") {
      const target = spec.kind === "cell" ? numField.get(k)! : name;
      const range: Record<string, number> = {};
      if (f.min !== undefined) range.$gte = f.min;
      if (f.max !== undefined) range.$lte = f.max;
      conds.push({ [target]: range });
    }
  }
  if (conds.length > 0) stages.push({ $match: conds.length === 1 ? conds[0] : { $and: conds } });

  // 6) Order. Blanks sink to the bottom; ties fall back to newest first.
  const sortStages: Record<string, unknown>[] = [];
  if (!sort || sort.key === "date") {
    sortStages.push({ $sort: { startedAt: sort?.dir ?? -1, _id: 1 } });
  } else {
    const name = field.get(sort.key)!;
    const spec = fieldSpec(sort.key, ctx);
    const keyFields: Record<string, unknown> = {
      _sBlank: { $cond: [{ $in: [{ $ifNull: [`$${name}`, null] }, BLANK_VALUES] }, 1, 0] }
    };
    const order: Record<string, number> = { _sBlank: 1 };
    if (spec.kind === "number") {
      order[name] = sort.dir;
    } else {
      if (spec.kind === "cell") order[numField.get(sort.key)!] = sort.dir;
      keyFields._sStr = { $toLower: { $ifNull: [`$${name}`, ""] } };
      order._sStr = sort.dir;
    }
    order.startedAt = -1;
    order._id = 1;
    sortStages.push({ $set: keyFields }, { $sort: order });
  }

  return { stages, field, sortStages };
}

function asCount(v: unknown): number {
  if (typeof v === "number") return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return Number(o.$numberInt ?? o.$numberLong ?? o.$numberDouble ?? 0) || 0;
  }
  return Number(v) || 0;
}

function asId(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object" && "$oid" in (v as Record<string, unknown>)) {
    return String((v as Record<string, unknown>).$oid);
  }
  return String(v);
}

async function aggregate(pipeline: Record<string, unknown>[]): Promise<Record<string, unknown>[]> {
  const result = await prisma.call.aggregateRaw({
    pipeline: pipeline as never,
    options: { allowDiskUse: true }
  });
  return (Array.isArray(result) ? result : []) as Record<string, unknown>[];
}

/** One page of call ids under the column filters/sort, plus the counts. */
export async function queryRatingsPage(
  scope: RatingsScope,
  filters: Record<string, ColumnFilter>,
  sort: ColumnSort | null,
  page: number,
  limit: number
): Promise<{ ids: string[]; total: number; pendingCount: number }> {
  const { stages, sortStages } = buildPipeline({ scope, filters, sort }, await loadContext(scope));
  const [facet] = await aggregate([
    ...stages,
    {
      $facet: {
        total: [{ $count: "n" }],
        pending: [{ $match: { ratingStatus: "pending" } }, { $count: "n" }],
        page: [...sortStages, { $skip: (page - 1) * limit }, { $limit: limit }, { $project: { _id: 1 } }]
      }
    }
  ]);
  const total = asCount((facet?.total as { n: unknown }[] | undefined)?.[0]?.n);
  const pendingCount = asCount((facet?.pending as { n: unknown }[] | undefined)?.[0]?.n);
  const ids = ((facet?.page as { _id: unknown }[] | undefined) ?? []).map((d) => asId(d._id));
  return { ids, total, pendingCount };
}

/** Every matching call id in table order (for exports), up to `cap`. */
export async function queryRatingsIds(
  scope: RatingsScope,
  filters: Record<string, ColumnFilter>,
  sort: ColumnSort | null,
  cap: number
): Promise<string[]> {
  const { stages, sortStages } = buildPipeline({ scope, filters, sort }, await loadContext(scope));
  const docs = await aggregate([...stages, ...sortStages, { $limit: cap }, { $project: { _id: 1 } }]);
  return docs.map((d) => asId(d._id));
}

/**
 * Distinct values of one column (with how many calls have each) under the
 * toolbar scope and every OTHER column filter — the list a column's filter
 * menu offers. Blank values come back as "".
 */
export async function queryColumnValues(
  scope: RatingsScope,
  filters: Record<string, ColumnFilter>,
  key: string
): Promise<Array<{ value: string; count: number }>> {
  const { stages, field } = buildPipeline({ scope, filters, excludeFilterKey: key, extraKeys: [key] }, await loadContext(scope));
  const name = field.get(key)!;
  const docs = await aggregate([
    ...stages,
    { $group: { _id: `$${name}`, n: { $sum: 1 } } },
    { $sort: { n: -1, _id: 1 } },
    { $limit: 500 }
  ]);
  const merged = new Map<string, number>();
  for (const d of docs) {
    const raw = d._id;
    const value = raw === null || raw === undefined ? "" : typeof raw === "object" ? asId(raw) : String(raw);
    merged.set(value, (merged.get(value) ?? 0) + asCount(d.n));
  }
  return Array.from(merged, ([value, count]) => ({ value, count })).sort(
    (a, b) => b.count - a.count || a.value.localeCompare(b.value)
  );
}
