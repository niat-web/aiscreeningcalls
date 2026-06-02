// Single source of truth for per-minute pricing and the IST (Asia/Kolkata)
// month/day boundaries used by quota enforcement and analytics. Keeping these
// together guarantees the dashboard cost card, the quota gate, and the platform
// usage view all agree on both the rate AND which calendar month a call falls
// in (the org operates in IST; the server runs in UTC).

export const COST_PER_MINUTE = 6; // ₹ per minute

export function minutesFromSeconds(seconds: number | null | undefined): number {
  return Math.round((seconds ?? 0) / 60);
}

export function costFromSeconds(seconds: number | null | undefined): number {
  return minutesFromSeconds(seconds) * COST_PER_MINUTE;
}

// India Standard Time is a fixed UTC+5:30 offset (no daylight saving), so a
// plain offset shift is exact — no Intl/timezone library needed.
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Start of the IST month containing `ref`, returned as a UTC instant. */
export function istMonthStart(ref: Date = new Date()): Date {
  const ist = new Date(ref.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1) - IST_OFFSET_MS);
}

/** [start, end) UTC instants bounding the IST calendar month (year, 0-based monthIndex). */
export function istMonthRange(year: number, monthIndex: number): { start: Date; end: Date } {
  return {
    start: new Date(Date.UTC(year, monthIndex, 1) - IST_OFFSET_MS),
    end: new Date(Date.UTC(year, monthIndex + 1, 1) - IST_OFFSET_MS)
  };
}

/** Start of the IST day containing `ref`, returned as a UTC instant. */
export function istDayStart(ref: Date = new Date()): Date {
  const ist = new Date(ref.getTime() + IST_OFFSET_MS);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()) - IST_OFFSET_MS);
}
