import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ListFilter, List } from "lucide-react";
import { parseContactCsv, type CsvPreviewResult } from "@/lib/csv";

// Show all rows inline up to this count; only larger lists paginate via
// "Show more" so a huge CSV doesn't render thousands of <tr>s at once.
const PAGE = 100;

/**
 * Reads a selected CSV File in the browser, validates it against the same rules
 * the server enforces, and renders a scrollable preview table. Reports validity
 * to the parent via `onResult` so it can gate (enable/disable) submit buttons.
 */
export function CsvPreview({
  file,
  onResult
}: {
  file: File | null;
  onResult?: (ok: boolean, result: CsvPreviewResult | null) => void;
}) {
  const [result, setResult] = useState<CsvPreviewResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [visibleCount, setVisibleCount] = useState(PAGE);
  // "errors" narrows the table to just the rows that failed validation, so a
  // handful of bad numbers in a 2,500-row upload can be found and fixed without
  // paging through "Show more" to hunt for them.
  const [filter, setFilter] = useState<"all" | "errors">("all");
  // Keep the latest callback in a ref so the parse effect depends only on
  // `file` and never re-runs (or loops) when the parent re-renders.
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;

  useEffect(() => {
    if (!file) {
      setResult(null);
      onResultRef.current?.(false, null);
      return;
    }

    let cancelled = false;
    setBusy(true);
    const reader = new FileReader();
    reader.onload = () => {
      if (cancelled) return;
      const text = typeof reader.result === "string" ? reader.result : "";
      const res = parseContactCsv(text);
      setResult(res);
      setBusy(false);
      onResultRef.current?.(res.ok, res);
    };
    reader.onerror = () => {
      if (cancelled) return;
      const res: CsvPreviewResult = {
        ok: false,
        error: "Could not read the file.",
        columns: [],
        rows: [],
        skipped: 0,
        invalidPhone: 0,
        totalData: 0
      };
      setResult(res);
      setBusy(false);
      onResultRef.current?.(false, res);
    };
    reader.readAsText(file);
    return () => {
      cancelled = true;
    };
  }, [file]);

  // Collapse back to the first page (and to the unfiltered view) whenever a new
  // file is parsed.
  useEffect(() => {
    setVisibleCount(PAGE);
    setFilter("all");
  }, [result]);

  // Pair every row with its ORIGINAL 1-based CSV position before filtering, so
  // the "#" column still points at the right line in the user's source file
  // once the bad rows are shown on their own.
  const numberedRows = useMemo(
    () => (result?.rows ?? []).map((row, i) => ({ row, index: i + 1 })),
    [result]
  );
  const errorRows = useMemo(
    () => numberedRows.filter((r) => !r.row.phoneValid),
    [numberedRows]
  );

  if (!file) return null;
  if (busy) return <div className="csvprev csvprev--muted">Reading file…</div>;
  if (!result) return null;

  // Structural failure (missing columns / no usable rows) — banner only.
  if (result.rows.length === 0) {
    return (
      <div className="csvprev">
        <div className="csvprev__status csvprev__status--error">
          <AlertTriangle size={15} />
          <span>{result.error}</span>
        </div>
      </div>
    );
  }

  const validCount = result.rows.length - result.invalidPhone;
  const activeRows = filter === "errors" ? errorRows : numberedRows;
  const shown = activeRows.slice(0, visibleCount);
  const remaining = activeRows.length - shown.length;
  return (
    <div className="csvprev">
      {result.invalidPhone > 0 ? (
        <div className="csvprev__status csvprev__status--error">
          <AlertTriangle size={15} />
          <span>
            {result.invalidPhone} row{result.invalidPhone === 1 ? "" : "s"} have an invalid phone number — use{" "}
            <strong>+91</strong> followed by 10 digits, no spaces (e.g. +916303639014). Fix the flagged
            row{result.invalidPhone === 1 ? "" : "s"} below to continue.
          </span>
          <button
            type="button"
            className="csvprev__filterbtn"
            onClick={() => {
              setFilter((f) => (f === "errors" ? "all" : "errors"));
              setVisibleCount(PAGE);
            }}
          >
            {filter === "errors" ? (
              <>
                <List size={13} />
                Show all rows
              </>
            ) : (
              <>
                <ListFilter size={13} />
                Show errors ({result.invalidPhone})
              </>
            )}
          </button>
        </div>
      ) : (
        <div className="csvprev__status csvprev__status--ok">
          <CheckCircle2 size={15} />
          <span>
            {validCount} valid contact{validCount === 1 ? "" : "s"} ready to import
            {result.skipped > 0
              ? ` · ${result.skipped} row${result.skipped === 1 ? "" : "s"} skipped (missing name or phone)`
              : ""}
          </span>
        </div>
      )}
      <div className="csvprev__tablewrap">
        <table className="csvprev__table">
          <thead>
            <tr>
              <th className="csvprev__num">#</th>
              <th>Name</th>
              <th>Phone</th>
              <th>Email</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {shown.map(({ row, index }) => (
              <tr key={index} className={row.phoneValid ? undefined : "csvprev__row--bad"}>
                <td className="csvprev__num">{index}</td>
                <td>{row.name}</td>
                <td className={row.phoneValid ? undefined : "csvprev__bad-text"}>{row.phone}</td>
                <td>{row.email ?? <span className="csvprev__empty">—</span>}</td>
                <td>
                  {row.phoneValid ? (
                    <span className="csvprev__cell-ok">
                      <CheckCircle2 size={13} />
                      OK
                    </span>
                  ) : (
                    <span className="csvprev__bad">
                      <AlertTriangle size={13} />
                      Invalid phone number
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {remaining > 0 ? (
        <button
          type="button"
          className="csvprev__showmore"
          onClick={() => setVisibleCount((c) => c + PAGE)}
        >
          <ChevronDown size={15} />
          Show more ({remaining} more {remaining === 1 ? "row" : "rows"})
        </button>
      ) : activeRows.length > PAGE ? (
        <div className="csvprev__more">
          Showing all {activeRows.length}{filter === "errors" ? " flagged rows" : " contacts"}.
        </div>
      ) : null}
    </div>
  );
}
