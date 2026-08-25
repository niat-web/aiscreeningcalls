import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { AgentStatsPanel } from "./AgentStatsPanel";
import {
  Search, Bot, MessageSquare, FileText, Download, ExternalLink,
  SlidersHorizontal, BookmarkCheck, Bookmark, X, ChevronDown, BarChart3, Check,
  ArrowUp, ArrowDown, ChevronsUpDown, ArrowLeft, Star
} from "lucide-react";
import { api } from "@/lib/api";
import { BarsLogo } from "@/components/brand/BarsLogo";
import { BrandLoader } from "@/components/ui/BrandLoader";

interface RatingCell {
  value: string;
  reason: string;
  kind: string;
}

interface AgentReportCall {
  id: string;
  candidateName: string;
  phone: string;
  email: string;
  sourceType: "campaign" | "batch" | "test";
  sourceName: string;
  status: string;
  duration: string;
  startedAtIso: string;
  isMarked: boolean;
  // Present only when the request asked for it (export path) — the table never
  // renders transcripts, so normal page loads leave it undefined.
  transcript?: string;
  ratingStatus: string;
  overallRating: number | null;
  endReason: string;
  remarks: string;
  followUpStatus: string;
  callBack: string;
  cells: Record<string, RatingCell>;
}

interface Facet { value: string; count: number }

interface AgentReport {
  agentId: string;
  agentName: string;
  organizationName: string;
  agentType: string;
  conversationEngine: string;
  welcomeMessage: string;
  prompt: string;
  language: string;
  stats: { total: number; completed: number; rated: number; marked: number; avgOverall: number | null };
  page: number;
  pageSize: number;
  matching: number;
  totalPages: number;
  ratingColumns: string[];
  facets: {
    status: Facet[];
    ratingStatus: Facet[];
    source: Facet[];
    marked: Facet[];
    cells: Record<string, Facet[]>;
  };
  calls: AgentReportCall[];
}

function fmtDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("en-IN", {
    day: "2-digit", month: "short", year: "numeric",
    hour: "numeric", minute: "2-digit", hour12: true
  });
}

function statusChip(status: string): { bg: string; color: string } {
  if (status === "completed") return { bg: "#dcfce7", color: "#065f46" };
  if (status === "failed" || status === "busy") return { bg: "#fee2e2", color: "#991b1b" };
  if (["no-answer", "timeout", "silence-timeout"].includes(status)) return { bg: "#fef3c7", color: "#92400e" };
  return { bg: "#e0e7ff", color: "#3730a3" };
}
const SOURCE_CHIP: Record<string, { bg: string; color: string }> = {
  batch: { bg: "#dcfce7", color: "#065f46" },
  campaign: { bg: "#e0e7ff", color: "#3730a3" },
  test: { bg: "#eef2f7", color: "#475569" }
};

// Base (non-rating) columns, always present, with the fixed pixel width each
// gets in the table. `table-layout: fixed` honours these exactly, so a long
// value truncates with an ellipsis instead of widening its column or wrapping
// onto a second line and making that one row taller than its neighbours.
const BASE_COLS: Array<{ key: string; w: number }> = [
  { key: "Date", w: 150 },
  { key: "Candidate", w: 170 },
  { key: "Mobile", w: 130 },
  { key: "Email", w: 210 },
  { key: "Source", w: 170 },
  { key: "Duration", w: 90 },
  { key: "Status", w: 110 }
];
const W_MARK = 40;
const W_END_REASON = 150;
const W_OVERALL = 80;
const W_RATING_COL = 130;
const W_REMARKS = 240;
// Icon-only link, so the column no longer needs room for a "Report" label.
const W_REPORT = 56;
// Columns the server can ORDER BY (real Call fields). Everything else is a
// rating value inside a JSON blob and gets sorted within the loaded page.
const SORTABLE_COLS = new Set(["Date", "Candidate", "Mobile", "Email", "Duration", "Status"]);
// Human labels for the drill-down banner. Keys match both the duration bucket
// ids and the call statuses the Stats tiles link to.
const DRILL_LABELS: Record<string, string> = {
  "under-1m": "under 1 minute",
  "1-2m": "1 – 2 minute",
  "2-3m": "2 – 3 minute",
  "3-4m": "3 – 4 minute",
  "over-4m": "over 4 minute",
  completed: "completed",
  busy: "busy",
  "no-answer": "no-answer",
  "silence-timeout": "went-silent",
  failed: "failed",
  queued: "queued",
  paused: "paused"
};

export default function AgentReportPage() {
  const { agentId, tab: tabParam, drill, value: drillValue } = useParams();
  const navigate = useNavigate();
  const [report, setReport] = useState<AgentReport | null>(null);
  const [status, setStatus] = useState<"loading" | "ok" | "notfound" | "error">("loading");
  // The tab comes from the URL, so every view is linkable, bookmarkable, and
  // survives a refresh. Anything unrecognised falls back to the agent tab.
  const tab: "agent" | "ratings" | "stats" =
    tabParam === "ratings" ? "ratings" : tabParam === "stats" ? "stats" : "agent";
  const goTab = (t: "agent" | "ratings" | "stats") =>
    navigate(`/agent-report/${agentId}/${t}`);
  const [query, setQuery] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(100);
  // Column sort. `null` = the server's default ordering (newest first); clicking
  // a header cycles asc → desc → back to default.
  const [sort, setSort] = useState<{ key: string; dir: "asc" | "desc" } | null>(null);
  // Distinguishes "first load" (full-page loader) from "paging/filtering"
  // (keep the table on screen, just dim it) so the UI doesn't flash.
  const [fetching, setFetching] = useState(false);
  const [exporting, setExporting] = useState(false);
  // Export dialog: optional date range + progress while paging through results.
  const [exportOpenDialog, setExportOpenDialog] = useState<null | "csv" | "sheet">(null);
  const [expFrom, setExpFrom] = useState("");
  const [expTo, setExpTo] = useState("");
  const [exportTotal, setExportTotal] = useState(0);
  const [exportDone, setExportDone] = useState(0);

  // Filter state — call status, rating status, source, and one value per
  // rating column (empty string = "any").
  const [fStatus, setFStatus] = useState<string[]>([]);
  const [fSource, setFSource] = useState<string[]>([]);
  const [fRating, setFRating] = useState<string[]>([]);
  // One entry per rating column, each holding the SELECTED values for that
  // column. Multi-select: values within a column OR together, columns AND.
  const [fCells, setFCells] = useState<Record<string, string[]>>({});

  // Marks are persisted on the Call row and shared across everyone viewing the
  // report. This set mirrors the server so a toggle can render instantly, then
  // reconciles from each fetch.
  const [marked, setMarked] = useState<Set<string>>(new Set());
  // Marked filter: which of "marked"/"unmarked" are ticked. Empty = no filter.
  const [fMarked, setFMarked] = useState<string[]>([]);
  // Date + time range for the TABLE (the export dialog keeps its own pair, so
  // narrowing the view doesn't silently narrow an export the user didn't ask to
  // narrow). Values are "YYYY-MM-DDTHH:mm" from datetime-local inputs.
  const [fFrom, setFFrom] = useState("");
  const [fTo, setFTo] = useState("");
  // Bumped after a successful mark write so the page (and its facet counts)
  // refetch — necessary when a Marked/Unmarked filter is active, since the
  // toggled row may no longer belong in the current result set.
  const [markVersion, setMarkVersion] = useState(0);

  const exportRef = useRef<HTMLDivElement | null>(null);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Debounce the search box so typing doesn't fire a request per keystroke.
  const [debouncedQuery, setDebouncedQuery] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Serialised cell filters — a stable string so the fetch effect can depend on
  // it without re-running on every render (an object literal would).
  const cellParams = useMemo(
    () =>
      Object.entries(fCells)
        .filter(([, v]) => v && v.length > 0)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `cell.${k}=${encodeURIComponent(v.join(","))}`)
        .join("&"),
    [fCells]
  );

  // Any change to search or filters invalidates the current page number.
  useEffect(() => { setPage(1); }, [debouncedQuery, fStatus, fSource, fRating, fMarked, cellParams, fFrom, fTo]);

  // Fetch the current page. Search + filters are applied server-side, so the
  // browser only ever holds one page of rows regardless of history size.
  useEffect(() => {
    let active = true;
    setFetching(true);
    const params = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
    if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
    if (fStatus.length) params.set("status", fStatus.join(","));
    if (fRating.length) params.set("ratingStatus", fRating.join(","));
    if (fSource.length) params.set("source", fSource.join(","));
    if (fMarked.length) params.set("marked", fMarked.join(","));
    if (fFrom) params.set("from", fFrom);
    if (fTo) params.set("to", fTo);
    // Drill-down from a Stats tile, carried in the path:
    //   /ratings/duration/1-2m   or   /ratings/status/busy
    // Drill-downs must show ungraded calls, otherwise the row count would not
    // match the tile the user just clicked. Stats counts every call in a bucket;
    // the Ratings table hides ratingStatus=pending by default. Without this the
    // "Over 4 min" tile said 174 but the table showed 171 — the 3 long calls
    // still awaiting a rating. Status tiles need it even more: "busy" and
    // "no-answer" are never rated at all.
    if (drill && drillValue) params.set("ratingStatus", "rated,pending,skipped,failed");
    if (drill === "duration" && drillValue) params.set("duration", drillValue);
    if (drill === "status" && drillValue) params.set("status", drillValue);
    if (sort) { params.set("sort", sort.key); params.set("dir", sort.dir); }
    const qs = cellParams ? `${params.toString()}&${cellParams}` : params.toString();

    api
      .get<AgentReport>(`/public/agent-reports/${agentId}?${qs}`)
      .then((res) => {
        if (!active) return;
        setReport(res.data);
        // Reconcile the mark mirror with what the server says for this page.
        setMarked((prev) => {
          const next = new Set(prev);
          for (const c of res.data.calls) {
            if (c.isMarked) next.add(c.id);
            else next.delete(c.id);
          }
          return next;
        });
        setStatus("ok");
        setFetching(false);
      })
      .catch((err: { response?: { status?: number } }) => {
        if (!active) return;
        setStatus(err?.response?.status === 404 ? "notfound" : "error");
        setFetching(false);
      });
    return () => { active = false; };
  }, [agentId, page, pageSize, debouncedQuery, fStatus, fRating, fSource, fMarked, cellParams, sort, markVersion, drill, drillValue, fFrom, fTo]);

  // Close the export menu on outside click / Escape, and close the filter
  // drawer on Escape. Both listeners are torn down on unmount.
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) setExportOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setExportOpen(false);
      setFiltersOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const ratingCols = report?.ratingColumns ?? [];

  // ─── Filter options ────────────────────────────────────────────────────
  // Status / rating-status / source facets are computed server-side over the
  // agent's WHOLE history, so their counts describe everything rather than the
  // page in view. Rating-cell values are only knowable from loaded rows, so
  // those options come from the current page.
  const statusOptions = report?.facets.status ?? [];
  const ratingStatusOptions = report?.facets.ratingStatus ?? [];
  const sourceOptions = report?.facets.source ?? [];
  const pageCalls = report?.calls ?? [];
  // Rating-cell options also come from the server, tallied over the agent's
  // whole history — so the dropdowns list every value that exists, not just
  // the ones that happen to appear on the current page.
  const cellOptions = report?.facets.cells ?? {};

  const activeFilterCount =
    fStatus.length + fSource.length + fRating.length + fMarked.length +
    Object.values(fCells).reduce((n, v) => n + (v?.length ?? 0), 0);

  // Status, rating status, source, search AND rating-cell filters are all
  // applied server-side now, so the page already holds exactly the right rows.
  // Only marked-only remains client-side (marks are browser state).
  const visibleRows = useMemo(() => {
    // Marked filtering is server-side now, so the page already holds the right
    // rows — nothing to narrow here.
    let rows = pageCalls;
    // Columns the DB can order by are sorted server-side (across ALL rows).
    // Rating-derived columns live in a JSON blob Mongo can't sort on, so those
    // are ordered here — within the current page.
    if (sort && !SORTABLE_COLS.has(sort.key)) {
      const val = (c: AgentReportCall): string | number => {
        if (sort.key === "Overall") return c.overallRating ?? -1;
        if (sort.key === "End reason") return c.endReason ?? "";
        if (sort.key === "Remarks") return c.remarks ?? "";
        return c.cells?.[sort.key]?.value ?? "";
      };
      rows = [...rows].sort((a, b) => {
        const x = val(a), y = val(b);
        const cmp =
          typeof x === "number" && typeof y === "number"
            ? x - y
            : String(x).localeCompare(String(y), undefined, { numeric: true });
        return sort.dir === "asc" ? cmp : -cmp;
      });
    }
    return rows;
  }, [pageCalls, marked, sort]);

  // Reset scroll whenever the page's contents change.
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [report, fCells]);

  const reportUrl = (callId: string) =>
    `${typeof window !== "undefined" ? window.location.origin : ""}/report/${callId}`;

  function clearFilters() {
    setFStatus([]);
    setFSource([]);
    setFRating([]);
    setFMarked([]);
    setFCells({});
    setFFrom("");
    setFTo("");
  }

  function toggleIn(list: string[], v: string, set: (n: string[]) => void) {
    set(list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  }

  // Header click cycles: default → ascending → descending → default.
  function cycleSort(key: string) {
    setPage(1);
    setSort((cur) => {
      if (!cur || cur.key !== key) return { key, dir: "asc" };
      if (cur.dir === "asc") return { key, dir: "desc" };
      return null;
    });
  }
  const sortIcon = (key: string) => {
    if (!sort || sort.key !== key) return <ChevronsUpDown size={12} style={{ opacity: 0.45 }} />;
    return sort.dir === "asc" ? <ArrowUp size={12} /> : <ArrowDown size={12} />;
  };

  // Persist a mark change. The UI updates first so the row responds instantly,
  // then the write goes out; a failure rolls the local state back so the table
  // never shows a mark the database doesn't have.
  async function persistMark(ids: string[], next: boolean) {
    if (ids.length === 0) return;
    setMarked((prev) => {
      const s = new Set(prev);
      for (const id of ids) { if (next) s.add(id); else s.delete(id); }
      return s;
    });
    try {
      await api.post(`/public/agent-reports/${agentId}/mark`, { callIds: ids, marked: next });
      setMarkVersion((v) => v + 1);
    } catch {
      setMarked((prev) => {
        const s = new Set(prev);
        for (const id of ids) { if (next) s.delete(id); else s.add(id); }
        return s;
      });
    }
  }

  function toggleMark(id: string) {
    void persistMark([id], !marked.has(id));
  }

  // Bulk mark/unmark every row currently visible after filtering.
  const allVisibleMarked =
    visibleRows.length > 0 && visibleRows.every((c) => marked.has(c.id));
  function toggleMarkAllVisible() {
    void persistMark(visibleRows.map((c) => c.id), !allVisibleMarked);
  }

  // ─── Exports ───────────────────────────────────────────────────────────
  // Both build from the CURRENTLY-VISIBLE rows, and carry a Marked column so
  // the browser-only selection survives into the downloaded file.
  function buildRows(rows: AgentReportCall[]): string[][] {
    const headers = [
      ...BASE_COLS.map((c) => c.key), "End reason", "Rating status", "Overall",
      ...ratingCols, "Remarks", "Marked", "Transcript", "Report URL"
    ];
    const body = rows.map((c) => [
      fmtDateTime(c.startedAtIso), c.candidateName, c.phone, c.email,
      c.sourceName, c.duration, c.status, c.endReason, c.ratingStatus,
      c.overallRating != null ? String(c.overallRating) : "",
      ...ratingCols.map((col) => c.cells?.[col]?.value ?? ""),
      c.remarks, marked.has(c.id) ? "Yes" : "",
      // Newlines are collapsed so the whole conversation stays inside ONE cell —
      // a raw multi-line value breaks row alignment in most spreadsheet imports.
      (c.transcript ?? "").replace(/\r?\n/g, "  |  ").trim(),
      reportUrl(c.id)
    ]);
    return [headers, ...body];
  }

  // Export covers EVERY row matching the current search + filters, not just the
  // page on screen — so it pages through the API first. Rating-cell filters and
  // marked-only are client-side, so they're re-applied to the fetched set.
  async function fetchAllMatching(): Promise<AgentReportCall[]> {
    // Smaller pages than the table uses: each row now carries a full transcript,
    // so 500 at a time would make each response very large.
    const CHUNK = 200;
    const out: AgentReportCall[] = [];
    const buildParams = (page: number) => {
      const params = new URLSearchParams({ page: String(page), pageSize: String(CHUNK) });
      if (debouncedQuery.trim()) params.set("q", debouncedQuery.trim());
      if (fStatus.length) params.set("status", fStatus.join(","));
      if (fRating.length) params.set("ratingStatus", fRating.join(","));
      if (fSource.length) params.set("source", fSource.join(","));
      if (fMarked.length) params.set("marked", fMarked.join(","));
      if (drill && drillValue) params.set("ratingStatus", "rated,pending,skipped,failed");
      if (drill === "duration" && drillValue) params.set("duration", drillValue);
      if (drill === "status" && drillValue) params.set("status", drillValue);
      // Export-only: date range + transcripts.
      if (expFrom) params.set("from", expFrom);
      if (expTo) params.set("to", expTo);
      params.set("transcript", "1");
      return cellParams ? `${params.toString()}&${cellParams}` : params.toString();
    };

    // The date range narrows the set, so the page count must come from a live
    // probe rather than the table's `matching` (which ignores the range).
    const first = await api.get<AgentReport>(`/public/agent-reports/${agentId}?${buildParams(1)}`);
    out.push(...first.data.calls);
    setExportTotal(first.data.matching);
    const totalPages = Math.max(1, Math.ceil(first.data.matching / CHUNK));
    for (let p = 2; p <= totalPages; p++) {
      const res = await api.get<AgentReport>(`/public/agent-reports/${agentId}?${buildParams(p)}`);
      out.push(...res.data.calls);
      setExportDone(p * CHUNK);
    }
    return out;
  }

  function download(blob: Blob, ext: string) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safe = (report?.agentName || "agent").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
    a.download = `${safe}-report-${new Date().toISOString().slice(0, 10)}.${ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }

  async function exportCsv() {
    setExportOpen(false);
    setExporting(true); setExportDone(0); setExportTotal(0);
    try {
      const rows = await fetchAllMatching();
      const esc = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      const csv = buildRows(rows).map((r) => r.map(esc).join(",")).join("\r\n");
      download(new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8;" }), "csv");
    } finally {
      setExporting(false);
    }
  }

  // "Export to Sheets" produces a SpreadsheetML 2003 .xls — a plain-XML format
  // Google Sheets and Excel both open natively. Chosen over real .xlsx because
  // it needs no zip/binary dependency in the browser, and over .csv because it
  // keeps a true single-sheet workbook with typed number cells.
  // Real .xlsx, written with the xlsx library. The previous version emitted a
  // SpreadsheetML 2003 .xls, which newer Google Sheets and Excel builds warn
  // about ("the file format doesn't match the extension") before opening. A
  // genuine xlsx opens cleanly in Sheets, Excel and LibreOffice with no prompt.
  async function exportSheet() {
    setExportOpen(false);
    setExporting(true); setExportDone(0); setExportTotal(0);
    try {
      const rows = buildRows(await fetchAllMatching());
      // Loaded on demand so the ~200KB library isn't in the initial page bundle
      // for the majority of visitors who never export.
      const XLSX = await import("xlsx");
      const sheet = XLSX.utils.aoa_to_sheet(rows);

      // Column widths, so the file is readable the moment it opens instead of
      // every column being the same default size. Header length is the floor;
      // Transcript is capped since it can run to thousands of characters.
      const header = rows[0] ?? [];
      sheet["!cols"] = header.map((h, i) => {
        const longest = rows.reduce(
          (max, r) => Math.max(max, String(r[i] ?? "").length),
          String(h).length
        );
        return { wch: Math.min(60, Math.max(10, longest + 2)) };
      });
      // Freeze the header row so it stays visible while scrolling.
      sheet["!freeze"] = { xSplit: 0, ySplit: 1 };

      const book = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(book, sheet, "Agent Report");
      const buf = XLSX.write(book, { bookType: "xlsx", type: "array" }) as ArrayBuffer;
      download(
        new Blob([buf], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        }),
        "xlsx"
      );
    } finally {
      setExporting(false);
    }
  }

  // ─── Render ────────────────────────────────────────────────────────────
  if (status === "loading") {
    return (
      <div style={shellStyle}>
        <div style={{ margin: "auto" }}><BrandLoader variant="inline" label="Loading agent report" /></div>
      </div>
    );
  }
  if (status === "notfound" || status === "error" || !report) {
    return (
      <div style={shellStyle}>
        <div style={{ ...cardStyle, margin: "auto", maxWidth: 460 }}>
          <h1 style={{ fontSize: 20, margin: "0 0 6px" }}>
            {status === "notfound" ? "Report not found" : "Couldn’t load report"}
          </h1>
          <p style={{ color: "#64748b", margin: 0 }}>
            {status === "notfound"
              ? "This report link is invalid or the agent no longer exists."
              : "Please refresh and try again."}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div style={shellStyle}>
      {/* ── LEFT SIDEBAR: logo + two menus ── */}
      <aside style={sidebarStyle}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 6px 18px" }}>
          <BarsLogo size="sm" hideLeftBars />
        </div>
        <nav style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <SideLink icon={<Bot size={16} />} label="Agent" active={tab === "agent"} onClick={() => goTab("agent")} />
          <SideLink icon={<Star size={16} />} label="Ratings" active={tab === "ratings"} onClick={() => goTab("ratings")} />
          <SideLink icon={<BarChart3 size={16} />} label="Stats" active={tab === "stats"} onClick={() => goTab("stats")} />
        </nav>
        <div style={{ marginTop: "auto", paddingTop: 16, borderTop: "1px solid #e6eaf0" }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "#0f172a", lineHeight: 1.3 }}>{report.agentName}</div>
          <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>{report.organizationName}</div>
        </div>
      </aside>

      {/* ── MAIN ── */}
      <main style={tab === "ratings" ? mainStatsStyle : mainStyle}>
        {/* No title bar on any tab — the agent name and org already sit in
            the sidebar, so repeating them here only cost vertical space. */}
        {tab === "stats" ? (
          <AgentStatsPanel agentId={agentId ?? ""} />
        ) : tab === "agent" ? (
          <>
            <div style={metaStripStyle}>
              <MetaChip label="Type" value={report.agentType} />
              <MetaChip label="Language" value={report.language} />
              <MetaChip label="Total calls" value={String(report.stats.total)} />
              <MetaChip label="Completed" value={String(report.stats.completed)} />
            </div>
            <div style={cardStyle}>
              <h2 style={sectionTitle}>
                <MessageSquare size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />Welcome message
              </h2>
              <p style={configText}>{report.welcomeMessage || "—"}</p>
            </div>
            {report.conversationEngine !== "announcement" ? (
              <div style={cardStyle}>
                <h2 style={sectionTitle}>
                  <FileText size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />Agent prompt
                </h2>
                <pre style={promptText}>{report.prompt || "—"}</pre>
              </div>
            ) : null}
          </>
        ) : (
          <>
            {/* Drill-down banner — shown only when arriving from a Stats tile,
                so there is always a way back to where the number came from. */}
            {drill && drillValue ? (
              <div style={drillBarStyle}>
                <button type="button" onClick={() => goTab("stats")} style={backBtnStyle}>
                  <ArrowLeft size={15} />
                  <span>Back to Stats</span>
                </button>
                <span style={{ fontSize: 13, color: "#334155" }}>
                  Showing <strong>{DRILL_LABELS[drillValue] ?? drillValue}</strong> calls
                  {report ? ` — ${report.matching.toLocaleString("en-IN")} result${report.matching === 1 ? "" : "s"}` : ""}
                </span>
              </div>
            ) : null}

            {/* Toolbar: overview (left) · filters + search + export + marked (right) */}
            <div style={toolbarStyle}>
              <div style={{ display: "flex", gap: 22, flexWrap: "wrap", alignItems: "baseline" }}>
                <MetaChip label="Total" value={String(report.stats.total)} />
                <MetaChip label="Completed" value={String(report.stats.completed)} />
                <MetaChip label="Rated" value={String(report.stats.rated)} />
                <MetaChip label="Avg score" value={report.stats.avgOverall != null ? `${report.stats.avgOverall}/5` : "—"} />
                <MetaChip label="Showing" value={String(visibleRows.length)} />
                {marked.size > 0 ? <MetaChip label="Marked" value={String(marked.size)} /> : null}
              </div>

              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                <button type="button" onClick={() => setFiltersOpen(true)} style={activeFilterCount > 0 ? toolBtnOnStyle : toolBtnStyle}>
                  <SlidersHorizontal size={15} />
                  <span>Filters{activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}</span>
                </button>

                <div style={searchWrapStyle}>
                  <Search size={14} style={{ color: "#94a3b8", flexShrink: 0 }} />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Search candidate, phone or email…"
                    style={searchInputStyle}
                  />
                </div>

                <div ref={exportRef} style={{ position: "relative" }}>
                  <button
                    type="button"
                    onClick={() => setExportOpen((o) => !o)}
                    disabled={visibleRows.length === 0}
                    style={{
                      ...exportBtnStyle,
                      opacity: visibleRows.length === 0 ? 0.5 : 1,
                      cursor: visibleRows.length === 0 ? "not-allowed" : "pointer"
                    }}
                  >
                    <Download size={15} />
                    <span>{exporting ? "Exporting…" : "Export"}</span>
                    <ChevronDown size={13} />
                  </button>
                  {exportOpen ? (
                    <div style={menuStyle}>
                      <button
                        type="button"
                        style={menuItemStyle}
                        onClick={() => { setExportOpen(false); setExportOpenDialog("csv"); }}
                      >
                        Export CSV
                      </button>
                      <button
                        type="button"
                        style={menuItemStyle}
                        onClick={() => { setExportOpen(false); setExportOpenDialog("sheet"); }}
                      >
                        Export to Sheets
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Quick toggle for the common case; the drawer has the full
                    Marked / Unmarked pair. */}
                <button
                  type="button"
                  onClick={() =>
                    setFMarked((cur) => (cur.length === 1 && cur[0] === "marked" ? [] : ["marked"]))
                  }
                  title={
                    fMarked.length === 1 && fMarked[0] === "marked"
                      ? "Show all rows"
                      : "Show only marked rows"
                  }
                  style={fMarked.includes("marked") ? toolBtnOnStyle : toolBtnStyle}
                >
                  <BookmarkCheck size={15} />
                  <span>Marked{report.stats.marked > 0 ? ` (${report.stats.marked})` : ""}</span>
                </button>
              </div>
            </div>

            {/* Applied-filters bar: bulk mark lives here, alongside the chips. */}
            {activeFilterCount > 0 || marked.size > 0 ? (
              <div style={appliedBarStyle}>
                <button type="button" onClick={toggleMarkAllVisible} style={bulkMarkBtnStyle} disabled={visibleRows.length === 0}>
                  {allVisibleMarked ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                  <span>{allVisibleMarked ? "Unmark" : "Mark"} all {visibleRows.length} shown</span>
                </button>
                {fStatus.map((v) => <Chip key={`s${v}`} text={`Status: ${v}`} onClear={() => toggleIn(fStatus, v, setFStatus)} />)}
                {fSource.map((v) => <Chip key={`o${v}`} text={`Source: ${v}`} onClear={() => toggleIn(fSource, v, setFSource)} />)}
                {fRating.map((v) => <Chip key={`r${v}`} text={`Rating: ${v}`} onClear={() => toggleIn(fRating, v, setFRating)} />)}
                {fMarked.map((v) => <Chip key={`m${v}`} text={v === "marked" ? "Marked" : "Unmarked"} onClear={() => toggleIn(fMarked, v, setFMarked)} />)}
                {/* One chip per selected value, so any single choice can be
                    removed without clearing the whole column. */}
                {Object.entries(fCells).flatMap(([k, vals]) =>
                  (vals ?? []).map((v) => (
                    <Chip
                      key={`${k}:${v}`}
                      text={`${k}: ${v}`}
                      onClear={() =>
                        setFCells((p) => ({ ...p, [k]: (p[k] ?? []).filter((x) => x !== v) }))
                      }
                    />
                  ))
                )}
                {activeFilterCount > 0 ? (
                  <button type="button" onClick={clearFilters} style={clearAllStyle}>Clear all</button>
                ) : null}
              </div>
            ) : null}

            {/* Full-height table — the card fills the remaining viewport and the
                table body scrolls inside it, so the toolbar stays put. */}
            <div style={tableCardStyle}>
              <div
                ref={scrollRef}
                style={{ ...tableScrollStyle, opacity: fetching ? 0.55 : 1, transition: "opacity 120ms ease" }}
              >
                <table style={tableStyle}>
                  <colgroup>
                    <col style={{ width: W_MARK }} />
                    {BASE_COLS.map((c) => <col key={c.key} style={{ width: c.w }} />)}
                    <col style={{ width: W_END_REASON }} />
                    <col style={{ width: W_OVERALL }} />
                    {ratingCols.map((h) => <col key={h} style={{ width: W_RATING_COL }} />)}
                    <col style={{ width: W_REMARKS }} />
                    <col style={{ width: W_REPORT }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th style={thStyle}>
                        <button
                          type="button"
                          onClick={toggleMarkAllVisible}
                          title="Mark all shown"
                          style={markCellBtnStyle}
                          disabled={visibleRows.length === 0}
                        >
                          {allVisibleMarked ? <BookmarkCheck size={15} color="#16a34a" /> : <Bookmark size={15} />}
                        </button>
                      </th>
                      {BASE_COLS.map((c) => (
                        <th key={c.key} style={thStyle}>
                          {SORTABLE_COLS.has(c.key) ? (
                            <button type="button" onClick={() => cycleSort(c.key)} style={sortBtnStyle} title={`Sort by ${c.key}`}>
                              <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{c.key}</span>
                              {sortIcon(c.key)}
                            </button>
                          ) : c.key}
                        </th>
                      ))}
                      <th style={thStyle}>
                        <button type="button" onClick={() => cycleSort("End reason")} style={sortBtnStyle} title="Sort by End reason">
                          <span>End reason</span>{sortIcon("End reason")}
                        </button>
                      </th>
                      <th style={thStyle}>
                        <button type="button" onClick={() => cycleSort("Overall")} style={sortBtnStyle} title="Sort by Overall">
                          <span>Overall</span>{sortIcon("Overall")}
                        </button>
                      </th>
                      {ratingCols.map((h) => (
                        <th key={h} style={thStyle}>
                          <button type="button" onClick={() => cycleSort(h)} style={sortBtnStyle} title={`Sort by ${h}`}>
                            <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{h}</span>
                            {sortIcon(h)}
                          </button>
                        </th>
                      ))}
                      <th style={thStyle}>
                        <button type="button" onClick={() => cycleSort("Remarks")} style={sortBtnStyle} title="Sort by Remarks">
                          <span>Remarks</span>{sortIcon("Remarks")}
                        </button>
                      </th>
                      <th style={{ ...thStyle, textAlign: "center" }}>Report</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleRows.length === 0 ? (
                      <tr>
                        <td colSpan={BASE_COLS.length + ratingCols.length + 5} style={{ padding: "20px 12px", color: "#94a3b8", fontSize: 14 }}>
                          {report.calls.length === 0 ? "This agent has no calls yet." : "No calls match the current filters."}
                        </td>
                      </tr>
                    ) : (
                      <>
                      {visibleRows.map((c) => {
                        const sc = statusChip(c.status);
                        const src = SOURCE_CHIP[c.sourceType] ?? SOURCE_CHIP.test;
                        const isMarked = marked.has(c.id);
                        return (
                          <tr key={c.id} style={isMarked ? trowMarkedStyle : trowStyle}>
                            <td style={tdStyle}>
                              <button type="button" onClick={() => toggleMark(c.id)} title={isMarked ? "Unmark" : "Mark"} style={markCellBtnStyle}>
                                {isMarked ? <BookmarkCheck size={15} color="#16a34a" /> : <Bookmark size={15} />}
                              </button>
                            </td>
                            <td style={tdMutedStyle} title={fmtDateTime(c.startedAtIso)}>{fmtDateTime(c.startedAtIso)}</td>
                            <td style={tdStrongStyle} title={c.candidateName}>{c.candidateName}</td>
                            <td style={tdStyle} title={c.phone}>{c.phone}</td>
                            <td style={tdFaintStyle} title={c.email}>{c.email}</td>
                            <td style={tdStyle} title={c.sourceName}>
                              <span style={{ ...chip, background: src.bg, color: src.color }}>{c.sourceName}</span>
                            </td>
                            <td style={tdStyle} title={c.duration}>{c.duration}</td>
                            <td style={tdStyle} title={c.status}>
                              <span style={{ ...chip, background: sc.bg, color: sc.color }}>{c.status}</span>
                            </td>
                            <td style={tdMutedStyle} title={c.endReason}>{c.endReason || "—"}</td>
                            <td style={tdStrongStyle}>
                              {c.overallRating != null ? `${c.overallRating}/5` : "—"}
                            </td>
                            {ratingCols.map((col) => {
                              const cell = c.cells?.[col];
                              // Tooltip shows value + the model's reason, since the
                              // reason is the part most likely to be cut off.
                              const tip = cell
                                ? [cell.value, cell.reason].filter(Boolean).join(" — ")
                                : "";
                              return (
                                <td key={col} style={tdStyle} title={tip}>
                                  {cell?.value ? cell.value : <span style={{ color: "#cbd5e1" }}>—</span>}
                                </td>
                              );
                            })}
                            <td style={tdMutedStyle} title={c.remarks}>{c.remarks || "—"}</td>
                            <td style={{ ...tdStyle, textAlign: "center" }}>
                              <a
                                href={reportUrl(c.id)}
                                target="_blank"
                                rel="noopener noreferrer"
                                style={reportLinkStyle}
                                title="Open candidate report"
                                aria-label="Open candidate report"
                              >
                                <ExternalLink size={15} />
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                      </>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Pager — the table is server-paged, so this drives the fetch. */}
              <div style={pagerStyle}>
                <div style={{ fontSize: 12.5, color: "#64748b", fontWeight: 600 }}>
                  {report.matching === 0
                    ? "No results"
                    : `${(report.page - 1) * report.pageSize + 1}–${Math.min(report.page * report.pageSize, report.matching)} of ${report.matching.toLocaleString("en-IN")}`}
                  {activeFilterCount > 0 || debouncedQuery ? ` (filtered from ${report.stats.total.toLocaleString("en-IN")})` : ""}
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <select
                    value={pageSize}
                    onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
                    style={{ ...selectStyle, width: "auto", padding: "6px 8px" }}
                  >
                    {[50, 100, 200, 500].map((n) => <option key={n} value={n}>{n} / page</option>)}
                  </select>
                  <button type="button" onClick={() => setPage(1)} disabled={report.page <= 1} style={pagerBtnStyle}>« First</button>
                  <button type="button" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={report.page <= 1} style={pagerBtnStyle}>‹ Prev</button>
                  <span style={{ fontSize: 12.5, color: "#334155", fontWeight: 700, padding: "0 4px" }}>
                    {report.page} / {report.totalPages}
                  </span>
                  <button type="button" onClick={() => setPage((p) => Math.min(report.totalPages, p + 1))} disabled={report.page >= report.totalPages} style={pagerBtnStyle}>Next ›</button>
                  <button type="button" onClick={() => setPage(report.totalPages)} disabled={report.page >= report.totalPages} style={pagerBtnStyle}>Last »</button>
                </div>
              </div>
            </div>
          </>
        )}
      </main>

      {/* ── EXPORT dialog: optional date range, then download ── */}
      {exportOpenDialog ? (
        <>
          <div style={scrimStyle} onClick={() => !exporting && setExportOpenDialog(null)} />
          <div style={exportDialogStyle} role="dialog" aria-label="Export">
            <div style={drawerHeadStyle}>
              <span style={{ fontSize: 16, fontWeight: 800, color: "#0f172a" }}>
                {exportOpenDialog === "csv" ? "Export CSV" : "Export to Sheets"}
              </span>
              <button type="button" onClick={() => !exporting && setExportOpenDialog(null)} style={iconBtnStyle} aria-label="Close">
                <X size={18} />
              </button>
            </div>

            <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8", marginBottom: 8 }}>
                  Date range (optional)
                </div>
                <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
                  <label style={{ fontSize: 12.5, color: "#64748b", fontWeight: 600 }}>
                    From{" "}
                    <input type="date" value={expFrom} max={expTo || undefined}
                      onChange={(e) => setExpFrom(e.target.value)} style={dateInputStyle} />
                  </label>
                  <label style={{ fontSize: 12.5, color: "#64748b", fontWeight: 600 }}>
                    To{" "}
                    <input type="date" value={expTo} min={expFrom || undefined}
                      onChange={(e) => setExpTo(e.target.value)} style={dateInputStyle} />
                  </label>
                  {(expFrom || expTo) ? (
                    <button type="button" onClick={() => { setExpFrom(""); setExpTo(""); }} style={clearAllStyle}>
                      Clear
                    </button>
                  ) : null}
                </div>
                <p style={{ fontSize: 12, color: "#94a3b8", margin: "8px 0 0" }}>
                  Leave blank to export every call matching your current filters.
                </p>
              </div>

              <div style={exportNoteStyle}>
                The file includes a <strong>Transcript</strong> column with the full
                conversation for each candidate, plus all rating columns.
              </div>

              {exporting ? (
                <div style={{ fontSize: 13, color: "#334155", fontWeight: 600 }}>
                  Exporting… {exportTotal > 0 ? `${Math.min(exportDone, exportTotal).toLocaleString("en-IN")} / ${exportTotal.toLocaleString("en-IN")}` : ""}
                </div>
              ) : null}
            </div>

            <div style={drawerFootStyle}>
              <button type="button" onClick={() => setExportOpenDialog(null)} disabled={exporting} style={toolBtnStyle}>
                Cancel
              </button>
              <button
                type="button"
                disabled={exporting}
                onClick={() => { const kind = exportOpenDialog; setExportOpenDialog(null); if (kind === "csv") void exportCsv(); else void exportSheet(); }}
                style={applyBtnStyle}
              >
                {exporting ? "Exporting…" : "Download"}
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* ── FILTERS: full-height right drawer ── */}
      {filtersOpen ? (
        <>
          <div style={scrimStyle} onClick={() => setFiltersOpen(false)} />
          <div style={drawerStyle} role="dialog" aria-label="Filters">
            <div style={drawerHeadStyle}>
              <span style={{ fontSize: 16, fontWeight: 800, color: "#0f172a" }}>Filters</span>
              <button type="button" onClick={() => setFiltersOpen(false)} style={iconBtnStyle} aria-label="Close filters">
                <X size={18} />
              </button>
            </div>
            <div style={drawerBodyStyle}>
              {/* Date + time range. datetime-local so a range can be narrowed to
                  a specific window within a day, not just whole days. */}
              <FilterGroup title="Date & time">
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <label style={dateLabelStyle}>
                    <span style={{ width: 34 }}>From</span>
                    <input
                      type="datetime-local"
                      value={fFrom}
                      max={fTo || undefined}
                      onChange={(e) => setFFrom(e.target.value)}
                      style={dateInputStyle}
                    />
                  </label>
                  <label style={dateLabelStyle}>
                    <span style={{ width: 34 }}>To</span>
                    <input
                      type="datetime-local"
                      value={fTo}
                      min={fFrom || undefined}
                      onChange={(e) => setFTo(e.target.value)}
                      style={dateInputStyle}
                    />
                  </label>
                  {(fFrom || fTo) ? (
                    <button type="button" onClick={() => { setFFrom(""); setFTo(""); }} style={clearAllStyle}>
                      Clear dates
                    </button>
                  ) : null}
                </div>
              </FilterGroup>

              {/* Marked sits first — it's the shortlist view people reach for.
                  Ticking both (or neither) means no constraint. */}
              <FilterGroup
                title="Marked"
                onAll={() => setFMarked(["marked", "unmarked"])}
                onNone={() => setFMarked([])}
              >
                {(report.facets.marked ?? []).map((o) => (
                  <CheckRow
                    key={o.value}
                    label={o.value === "marked" ? "Marked" : "Unmarked"}
                    count={o.count}
                    checked={fMarked.includes(o.value)}
                    onToggle={() => toggleIn(fMarked, o.value, setFMarked)}
                  />
                ))}
              </FilterGroup>
              {statusOptions.length > 0 ? (
                <FilterGroup
                  title="Call status"
                  onAll={() => setFStatus(statusOptions.map((o) => o.value))}
                  onNone={() => setFStatus([])}
                >
                  {statusOptions.map((o) => (
                    <CheckRow key={o.value} label={o.value} count={o.count} checked={fStatus.includes(o.value)} onToggle={() => toggleIn(fStatus, o.value, setFStatus)} />
                  ))}
                </FilterGroup>
              ) : null}
              {ratingStatusOptions.length > 0 ? (
                <FilterGroup
                  title="Rating status"
                  onAll={() => setFRating(ratingStatusOptions.map((o) => o.value))}
                  onNone={() => setFRating([])}
                >
                  {ratingStatusOptions.map((o) => (
                    <CheckRow key={o.value} label={o.value} count={o.count} checked={fRating.includes(o.value)} onToggle={() => toggleIn(fRating, o.value, setFRating)} />
                  ))}
                </FilterGroup>
              ) : null}
              {sourceOptions.length > 0 ? (
                <FilterGroup
                  title="Source"
                  onAll={() => setFSource(sourceOptions.map((o) => o.value))}
                  onNone={() => setFSource([])}
                >
                  {sourceOptions.map((o) => (
                    <CheckRow key={o.value} label={o.value} count={o.count} checked={fSource.includes(o.value)} onToggle={() => toggleIn(fSource, o.value, setFSource)} />
                  ))}
                </FilterGroup>
              ) : null}
              {/* Rating columns: a group is rendered only when that column
                  actually has values, so templates that were never filled in
                  don't show an empty "Any"-only dropdown. */}
              {ratingCols
                .filter((col) => (cellOptions[col] ?? []).length > 0)
                .map((col) => (
                  <FilterGroup
                    key={col}
                    title={col}
                    onAll={() => setFCells((p) => ({ ...p, [col]: (cellOptions[col] ?? []).map((o) => o.value) }))}
                    onNone={() => setFCells((p) => ({ ...p, [col]: [] }))}
                  >
                    {(cellOptions[col] ?? []).map((o) => (
                      <CheckRow
                        key={o.value}
                        label={o.value}
                        count={o.count}
                        checked={(fCells[col] ?? []).includes(o.value)}
                        onToggle={() =>
                          setFCells((p) => {
                            const cur = p[col] ?? [];
                            return {
                              ...p,
                              [col]: cur.includes(o.value)
                                ? cur.filter((x) => x !== o.value)
                                : [...cur, o.value]
                            };
                          })
                        }
                      />
                    ))}
                  </FilterGroup>
                ))}
            </div>
            <div style={drawerFootStyle}>
              <button type="button" onClick={clearFilters} style={toolBtnStyle}>Clear all</button>
              <button type="button" onClick={() => setFiltersOpen(false)} style={applyBtnStyle}>
                Show {visibleRows.length} result{visibleRows.length === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function SideLink({ icon, label, active, onClick }: { icon: React.ReactNode; label: string; active: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} style={active ? sideLinkActiveStyle : sideLinkStyle}>
      {icon}<span>{label}</span>
    </button>
  );
}

function FilterGroup({
  title, children, onAll, onNone
}: {
  title: string;
  children: React.ReactNode;
  onAll?: () => void;
  onNone?: () => void;
}) {
  return (
    <div style={{ borderBottom: "1px solid #eef0f3", padding: "14px 0" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 8 }}>
        <div style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8" }}>{title}</div>
        {onAll && onNone ? (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <button type="button" onClick={onAll} style={allNoneBtnStyle}>All</button>
            <span style={{ color: "#e2e8f0" }}>|</span>
            <button type="button" onClick={onNone} style={allNoneBtnStyle}>None</button>
          </div>
        ) : null}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>{children}</div>
    </div>
  );
}

function CheckRow({ label, count, checked, onToggle }: { label: string; count?: number; checked: boolean; onToggle: () => void }) {
  return (
    <button type="button" onClick={onToggle} style={checkRowStyle}>
      <span style={checked ? checkBoxOnStyle : checkBoxStyle}>{checked ? <Check size={11} color="#fff" /> : null}</span>
      <span style={{ textTransform: "capitalize", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={label}>{label}</span>
      {count != null ? <span style={{ marginLeft: "auto", color: "#94a3b8", fontSize: 12, fontWeight: 600 }}>{count}</span> : null}
    </button>
  );
}

function Chip({ text, onClear }: { text: string; onClear: () => void }) {
  return (
    <span style={filterChipStyle}>
      {text}
      <button type="button" onClick={onClear} style={{ border: "none", background: "none", cursor: "pointer", display: "flex", padding: 0, color: "inherit" }} aria-label={`Remove ${text}`}>
        <X size={12} />
      </button>
    </span>
  );
}

function MetaChip({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: "flex", alignItems: "baseline", gap: 6, whiteSpace: "nowrap" }}>
      <span style={{ fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8", fontWeight: 600 }}>{label}</span>
      <span style={{ fontSize: 13, color: "#0f172a", fontWeight: 600 }}>{value}</span>
    </div>
  );
}

/* ── styles ── */
const shellStyle: CSSProperties = { minHeight: "100vh", display: "flex", background: "#f5f7fb", colorScheme: "light" };
const sidebarStyle: CSSProperties = { width: 220, flexShrink: 0, background: "#fff", borderRight: "1px solid #e6eaf0", padding: "20px 14px", display: "flex", flexDirection: "column", position: "sticky", top: 0, height: "100vh" };
const mainStyle: CSSProperties = { flex: 1, minWidth: 0, padding: "20px 20px 40px", display: "flex", flexDirection: "column", gap: 14 };
// RATINGS layout: fills exactly one viewport height and never scrolls the page
// itself, so the toolbar and pager stay put while only the table body moves.
// Stats deliberately uses `mainStyle` instead — it is a dashboard of stacked
// cards and a chart, which should scroll normally with the page.
const mainStatsStyle: CSSProperties = { flex: 1, minWidth: 0, padding: 16, display: "flex", flexDirection: "column", gap: 12, height: "100vh", overflow: "hidden" };
const sideLinkStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 10, width: "100%", padding: "9px 12px", border: "none", borderRadius: 10, background: "transparent", color: "#475569", fontSize: 14, fontWeight: 600, cursor: "pointer", textAlign: "left" };
const sideLinkActiveStyle: CSSProperties = { ...sideLinkStyle, background: "#fff4ed", color: "#f25c05" };
const topbarStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, padding: "14px 20px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap", boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const avatarStyle: CSSProperties = { width: 38, height: 38, borderRadius: 10, background: "#eef2ff", color: "#4338ca", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
const metaStripStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 12, padding: "10px 16px", display: "flex", gap: 22, flexWrap: "wrap", boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const toolbarStyle: CSSProperties = { ...metaStripStyle, justifyContent: "space-between", alignItems: "center", gap: 14 };
const exportDialogStyle: CSSProperties = { position: "fixed", top: "50%", left: "50%", transform: "translate(-50%, -50%)", width: "min(480px, calc(100vw - 32px))", background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, boxShadow: "0 20px 60px rgba(15,23,42,0.2)", zIndex: 51, display: "flex", flexDirection: "column" };
const dateInputStyle: CSSProperties = { border: "1px solid #e6eaf0", borderRadius: 8, padding: "6px 9px", fontSize: 13, color: "#0f172a", background: "#fff", marginLeft: 4 };
const dateLabelStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#64748b", fontWeight: 600 };
const exportNoteStyle: CSSProperties ={ fontSize: 12.5, lineHeight: 1.5, color: "#475569", background: "#f8fafc", border: "1px solid #eef0f3", borderRadius: 9, padding: "10px 12px" };
const drillBarStyle: CSSProperties ={ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", background: "#fff4ed", border: "1px solid #f9c9ac", borderRadius: 12, padding: "10px 14px" };
const backBtnStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #f9c9ac", borderRadius: 9, background: "#fff", color: "#f25c05", fontSize: 13, fontWeight: 700, padding: "7px 13px", cursor: "pointer", whiteSpace: "nowrap" };
const appliedBarStyle: CSSProperties ={ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: "#fff", border: "1px solid #e6eaf0", borderRadius: 12, padding: "10px 14px" };
const cardStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, padding: 20, boxShadow: "0 1px 2px rgba(0,0,0,0.04)" };
const sectionTitle: CSSProperties = { fontSize: 13, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "#64748b", margin: "0 0 8px" };
const configText: CSSProperties = { fontSize: 14, lineHeight: 1.6, color: "#334155", margin: 0, whiteSpace: "pre-wrap" };
const promptText: CSSProperties = { fontSize: 12.5, lineHeight: 1.55, color: "#334155", margin: 0, whiteSpace: "pre-wrap", fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", maxHeight: 420, overflow: "auto" };
const searchWrapStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 8, border: "1px solid #e6eaf0", borderRadius: 10, padding: "7px 12px", minWidth: 240, background: "#fff" };
const searchInputStyle: CSSProperties = { border: "none", outline: "none", background: "transparent", fontSize: 13, color: "#0f172a", width: "100%" };
// The card fills whatever height is left below the toolbar; the inner div is
// the only scroll container, so the header row can stay sticky at its top.
const tableCardStyle: CSSProperties = { background: "#fff", border: "1px solid #e6eaf0", borderRadius: 14, boxShadow: "0 1px 2px rgba(0,0,0,0.04)", flex: 1, minHeight: 0, display: "flex", flexDirection: "column", overflow: "hidden" };
const tableScrollStyle: CSSProperties = { flex: 1, minHeight: 0, overflow: "auto" };
const pagerStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", padding: "10px 16px", borderTop: "1px solid #eef0f3", background: "#fff" };
const pagerBtnStyle: CSSProperties = { border: "1px solid #e6eaf0", borderRadius: 8, background: "#fff", color: "#475569", fontSize: 12.5, fontWeight: 600, padding: "6px 10px", cursor: "pointer", whiteSpace: "nowrap" };
// Header sort button — inherits the <th> typography so it reads as a header,
// not a control, until hovered.
const sortBtnStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 4, width: "100%", border: "none", background: "none", padding: 0, margin: 0, font: "inherit", color: "inherit", textTransform: "inherit", letterSpacing: "inherit", cursor: "pointer", textAlign: "left", overflow: "hidden" };
const allNoneBtnStyle: CSSProperties = { border: "none", background: "none", color: "#2563eb", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.3, cursor: "pointer", padding: "2px 4px" };
// `fixed` is what makes the colgroup widths authoritative — without it the
// browser auto-sizes columns to content and the ellipsis never triggers.
const tableStyle: CSSProperties = { width: "100%", borderCollapse: "collapse", fontSize: 13, tableLayout: "fixed" };
// Shared one-line clamp: every cell is single-line, clipped, ellipsised.
const clampCell: CSSProperties = { whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" };
const thStyle: CSSProperties = { ...clampCell, textAlign: "left", padding: "10px 12px", borderBottom: "2px solid #eef0f3", fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "#94a3b8", position: "sticky", top: 0, background: "#fff", zIndex: 2 };
// Fixed row height + a clamped cell means one long value can never make its
// row taller than the others.
const tdStyle: CSSProperties = { ...clampCell, padding: "0 12px", height: 44, borderBottom: "1px solid #f2f4f7", color: "#334155", verticalAlign: "middle" };
const tdMutedStyle: CSSProperties = { ...tdStyle, color: "#64748b" };
const tdFaintStyle: CSSProperties = { ...tdStyle, color: "#94a3b8" };
const tdStrongStyle: CSSProperties = { ...tdStyle, fontWeight: 600, color: "#0f172a" };
const trowStyle: CSSProperties = { background: "transparent" };
const trowMarkedStyle: CSSProperties = { background: "#dcfce7" };
// max-width:100% keeps a long source/status label inside its fixed column
// instead of forcing the cell wider than the colgroup allows.
const chip: CSSProperties = { display: "inline-block", maxWidth: "100%", padding: "2px 10px", borderRadius: 999, fontSize: 12, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", verticalAlign: "middle" };
const toolBtnStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid #e6eaf0", borderRadius: 10, background: "#fff", color: "#475569", fontSize: 13, fontWeight: 600, padding: "8px 14px", whiteSpace: "nowrap", cursor: "pointer" };
const toolBtnOnStyle: CSSProperties = { ...toolBtnStyle, background: "#fff4ed", color: "#f25c05", borderColor: "#f9c9ac" };
const exportBtnStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 7, border: "1px solid #e6eaf0", borderRadius: 10, background: "#f0f7ff", color: "#2563eb", fontSize: 13, fontWeight: 600, padding: "8px 14px", whiteSpace: "nowrap" };
const menuStyle: CSSProperties = { position: "absolute", top: "calc(100% + 6px)", right: 0, background: "#fff", border: "1px solid #e6eaf0", borderRadius: 10, boxShadow: "0 8px 24px rgba(15,23,42,0.12)", padding: 6, minWidth: 180, zIndex: 40, display: "flex", flexDirection: "column" };
const menuItemStyle: CSSProperties = { border: "none", background: "none", textAlign: "left", padding: "9px 12px", borderRadius: 8, fontSize: 13, fontWeight: 600, color: "#334155", cursor: "pointer" };
const reportLinkStyle: CSSProperties = { display: "inline-flex", alignItems: "center", justifyContent: "center", color: "#2563eb", textDecoration: "none" };
const markCellBtnStyle: CSSProperties = { border: "none", background: "none", cursor: "pointer", color: "#cbd5e1", display: "flex", alignItems: "center", padding: 2 };
const bulkMarkBtnStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, border: "1px solid #bbf7d0", borderRadius: 8, background: "#f0fdf4", color: "#16a34a", fontSize: 12.5, fontWeight: 700, padding: "6px 12px", cursor: "pointer", whiteSpace: "nowrap" };
const filterChipStyle: CSSProperties = { display: "inline-flex", alignItems: "center", gap: 6, background: "#eef2f7", color: "#475569", borderRadius: 999, padding: "4px 10px", fontSize: 12, fontWeight: 600 };
const clearAllStyle: CSSProperties = { border: "none", background: "none", color: "#2563eb", fontSize: 12.5, fontWeight: 700, cursor: "pointer", padding: "4px 6px" };
const scrimStyle: CSSProperties = { position: "fixed", inset: 0, background: "rgba(15,23,42,0.35)", zIndex: 50 };
const drawerStyle: CSSProperties = { position: "fixed", top: 0, right: 0, bottom: 0, width: "min(440px, 100vw)", background: "#fff", borderLeft: "1px solid #e6eaf0", boxShadow: "-8px 0 32px rgba(15,23,42,0.12)", zIndex: 51, display: "flex", flexDirection: "column" };
const drawerHeadStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", padding: "16px 20px", borderBottom: "1px solid #eef0f3" };
const drawerBodyStyle: CSSProperties = { flex: 1, overflowY: "auto", padding: "0 20px" };
const drawerFootStyle: CSSProperties = { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "14px 20px", borderTop: "1px solid #eef0f3" };
const iconBtnStyle: CSSProperties = { border: "none", background: "none", cursor: "pointer", color: "#64748b", display: "flex", padding: 4 };
const applyBtnStyle: CSSProperties = { flex: 1, border: "none", borderRadius: 10, background: "#f25c05", color: "#fff", fontSize: 13.5, fontWeight: 700, padding: "10px 16px", cursor: "pointer" };
const checkRowStyle: CSSProperties = { display: "flex", alignItems: "center", gap: 9, width: "100%", border: "none", background: "none", cursor: "pointer", padding: "3px 0", fontSize: 13, color: "#334155", textAlign: "left", fontWeight: 500 };
const checkBoxStyle: CSSProperties = { width: 16, height: 16, borderRadius: 5, border: "1.5px solid #cbd5e1", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 };
const checkBoxOnStyle: CSSProperties = { ...checkBoxStyle, background: "#f25c05", borderColor: "#f25c05" };
const selectStyle: CSSProperties = { width: "100%", border: "1px solid #e6eaf0", borderRadius: 9, padding: "8px 10px", fontSize: 13, color: "#0f172a", background: "#fff" };
