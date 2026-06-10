import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, Search, Check } from "lucide-react";

export interface SearchableSelectOption {
  value: string;
  label: string;
}

interface SearchableSelectProps {
  value: string;
  onChange: (next: string) => void;
  options: SearchableSelectOption[];
  /** Label shown for the "no filter" option. Always pinned at the top. */
  allLabel?: string;
  placeholder?: string;
  /** How many option rows are visible before the list scrolls. */
  visibleRows?: number;
  /** Fixed width for the trigger. Defaults to fluid. */
  width?: number | string;
  /**
   * Whether to pin the "all" (empty-value) option at the top. Default true.
   * Set false for required single-selects (e.g. picking an agent) where an
   * empty/clear choice doesn't make sense.
   */
  includeAll?: boolean;
}

const ROW_HEIGHT = 34;

/**
 * Trigger + popover dropdown with a search box and a scrollable option list.
 * The "all" option (empty value) is always shown at the top, even when the
 * search query doesn't match it — that way users can always clear the filter.
 */
export function SearchableSelect({
  value,
  onChange,
  options,
  allLabel = "All",
  placeholder = "Search...",
  visibleRows = 5,
  width,
  includeAll = true
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const selectedLabel =
    value === "" ? allLabel : options.find((o) => o.value === value)?.label ?? allLabel;

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  // Close on outside click + Escape.
  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (!wrapRef.current) return;
      if (!wrapRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // Auto-focus the search input when the popover opens.
  useEffect(() => {
    if (open) {
      // Defer so the input is mounted.
      const t = setTimeout(() => searchRef.current?.focus(), 0);
      return () => clearTimeout(t);
    }
  }, [open]);

  function pick(next: string) {
    onChange(next);
    setOpen(false);
    setQuery("");
  }

  return (
    <div className="ss-wrap" ref={wrapRef} style={width ? { width } : undefined}>
      <button
        type="button"
        className="ss-trigger app-select"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="listbox"
        aria-expanded={open}
      >
        <span className="ss-trigger__label">{selectedLabel}</span>
        <ChevronDown size={14} className="ss-trigger__chev" />
      </button>

      {open ? (
        <div className="ss-popover" role="listbox">
          <div className="ss-search">
            <Search size={13} className="ss-search__icon" aria-hidden="true" />
            <input
              ref={searchRef}
              className="ss-search__input"
              placeholder={placeholder}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label={placeholder}
            />
          </div>
          <div className="ss-list" style={{ maxHeight: visibleRows * ROW_HEIGHT }}>
            {/* "All" is pinned at the top (regardless of search) — unless this
                is a required select where an empty choice is not offered. */}
            {includeAll ? (
              <button
                type="button"
                role="option"
                aria-selected={value === ""}
                className={`ss-option ${value === "" ? "ss-option--active" : ""}`}
                onClick={() => pick("")}
              >
                <span>{allLabel}</span>
                {value === "" ? <Check size={13} /> : null}
              </button>
            ) : null}
            {filtered.length === 0 ? (
              <div className="ss-empty">No matches</div>
            ) : (
              filtered.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={value === opt.value}
                  className={`ss-option ${value === opt.value ? "ss-option--active" : ""}`}
                  onClick={() => pick(opt.value)}
                >
                  <span>{opt.label}</span>
                  {value === opt.value ? <Check size={13} /> : null}
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
