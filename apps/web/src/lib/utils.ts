export function percent(value: number, total: number) {
  if (total === 0) {
    return 0;
  }

  return Math.round((value / total) * 100);
}

/**
 * Local date + time stamp used to name exported Google Sheets, e.g.
 * "2026-06-13 14:05". Date AND time so repeat exports never collide.
 */
export function exportStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/**
 * Format an ISO date-time string as an absolute, human-readable label using
 * the browser's locale + timezone. Falls back to the raw string if parsing
 * fails (so server-supplied "8m ago" relative strings still render).
 *
 * Example output: "23 May 2026, 10:53 PM"
 */
export function formatAbsoluteDateTime(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}

/**
 * Convert a 24-hour "HH:MM" string (e.g., "09:00", "21:30") into a 12-hour
 * AM/PM label (e.g., "9:00 AM", "9:30 PM"). Returns the input unchanged if
 * it doesn't match the HH:MM pattern.
 */
export function formatTime12h(hhmm: string): string {
  if (!hhmm) return "";
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return hhmm;
  let hour = parseInt(m[1], 10);
  const minute = m[2];
  if (Number.isNaN(hour) || hour < 0 || hour > 23) return hhmm;
  const period = hour >= 12 ? "PM" : "AM";
  hour = hour % 12;
  if (hour === 0) hour = 12;
  return `${hour}:${minute} ${period}`;
}
