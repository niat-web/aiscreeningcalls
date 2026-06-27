/**
 * Parse a free-form "call me back" phrase (as captured by the rating model in
 * CallRating.callBack — e.g. "Afternoon", "After 6 PM", "Tomorrow morning",
 * "Next Monday", "around 12 tomorrow") into a concrete absolute instant.
 *
 * Everything is computed in IST (Asia/Kolkata, +05:30, no DST), because that is
 * the candidate's local time, and returned as a UTC `Date`. The function is
 * deliberately CONSERVATIVE: when it cannot confidently resolve BOTH a day and a
 * time it returns `null`, and the caller simply skips auto-scheduling (a human
 * can still read the phrase). It never guesses wildly.
 *
 * Guards:
 *   - Result must be at least MIN_LEAD_MS in the future (never dial instantly).
 *   - Result must be within MAX_HORIZON_DAYS (reject absurd parses).
 *   - Resolved time is clamped to sane calling hours (09:00–21:00 IST) only when
 *     the phrase gave a day but no explicit clock time and we fell back to a
 *     default — an explicit time the candidate stated is always honoured.
 */

const IST_OFFSET_MIN = 330; // +05:30, fixed (India has no DST)
const MIN_LEAD_MS = 2 * 60_000; // never schedule a callback less than 2 min out
const MAX_HORIZON_DAYS = 30; // reject parses further than 30 days away
const DEFAULT_HOUR_WHEN_DAY_ONLY = 10; // "tomorrow" with no time → 10:00 IST

const WEEKDAYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday"
];

interface IstParts {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number;
  minute: number;
  weekday: number; // 0=Sun..6=Sat
}

/** Convert a UTC instant to IST calendar parts. */
function toIstParts(utc: Date): IstParts {
  const ist = new Date(utc.getTime() + IST_OFFSET_MIN * 60_000);
  return {
    year: ist.getUTCFullYear(),
    month: ist.getUTCMonth() + 1,
    day: ist.getUTCDate(),
    hour: ist.getUTCHours(),
    minute: ist.getUTCMinutes(),
    weekday: ist.getUTCDay()
  };
}

/** Build a UTC Date from an IST wall-clock y/m/d h:m. */
function fromIst(year: number, month: number, day: number, hour: number, minute: number): Date {
  // Construct the instant as if these parts were UTC, then subtract the IST
  // offset to get the true UTC instant for that IST wall-clock time.
  const asUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  return new Date(asUtc - IST_OFFSET_MIN * 60_000);
}

/** Add N days to an IST y/m/d, normalising via UTC date math. */
function addDays(year: number, month: number, day: number, n: number): { year: number; month: number; day: number } {
  const d = new Date(Date.UTC(year, month - 1, day));
  d.setUTCDate(d.getUTCDate() + n);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}

/**
 * Relative duration: "after 20 minutes", "in half an hour", "after one hour",
 * "in 1.5 hours", "after 2 hrs", "give me 45 mins". These mean "this many
 * minutes/hours from NOW", so they resolve to referenceNow + duration — same
 * day, no clock-time interpretation. Checked BEFORE clock parsing so a bare
 * number with a unit ("20 minutes") is never misread as an hour-of-day (8 PM).
 * Returns null when no duration cue is present.
 */
function parseRelativeDuration(text: string, referenceNow: Date): Date | null {
  let totalMs = 0;
  let matched = false;
  let t = ` ${text} `;

  // "half an hour" / "half hour" → 30 min. Strip it first so the worded-hour
  // branch below can't also count the "an hour" inside "half an hour".
  if (/\bhalf\s+(an?\s+)?hour\b/.test(t)) {
    totalMs += 30 * 60_000;
    matched = true;
    t = t.replace(/\bhalf\s+(an?\s+)?hour\b/g, " ");
  }

  // Numeric hours, optionally decimal ("1.5 hours", "2 hrs", "1 hour").
  const hourMatch = /\b(\d{1,2})(?:\.(\d))?\s*(hours?|hrs?|hr)\b/.exec(t);
  if (hourMatch) {
    const h = Number(hourMatch[1]);
    const frac = hourMatch[2] ? Number(hourMatch[2]) / 10 : 0;
    totalMs += Math.round((h + frac) * 60 * 60_000);
    matched = true;
    t = t.replace(hourMatch[0], " ");
  } else if (/\b(an|a|one)\s+hour\b/.test(t)) {
    // Worded single hour ("an hour", "one hour") with no leading number.
    totalMs += 60 * 60_000;
    matched = true;
  }

  // Numeric minutes ("20 minutes", "45 mins", "30 min").
  const minMatch = /\b(\d{1,3})\s*(minutes?|mins?|min)\b/.exec(t);
  if (minMatch) {
    totalMs += Number(minMatch[1]) * 60_000;
    matched = true;
  }

  if (!matched || totalMs <= 0) return null;
  return new Date(referenceNow.getTime() + totalMs);
}

interface TimeResult {
  hour: number;
  minute: number;
  explicit: boolean; // true when the candidate stated a clock time / part-of-day
}

/**
 * Resolve a time-of-day from the phrase. Returns null only when there is no time
 * cue at all (caller then applies a day-only default).
 */
function parseTimeOfDay(text: string): TimeResult | null {
  // Part-of-day keywords first (lowest precedence vs an explicit clock time).
  const partOfDay: TimeResult | null = /\bnoon\b|\bmidday\b/.test(text)
    ? { hour: 12, minute: 0, explicit: true }
    : /\bmorning\b/.test(text)
    ? { hour: 10, minute: 0, explicit: true }
    : /\bafternoon\b/.test(text)
    ? { hour: 14, minute: 0, explicit: true }
    : /\bevening\b/.test(text)
    ? { hour: 18, minute: 0, explicit: true }
    : /\bnight\b|\btonight\b/.test(text)
    ? { hour: 20, minute: 0, explicit: true }
    : null;

  // Explicit clock time: "6 pm", "6:30pm", "at 11", "around 3", "12", "4.30".
  const m = /\b(?:at|around|by|after|before)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/i.exec(text);
  if (m) {
    let hour = Number(m[1]);
    const minute = m[2] ? Number(m[2]) : 0;
    const mer = (m[3] || "").replace(/\./g, "").toLowerCase();
    if (hour >= 0 && hour <= 23 && minute <= 59) {
      if (mer === "pm" && hour < 12) hour += 12;
      else if (mer === "am" && hour === 12) hour = 0;
      else if (!mer) {
        // No am/pm given. Use a business-callback heuristic for a bare hour:
        //   8–11 → AM (morning callbacks), 12 → noon, 1–7 → PM (afternoon/eve).
        // This matches how people say "call me at 4" (= 4 PM) / "at 11" (= 11 AM).
        if (hour >= 1 && hour <= 7) hour += 12;
        // 8–12 stay as-is (8–11 AM, 12 noon).
      }
      if (hour <= 23) return { hour, minute, explicit: true };
    }
  }

  return partOfDay;
}

/**
 * Resolve the target day. Returns IST y/m/d, plus whether a day was explicitly
 * referenced (so the caller can decide on time defaults / roll-forward).
 */
function parseDay(
  text: string,
  nowIst: IstParts
): { year: number; month: number; day: number; explicitDay: boolean } {
  if (/\bday after tomorrow\b/.test(text)) {
    return { ...addDays(nowIst.year, nowIst.month, nowIst.day, 2), explicitDay: true };
  }
  if (/\btomorrow\b/.test(text)) {
    return { ...addDays(nowIst.year, nowIst.month, nowIst.day, 1), explicitDay: true };
  }
  if (/\btoday\b/.test(text)) {
    return { year: nowIst.year, month: nowIst.month, day: nowIst.day, explicitDay: true };
  }

  // Weekday name → nearest future occurrence (always strictly after today, so
  // "Monday" said on a Monday means next Monday).
  for (let i = 0; i < WEEKDAYS.length; i++) {
    const wd = WEEKDAYS[i];
    if (new RegExp(`\\b${wd}\\b`).test(text)) {
      let delta = (i - nowIst.weekday + 7) % 7;
      if (delta === 0) delta = 7; // same weekday → next week
      return { ...addDays(nowIst.year, nowIst.month, nowIst.day, delta), explicitDay: true };
    }
  }

  // No day cue → today (caller rolls to tomorrow if the time already passed).
  return { year: nowIst.year, month: nowIst.month, day: nowIst.day, explicitDay: false };
}

/**
 * Parse `phrase` relative to `referenceNow` (the moment the candidate spoke,
 * typically the call's end time). Returns an absolute UTC Date, or null when the
 * phrase can't be confidently resolved or falls outside the safety guards.
 */
export function parseCallbackTime(phrase: string, referenceNow: Date): Date | null {
  if (!phrase || typeof phrase !== "string") return null;
  const text = phrase.toLowerCase().trim();
  if (!text) return null;

  // Relative durations first ("after 20 minutes", "in an hour") → now + duration,
  // same day. Must precede clock parsing so "20 minutes" isn't read as 8 PM.
  const relative = parseRelativeDuration(text, referenceNow);
  if (relative) {
    const leadMs = relative.getTime() - referenceNow.getTime();
    if (leadMs < MIN_LEAD_MS) return null; // e.g. "in 1 minute" — too soon
    if (leadMs > MAX_HORIZON_DAYS * 24 * 60 * 60_000) return null;
    return relative;
  }

  const nowIst = toIstParts(referenceNow);

  const time = parseTimeOfDay(text);
  const day = parseDay(text, nowIst);

  // Require at least SOME cue. If neither a day nor a time was found, bail.
  if (!time && !day.explicitDay) return null;

  const hour = time ? time.hour : DEFAULT_HOUR_WHEN_DAY_ONLY;
  const minute = time ? time.minute : 0;

  let { year, month, day: d } = day;
  let result = fromIst(year, month, d, hour, minute);

  // If the phrase gave only a time (no explicit day) and that time already
  // passed today, roll to tomorrow.
  if (!day.explicitDay && result.getTime() <= referenceNow.getTime() + MIN_LEAD_MS) {
    const next = addDays(year, month, d, 1);
    year = next.year;
    month = next.month;
    d = next.day;
    result = fromIst(year, month, d, hour, minute);
  }

  // Safety guards.
  const leadMs = result.getTime() - referenceNow.getTime();
  if (leadMs < MIN_LEAD_MS) return null; // in the past / too soon even after roll
  if (leadMs > MAX_HORIZON_DAYS * 24 * 60_000 * 60) return null; // absurdly far out

  // When we fell back to a default time (day given, no clock time), keep it
  // inside sane calling hours. An explicitly stated time is always honoured.
  if (!time) {
    const parts = toIstParts(result);
    if (parts.hour < 9 || parts.hour >= 21) {
      result = fromIst(parts.year, parts.month, parts.day, DEFAULT_HOUR_WHEN_DAY_ONLY, 0);
      if (result.getTime() - referenceNow.getTime() < MIN_LEAD_MS) return null;
    }
  }

  return result;
}
