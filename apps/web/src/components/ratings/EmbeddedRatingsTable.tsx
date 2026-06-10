import { useMemo, useState } from "react";
import { Download, History, RefreshCw, Star } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Pagination } from "@/components/ui/Pagination";
import { RatingDetailDrawer } from "@/components/ratings/RatingDetailDrawer";
import { RecordingPlayer } from "@/components/ui/RecordingPlayer";
import { Skeleton } from "@/components/ui/Skeleton";
import { useRatings, useReloadRatings, useRegenerateRating } from "@/hooks/useRatings";
import type { RatingCellValue, RatingRow } from "@/types";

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
 */
export function EmbeddedRatingsTable({
  batchId,
  campaignId,
  contextLabel
}: EmbeddedRatingsTableProps) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  // Selected call shown in the right-side detail drawer (no navigation away).
  const [detailCallId, setDetailCallId] = useState<string | null>(null);

  const { data, isLoading } = useRatings({
    batchId,
    campaignId,
    page,
    limit: pageSize
  });
  const reload = useReloadRatings();
  const regenerate = useRegenerateRating();

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const dynamicColumns = data?.columnHeaders ?? [];
  const pendingCount = data?.pendingCount ?? 0;

  // Fall back to scanning rows if backend didn't supply columnHeaders.
  const columns = useMemo(() => {
    if (dynamicColumns.length > 0) return dynamicColumns;
    const seen = new Set<string>();
    for (const r of rows) {
      for (const h of r.columnHeaders ?? []) seen.add(h);
      for (const h of Object.keys(r.cells ?? {})) seen.add(h);
    }
    return Array.from(seen);
  }, [dynamicColumns, rows]);

  function handleReload() {
    reload.mutate();
  }

  function handleExport() {
    if (rows.length === 0) return;
    const headers = [
      "date",
      "candidate",
      "phone",
      "agent",
      "duration",
      "end_reason",
      ...columns,
      "overall",
      "remarks"
    ];
    const csv = [headers.join(",")];
    for (const r of rows) {
      const dynCells = columns.map((h) => r.cells?.[h]?.value ?? "");
      const cells = [
        r.startedAtIso,
        r.candidateName,
        r.phone,
        r.agentName,
        r.duration,
        r.endReason ?? r.callStatus,
        ...dynCells,
        r.overallRating?.toFixed(2) ?? "",
        r.remarks ?? ""
      ];
      csv.push(cells.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(","));
    }
    const blob = new Blob([csv.join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const slug = (contextLabel || "ratings").toLowerCase().replace(/[^a-z0-9]+/g, "-");
    a.href = url;
    a.download = `${slug}-ratings-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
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
          borderBottom: "1px solid #e5e7eb",
          background: "#fafbfc"
        }}
      >
        <div style={{ fontSize: 13, color: "#374151" }}>
          <strong style={{ fontSize: 14 }}>Ratings</strong>
          <span style={{ color: "#6b7280", marginLeft: 8 }}>
            {total} total{pendingCount > 0 ? ` · ${pendingCount} pending` : ""}
          </span>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <Button onClick={handleReload} disabled={reload.isPending}>
            <RefreshCw size={13} className={reload.isPending ? "spin" : ""} />
            <span>{reload.isPending ? "Reloading…" : "Reload"}</span>
          </Button>
          <Button onClick={handleExport} disabled={rows.length === 0}>
            <Download size={13} />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {/* Table body */}
      <div style={{ overflow: "auto", maxHeight: 560 }}>
        {isLoading ? (
          <div style={{ padding: "12px 16px" }}>
            <div className="skeleton-stack">
              {Array.from({ length: 5 }).map((_, rowIdx) => {
                // 9 fixed columns (Date, Candidate, Phone, Agent, Duration,
                // End Reason, Overall, Remarks, Actions) + N dynamic.
                const colCount = 9 + columns.length;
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
        ) : rows.length === 0 ? (
          <EmptyState
            compact
            title="No rated calls yet"
            description={`No completed calls in this ${contextLabel.toLowerCase()} have ratings yet. Ratings are generated automatically after each call completes — click Reload to trigger it now.`}
          />
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "#f9fafb", textAlign: "left" }}>
                <th style={thStyle}>Date</th>
                <th style={thStyle}>Candidate</th>
                <th style={thStyle}>Phone</th>
                <th style={thStyle}>Agent</th>
                <th style={thStyle}>Duration</th>
                <th style={thStyle}>End Reason</th>
                {columns.map((h) => (
                  <th key={h} style={thStyle}>
                    {h}
                  </th>
                ))}
                <th style={thStyle}>Overall</th>
                <th style={thStyle}>Remarks</th>
                <th style={thStyle}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => setDetailCallId(row.id)}
                  style={{
                    borderTop: "1px solid #e5e7eb",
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
                        background: row.endReason?.includes("Completed")
                          ? "#d1fae5"
                          : "#f3f4f6",
                        color: row.endReason?.includes("Completed") ? "#065f46" : "#374151"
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
                          color: "#4b5563"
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
                      {row.recordingUrl ? (
                        <RecordingPlayer url={row.recordingUrl} callId={row.id} label={`${row.candidateName ?? "Candidate"} · ${row.candidatePhone ?? ""}`} compact />
                      ) : null}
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

      {/* Pagination — only when there's more than one page worth. */}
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
          color={i <= rounded ? "#f59e0b" : "#d1d5db"}
          strokeWidth={1.5}
        />
      ))}
      <span style={{ fontSize: 11, color: "#6b7280", marginLeft: 4 }}>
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
  let bg = "#f3f4f6";
  let color = "#374151";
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
  color: "#374151",
  borderBottom: "1px solid #e5e7eb",
  whiteSpace: "nowrap",
  // Keep the header visible while the table body scrolls.
  position: "sticky",
  top: 0,
  zIndex: 1,
  background: "#f9fafb"
};

const tdStyle: React.CSSProperties = {
  padding: "10px 12px",
  verticalAlign: "middle",
  whiteSpace: "nowrap"
};

const mutedStyle: React.CSSProperties = { color: "#9ca3af", fontSize: 12 };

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
  border: "1px solid #e5e7eb",
  borderRadius: 6,
  background: "#fff",
  cursor: "pointer",
  color: "#4b5563"
};
