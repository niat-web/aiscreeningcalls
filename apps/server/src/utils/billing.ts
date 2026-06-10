// Single source of truth for per-minute pricing and the IST (Asia/Kolkata)
// month/day boundaries used by quota enforcement and analytics. Keeping these
// together guarantees the dashboard cost card, the quota gate, and the platform
// usage view all agree on both the rate AND which calendar month a call falls
// in (the org operates in IST; the server runs in UTC).

export const COST_PER_MINUTE = 4; // ₹ per minute — single canonical selling rate (wallet, balance, dashboard, invoices)

// Per-minute rate for the Settings → Usage "Amount used" column and the monthly
// invoices. Unified with COST_PER_MINUTE so every surface bills the same rate.
export const INVOICE_RATE_PER_MIN = COST_PER_MINUTE;

// Per-minute telephony billing rounds every started minute UP (25s = 1 min,
// 90s = 2 min) — the single rounding policy for the quota gate, wallet,
// invoices and dashboards so no surface ever disagrees on billed minutes.
export function minutesFromSeconds(seconds: number | null | undefined): number {
  return Math.ceil((seconds ?? 0) / 60);
}

export function costFromSeconds(seconds: number | null | undefined): number {
  return minutesFromSeconds(seconds) * COST_PER_MINUTE;
}

export interface OrgBalance {
  amountPaid: number;
  spentMinutes: number;
  spent: number;
  balance: number;
  effectiveMinuteAllowance: number;
}

/**
 * Single source of truth for an org's prepaid balance — used by the quota
 * gate, the wallet endpoints and the platform views so they can never drift.
 *
 *   amountPaid = plan minutes × rate + wallet top-ups
 *   spent      = billed minutes this month × rate
 *   balance    = amountPaid − spent
 *
 * `effectiveMinuteAllowance` is the dialing cap the quota gate enforces: the
 * plan's minutes plus whatever extra full minutes the wallet can buy. A
 * monthlyMinuteLimit of 0 keeps its existing "unlimited" semantics (returns 0).
 */
export function computeOrgBalance(
  org: { monthlyMinuteLimit: number; walletCredits?: number | null },
  monthSeconds: number
): OrgBalance {
  const walletCredits = org.walletCredits ?? 0;
  const amountPaid = org.monthlyMinuteLimit * COST_PER_MINUTE + walletCredits;
  const spentMinutes = minutesFromSeconds(monthSeconds);
  const spent = spentMinutes * COST_PER_MINUTE;
  const effectiveMinuteAllowance =
    org.monthlyMinuteLimit === 0
      ? 0
      : org.monthlyMinuteLimit + Math.floor(walletCredits / COST_PER_MINUTE);
  return { amountPaid, spentMinutes, spent, balance: amountPaid - spent, effectiveMinuteAllowance };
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

// ─── Usage period helpers (powers the Settings → Usage period dropdown and the
//     monthly Invoices list) ───────────────────────────────────────────────────

const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

export type UsagePeriod = "this_month" | "last_month" | "last_6_months" | "custom";

/** Current IST calendar parts (year, 0-based month, day). */
function istParts(ref: Date = new Date()): { year: number; month: number; day: number } {
  const ist = new Date(ref.getTime() + IST_OFFSET_MS);
  return { year: ist.getUTCFullYear(), month: ist.getUTCMonth(), day: ist.getUTCDate() };
}

/** Parse "YYYY-MM-DD" (IST) → start-of-that-day as a UTC instant, or null. */
function istDayStartFromYmd(ymd?: string): Date | null {
  if (!ymd) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd.trim());
  if (!m) return null;
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) - IST_OFFSET_MS);
}

function addDaysUtc(date: Date, days: number): Date {
  return new Date(date.getTime() + days * 24 * 60 * 60 * 1000);
}

/**
 * Resolve a usage period to a [start, end) UTC range for filtering calls by
 * `startedAt`. `end` is exclusive. For "custom", `from`/`to` are IST dates
 * (YYYY-MM-DD); `to` is treated as inclusive (advanced to the next day's start).
 * Date.UTC handles month underflow, so month-1 / month-5 wrap years correctly.
 */
export function istRangeForPeriod(period: UsagePeriod, from?: string, to?: string): { start: Date; end: Date } {
  const now = new Date();
  const { year, month } = istParts(now);
  if (period === "last_month") {
    return istMonthRange(year, month - 1);
  }
  if (period === "last_6_months") {
    return { start: istMonthRange(year, month - 5).start, end: now };
  }
  if (period === "custom") {
    const start = istDayStartFromYmd(from) ?? istMonthStart(now);
    const end = to ? addDaysUtc(istDayStartFromYmd(to) ?? now, 1) : now;
    return { start, end };
  }
  return { start: istMonthStart(now), end: now };
}

/** Human label for an IST calendar month, e.g. (2026, 4) → "May 2026". */
export function monthLabel(year: number, month: number): string {
  return `${MONTH_NAMES[month]} ${year}`;
}

/** Parse "YYYY-MM" → { year, month(0-based) } or null. */
export function parseYearMonth(ym: string): { year: number; month: number } | null {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]) - 1;
  if (month < 0 || month > 11) return null;
  return { year, month };
}

/** Zero-padded "YYYY-MM" key for an IST calendar month. */
export function yearMonthKey(year: number, month: number): string {
  return `${year}-${String(month + 1).padStart(2, "0")}`;
}

/** "YYYY-MM" key for the IST month containing `ref` (defaults to now). */
export function currentIstMonthKey(ref: Date = new Date()): string {
  const ist = new Date(ref.getTime() + IST_OFFSET_MS);
  return yearMonthKey(ist.getUTCFullYear(), ist.getUTCMonth());
}

/**
 * IST calendar months from the month containing `fromDate` up to and INCLUDING
 * last month — the current in-progress month is excluded (you can't invoice a
 * month that isn't over). Newest first. Empty if `fromDate` is in this month.
 */
export function istInvoiceMonths(fromDate: Date): Array<{ year: number; month: number }> {
  const fromP = istParts(fromDate);
  const nowP = istParts(new Date());
  const startIdx = fromP.year * 12 + fromP.month;
  const lastIdx = nowP.year * 12 + nowP.month - 1; // exclude current month
  const out: Array<{ year: number; month: number }> = [];
  for (let idx = lastIdx; idx >= startIdx; idx--) {
    out.push({ year: Math.floor(idx / 12), month: ((idx % 12) + 12) % 12 });
  }
  return out;
}
