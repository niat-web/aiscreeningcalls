import type { RatingRow } from "@/types";

/**
 * Column filters and sorting shared by the Ratings page and the ratings table
 * embedded in a batch / campaign overview. Filtering and sorting run on the
 * server over the whole filtered set (the tables are paginated), so these are
 * only the descriptions sent with the request.
 *
 * Column keys match the server: date, candidate, phone, source, agent,
 * duration, endReason, overall, callStatus, callBack, remarks, and
 * "cell:<template header>" for the template's own columns.
 */

export type ColumnFilter =
  | { type: "text"; contains: string }
  | { type: "values"; values: string[] }
  | { type: "range"; min?: number; max?: number }
  | { type: "date"; from?: string; to?: string };

export type ColumnFilters = Record<string, ColumnFilter>;
export type FilterKind = ColumnFilter["type"];

export interface ColumnSort {
  key: string;
  dir: "asc" | "desc";
}

export interface RangePreset {
  label: string;
  min?: number;
  max?: number;
}

export interface ColumnDef {
  key: string;
  label: string;
  filter?: FilterKind;
  sortable?: boolean;
  /** Sort wording: "text" A→Z, "number" low→high, "date" oldest→newest. */
  sortKind?: "text" | "number" | "date";
  /** How a raw value is shown in the filter checklist. */
  valueLabel?: (value: string) => string;
  range?: { unit?: string; step?: number; min?: number; max?: number; presets?: RangePreset[] };
}

export const CELL_PREFIX = "cell:";
export const cellKey = (header: string) => `${CELL_PREFIX}${header}`;

const RATING_PRESETS: RangePreset[] = [
  { label: "4 and above", min: 4 },
  { label: "3 and above", min: 3 },
  { label: "2 and below", max: 2 }
];

/** Fixed columns, by key. Pages pick the ones they show. */
export const FIXED_COLUMNS: Record<string, ColumnDef> = {
  date: { key: "date", label: "Date", filter: "date", sortable: true, sortKind: "date" },
  candidate: { key: "candidate", label: "Candidate", filter: "text", sortable: true, sortKind: "text" },
  phone: { key: "phone", label: "Phone", filter: "text" },
  source: {
    key: "source",
    label: "Source",
    filter: "values",
    sortable: true,
    sortKind: "text",
    valueLabel: (v) => (v === "campaign" ? "Campaign" : v === "test" ? "Test" : v)
  },
  agent: { key: "agent", label: "Agent", filter: "values", sortable: true, sortKind: "text" },
  duration: {
    key: "duration",
    label: "Duration",
    filter: "range",
    sortable: true,
    sortKind: "number",
    range: {
      unit: "sec",
      step: 1,
      min: 0,
      presets: [
        { label: "Under 30s", max: 29 },
        { label: "30s – 2m", min: 30, max: 120 },
        { label: "Over 2m", min: 121 }
      ]
    }
  },
  endReason: { key: "endReason", label: "End Reason", filter: "values", sortable: true, sortKind: "text" },
  overall: {
    key: "overall",
    label: "Overall",
    filter: "range",
    sortable: true,
    sortKind: "number",
    range: { unit: "/5", step: 0.5, min: 0, max: 5, presets: RATING_PRESETS }
  },
  callStatus: { key: "callStatus", label: "Call Status", filter: "values", sortable: true, sortKind: "text" },
  callBack: { key: "callBack", label: "Call Back", filter: "text", sortable: true, sortKind: "text" },
  remarks: { key: "remarks", label: "Remarks", filter: "text" }
};

/**
 * A template column. Rating cells (1–5) get a number range; Yes/No and label
 * cells get a checklist of their values; free text gets "contains".
 */
export function cellColumnDef(header: string, kind: string | undefined): ColumnDef {
  const key = cellKey(header);
  if (kind === "rating") {
    return {
      key,
      label: header,
      filter: "range",
      sortable: true,
      sortKind: "number",
      range: { unit: "/5", step: 1, min: 0, max: 5, presets: RATING_PRESETS }
    };
  }
  if (kind === "text") return { key, label: header, filter: "text", sortable: true, sortKind: "text" };
  return { key, label: header, filter: "values", sortable: true, sortKind: "text" };
}

/** The kind of each template column, read from the rows on screen. */
export function detectCellKinds(rows: RatingRow[], headers: string[]): Record<string, string> {
  const kinds: Record<string, string> = {};
  for (const h of headers) {
    for (const r of rows) {
      const k = r.cells?.[h]?.kind;
      if (k) {
        kinds[h] = k;
        break;
      }
    }
  }
  return kinds;
}

/**
 * Template columns to show: the ones in the data plus any that carry an
 * active filter or sort, so a filter that empties a column can still be
 * opened and cleared from its header.
 */
export function withActiveCellColumns(columns: string[], filters: ColumnFilters, sort: ColumnSort | null): string[] {
  const out = [...columns];
  const keys = [...Object.keys(filters), ...(sort ? [sort.key] : [])];
  for (const k of keys) {
    if (!k.startsWith(CELL_PREFIX)) continue;
    const header = k.slice(CELL_PREFIX.length);
    if (!out.includes(header)) out.push(header);
  }
  return out;
}

/** Query params for the ratings endpoints. */
export function columnQueryParams(filters: ColumnFilters, sort: ColumnSort | null): { filters?: string; sort?: string } {
  return {
    filters: Object.keys(filters).length > 0 ? JSON.stringify(filters) : undefined,
    sort: sort ? `${sort.key}:${sort.dir}` : undefined
  };
}

export function blankLabel(value: string): string {
  return value === "" ? "(Blank)" : value;
}

/** Short description of a filter, for the active-filter chips. */
export function describeFilter(def: ColumnDef | undefined, f: ColumnFilter): string {
  const unit = def?.range?.unit ?? "";
  const fmtNum = (n: number) => (unit === "sec" ? `${n}s` : `${n}${unit}`);
  switch (f.type) {
    case "text":
      return `contains "${f.contains}"`;
    case "values": {
      const label = (v: string) => blankLabel(def?.valueLabel ? def.valueLabel(v) : v);
      return f.values.length === 1 ? label(f.values[0]) : f.values.length === 2 ? f.values.map(label).join(", ") : `${f.values.length} selected`;
    }
    case "range":
      if (f.min !== undefined && f.max !== undefined) return `${fmtNum(f.min)} – ${fmtNum(f.max)}`;
      if (f.min !== undefined) return `≥ ${fmtNum(f.min)}`;
      return `≤ ${fmtNum(f.max ?? 0)}`;
    case "date": {
      const fmt = (v?: string) => (v ? v.replace("T", " ") : "");
      if (f.from && f.to) return `${fmt(f.from)} → ${fmt(f.to)}`;
      if (f.from) return `from ${fmt(f.from)}`;
      return `until ${fmt(f.to)}`;
    }
  }
}

// ─── IST date helpers ─────────────────────────────────────────────────────
// The tables show IST and the server reads date filters as IST, whatever the
// browser's own timezone.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Now, as a Date whose UTC getters read back the current IST wall-clock. */
export function istNow(): Date {
  return new Date(Date.now() + IST_OFFSET_MS);
}

/** Format an IST-shifted Date as an `<input type="datetime-local">` value. */
export function toDateTimeLocal(istShifted: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${istShifted.getUTCFullYear()}-${p(istShifted.getUTCMonth() + 1)}-${p(istShifted.getUTCDate())}` +
    `T${p(istShifted.getUTCHours())}:${p(istShifted.getUTCMinutes())}`
  );
}

/** Midnight (00:00 IST) of the day `daysAgo` before today, as an input value. */
export function istStartOfDayValue(daysAgo: number): string {
  const ist = istNow();
  const midnight = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate() - daysAgo));
  return toDateTimeLocal(midnight);
}
