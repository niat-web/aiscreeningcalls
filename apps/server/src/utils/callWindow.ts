/**
 * Campaign call-window scheduling.
 *
 * Campaigns carry a daily calling window (e.g. 09:00–18:00 in Asia/Kolkata).
 * When a campaign is started outside that window, every queued call job gets
 * a Bull `delay` so it doesn't fire until the window next opens. The call
 * worker is never modified — Bull simply holds delayed jobs.
 *
 * Overnight (wrap-past-midnight) windows are supported: when start >= end and
 * the two differ (e.g. 21:00–06:00), the window is treated as spanning
 * midnight — "inside" means now >= start OR now < end. A window where
 * start === end (or either bound is unparseable / the timezone is unknown) is
 * treated as always-open.
 *
 * Limitation: this enforces "don't start before the window opens". It does
 * not abort calls that spill past the window's close — that would require a
 * per-dial check inside the worker.
 */

function parseHhMm(value: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

// Current minute-of-day in the given IANA timezone (0–1439).
function nowMinutesInZone(timeZone: string): number {
  try {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hour12: false,
      hour: "2-digit",
      minute: "2-digit"
    }).formatToParts(new Date());
    const hh = Number(parts.find((p) => p.type === "hour")?.value ?? "0");
    const mm = Number(parts.find((p) => p.type === "minute")?.value ?? "0");
    // Intl can emit "24" for midnight in some engines — normalize.
    return ((hh % 24) * 60 + mm);
  } catch {
    // Unknown timezone — treat as always-open.
    return -1;
  }
}

export interface CallWindowResult {
  delayMs: number;
  insideWindow: boolean;
  // Human-readable "HH:MM" the window opens at, when delayed.
  opensAt: string | null;
}

/**
 * Compute the Bull `delay` (ms) to hold call jobs until the campaign's
 * calling window next opens. Returns delayMs=0 when calling is allowed now.
 */
export function computeCallWindowDelay(
  windowStart: string,
  windowEnd: string,
  timeZone: string
): CallWindowResult {
  const start = parseHhMm(windowStart);
  const end = parseHhMm(windowEnd);
  const nowMin = nowMinutesInZone(timeZone);

  // Misconfigured / unparseable / unknown tz / start === end → always-open.
  if (start === null || end === null || nowMin < 0 || start === end) {
    return { delayMs: 0, insideWindow: true, opensAt: null };
  }

  // Overnight window (wraps past midnight, e.g. 21:00–06:00): inside the
  // window means we're after the start OR before the end. The window only
  // "opens" once a day, at `start`, so the wait is measured to the next start.
  if (start > end) {
    if (nowMin >= start || nowMin < end) {
      return { delayMs: 0, insideWindow: true, opensAt: null };
    }
    const minutesUntilOpen = (start - nowMin + 1440) % 1440;
    return {
      delayMs: minutesUntilOpen * 60 * 1000,
      insideWindow: false,
      opensAt: windowStart
    };
  }

  // Same-day window (start < end).
  if (nowMin >= start && nowMin < end) {
    return { delayMs: 0, insideWindow: true, opensAt: null };
  }

  // Minutes until the window next opens.
  const minutesUntilOpen =
    nowMin < start ? start - nowMin : 24 * 60 - nowMin + start;

  return {
    delayMs: minutesUntilOpen * 60 * 1000,
    insideWindow: false,
    opensAt: windowStart
  };
}
