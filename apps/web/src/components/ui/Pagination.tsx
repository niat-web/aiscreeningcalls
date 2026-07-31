import { Select } from "./Select";

interface PaginationProps {
  page: number;
  pageSize: number;
  /**
   * Server-supplied total row count, when available. Pass `undefined` if the
   * backend hasn't sent one and we should fall back to row-count paging
   * (a full page implies a probable next page).
   */
  total?: number;
  /** Number of rows currently visible on this page (rows.length). */
  visibleCount: number;
  /** Available page-size choices. Default: 50/100/200. */
  pageSizeOptions?: number[];
  onPageChange: (next: number) => void;
  onPageSizeChange: (next: number) => void;
  /** When true, render all controls on a single row (no stacking). */
  compact?: boolean;
  /**
   * Tighten every control so the "Rows" selector and the Previous/Next nav stay
   * on ONE line inside a narrow container. In the Agents sidebar (~340px) the
   * default sizes overflow and `flex-wrap` drops the nav to its own line, so the
   * strip renders as three stacked rows. Opt-in, so the wide list pages
   * (Call History, Ratings, Batches…) keep their existing proportions.
   */
  dense?: boolean;
}

/**
 * Pagination strip used by every list page (Call History, Ratings, Batches,
 * Campaigns, Agents). Renders the canonical:
 *   [Rows: 50] · Showing X–Y of Z · [Previous] Page N of M [Next]
 * pattern. All state stays in the parent — this is a controlled component.
 */
export function Pagination({
  page,
  pageSize,
  total,
  visibleCount,
  pageSizeOptions = [50, 100, 200],
  onPageChange,
  onPageSizeChange,
  compact = false,
  dense = false
}: PaginationProps) {
  // Dense overrides. Shaving the select width, button padding and inter-control
  // gaps is what gets "Rows [20]" + "Previous · Page 1 of 2 · Next" under the
  // ~312px of usable width in the Agents sidebar.
  const selectS = dense ? { ...selectStyle, width: 56, padding: "0 6px" } : selectStyle;
  const btnS = dense ? { ...smallBtnStyle, padding: "0 9px" } : smallBtnStyle;
  const navGap = dense ? 6 : 8;
  const hasTotal = typeof total === "number" && total > 0;
  // Without a total, infer "is there a next page" from whether the current
  // page is full. Matches the heuristic the Ratings page used inline.
  const totalPages = hasTotal
    ? Math.max(1, Math.ceil(total! / pageSize))
    : visibleCount === pageSize
      ? page + 1
      : page;

  const rangeStart = visibleCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = (page - 1) * pageSize + visibleCount;
  const canPrev = page > 1;
  const canNext = hasTotal ? page < totalPages : visibleCount === pageSize;

  const rowsSelector = (
    <label style={dense ? { ...sizeLabelStyle, gap: 6 } : sizeLabelStyle}>
      <span>Rows</span>
      <Select
        value={String(pageSize)}
        onChange={(e) => onPageSizeChange(Number(e.target.value))}
        style={selectS}
      >
        {pageSizeOptions.map((opt) => (
          <option key={opt} value={String(opt)}>
            {opt}
          </option>
        ))}
      </Select>
    </label>
  );

  const summary = (
    <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
      Showing {rangeStart}–{rangeEnd}
      {hasTotal ? ` of ${total!.toLocaleString()}` : ""}
    </span>
  );

  const pageNav = (
    <div style={{ display: "flex", alignItems: "center", gap: navGap, flexShrink: 0 }}>
      <button
        type="button"
        style={{ ...btnS, ...(canPrev ? {} : disabledBtnStyle) }}
        onClick={() => onPageChange(Math.max(1, page - 1))}
        disabled={!canPrev}
      >
        {dense ? "Prev" : "Previous"}
      </button>
      <span
        style={{
          fontSize: dense ? 12 : 13,
          color: "var(--text-secondary)",
          whiteSpace: "nowrap"
        }}
      >
        {dense ? `${page}${hasTotal ? ` / ${totalPages}` : ""}` : (
          <>
            Page {page}
            {hasTotal ? ` of ${totalPages}` : ""}
          </>
        )}
      </span>
      <button
        type="button"
        style={{ ...btnS, ...(canNext ? {} : disabledBtnStyle) }}
        onClick={() => onPageChange(page + 1)}
        disabled={!canNext}
      >
        Next
      </button>
    </div>
  );

  if (compact) {
    return (
      <div style={compactBarStyle}>
        {rowsSelector}
        {summary}
        {pageNav}
      </div>
    );
  }

  return (
    <div style={barStyle}>
      {/* Row 1: range summary, centered */}
      <div style={{ ...summaryRowStyle }}>{summary}</div>

      {/* Row 2: rows selector on left, page nav on right. In dense mode wrapping
          is disabled so the nav can never drop to a third line — the controls
          are sized above to fit a narrow column instead. */}
      <div style={dense ? { ...controlsRowStyle, flexWrap: "nowrap", gap: 8 } : controlsRowStyle}>
        {rowsSelector}
        {pageNav}
      </div>
    </div>
  );
}

const barStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 8,
  padding: "10px 14px",
  background: "var(--card-bg)",
  borderTop: "1px solid var(--card-border)"
};

const compactBarStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  gap: 12,
  padding: "8px 14px",
  background: "var(--card-bg)",
  borderTop: "1px solid var(--card-border)"
};

const summaryRowStyle: React.CSSProperties = {
  textAlign: "center"
};

const controlsRowStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  gap: 12
};

const sizeLabelStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  fontSize: 13,
  color: "var(--text-secondary)"
};

const selectStyle: React.CSSProperties = {
  height: 30,
  padding: "0 8px",
  fontSize: 12,
  width: 70
};

const smallBtnStyle: React.CSSProperties = {
  height: 30,
  padding: "0 12px",
  fontSize: 12,
  fontWeight: 600,
  border: "1px solid var(--card-border, #e5e7eb)",
  borderRadius: 8,
  background: "var(--card-bg)",
  color: "var(--text-secondary)",
  cursor: "pointer",
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center"
};

const disabledBtnStyle: React.CSSProperties = {
  opacity: 0.5,
  cursor: "not-allowed"
};
