import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Download, FileText, History, RefreshCw, Star } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { RatingDetailDrawer } from "@/components/ratings/RatingDetailDrawer";
import { ActiveColumnFilters, ColumnHeader } from "@/components/ratings/ColumnHeader";
import { Skeleton } from "@/components/ui/Skeleton";
import { ratingsQueryParams, useRatings, useReloadRatings, useRegenerateRating } from "@/hooks/useRatings";
import { api } from "@/lib/api";
import { toast } from "@/components/ui/Toast";
import { exportStamp } from "@/lib/utils";
import {
  FIXED_COLUMNS,
  cellColumnDef,
  cellKey,
  columnQueryParams,
  detectCellKinds,
  withActiveCellColumns,
  type ColumnDef,
  type ColumnFilter,
  type ColumnFilters,
  type ColumnSort
} from "@/lib/ratingsColumns";
import type { RatingCellValue, RatingRow } from "@/types";

// Self-contained loading / error pages painted into the new tab while the
// Google Sheet is created on the backend (same UX as the Ratings page).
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

interface EmbeddedRatingsTableProps {
  batchId?: string;
  campaignId?: string;
  /** Used to name the exported CSV and title the empty state. */
  contextLabel: string;
}

/**
 * The Ratings table from /ratings, embedded inside a batch/campaign overview
 * page and pre-filtered to that batch's or campaign's calls. Renders the
 * same fixed + dynamic columns as the standalone page.
 *
 * The dynamic columns come from the agent's rating template — so a batch
 * using "Internship confirmation" agent will get that template's columns,
 * and a different batch using a different agent gets different columns.
 *
 * Every header can sort and filter its column. Both run on the server over
 * the whole batch / campaign, not just the page on screen, and the export
 * follows them.
 */
export function EmbeddedRatingsTable({
  batchId,
  campaignId,
  contextLabel
}: EmbeddedRatingsTableProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  // Column filters and sort set from the table headers.
  const [columnFilters, setColumnFilters] = useState<ColumnFilters>({});
  const [sort, setSort] = useState<ColumnSort | null>(null);
  // Selected call shown in the right-side detail drawer (no navigation away).
  const [detailCallId, setDetailCallId] = useState<string | null>(null);
  // Export dropdown (CSV / Sheet), matching the standalone Ratings page.
  const [exportOpen, setExportOpen] = useState(false);
  const [exportingSheet, setExportingSheet] = useState(false);
  const exportRef = useRef<HTMLDivElement | null>(null);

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

  const columnQuery = columnQueryParams(columnFilters, sort);
  // Toolbar scope for the column value lists (same batch / campaign).
  const scope = useMemo(() => ({ batchId, campaignId }), [batchId, campaignId]);

  const { data, isLoading, isFetching } = useRatings({
    batchId,
    campaignId,
    page,
    limit: pageSize,
    columnFilters: columnQuery.filters,
    sort: columnQuery.sort
  });
  const reload = useReloadRatings();
  const regenerate = useRegenerateRating();

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const dynamicColumns = data?.columnHeaders ?? [];
  const pendingCount = data?.pendingCount ?? 0;
  const filtersActive = Object.keys(columnFilters).length > 0;

  // Fall back to scanning rows if backend didn't supply columnHeaders. A
  // template column that carries a filter or sort stays visible even when no
  // row on this page has it, so it can always be cleared from its header.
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

  function changeFilter(key: string, next: ColumnFilter | null) {
    setColumnFilters((prev) => {
      const copy = { ...prev };
      if (next) copy[key] = next;
      else delete copy[key];
      return copy;
    });
    setPage(1);
  }

  function changeSort(next: ColumnSort | null) {
    setSort(next);
    setPage(1);
  }

  function clearAll() {
    setColumnFilters({});
    setSort(null);
    setPage(1);
  }

  const header = (key: string) => (
    <ColumnHeader
      def={defs[key]}
      filters={columnFilters}
      sort={sort}
      onSortChange={changeSort}
      onFilterChange={changeFilter}
      scope={scope}
    />
  );

  function handleReload() {
    reload.mutate();
  }

  // The FULL filtered + sorted set for exports (not just this page).
  async function fetchAllExportRows(): Promise<{ rows: RatingRow[]; columns: string[] }> {
    const params = ratingsQueryParams({
      batchId,
      campaignId,
      columnFilters: columnQuery.filters,
      sort: columnQuery.sort
    });
    const qs = params.toString();
    const res = await api.get<{ rows: RatingRow[]; columnHeaders?: string[] }>(
      `/ratings/export-all${qs ? `?${qs}` : ""}`
    );
    const allRows = res.data.rows ?? [];
    const allColumns =
      res.data.columnHeaders && res.data.columnHeaders.length > 0 ? res.data.columnHeaders : columns;
    return { rows: allRows, columns: allColumns };
  }

  // Build the export grid ONCE (row 0 = headers, then data rows) so CSV and
  // Sheet exports always produce identical columns/rows.
  function buildExportGrid(exportRows: RatingRow[], exportColumns: string[]): string[][] {
    const headers = [
      "date",
      "candidate",
      "phone",
      "agent",
      "duration",
      "end_reason",
      ...exportColumns,
      "overall",
      "call_status",
      "call_back",
      "remarks"
    ];
    const grid: string[][] = [headers];
    for (const r of exportRows) {
      const dynCells = exportColumns.map((h) => r.cells?.[h]?.value ?? "");
      grid.push([
        r.startedAtIso,
        r.candidateName,
        r.phone,
        r.agentName,
        r.duration,
        r.endReason ?? r.callStatus,
        ...dynCells,
        r.overallRating?.toFixed(2) ?? "",
        r.followUpStatus ?? "",
        r.callBack ?? "",
        r.remarks ?? ""
      ].map((v) => String(v ?? "")));
    }
    return grid;
  }

  async function handleExportCsv() {
    if (total === 0) return;
    let full: { rows: RatingRow[]; columns: string[] };
    try {
      full = await fetchAllExportRows();
    } catch {
      toast.error("Couldn't load the ratings to export. Please try again.");
      return;
    }
    if (full.rows.length === 0) {
      toast.error("There's nothing to export.");
      return;
    }
    const csv = buildExportGrid(full.rows, full.columns)
      .map((row) => row.map((v) => `"${v.replace(/"/g, '""')}"`).join(","))
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (contextLabel || "ratings").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.href = url;
    a.download = `${slug}-ratings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleExportSheet() {
    if (total === 0 || exportingSheet) return;
    // Open the tab synchronously inside the click so the popup blocker allows
    // it, then paint a loading screen while the backend creates the sheet.
    const win = window.open("", "_blank");
    if (win) {
      win.document.write(SHEET_EXPORT_LOADING_HTML);
      win.document.close();
    }
    setExportingSheet(true);
    try {
      const full = await fetchAllExportRows();
      if (full.rows.length === 0) {
        win?.close();
        toast.error("There's nothing to export.");
        return;
      }
      const title = `${contextLabel || "Ratings"} ${exportStamp()}`;
      const res = await api.post<{ url: string }>("/ratings/export-sheet", {
        title,
        values: buildExportGrid(full.rows, full.columns)
      });
      if (win) win.location.href = res.data.url;
      else window.open(res.data.url, "_blank");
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

  return (
    <>
    <Card className="form-card" style={{ padding: 0, overflow: "hidden" }}>
      {/* Toolbar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "10px 14px",
          borderBottom: "1px solid var(--card-border)",
          background: "var(--slate-soft)"
        }}
      >
        <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
          <strong style={{ fontSize: 14 }}>Ratings</strong>
          <span style={{ color: "var(--text-muted)", marginLeft: 8 }}>
            {total} {filtersActive ? "matching" : "total"}
            {pendingCount > 0 ? ` · ${pendingCount} pending` : ""}
          </span>
        </div>
        <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
          <Button onClick={handleReload} disabled={reload.isPending}>
            <RefreshCw size={13} className={reload.isPending ? "spin" : ""} />
            <span>{reload.isPending ? "Reloading…" : "Reload"}</span>
          </Button>
          <div className="export-wrap" ref={exportRef}>
            <Button onClick={() => setExportOpen((v) => !v)} disabled={total === 0}>
              <Download size={13} />
              <span>Export</span>
              <ChevronDown size={13} />
            </Button>
            {exportOpen ? (
              <div className="export-menu" role="menu">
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

      <ActiveColumnFilters
        defs={defs}
        filters={columnFilters}
        sort={sort}
        onRemove={(key) => changeFilter(key, null)}
        onClearSort={() => changeSort(null)}
        onClearAll={clearAll}
      />

      {/* Table body */}
      <div style={{ overflow: "auto", maxHeight: 560, opacity: isFetching && !isLoading ? 0.6 : 1, transition: "opacity 120ms" }}>
        {isLoading ? (
          <div style={{ padding: "12px 16px" }}>
            <div className="skeleton-stack">
              {Array.from({ length: 5 }).map((_, rowIdx) => {
                // 11 fixed columns (Date, Candidate, Phone, Agent, Duration,
                // End Reason, Overall, Call Status, Call Back, Remarks, Actions) + N dynamic.
                const colCount = 11 + columns.length;
                return (
                  <div key={rowIdx} className="skeleton-row" style={{ paddingBlock: 6 }}>
                    {Array.from({ length: colCount }).map((__, colIdx) => (
                      <Skeleton
                        key={colIdx}
                        height={12}
                        width={colIdx === 1 ? 110 : colIdx === 0 ? 90 : 56}
                      />
                    ))}
                  </div>
                );
              })}
            </div>
          </div>
        ) : rows.length === 0 && !filtersActive ? (
          <EmptyState
            compact
            title="No rated calls yet"
            description={`No completed calls in this ${contextLabel.toLowerCase()} have ratings yet. Ratings are generated automatically after each call completes — click Reload to trigger it now.`}
          />
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "var(--slate-soft)", textAlign: "left" }}>
                <th style={thStyle}>{header("date")}</th>
                <th style={thStyle}>{header("candidate")}</th>
                <th style={thStyle}>{header("phone")}</th>
                <th style={thStyle}>{header("agent")}</th>
                <th style={thStyle}>{header("duration")}</th>
                <th style={thStyle}>{header("endReason")}</th>
                {columns.map((h) => (
                  <th key={h} style={thStyle}>
                    {header(cellKey(h))}
                  </th>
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
                  <td colSpan={11 + columns.length} style={{ padding: "28px 16px", textAlign: "center" }}>
                    <div style={{ fontWeight: 600, marginBottom: 4 }}>No calls match these filters</div>
                    <div style={{ color: "var(--text-muted)", fontSize: 12.5, marginBottom: 10 }}>
                      Change a column filter, or clear them to see every call.
                    </div>
                    <Button onClick={clearAll}>Clear filters</Button>
                  </td>
                </tr>
              ) : null}
              {rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setDetailCallId(row.id)}
                  style={{
                    borderTop: "1px solid var(--card-border)",
                    cursor: "pointer",
                    background: detailCallId === row.id ? "#eff6ff" : "transparent"
                  }}
                >
                  <td style={tdStyle}>{row.startedAt}</td>
                  <td style={tdStyle}>
                    <strong>{row.candidateName}</strong>
                  </td>
                  <td style={tdStyle}>{row.phone}</td>
                  <td style={tdStyle}>{row.agentName}</td>
                  <td style={tdStyle}>{row.duration}</td>
                  <td style={tdStyle}>
                    <span
                      style={{
                        ...chipStyle,
                        background: row.endReason?.startsWith("Partial")
                          ? "#fef3c7"
                          : row.endReason?.includes("Completed")
                            ? "#d1fae5"
                            : "var(--card-border)",
                        color: row.endReason?.startsWith("Partial")
                          ? "#92400e"
                          : row.endReason?.includes("Completed") ? "#065f46" : "var(--text-secondary)"
                      }}
                    >
                      {row.endReason ?? row.callStatus}
                    </span>
                  </td>
                  {columns.map((h) => (
                    <td key={h} style={tdStyle}>
                      {row.ratingStatus === "pending" || row.ratingStatus === "skipped" ? (
                        <span style={mutedStyle}>
                          {row.ratingStatus === "skipped" ? "skipped" : "pending"}
                        </span>
                      ) : (
                        <DynamicCell cell={row.cells?.[h]} />
                      )}
                    </td>
                  ))}
                  <td style={tdStyle}>
                    {row.overallRating != null ? (
                      <StarRating value={row.overallRating} />
                    ) : (
                      <span style={mutedStyle}>—</span>
                    )}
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
                  <td style={{ ...tdStyle, maxWidth: 240, whiteSpace: "normal" }}>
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
                          title="View call details"
                          onClick={() => setDetailCallId(row.id)}
                          style={iconBtnStyle}
                        >
                          <History size={13} />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        title="Regenerate rating"
                        onClick={() => regenerate.mutate(row.id)}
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

      {/* Pagination — only when there's more than one page worth. Sorting and
          filtering run on the server, so paging works with them. */}
      {!isLoading && total > pageSize ? (
        <Pagination
          page={page}
          pageSize={pageSize}
          total={total}
          visibleCount={rows.length}
          onPageChange={setPage}
          onPageSizeChange={(next) => {
            setPageSize(next);
            setPage(1);
          }}
          compact
        />
      ) : null}
    </Card>

    {/* Right-side call/rating detail — same panel as the Ratings page,
        opened in place instead of navigating away. */}
    <RatingDetailDrawer callId={detailCallId} onClose={() => setDetailCallId(null)} />
    </>
  );
}

function StarRating({ value }: { value: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span
      style={{ display: "inline-flex", alignItems: "center", gap: 2 }}
      title={`${value.toFixed(1)}/5`}
    >
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={12}
          fill={i <= rounded ? "#f59e0b" : "none"}
          color={i <= rounded ? "#f59e0b" : "var(--card-border)"}
          strokeWidth={1.5}
        />
      ))}
      <span style={{ fontSize: 11, color: "var(--text-muted)", marginLeft: 4 }}>
        {value.toFixed(1)}/5
      </span>
    </span>
  );
}

function DynamicCell({ cell }: { cell?: RatingCellValue }) {
  const v = cell?.value ?? "";
  if (!cell || !v || v === "Unknown" || v === "N/A" || v === "Unclear") {
    return <span style={mutedStyle}>{v || "—"}</span>;
  }
  if (cell.kind === "rating") {
    const n = Number(v);
    if (Number.isFinite(n)) {
      return (
        <span
          title={cell.reason || ""}
          style={{ display: "inline-flex", alignItems: "center", gap: 4 }}
        >
          <Star size={12} fill="#f59e0b" color="#f59e0b" />
          <strong style={{ fontSize: 13 }}>{n}/5</strong>
        </span>
      );
    }
  }
  let bg = "var(--card-border)";
  let color = "var(--text-secondary)";
  if (cell.kind === "boolean") {
    if (v === "Yes") {
      bg = "#d1fae5";
      color = "#065f46";
    } else if (v === "No") {
      bg = "#fee2e2";
      color = "#991b1b";
    }
  } else if (/hot|positive|confirmed|ready to close|likely|yes/i.test(v)) {
    bg = "#d1fae5";
    color = "#065f46";
  } else if (/cold|negative|cancelled|not interested|unlikely|no response|no/i.test(v)) {
    bg = "#fee2e2";
    color = "#991b1b";
  } else if (/warm|neutral|follow-up|reschedul|unsure|some|later|this month/i.test(v)) {
    bg = "#fef3c7";
    color = "#92400e";
  }
  return (
    <span title={cell.reason || ""} style={{ ...chipStyle, background: bg, color }}>
      {v}
    </span>
  );
}

const thStyle: React.CSSProperties = {
  padding: "10px 12px",
  fontWeight: 600,
  fontSize: 12,
  color: "var(--text-secondary)",
  borderBottom: "1px solid var(--card-border)",
  whiteSpace: "nowrap",
  // Keep the header visible while the table body scrolls.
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
