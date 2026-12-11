import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowDown, ArrowDownUp, ArrowUp, Filter, Search, X } from "lucide-react";
import { useRatingColumnValues, type RatingsFilters } from "@/hooks/useRatings";
import {
  blankLabel,
  describeFilter,
  istStartOfDayValue,
  type ColumnDef,
  type ColumnFilter,
  type ColumnFilters,
  type ColumnSort
} from "@/lib/ratingsColumns";

interface ColumnHeaderProps {
  def: ColumnDef;
  filters: ColumnFilters;
  sort: ColumnSort | null;
  onSortChange: (next: ColumnSort | null) => void;
  onFilterChange: (key: string, next: ColumnFilter | null) => void;
  /** Toolbar scope (batch, agent, search…) for the column's value checklist. */
  scope: RatingsFilters;
}

/**
 * A table header cell's content: the label, a sort button (cycles A→Z, Z→A,
 * off) and a filter button that opens the column's filter menu just below it.
 */
export function ColumnHeader({ def, filters, sort, onSortChange, onFilterChange, scope }: ColumnHeaderProps) {
  const [open, setOpen] = useState(false);
  const filterBtnRef = useRef<HTMLButtonElement | null>(null);
  const filter = filters[def.key];
  const sortDir = sort?.key === def.key ? sort.dir : null;
  const words = sortWords(def);

  const cycleSort = () => {
    if (sortDir === null) onSortChange({ key: def.key, dir: "asc" });
    else if (sortDir === "asc") onSortChange({ key: def.key, dir: "desc" });
    else onSortChange(null);
  };

  const sortTitle =
    sortDir === null ? `Sort ${words.asc}` : sortDir === "asc" ? `Sorted ${words.asc} — click for ${words.desc}` : `Sorted ${words.desc} — click to clear`;

  return (
    <div className="col-head">
      <span className="col-head__label">{def.label}</span>
      {def.sortable ? (
        <button
          type="button"
          className={`col-head__btn${sortDir ? " is-active" : ""}`}
          onClick={cycleSort}
          title={sortTitle}
          aria-label={sortTitle}
        >
          {sortDir === "asc" ? <ArrowUp size={13} /> : sortDir === "desc" ? <ArrowDown size={13} /> : <ArrowDownUp size={13} />}
        </button>
      ) : null}
      {def.filter ? (
        <button
          ref={filterBtnRef}
          type="button"
          className={`col-head__btn${filter ? " is-active" : ""}${open ? " is-open" : ""}`}
          onClick={() => setOpen((v) => !v)}
          title={filter ? `Filtered: ${describeFilter(def, filter)}` : `Filter ${def.label}`}
          aria-label={`Filter ${def.label}`}
          aria-haspopup="dialog"
          aria-expanded={open}
        >
          <Filter size={12} fill={filter ? "currentColor" : "none"} />
        </button>
      ) : null}
      {open && def.filter ? (
        <ColumnFilterMenu
          anchor={filterBtnRef.current}
          def={def}
          filter={filter}
          filters={filters}
          sortDir={sortDir}
          scope={scope}
          onSort={(dir) => {
            onSortChange(dir ? { key: def.key, dir } : null);
            setOpen(false);
          }}
          onApply={(next) => {
            onFilterChange(def.key, next);
            setOpen(false);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </div>
  );
}

function sortWords(def: ColumnDef): { asc: string; desc: string } {
  if (def.sortKind === "date") return { asc: "oldest first", desc: "newest first" };
  if (def.sortKind === "number") return { asc: "low to high", desc: "high to low" };
  return { asc: "A to Z", desc: "Z to A" };
}

// ─── Filter menu ──────────────────────────────────────────────────────────

interface MenuProps {
  anchor: HTMLElement | null;
  def: ColumnDef;
  filter?: ColumnFilter;
  filters: ColumnFilters;
  sortDir: "asc" | "desc" | null;
  scope: RatingsFilters;
  onSort: (dir: "asc" | "desc" | null) => void;
  onApply: (next: ColumnFilter | null) => void;
  onClose: () => void;
}

const MENU_GAP = 6;
const VIEWPORT_PAD = 8;

function ColumnFilterMenu({ anchor, def, filter, filters, sortDir, scope, onSort, onApply, onClose }: MenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Sit just below the filter icon (above it if there's no room), inside the
  // viewport. Rendered into <body> so the table's scroll box can't clip it;
  // follows the icon when the table or page scrolls.
  useLayoutEffect(() => {
    function place() {
      const menu = menuRef.current;
      if (!anchor || !menu) return;
      const r = anchor.getBoundingClientRect();
      if (r.bottom < 0 || r.top > window.innerHeight) {
        onCloseRef.current();
        return;
      }
      const w = menu.offsetWidth;
      const h = menu.offsetHeight;
      const left = Math.max(VIEWPORT_PAD, Math.min(r.left - 8, window.innerWidth - w - VIEWPORT_PAD));
      let top = r.bottom + MENU_GAP;
      if (top + h > window.innerHeight - VIEWPORT_PAD && r.top - MENU_GAP - h > VIEWPORT_PAD) {
        top = r.top - MENU_GAP - h;
      }
      setPos((p) => (p && p.top === top && p.left === left ? p : { top, left }));
    }
    place();
    const ro = new ResizeObserver(place);
    if (menuRef.current) ro.observe(menuRef.current);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor]);

  // Close on a click outside (the icon toggles it itself) or on Escape.
  useEffect(() => {
    function onDown(e: MouseEvent) {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || anchor?.contains(t)) return;
      onCloseRef.current();
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onCloseRef.current();
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [anchor]);

  const words = sortWords(def);

  return createPortal(
    <div
      ref={menuRef}
      className="col-filter"
      role="dialog"
      aria-label={`${def.label} filter`}
      style={{ top: pos?.top ?? -9999, left: pos?.left ?? -9999, visibility: pos ? "visible" : "hidden" }}
      // Keep clicks inside from reaching the table row behind.
      onClick={(e) => e.stopPropagation()}
    >
      <div className="col-filter__head">
        <span>{def.label}</span>
        <button type="button" className="col-filter__close" onClick={onClose} aria-label="Close">
          <X size={14} />
        </button>
      </div>

      {def.sortable ? (
        <div className="col-filter__sort">
          <button
            type="button"
            className={sortDir === "asc" ? "is-active" : ""}
            onClick={() => onSort(sortDir === "asc" ? null : "asc")}
          >
            <ArrowUp size={13} />
            <span>Sort {words.asc}</span>
          </button>
          <button
            type="button"
            className={sortDir === "desc" ? "is-active" : ""}
            onClick={() => onSort(sortDir === "desc" ? null : "desc")}
          >
            <ArrowDown size={13} />
            <span>Sort {words.desc}</span>
          </button>
        </div>
      ) : null}

      {def.filter === "values" ? (
        <ValuesBody def={def} filter={filter} filters={filters} scope={scope} onApply={onApply} />
      ) : def.filter === "text" ? (
        <TextBody def={def} filter={filter} onApply={onApply} />
      ) : def.filter === "range" ? (
        <RangeBody def={def} filter={filter} onApply={onApply} />
      ) : def.filter === "date" ? (
        <DateBody filter={filter} onApply={onApply} />
      ) : null}
    </div>,
    document.body
  );
}

function Footer({
  canClear,
  canApply,
  onClear,
  onApply
}: {
  canClear: boolean;
  canApply: boolean;
  onClear: () => void;
  onApply: () => void;
}) {
  return (
    <div className="col-filter__foot">
      <button type="button" className="col-filter__btn" onClick={onClear} disabled={!canClear}>
        Clear
      </button>
      <button type="button" className="col-filter__btn col-filter__btn--primary" onClick={onApply} disabled={!canApply}>
        Apply
      </button>
    </div>
  );
}

// Checklist of the column's values (with counts), like a spreadsheet filter.
function ValuesBody({
  def,
  filter,
  filters,
  scope,
  onApply
}: {
  def: ColumnDef;
  filter?: ColumnFilter;
  filters: ColumnFilters;
  scope: RatingsFilters;
  onApply: (next: ColumnFilter | null) => void;
}) {
  const current = filter?.type === "values" ? filter.values : null;
  // null = everything ticked (no filter).
  const [selected, setSelected] = useState<Set<string> | null>(current ? new Set(current) : null);
  const [query, setQuery] = useState("");
  const filtersJson = Object.keys(filters).length > 0 ? JSON.stringify(filters) : undefined;
  const { data, isLoading, isError } = useRatingColumnValues(def.key, { ...scope, columnFilters: filtersJson }, true);

  const label = (v: string) => blankLabel(def.valueLabel ? def.valueLabel(v) : v);

  // Values on offer, plus any chosen value no longer present (count 0) so a
  // filter can always be seen and undone.
  const options = useMemo(() => {
    const list = [...(data ?? [])];
    for (const v of current ?? []) if (!list.some((o) => o.value === v)) list.push({ value: v, count: 0 });
    return list;
  }, [data, current]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => label(o.value).toLowerCase().includes(q)) : options;
    // label depends only on def
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options, query]);

  const isChecked = (v: string) => (selected === null ? true : selected.has(v));
  const allVisibleChecked = visible.length > 0 && visible.every((o) => isChecked(o.value));

  function toggle(v: string) {
    setSelected((prev) => {
      const next = new Set(prev ?? options.map((o) => o.value));
      if (next.has(v)) next.delete(v);
      else next.add(v);
      return next;
    });
  }

  function toggleAllVisible() {
    setSelected((prev) => {
      const next = new Set(prev ?? options.map((o) => o.value));
      if (allVisibleChecked) for (const o of visible) next.delete(o.value);
      else for (const o of visible) next.add(o.value);
      return next;
    });
  }

  const everything = selected === null || options.every((o) => selected.has(o.value));
  const nothing = selected !== null && selected.size === 0;

  return (
    <>
      <div className="col-filter__body">
        <div className="col-filter__search">
          <Search size={13} />
          <input
            autoFocus
            placeholder="Search values…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        {isLoading ? (
          <div className="col-filter__note">Loading values…</div>
        ) : isError ? (
          <div className="col-filter__note">Couldn't load values. Close and try again.</div>
        ) : options.length === 0 ? (
          <div className="col-filter__note">No values in this view.</div>
        ) : (
          <>
            <label className="col-filter__option col-filter__option--all">
              <input type="checkbox" checked={allVisibleChecked} onChange={toggleAllVisible} />
              <span>{query ? "Select all matching" : "Select all"}</span>
            </label>
            <div className="col-filter__list">
              {visible.map((o) => (
                <label key={o.value} className="col-filter__option">
                  <input type="checkbox" checked={isChecked(o.value)} onChange={() => toggle(o.value)} />
                  <span className={`col-filter__value${o.value === "" ? " is-blank" : ""}`} title={label(o.value)}>
                    {label(o.value)}
                  </span>
                  <span className="col-filter__count">{o.count}</span>
                </label>
              ))}
              {visible.length === 0 ? <div className="col-filter__note">No matching values.</div> : null}
            </div>
          </>
        )}
        {nothing ? <div className="col-filter__hint">Select at least one value.</div> : null}
      </div>
      <Footer
        canClear={!!current}
        canApply={!nothing && !isLoading}
        onClear={() => onApply(null)}
        onApply={() => onApply(everything ? null : { type: "values", values: Array.from(selected ?? []) })}
      />
    </>
  );
}

function TextBody({
  def,
  filter,
  onApply
}: {
  def: ColumnDef;
  filter?: ColumnFilter;
  onApply: (next: ColumnFilter | null) => void;
}) {
  const current = filter?.type === "text" ? filter.contains : "";
  const [text, setText] = useState(current);
  const apply = () => onApply(text.trim() ? { type: "text", contains: text.trim() } : null);
  return (
    <>
      <div className="col-filter__body">
        <label className="col-filter__field">
          <span>{def.label} contains</span>
          <input
            autoFocus
            className="app-input"
            placeholder="Type to match…"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") apply();
            }}
          />
        </label>
      </div>
      <Footer canClear={!!current} canApply={text.trim() !== current} onClear={() => onApply(null)} onApply={apply} />
    </>
  );
}

function RangeBody({
  def,
  filter,
  onApply
}: {
  def: ColumnDef;
  filter?: ColumnFilter;
  onApply: (next: ColumnFilter | null) => void;
}) {
  const current = filter?.type === "range" ? filter : null;
  const [min, setMin] = useState(current?.min !== undefined ? String(current.min) : "");
  const [max, setMax] = useState(current?.max !== undefined ? String(current.max) : "");
  const range = def.range ?? {};
  const unit = range.unit === "sec" ? "seconds" : range.unit === "/5" ? "out of 5" : range.unit ?? "";

  const parse = (s: string) => (s.trim() === "" || !Number.isFinite(Number(s)) ? undefined : Number(s));
  const lo = parse(min);
  const hi = parse(max);
  const invalid = (min.trim() !== "" && lo === undefined) || (max.trim() !== "" && hi === undefined);

  function build(a?: number, b?: number): ColumnFilter | null {
    if (a === undefined && b === undefined) return null;
    if (a !== undefined && b !== undefined && a > b) [a, b] = [b, a];
    return { type: "range", min: a, max: b };
  }

  const presetActive = (p: { min?: number; max?: number }) => lo === p.min && hi === p.max && (lo !== undefined || hi !== undefined);

  return (
    <>
      <div className="col-filter__body">
        {range.presets?.length ? (
          <div className="col-filter__chips">
            {range.presets.map((p) => (
              <button
                key={p.label}
                type="button"
                className={`col-filter__chip${presetActive(p) ? " is-active" : ""}`}
                onClick={() => onApply(build(p.min, p.max))}
              >
                {p.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className="col-filter__range">
          <label className="col-filter__field">
            <span>Min</span>
            <input
              autoFocus
              className="app-input"
              type="number"
              inputMode="decimal"
              step={range.step ?? 1}
              min={range.min}
              max={range.max}
              value={min}
              onChange={(e) => setMin(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !invalid) onApply(build(lo, hi));
              }}
            />
          </label>
          <span className="col-filter__dash">–</span>
          <label className="col-filter__field">
            <span>Max</span>
            <input
              className="app-input"
              type="number"
              inputMode="decimal"
              step={range.step ?? 1}
              min={range.min}
              max={range.max}
              value={max}
              onChange={(e) => setMax(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !invalid) onApply(build(lo, hi));
              }}
            />
          </label>
        </div>
        {unit ? <div className="col-filter__hint">In {unit}. Leave a side empty for no limit.</div> : null}
      </div>
      <Footer canClear={!!current} canApply={!invalid} onClear={() => onApply(null)} onApply={() => onApply(build(lo, hi))} />
    </>
  );
}

const DATE_PRESETS: Array<{ label: string; days: number }> = [
  { label: "Today", days: 0 },
  { label: "Last 7 days", days: 6 },
  { label: "Last 30 days", days: 29 }
];

function DateBody({ filter, onApply }: { filter?: ColumnFilter; onApply: (next: ColumnFilter | null) => void }) {
  const current = filter?.type === "date" ? filter : null;
  const [from, setFrom] = useState(current?.from ?? "");
  const [to, setTo] = useState(current?.to ?? "");
  const build = (a: string, b: string): ColumnFilter | null =>
    a || b ? { type: "date", from: a || undefined, to: b || undefined } : null;
  return (
    <>
      <div className="col-filter__body">
        <div className="col-filter__chips">
          {DATE_PRESETS.map((p) => {
            const start = istStartOfDayValue(p.days);
            return (
              <button
                key={p.label}
                type="button"
                className={`col-filter__chip${current?.from === start && !current?.to ? " is-active" : ""}`}
                onClick={() => onApply({ type: "date", from: start })}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <label className="col-filter__field">
          <span>From</span>
          <input
            className="app-input"
            type="datetime-local"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </label>
        <label className="col-filter__field">
          <span>To</span>
          <input
            className="app-input"
            type="datetime-local"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </label>
        <div className="col-filter__hint">Times are IST. Leave a side empty for no limit.</div>
      </div>
      <Footer canClear={!!current} canApply onClear={() => onApply(null)} onApply={() => onApply(build(from, to))} />
    </>
  );
}

// ─── Active filter chips ──────────────────────────────────────────────────

/**
 * One chip per active column filter (click × to remove it) plus "Clear all",
 * so filters set from headers scrolled out of view stay visible.
 */
export function ActiveColumnFilters({
  defs,
  filters,
  sort,
  onRemove,
  onClearSort,
  onClearAll
}: {
  defs: Record<string, ColumnDef>;
  filters: ColumnFilters;
  sort: ColumnSort | null;
  onRemove: (key: string) => void;
  onClearSort: () => void;
  onClearAll: () => void;
}) {
  const entries = Object.entries(filters);
  if (entries.length === 0 && !sort) return null;
  const sortDef = sort ? defs[sort.key] : undefined;
  return (
    <div className="col-active">
      {entries.map(([key, f]) => {
        const def = defs[key];
        const label = def?.label ?? key.replace(/^cell:/, "");
        return (
          <span key={key} className="col-active__chip" title={`${label}: ${describeFilter(def, f)}`}>
            <Filter size={11} />
            <strong>{label}:</strong>
            <span className="col-active__text">{describeFilter(def, f)}</span>
            <button type="button" onClick={() => onRemove(key)} aria-label={`Remove ${label} filter`}>
              <X size={12} />
            </button>
          </span>
        );
      })}
      {sort ? (
        <span className="col-active__chip col-active__chip--sort">
          {sort.dir === "asc" ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
          <strong>Sorted:</strong>
          <span className="col-active__text">
            {sortDef?.label ?? sort.key.replace(/^cell:/, "")} ({sortDef ? sortWords(sortDef)[sort.dir] : sort.dir})
          </span>
          <button type="button" onClick={onClearSort} aria-label="Remove sort">
            <X size={12} />
          </button>
        </span>
      ) : null}
      <button type="button" className="col-active__clear" onClick={onClearAll}>
        Clear all
      </button>
    </div>
  );
}
