import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChevronDown, Download, RefreshCw, Search, Star, X, FileText, AlertCircle, History, Table, BarChart3, CalendarRange } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { QueryState } from "@/components/ui/QueryState";
import { Select } from "@/components/ui/Select";
import { SearchableSelect } from "@/components/ui/SearchableSelect";
import { Skeleton } from "@/components/ui/Skeleton";
import { toast } from "@/components/ui/Toast";
import { useAgents } from "@/hooks/useAgents";
import { useRatingDetail, useRatings, useRatingsAnalytics, useRatingsByPhone, useRatingsStats, useRegenerateRating, useReloadRatings, type RatingsAnalytics } from "@/hooks/useRatings";
import { useRatingTemplates } from "@/hooks/useRatingTemplates";
import { exportStamp } from "@/lib/utils";
import { Pagination } from "@/components/ui/Pagination";
import { ActiveColumnFilters, ColumnHeader } from "@/components/ratings/ColumnHeader";
import { api } from "@/lib/api";
import {
  FIXED_COLUMNS,
  cellColumnDef,
  cellKey,
  columnQueryParams,
  detectCellKinds,
  istNow,
  istStartOfDayValue,
  toDateTimeLocal,
  withActiveCellColumns,
  type ColumnDef,
  type ColumnFilter,
  type ColumnFilters,
  type ColumnSort
} from "@/lib/ratingsColumns";
import type { RatingCellValue, RatingRow } from "@/types";

const AUTO_REFRESH_MS = 5 * 60 * 1000;

// ─── Export date/time range (IST) ──────────────────────────────────────────
// The workspace operates in IST and the Ratings table prints IST timestamps, so
// the export range is entered and interpreted in IST regardless of the
// browser's own timezone (helpers in lib/ratingsColumns). The backend applies
// the same fixed +5:30 shift when it parses `from`/`to`, so what the operator
// picks is exactly what they get.

// Quick ranges offered above the manual inputs. `days: null` clears the range
// entirely (export everything, i.e. the pre-existing behaviour).
const EXPORT_RANGE_PRESETS: Array<{ id: string; label: string; days: number | null }> = [
  { id: "today", label: "Today", days: 0 },
  { id: "7d", label: "Last 7 days", days: 6 },
  { id: "30d", label: "Last 30 days", days: 29 },
  { id: "all", label: "All time", days: null }
];

// Self-contained HTML painted into the NEW TAB while the sheet is being created
// on the backend (the tab would otherwise sit on blank white for 5–10s). When
// the sheet URL is ready we navigate the tab to it; on failure we swap in the
// error page. Inline styles because it's a separate document (no app CSS).
const SHEET_EXPORT_LOADING_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Exporting to Google Sheets…</title><style>
:root{color-scheme:light}
body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f7f9fc;color:#101828}
.card{text-align:center;max-width:380px;padding:32px}
.ico{width:60px;height:60px;margin:0 auto 20px;border-radius:15px;background:#16a34a;display:flex;align-items:center;justify-content:center;box-shadow:0 10px 26px rgba(22,163,74,.32)}
h1{font-size:19px;margin:0 0 8px;font-weight:700}
p{font-size:13.5px;line-height:1.5;color:#667085;margin:0 0 22px}
.bar{height:6px;border-radius:999px;background:#e6eaf0;overflow:hidden}
.fill{height:100%;width:38%;border-radius:999px;background:#16a34a;animation:sl 1.15s ease-in-out infinite}
@keyframes sl{0%{transform:translateX(-110%)}100%{transform:translateX(380%)}}
</style></head><body><div class="card"><div class="ico"><svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="3" width="16" height="18" rx="2"/><line x1="8" y1="9" x2="16" y2="9"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="13" y2="17"/></svg></div><h1>Exporting to Google Sheets…</h1><p>Creating your sheet — this usually takes 5–10 seconds. This tab will open it automatically when it's ready.</p><div class="bar"><div class="fill"></div></div></div></body></html>`;

const SHEET_EXPORT_ERROR_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Export failed</title><style>
:root{color-scheme:light}
body{margin:0;height:100vh;display:flex;align-items:center;justify-content:center;font-family:Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;background:#f7f9fc;color:#101828}
.card{text-align:center;max-width:380px;padding:32px}
h1{font-size:19px;margin:0 0 8px;font-weight:700;color:#dc2626}
p{font-size:13.5px;line-height:1.5;color:#667085;margin:0}
</style></head><body><div class="card"><h1>Couldn't export to Sheet</h1><p>The export didn't complete. Please close this tab and try again.</p></div></body></html>`;

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function StarRating({ value }: { value: number | null }) {
  if (value == null) return <span style={{ color: "var(--text-muted)", fontSize: 13 }}>—</span>;
  const rounded = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }} title={`${value.toFixed(1)}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={13}
          fill={i <= rounded ? "#f59e0b" : "none"}
          color={i <= rounded ? "#f59e0b" : "var(--card-border)"}
          strokeWidth={1.5}
        />
      ))}
      <span style={{ fontSize: 11, color: "var(--text-muted)", marginLeft: 4 }}>{value.toFixed(1)}/5</span>
    </span>
  );
}

function RatingCell({ value, reason }: { value: number | null; reason?: string }) {
  if (value == null) {
    return <span style={{ color: "var(--text-muted)", fontSize: 12 }}>—</span>;
  }
  return (
    <span title={reason || ""} style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
      <Star size={12} fill="#f59e0b" color="#f59e0b" />
      <strong style={{ fontSize: 13 }}>{value}/5</strong>
    </span>
  );
}

// Stage 2 unified cell renderer. The LLM tags each cell with a kind; this
// component styles it accordingly. Identical UI for "Self Intro", "ReactJS",
// "Interested", "Sentiment", etc. — they're all just cells now.
function DynamicCell({ cell }: { cell?: RatingCellValue }) {
  const v = cell?.value ?? "";
  if (!cell || !v || v === "Unknown" || v === "N/A" || v === "Unclear") {
    return <span style={mutedStyle}>{v || "—"}</span>;
  }
  if (cell.kind === "rating") {
    const n = Number(v);
    return <RatingCell value={Number.isFinite(n) ? n : null} reason={cell.reason} />;
  }
  let bg = "var(--card-border)";
  let color = "var(--text-secondary)";
  if (cell.kind === "boolean") {
    if (v === "Yes") { bg = "#d1fae5"; color = "#065f46"; }
    else if (v === "No") { bg = "#fee2e2"; color = "#991b1b"; }
  } else if (/hot|positive|confirmed|ready to close|likely|yes/i.test(v)) {
    bg = "#d1fae5"; color = "#065f46";
  } else if (/cold|negative|cancelled|not interested|unlikely|no response|no/i.test(v)) {
    bg = "#fee2e2"; color = "#991b1b";
  } else if (/warm|neutral|follow-up|reschedul|unsure|some|later|this month/i.test(v)) {
    bg = "#fef3c7"; color = "#92400e";
  }
  return (
    <span title={cell.reason || ""} style={{ ...chipStyle, background: bg, color }}>
      {v}
    </span>
  );
}

export default function RatingsPage() {
  const { callId } = useParams();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [source, setSource] = useState<"all" | "test" | "campaign">("all");
  // Initial agentId comes from ?agentId= so deep-links from the agent-builder
  // "View all ratings" link land with the filter already applied.
  const [agentId, setAgentId] = useState<string>(() => searchParams.get("agentId") ?? "");
  const [searchInput, setSearchInput] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [countdown, setCountdown] = useState(AUTO_REFRESH_MS);
  const [historyPhone, setHistoryPhone] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  // Table ⇄ Insights toggle. "table" is the existing ratings grid; "insights"
  // swaps in the org-wide agent leaderboard + score distribution.
  // Table / Insights lives in the URL (?view=insights) so the choice is
  // shareable and survives a refresh. This page already syncs its other
  // filters through searchParams, so it uses the same mechanism.
  const view: "table" | "insights" =
    searchParams.get("view") === "insights" ? "insights" : "table";
  const setView = (v: "table" | "insights") => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      if (v === "insights") next.set("view", "insights");
      else next.delete("view");
      return next;
    });
  };

  // Debounce the search input so typing doesn't fire a request per keystroke
  // (same 300ms pattern as CallHistoryPage).
  useEffect(() => {
    const id = setTimeout(() => setSearchQuery(searchInput), 300);
    return () => clearTimeout(id);
  }, [searchInput]);

  // Column filters and sort set from the table headers. They run on the
  // server over the whole filtered set, and the export follows them.
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({});
  const [sort, setSort] = useState<ColumnSort | null>(null);
  const columnQuery = columnQueryParams(columnFilters, sort);
  const filtersActive = Object.keys(columnFilters).length > 0;

  const { data: agents = [] } = useAgents();
  const { data: templates = [] } = useRatingTemplates();
  const { data, isLoading, isError, isFetching, refetch, dataUpdatedAt } = useRatings({
    source,
    agentId: agentId || undefined,
    search: searchQuery || undefined,
    page,
    limit: pageSize,
    columnFilters: columnQuery.filters,
    sort: columnQuery.sort
  });
  // Toolbar scope for the column value checklists.
  const columnScope = useMemo(
    () => ({ source, agentId: agentId || undefined, search: searchQuery || undefined }),
    [source, agentId, searchQuery]
  );
  // Org-wide aggregates for the stat cards — page sums understate the truth.
  const { data: ratingStats } = useRatingsStats();
  // Org-wide ratings intelligence — only fetched (enabled by default) and shown
  // in the Insights view; cheap and cached for 60s.
  const { data: analytics, isLoading: analyticsLoading } = useRatingsAnalytics();
  const { data: detail, isLoading: detailLoading, isError: detailError } = useRatingDetail(callId);
  const { data: historyData } = useRatingsByPhone(historyPhone ?? undefined);
  const reload = useReloadRatings();
  const regenerate = useRegenerateRating();

  // Countdown ticker — resets whenever React Query refetches
  useEffect(() => {
    const interval = setInterval(() => {
      const elapsed = Date.now() - dataUpdatedAt;
      setCountdown(Math.max(0, AUTO_REFRESH_MS - elapsed));
    }, 1000);
    return () => clearInterval(interval);
  }, [dataUpdatedAt]);

  // Any filter / search / page-size change returns to the first page.
  useEffect(() => {
    setPage(1);
  }, [source, agentId, searchQuery, pageSize, columnQuery.filters, columnQuery.sort]);

  // Keep the agentId filter mirrored in the URL so the filtered view is
  // shareable / refresh-safe. Empty → drop the param entirely.
  useEffect(() => {
    const next = new URLSearchParams(searchParams);
    if (agentId) {
      next.set("agentId", agentId);
    } else {
      next.delete("agentId");
    }
    // Only push if it actually changed — avoids a render loop.
    if (next.toString() !== searchParams.toString()) {
      setSearchParams(next, { replace: true });
    }
  }, [agentId, searchParams, setSearchParams]);

  const rows = data?.rows ?? [];
  // Stage 2: the dynamic columns shown in the table are the union of
  // columnHeaders across visible rows, sent by the backend. When the agent
  // filter is set, this naturally collapses to that agent's template's
  // headers. When no filter is set, it's the full union across agents.
  const dynamicColumns = data?.columnHeaders ?? [];
  const pendingCount = data?.pendingCount ?? 0;
  const total = data?.total ?? 0;
  const hasTotal = total > 0;
  // (Pagination math now lives inside the shared <Pagination> component.)

  // Stage 2: single dynamic-column model. The backend sends the union of
  // columnHeaders across visible rows. Each row keeps its own cells keyed by
  // header — rows that don't have a given header show "—".
  // Falls back to scanning the rows directly if the backend hasn't supplied
  // columnHeaders yet (older API response).
  // A template column that carries a filter or sort stays visible even when
  // no row on this page has it, so it can always be cleared from its header.
  const columns = useMemo(() => {
    let base = dynamicColumns;
    if (base.length === 0) {
      const seen = new Set<string>();
      for (const r of rows) {
        for (const h of r.columnHeaders ?? []) seen.add(h);
        for (const h of Object.keys(r.cells ?? {})) seen.add(h);
      }
      base = Array.from(seen);
    }
    return withActiveCellColumns(base, columnFilters, sort);
  }, [dynamicColumns, rows, columnFilters, sort]);

  // Header definitions: fixed columns plus one per template column, typed by
  // the cells on screen (rating → number range, Yes/No → checklist…).
  const cellKinds = useMemo(() => detectCellKinds(rows, columns), [rows, columns]);
  const defs = useMemo(() => {
    const map: Record<string, ColumnDef> = { ...FIXED_COLUMNS };
    for (const h of columns) map[cellKey(h)] = cellColumnDef(h, cellKinds[h]);
    return map;
  }, [columns, cellKinds]);

  function changeColumnFilter(key: string, next: ColumnFilter | null) {
    setColumnFilters((prev) => {
      const copy = { ...prev };
      if (next) copy[key] = next;
      else delete copy[key];
      return copy;
    });
  }

  function clearColumnQuery() {
    setColumnFilters({});
    setSort(null);
  }

  const header = (key: string) => (
    <ColumnHeader
      def={defs[key]}
      filters={columnFilters}
      sort={sort}
      onSortChange={setSort}
      onFilterChange={changeColumnFilter}
      scope={columnScope}
    />
  );

  // Page-scoped fallback for the stat cards — only used when the org-wide
  // /ratings/stats response (or one of its fields) isn't available.
  const stats = useMemo(() => {
    const rated = rows.filter((r) => r.ratingStatus === "rated").length;
    const numericOverall = rows.filter((r) => typeof r.overallRating === "number");
    const avg =
      numericOverall.length > 0
        ? numericOverall.reduce((sum, r) => sum + (r.overallRating ?? 0), 0) / numericOverall.length
        : 0;
    return { rated, avg };
  }, [rows]);

  const totalCalls = ratingStats?.total ?? total;
  const ratedCount = ratingStats?.rated ?? stats.rated;
  const avgScore = ratingStats?.avgOverall ?? (stats.avg > 0 ? stats.avg : null);

  function apiMessage(err: unknown, fallback: string) {
    return (
      (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback
    );
  }

  async function handleReload() {
    try {
      const res = await reload.mutateAsync();
      if (res.enqueued === 0) {
        // No-op visually — React Query will refetch.
      }
    } catch (err) {
      toast.error(apiMessage(err, "Failed to reload ratings."));
    }
  }

  function handleRegenerate(rowId: string) {
    regenerate.mutate(rowId, {
      onSuccess: () => toast("Re-rating started"),
      onError: (err) => toast.error(apiMessage(err, "Failed to regenerate rating."))
    });
  }

  // Export menu (CSV | Google Sheet) open/loading state + click-outside close.
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingSheet, setExportingSheet] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);

  // Export date/time range (IST). Empty strings = unbounded on that side, which
  // reproduces the original "export everything that matches the filters"
  // behaviour — the range is purely additive and never touches the table.
  const [exportFrom, setExportFrom] = useState("");
  const [exportTo, setExportTo] = useState("");

  function applyRangePreset(days: number | null) {
    if (days === null) {
      setExportFrom("");
      setExportTo("");
      return;
    }
    setExportFrom(istStartOfDayValue(days));
    setExportTo(toDateTimeLocal(istNow()));
  }

  // Which preset (if any) the current from/to pair corresponds to, so the
  // matching chip reads as selected after a click and after a manual edit that
  // happens to line up. "All time" is active only when both bounds are clear.
  const activePreset = useMemo(() => {
    if (!exportFrom && !exportTo) return "all";
    for (const p of EXPORT_RANGE_PRESETS) {
      if (p.days === null) continue;
      if (exportFrom === istStartOfDayValue(p.days)) return p.id;
    }
    return "";
  }, [exportFrom, exportTo]);

  const rangeIsSet = Boolean(exportFrom || exportTo);
  // Human summary shown under the inputs so the operator can confirm the window
  // before spending an export on it.
  const rangeSummary = rangeIsSet
    ? `${exportFrom ? exportFrom.replace("T", " ") : "the beginning"} → ${
        exportTo ? exportTo.replace("T", " ") : "now"
      } IST`
    : "All ratings matching the current filters";

  useEffect(() => {
    if (!exportOpen) return;
    function onDocMouseDown(e: MouseEvent) {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    }
    document.addEventListener("mousedown", onDocMouseDown);
    return () => document.removeEventListener("mousedown", onDocMouseDown);
  }, [exportOpen]);

  // Build the export grid ONCE (row 0 = headers, then data rows). Both CSV and
  // Sheet export use this, so they always produce identical columns/rows and
  // respect the active agent filter (the `exportColumns` collapse to that
  // agent's headers when one is selected).
  function buildExportGrid(exportRows: RatingRow[], exportColumns: string[]): string[][] {
    const headers = [
      "date",
      "candidate",
      "phone",
      "source",
      "agent",
      "report_link",
      "duration",
      "end_reason",
      ...exportColumns,
      "overall",
      "call_status",
      "call_back",
      "remarks"
    ];
    // Public report URL (absolute) so the link works from the exported file.
    const reportBase = `${window.location.origin}/report`;
    const grid: string[][] = [headers];
    for (const r of exportRows) {
      const dynCells = exportColumns.map((h) => r.cells?.[h]?.value ?? "");
      const cells = [
        r.startedAtIso,
        r.candidateName,
        r.phone,
        r.source,
        r.agentName,
        `${reportBase}/${r.id}`,
        r.duration,
        r.endReason ?? r.callStatus,
        ...dynCells,
        r.overallRating?.toFixed(2) ?? "",
        r.followUpStatus ?? "",
        r.callBack ?? "",
        r.remarks ?? ""
      ];
      grid.push(cells.map((v) => String(v ?? "")));
    }
    return grid;
  }

  // Fetch the FULL filtered set (no pagination) for exports. Falls back to
  // the rows/columns currently on screen if the endpoint isn't available.
  // Returns null when a date range was requested but couldn't be applied — see
  // the catch below. Callers must treat null as "abort the export".
  async function fetchAllExportRows(): Promise<{ rows: RatingRow[]; columns: string[] } | null> {
    try {
      const params = new URLSearchParams();
      if (source !== "all") params.set("source", source);
      if (agentId) params.set("agentId", agentId);
      if (searchQuery) params.set("search", searchQuery);
      // IST date/time window — omitted entirely when unset, so an untouched
      // export behaves exactly as it did before this filter existed.
      if (exportFrom) params.set("from", exportFrom);
      if (exportTo) params.set("to", exportTo);
      // The table's column filters and sort, so the file matches the screen.
      if (columnQuery.filters) params.set("filters", columnQuery.filters);
      if (columnQuery.sort) params.set("sort", columnQuery.sort);
      const qs = params.toString();
      const res = await api.get<{ rows: RatingRow[]; columnHeaders?: string[] }>(
        `/ratings/export-all${qs ? `?${qs}` : ""}`
      );
      const allRows = res.data.rows ?? [];
      const allColumns =
        res.data.columnHeaders && res.data.columnHeaders.length > 0
          ? res.data.columnHeaders
          : columns;
      return { rows: allRows, columns: allColumns };
    } catch {
      // Endpoint unavailable. Falling back to the on-screen page is fine for an
      // unbounded export, but NOT when a range was chosen — the visible page
      // isn't range-filtered, so we'd hand back rows outside the window the
      // operator asked for. Signal failure instead of exporting wrong data.
      // Same when column filters are set: one page isn't the filtered set.
      if (rangeIsSet || filtersActive) return null;
      return { rows, columns };
    }
  }

  async function handleExportCsv() {
    const full = await fetchAllExportRows();
    if (!full) {
      toast.error("Couldn't load the selected date range. Please try again.");
      return;
    }
    if (full.rows.length === 0) {
      toast.error(
        rangeIsSet ? "No ratings in the selected date range." : "There's nothing to export yet."
      );
      return;
    }
    // Quote/escape EVERY field per RFC-4180 so a value containing a
    // comma/quote/newline can't shift the columns.
    const csvCell = (v: string) => `"${v.replace(/"/g, '""')}"`;
    const csv = buildExportGrid(full.rows, full.columns)
      .map((row) => row.map(csvCell).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    // Name the file after the chosen window so exports are self-describing on
    // disk; unbounded exports keep the original "as-of today" name.
    a.download = rangeIsSet
      ? `ratings-${(exportFrom || "start").slice(0, 10)}_to_${(exportTo || "now").slice(0, 10)}.csv`
      : `ratings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.href = url;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleExportSheet() {
    if (exportingSheet) return;
    // Open the new tab synchronously inside the click handler so the popup
    // blocker allows it; we point it at the sheet once the backend returns.
    const win = window.open("", "_blank");
    // Paint a loading screen INTO the new tab so it doesn't sit on blank white
    // for 5–10s while the sheet is created on the backend.
    if (win) {
      win.document.write(SHEET_EXPORT_LOADING_HTML);
      win.document.close();
    }
    setExportingSheet(true);
    try {
      const full = await fetchAllExportRows();
      if (!full) throw new Error("range-fetch-failed");
      if (full.rows.length === 0) {
        // Close the placeholder tab — creating an empty sheet helps nobody.
        win?.close();
        toast.error(
          rangeIsSet ? "No ratings in the selected date range." : "There's nothing to export yet."
        );
        return;
      }
      // Stamp the window into the sheet title so the exported file is
      // self-describing once it's sitting in Drive.
      const title = rangeIsSet
        ? `Ratings ${(exportFrom || "start").slice(0, 10)} to ${(exportTo || "now").slice(0, 10)}`
        : `Ratings ${exportStamp()}`;
      const res = await api.post<{ url: string }>("/ratings/export-sheet", {
        title,
        values: buildExportGrid(full.rows, full.columns)
      });
      if (win) win.location.href = res.data.url; // swap loading screen → the sheet
      else window.open(res.data.url, "_blank"); // popup was blocked; open now
      toast.success("Sheet created");
    } catch {
      if (win) {
        win.document.open();
        win.document.write(SHEET_EXPORT_ERROR_HTML);
        win.document.close();
      }
      toast.error("Couldn't export to Google Sheets. Please try again.");
    } finally {
      setExportingSheet(false);
    }
  }

  function handleRowClick(row: RatingRow) {
    navigate(`/ratings/${row.id}`);
  }

  function handleCloseDrawer() {
    navigate("/ratings");
  }

  return (
    <div className="ch-page page-compact">
      <div className="ch-header">
        <PageHeader
          title="Ratings"
          subtitle={`Auto-refresh in ${formatCountdown(countdown)} · ${pendingCount} pending`}
        />
        <div className="ch-header__actions">
          <Button onClick={handleReload} disabled={reload.isPending}>
            <RefreshCw size={14} className={reload.isPending ? "spin" : ""} />
            <span>{reload.isPending ? "Reloading…" : "Reload"}</span>
          </Button>
          <div className="export-wrap" ref={exportRef}>
            <Button onClick={() => setExportOpen((v) => !v)}>
              <Download size={14} />
              <span>Export</span>
              <ChevronDown size={14} />
            </Button>
            {exportOpen ? (
              <div className="export-menu" role="menu">
                {/* ── Date & time range (IST) ──────────────────────────────
                    Scopes the export only — the table above keeps showing the
                    full filtered set. Leave both blank to export everything. */}
                <div className="export-range">
                  <div className="export-range__title">
                    <CalendarRange size={13} />
                    <span>Date &amp; time range</span>
                  </div>

                  <div className="export-range__presets">
                    {EXPORT_RANGE_PRESETS.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        className={
                          activePreset === p.id
                            ? "export-range__chip export-range__chip--active"
                            : "export-range__chip"
                        }
                        onClick={() => applyRangePreset(p.days)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>

                  <label className="export-range__field">
                    <span>From</span>
                    <input
                      type="datetime-local"
                      className="app-input"
                      value={exportFrom}
                      max={exportTo || undefined}
                      onChange={(e) => setExportFrom(e.target.value)}
                    />
                  </label>
                  <label className="export-range__field">
                    <span>To</span>
                    <input
                      type="datetime-local"
                      className="app-input"
                      value={exportTo}
                      min={exportFrom || undefined}
                      onChange={(e) => setExportTo(e.target.value)}
                    />
                  </label>

                  <p className="export-range__summary">{rangeSummary}</p>
                </div>

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setExportOpen(false);
                    void handleExportCsv();
                  }}
                >
                  <Download size={14} />
                  <span>Export CSV</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={exportingSheet}
                  onClick={() => {
                    setExportOpen(false);
                    void handleExportSheet();
                  }}
                >
                  <FileText size={14} />
                  <span>Export to Sheet</span>
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {/* Stats — org-wide aggregates from /ratings/stats, with page-scoped
          fallbacks when the endpoint (or a field) isn't available. */}
      <div className="ch-stats">
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><FileText size={16} /></div>
          <div>
            <div className="ch-stat__value">{totalCalls}</div>
            <div className="ch-stat__label">Total Calls</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><Star size={16} /></div>
          <div>
            <div className="ch-stat__value">{ratedCount}</div>
            <div className="ch-stat__label">Rated</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><AlertCircle size={16} /></div>
          <div>
            <div className="ch-stat__value">{pendingCount}</div>
            <div className="ch-stat__label">Pending</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Star size={16} /></div>
          <div>
            <div className="ch-stat__value">{avgScore != null && avgScore > 0 ? `${avgScore.toFixed(2)}/5` : "—"}</div>
            <div className="ch-stat__label">Avg Score</div>
          </div>
        </div>
      </div>

      {/* Filters — Table/Insights toggle (left), Agents, Sources, Search.
          The search box collapses out in Insights mode (nothing to search). */}
      <div
        className="ch-filters"
        style={{ gridTemplateColumns: view === "insights" ? "auto 1fr" : "auto 220px 180px 1fr" }}
      >
        <div className="rt-segmented" role="tablist" aria-label="Ratings view">
          <button
            type="button"
            role="tab"
            aria-selected={view === "table"}
            className={`rt-segmented__btn${view === "table" ? " is-active" : ""}`}
            onClick={() => setView("table")}
          >
            <Table size={14} />
            <span>Table</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "insights"}
            className={`rt-segmented__btn${view === "insights" ? " is-active" : ""}`}
            onClick={() => setView("insights")}
          >
            <BarChart3 size={14} />
            <span>Insights</span>
          </button>
        </div>
        {view === "table" ? (
          <>
            <SearchableSelect
              value={agentId}
              onChange={setAgentId}
              allLabel="All Agents"
              placeholder="Search agents..."
              visibleRows={5}
              options={agents.map((a) => ({ value: a.id, label: a.name }))}
            />
            <Select value={source} onChange={(e) => setSource(e.target.value as "all" | "test" | "campaign")}>
              <option value="all">All Sources</option>
              <option value="test">Test Calls</option>
              <option value="campaign">Campaigns</option>
            </Select>
            <div className="ch-search">
              <Search size={15} className="ch-search__icon" />
              <Input
                placeholder="Search by candidate name or phone..."
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
            </div>
          </>
        ) : (
          <div />
        )}
      </div>

      {/* Insights view — org-wide agent leaderboard + 1-5 score distribution. */}
      {view === "insights" ? (
        <RatingsInsights data={analytics} isLoading={analyticsLoading} />
      ) : (
      <>
      {/* Table + pagination — one card that fills the remaining page height.
          The table body scrolls inside; the pagination stays pinned to the
          bottom with no gap above or below it. */}
      <QueryState
        isLoading={isLoading}
        isError={isError && !data}
        onRetry={() => refetch()}
        loading={
          <Card style={{ overflow: "hidden", padding: 0, flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
            <div style={{ overflow: "auto", flex: 1, minHeight: 0 }}>
              <div style={{ padding: "12px 16px" }}>
                <div className="skeleton-stack">
                  {Array.from({ length: 8 }).map((_, rowIdx) => {
                    // 12 fixed columns (Date, Candidate, Phone, Source, Agent,
                    // Duration, End Reason, Overall, Call Status, Call Back, Remarks, Actions) + N dynamic.
                    const colCount = 12 + columns.length;
                    return (
                      <div key={rowIdx} className="skeleton-row" style={{ paddingBlock: 6 }}>
                        {Array.from({ length: colCount }).map((__, colIdx) => (
                          <Skeleton key={colIdx} height={12} width={colIdx === 1 ? 110 : colIdx === 0 ? 90 : 56} />
                        ))}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </Card>
        }
      >
      <Card style={{ overflow: "hidden", padding: 0, flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
        <ActiveColumnFilters
          defs={defs}
          filters={columnFilters}
          sort={sort}
          onRemove={(key) => changeColumnFilter(key, null)}
          onClearSort={() => setSort(null)}
          onClearAll={clearColumnQuery}
        />
        <div
          style={{
            overflow: "auto",
            flex: 1,
            minHeight: 0,
            opacity: isFetching && !isLoading ? 0.6 : 1,
            transition: "opacity 120ms"
          }}
        >
        {rows.length === 0 && !filtersActive ? (
          <EmptyState
            compact
            title="No rated calls yet"
            description="Ratings are generated automatically every 5 minutes after a call ends. Click Reload to trigger it now."
          />
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "var(--slate-soft)", textAlign: "left" }}>
                <th style={thStyle}>{header("date")}</th>
                <th style={thStyle}>{header("candidate")}</th>
                <th style={thStyle}>{header("phone")}</th>
                <th style={thStyle}>{header("source")}</th>
                <th style={thStyle}>{header("agent")}</th>
                <th style={thStyle}>Report</th>
                <th style={thStyle}>{header("duration")}</th>
                <th style={thStyle}>{header("endReason")}</th>
                {columns.map((h) => (
                  <th key={h} style={thStyle}>{header(cellKey(h))}</th>
                ))}
                <th style={thStyle}>{header("overall")}</th>
                <th style={thStyle}>{header("callStatus")}</th>
                <th style={thStyle}>{header("callBack")}</th>
                <th style={thStyle}>{header("remarks")}</th>
                <th style={thStyle}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={13 + columns.length} style={{ padding: "32px 16px", textAlign: "center" }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>No calls match these filters</div>
                    <div style={{ color: "var(--text-muted)", fontSize: 12.5, marginBottom: 10 }}>
                      Change a column filter, or clear them to see every call.
                    </div>
                    <Button onClick={clearColumnQuery}>Clear filters</Button>
                  </td>
                </tr>
              ) : null}
              {rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => handleRowClick(row)}
                  style={{
                    borderTop: "1px solid var(--card-border)",
                    cursor: "pointer",
                    background: callId === row.id ? "#eff6ff" : "transparent"
                  }}
                >
                  <td style={tdStyle}>{row.startedAt}</td>
                  <td style={tdStyle}>
                    <strong>{row.candidateName}</strong>
                  </td>
                  <td style={tdStyle}>{row.phone}</td>
                  <td style={tdStyle}>
                    <span style={{ ...chipStyle, background: row.source === "campaign" ? "#dbeafe" : "#f3e8ff", color: row.source === "campaign" ? "#1e40af" : "#6b21a8" }}>
                      {row.source}
                    </span>
                  </td>
                  <td style={tdStyle}>{row.agentName}</td>
                  <td style={tdStyle} onClick={(e) => e.stopPropagation()}>
                    <a
                      href={`/report/${row.id}`}
                      target="_blank"
                      rel="noreferrer"
                      title="Open public candidate report in a new tab"
                      style={reportLinkStyle}
                    >
                      <FileText size={12} />
                      <span>Report</span>
                    </a>
                  </td>
                  <td style={tdStyle}>{row.duration}</td>
                  <td style={tdStyle}>
                    <span
                      style={{
                        ...chipStyle,
                        background: row.subStatus === "callback-requested" || row.endReason?.startsWith("Partial") ? "#fef3c7" : row.endReason?.includes("Completed") ? "#d1fae5" : "var(--card-border)",
                        color: row.subStatus === "callback-requested" || row.endReason?.startsWith("Partial") ? "#92400e" : row.endReason?.includes("Completed") ? "#065f46" : "var(--text-secondary)"
                      }}
                      title={row.callbackNote ?? ""}
                    >
                      {row.endReason ?? row.callStatus}
                    </span>
                    {row.callbackNote ? (
                      <div style={{ fontSize: 10, color: "#92400e", marginTop: 2 }}>
                        {row.callbackNote.slice(0, 40)}
                      </div>
                    ) : null}
                  </td>
                  {columns.map((h) => (
                    <td key={h} style={tdStyle}>
                      {row.ratingStatus === "pending" || row.ratingStatus === "skipped" ? (
                        <span style={mutedStyle}>{row.ratingStatus === "skipped" ? "skipped" : "pending"}</span>
                      ) : (
                        <DynamicCell cell={row.cells?.[h]} />
                      )}
                    </td>
                  ))}
                  <td style={tdStyle}>
                    {row.overallRating != null ? <StarRating value={row.overallRating} /> : <span style={mutedStyle}>—</span>}
                  </td>
                  <td style={tdStyle}>
                    {row.followUpStatus ? (
                      <span style={{ ...chipStyle, background: "#fef3c7", color: "#92400e" }}>{row.followUpStatus}</span>
                    ) : (
                      <span style={mutedStyle}>—</span>
                    )}
                  </td>
                  <td style={tdStyle}>
                    {row.callBack ? (
                      <span style={{ fontSize: 12, fontWeight: 500, color: "#92400e" }}>{row.callBack}</span>
                    ) : (
                      <span style={mutedStyle}>—</span>
                    )}
                  </td>
                  <td style={{ ...tdStyle, maxWidth: 240 }}>
                    {row.remarks ? (
                      <span
                        title={row.remarks}
                        style={{
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                          fontSize: 12,
                          lineHeight: 1.4,
                          color: "var(--text-secondary)"
                        }}
                      >
                        {row.remarks}
                      </span>
                    ) : (
                      <span style={mutedStyle}>—</span>
                    )}
                  </td>
                  <td style={tdStyle} onClick={(e) => e.stopPropagation()}>
                    <div style={{ display: "flex", gap: 6 }}>
                      {row.candidatePhone ? (
                        <button
                          type="button"
                          title="View all attempts for this phone"
                          onClick={() => setHistoryPhone(row.candidatePhone ?? null)}
                          style={iconBtnStyle}
                        >
                          <History size={13} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        title="Regenerate rating"
                        onClick={() => handleRegenerate(row.id)}
                        style={iconBtnStyle}
                      >
                        <RefreshCw size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        </div>

        {/* Shared pagination — flush against the table bottom */}
        {rows.length > 0 ? (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={hasTotal ? total : undefined}
            visibleCount={rows.length}
            onPageChange={setPage}
            onPageSizeChange={setPageSize}
            compact
          />
        ) : null}
      </Card>
      </QueryState>
      </>
      )}

      {/* Phone history drawer */}
      {historyPhone && historyData ? (
        <div style={drawerOverlayStyle} onClick={() => setHistoryPhone(null)}>
          <div style={drawerStyle} onClick={(e) => e.stopPropagation()}>
            <div style={drawerHeaderStyle}>
              <div>
                <h3 style={{ margin: 0 }}>Candidate history</h3>
                <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
                  {historyPhone} · {historyData.total} attempt{historyData.total === 1 ? "" : "s"}
                </div>
              </div>
              <button type="button" onClick={() => setHistoryPhone(null)} style={iconBtnStyle}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 16 }}>
              {historyData.rows.length === 0 ? (
                <div style={{ color: "var(--text-muted)", fontSize: 13 }}>No rated calls for this phone yet.</div>
              ) : (
                historyData.rows.map((r) => (
                  <div
                    key={r.id}
                    style={{
                      padding: 12,
                      marginBottom: 10,
                      border: "1px solid var(--card-border)",
                      borderRadius: 8,
                      cursor: "pointer"
                    }}
                    onClick={() => {
                      setHistoryPhone(null);
                      navigate(`/ratings/${r.id}`);
                    }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}>
                      <strong style={{ fontSize: 13 }}>{r.startedAt}</strong>
                      <StarRating value={r.overallRating} />
                    </div>
                    <div style={{ fontSize: 12, color: "var(--text-muted)", marginBottom: 4 }}>
                      {r.agentName} · {r.duration} · {r.source}
                    </div>
                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 11 }}>
                      {Object.entries(r.skillRatings).map(([skill, v]) => (
                        <span key={skill} style={{ ...chipStyle, background: "var(--card-border)", color: "var(--text-secondary)" }}>
                          {skill}: {v.rating != null ? `${v.rating}/5` : "—"}
                        </span>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Detail drawer: loading / not-found state (e.g. a deep link to a
          deleted or never-existing rating) — previously rendered nothing. */}
      {callId && !detail ? (
        <div style={drawerOverlayStyle} onClick={handleCloseDrawer}>
          <div style={drawerStyle} onClick={(e) => e.stopPropagation()}>
            <div style={drawerHeaderStyle}>
              <strong>Rating detail</strong>
              <button
                onClick={handleCloseDrawer}
                style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer", lineHeight: 1 }}
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div style={{ padding: "16px 0", color: "var(--text-muted)" }}>
              {detailLoading
                ? "Loading rating…"
                : detailError
                  ? "We couldn't load this rating. It may have been deleted."
                  : "Rating not found."}
            </div>
          </div>
        </div>
      ) : null}

      {/* Detail drawer */}
      {callId && detail ? (
        <div style={drawerOverlayStyle} onClick={handleCloseDrawer}>
          <div style={drawerStyle} onClick={(e) => e.stopPropagation()}>
            <div style={drawerHeaderStyle}>
              <div>
                <h3 style={{ margin: 0 }}>{detail.candidateName}</h3>
                <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
                  {detail.agentName} · {detail.duration} · {detail.startedAt}
                </div>
              </div>
              <button type="button" onClick={handleCloseDrawer} style={iconBtnStyle}>
                <X size={16} />
              </button>
            </div>

            <div style={{ padding: 16 }}>
              {detail.overallRating != null ? (
                <div style={{ marginBottom: 16 }}>
                  <div style={drawerLabelStyle}>Overall</div>
                  <StarRating value={detail.overallRating} />
                </div>
              ) : null}

              {(() => {
                // Drawer renders the row's own columnHeaders (each row knows
                // which template it was rated against). Falls back to the
                // ordered keys of cells if the row predates columnHeaders.
                const headers =
                  detail.columnHeaders && detail.columnHeaders.length > 0
                    ? detail.columnHeaders
                    : Object.keys(detail.cells ?? {});
                if (headers.length === 0) return null;
                const tplName =
                  templates.find((t) => t.slug === detail.ratingTemplate)?.name ?? "Call assessment";
                return (
                  <div style={{ marginBottom: 16 }}>
                    <div style={drawerLabelStyle}>{tplName}</div>
                    {headers.map((header) => {
                      const c = detail.cells?.[header];
                      return (
                        <div
                          key={header}
                          style={{ marginTop: 10, paddingBottom: 10, borderBottom: "1px solid var(--card-border)" }}
                        >
                          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                            <strong style={{ fontSize: 13 }}>{header}</strong>
                            <DynamicCell cell={c} />
                          </div>
                          {c?.reason ? <div style={drawerReasonStyle}>{c.reason}</div> : null}
                        </div>
                      );
                    })}
                  </div>
                );
              })()}

              {detail.summary ? (
                <div style={{ marginBottom: 16 }}>
                  <div style={drawerLabelStyle}>AI Summary</div>
                  <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{detail.summary}</div>
                </div>
              ) : null}

              {detail.transcript && detail.transcript.length > 0 ? (
                <div>
                  <div style={drawerLabelStyle}>Transcript ({detail.transcript.length} turns)</div>
                  <div style={{ maxHeight: 300, overflow: "auto", border: "1px solid var(--card-border)", borderRadius: 6, padding: 8 }}>
                    {detail.transcript.map((t, i) => (
                      <div key={i} style={{ marginBottom: 8, fontSize: 12 }}>
                        <strong style={{ color: t.speaker === "Agent" ? "var(--blue)" : "var(--green)" }}>{t.speaker}:</strong>{" "}
                        <span>{t.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}

              {detail.ratingError ? (
                <div style={{ marginTop: 16, padding: 8, background: "#fef2f2", color: "#991b1b", borderRadius: 6, fontSize: 12 }}>
                  Rating error: {detail.ratingError}
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// Score-distribution bar colors — a red→green quality scale so each star
// bucket visually indicates its rating level (1 = poor … 5 = excellent),
// on top of the count-proportional bar width.
const BUCKET_COLORS: Record<number, string> = {
  1: "#ef4444", // red
  2: "#f97316", // orange
  3: "#f59e0b", // amber
  4: "#65a30d", // lime green
  5: "#16a34a", // green
};

// Insights view: org-wide agent leaderboard (avg overall + rated count) and a
// 1-5 score distribution rendered as horizontal bars. Reads the cached
// /ratings/analytics response. Compact, page-compact friendly.
function RatingsInsights({ data, isLoading }: { data?: RatingsAnalytics; isLoading: boolean }) {
  if (isLoading && !data) {
    return (
      <div className="rt-insights">
        {[0, 1].map((i) => (
          <div key={i} className="rt-insights__panel">
            <div className="rt-insights__title">
              <Skeleton height={12} width={140} />
            </div>
            <div style={{ padding: 14 }}>
              <div className="skeleton-stack">
                {Array.from({ length: 5 }).map((_, r) => (
                  <div key={r} className="skeleton-row" style={{ paddingBlock: 8 }}>
                    <Skeleton height={12} width={120} />
                    <Skeleton height={12} width={80} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  const leaderboard = data?.leaderboard ?? [];
  const distribution = data?.distribution ?? [];
  // Scale the bars against the largest bucket so the widest bar fills the track.
  const maxBucket = distribution.reduce((m, d) => Math.max(m, d.count), 0);
  // Total across buckets — used to show each rating's share of all ratings.
  const totalCount = distribution.reduce((sum, d) => sum + d.count, 0);

  return (
    <div className="rt-insights">
      <div className="rt-insights__panel">
        <div className="rt-insights__title">Agent leaderboard</div>
        <div className="rt-insights__body">
          {leaderboard.length === 0 ? (
            <div className="rt-insights__empty">No rated calls yet.</div>
          ) : (
            <table className="rt-lead-table">
              <thead>
                <tr>
                  <th>Agent</th>
                  <th style={{ textAlign: "right" }}>Rated</th>
                  <th>Avg rating</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((row) => (
                  <tr key={row.agentId ?? row.agentName}>
                    <td>
                      <strong>{row.agentName}</strong>
                    </td>
                    <td style={{ textAlign: "right" }}>{row.ratedCount}</td>
                    <td>
                      <StarRating value={row.avgRating} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="rt-insights__panel">
        <div className="rt-insights__title">
          Score distribution
          {data?.totalRated ? (
            <span style={{ float: "right", fontWeight: 600, color: "var(--text-secondary)", textTransform: "none", letterSpacing: 0 }}>
              {data.avgOverall != null ? `avg ${data.avgOverall.toFixed(2)}/5 · ` : ""}
              {data.totalRated} rated
            </span>
          ) : null}
        </div>
        <div className="rt-insights__body">
          {maxBucket === 0 ? (
            <div className="rt-insights__empty">No rated calls yet.</div>
          ) : (
            <div className="rt-dist">
              {distribution.map((d) => (
                <div
                  key={d.bucket}
                  className="rt-dist__row"
                  title={`${d.count} call${d.count === 1 ? "" : "s"} rated ${d.bucket}★${
                    totalCount > 0 ? ` · ${Math.round((d.count / totalCount) * 100)}% of all rated` : ""
                  }`}
                >
                  <span className="rt-dist__label">
                    <Star
                      size={12}
                      fill={BUCKET_COLORS[d.bucket] ?? "#f59e0b"}
                      color={BUCKET_COLORS[d.bucket] ?? "#f59e0b"}
                    />
                    {d.bucket}
                  </span>
                  <span className="rt-dist__track">
                    <span
                      className="rt-dist__fill"
                      style={{
                        width: `${maxBucket > 0 ? (d.count / maxBucket) * 100 : 0}%`,
                        background: BUCKET_COLORS[d.bucket] ?? "var(--blue)",
                      }}
                    />
                  </span>
                  <span className="rt-dist__count">
                    {d.count}
                    {totalCount > 0 ? (
                      <span className="rt-dist__pct">{Math.round((d.count / totalCount) * 100)}%</span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const thStyle: React.CSSProperties = {
  padding: "10px 12px",
  fontWeight: 600,
  fontSize: 12,
  color: "var(--text-secondary)",
  borderBottom: "1px solid var(--card-border)",
  whiteSpace: "nowrap",
  // Keep the header (with its sort / filter buttons) visible while scrolling.
  position: "sticky",
  top: 0,
  zIndex: 1,
  background: "var(--slate-soft)"
};

const tdStyle: React.CSSProperties = {
  padding: "10px 12px",
  verticalAlign: "middle",
  whiteSpace: "nowrap"
};

const mutedStyle: React.CSSProperties = { color: "var(--text-muted)", fontSize: 12 };

const chipStyle: React.CSSProperties = {
  display: "inline-block",
  padding: "2px 8px",
  borderRadius: 10,
  fontSize: 11,
  textTransform: "capitalize",
  fontWeight: 500
};

const iconBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 26,
  height: 26,
  padding: 0,
  border: "1px solid var(--card-border)",
  borderRadius: 6,
  background: "var(--card-bg)",
  cursor: "pointer",
  color: "var(--text-secondary)"
};

const reportLinkStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: "3px 8px",
  border: "1px solid var(--card-border)",
  borderRadius: 6,
  background: "var(--card-bg)",
  color: "var(--blue, #f25c05)",
  fontSize: 12,
  fontWeight: 500,
  textDecoration: "none",
  whiteSpace: "nowrap"
};

const drawerOverlayStyle: React.CSSProperties = {
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: "rgba(15, 23, 42, 0.35)",
  display: "flex",
  justifyContent: "flex-end",
  zIndex: 50
};

const drawerStyle: React.CSSProperties = {
  width: 480,
  maxWidth: "100%",
  height: "100%",
  background: "var(--card-bg)",
  overflow: "auto",
  boxShadow: "-4px 0 16px rgba(0,0,0,0.1)"
};

const drawerHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  padding: 16,
  borderBottom: "1px solid var(--card-border)"
};

const drawerLabelStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  textTransform: "uppercase",
  color: "var(--text-muted)",
  marginBottom: 6,
  letterSpacing: 0.3
};

const drawerReasonStyle: React.CSSProperties = {
  fontSize: 12,
  color: "var(--text-muted)",
  marginTop: 4
};
