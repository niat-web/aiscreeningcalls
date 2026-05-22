import { Button } from "./Button";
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
  onPageSizeChange
}: PaginationProps) {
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

  return (
    <div style={barStyle}>
      <label style={sizeLabelStyle}>
        <span>Rows</span>
        <Select value={String(pageSize)} onChange={(e) => onPageSizeChange(Number(e.target.value))}>
          {pageSizeOptions.map((opt) => (
            <option key={opt} value={String(opt)}>
              {opt}
            </option>
          ))}
        </Select>
      </label>
      <div style={{ fontSize: 13, color: "#6b7280" }}>
        Showing {rangeStart}–{rangeEnd}
        {hasTotal ? ` of ${total!.toLocaleString()}` : ""}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <Button onClick={() => onPageChange(Math.max(1, page - 1))} disabled={!canPrev}>
          Previous
        </Button>
        <span style={{ fontSize: 13, color: "#374151" }}>
          Page {page}
          {hasTotal ? ` of ${totalPages}` : ""}
        </span>
        <Button onClick={() => onPageChange(page + 1)} disabled={!canNext}>
          Next
        </Button>
      </div>
    </div>
  );
}

const barStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  flexWrap: "wrap",
  gap: 12,
  padding: "10px 14px",
  background: "#fff",
  borderTop: "1px solid #e5e7eb"
};

const sizeLabelStyle: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  fontSize: 13,
  color: "#374151"
};
