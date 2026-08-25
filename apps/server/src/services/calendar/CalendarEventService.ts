import { randomUUID } from "node:crypto";
import { prisma } from "../../db/prisma.js";
import { decryptJson } from "../../utils/crypto.js";
import { buildCallVariables, interpolateVariables } from "../../utils/interpolate.js";
import { googleCalendarService } from "../google/GoogleCalendarService.js";

/**
 * High-level "create a Google Calendar event for a rated call" orchestrator.
 *
 * Triggered ~30s after a rating succeeds (calendarWorker) for agents that have
 * the Google Calendar tool enabled. It:
 *   1. loads the call + agent + rating,
 *   2. resolves the org's service-account credential (agent override → default),
 *   3. reads the candidate-confirmed slot from the rating's
 *      "Available Date" / "Available Time" cells,
 *   4. creates the event (Meet link + candidate invite) via domain-wide
 *      delegation on the host's calendar,
 *   5. writes the result onto Call.calendar* (idempotent — skips if already
 *      created).
 *
 * Never throws to the caller for "expected" misses (no slot, no host, no
 * credential): it records a `skipped`/`failed` calendarStatus and returns.
 */

const CALENDAR_PROVIDER = "google_calendar";
const IST_OFFSET_MIN = 330; // +05:30, fixed (India has no DST)

interface ServiceAccountBlob {
  serviceAccountJson?: string;
}

interface PersistedCell {
  value?: string;
}

/** Find a cell value by header, case-insensitively, from a persisted rating. */
function readCell(
  cells: Record<string, PersistedCell> | null,
  headers: string[],
  wanted: string
): string {
  if (!cells) return "";
  const header = headers.find((h) => h.trim().toLowerCase() === wanted.toLowerCase());
  if (!header) return "";
  const raw = cells[header]?.value ?? "";
  return typeof raw === "string" ? raw.trim() : "";
}

/** Extract a canonical YYYY-MM-DD from a cell value, or null. */
function parseDate(value: string): string | null {
  const m = /(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (!m) return null;
  const [, y, mo, d] = m;
  const month = Number(mo);
  const day = Number(d);
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return `${y}-${mo}-${d}`;
}

/** Parse a time cell into canonical "HH:MM" (24h), tolerant of am/pm forms. */
function parseTime(value: string): string | null {
  const v = value.trim().toLowerCase();
  // "15:00", "9:30", "15:00:00"
  let m = /^(\d{1,2}):(\d{2})(?::\d{2})?\s*(am|pm)?$/.exec(v);
  if (m) {
    let h = Number(m[1]);
    const min = Number(m[2]);
    const mer = m[3];
    if (min > 59) return null;
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
    if (h > 23) return null;
    return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
  }
  // "3 pm", "11 am"
  m = /^(\d{1,2})\s*(am|pm)$/.exec(v);
  if (m) {
    let h = Number(m[1]);
    const mer = m[2];
    if (mer === "pm" && h < 12) h += 12;
    if (mer === "am" && h === 12) h = 0;
    if (h > 23) return null;
    return `${String(h).padStart(2, "0")}:00`;
  }
  return null;
}

/** Format a UTC instant as an IST RFC3339 string ("...+05:30"). */
function formatIstRfc3339(d: Date): string {
  const ist = new Date(d.getTime() + IST_OFFSET_MIN * 60_000);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(ist.getUTCDate()).padStart(2, "0");
  const hh = String(ist.getUTCHours()).padStart(2, "0");
  const mi = String(ist.getUTCMinutes()).padStart(2, "0");
  const ss = String(ist.getUTCSeconds()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}:${ss}+05:30`;
}

async function markCall(
  callId: string,
  data: { calendarStatus: string; calendarEventId?: string | null; calendarEventUrl?: string | null; calendarError?: string | null }
): Promise<void> {
  try {
    await prisma.call.update({ where: { id: callId }, data });
  } catch (err) {
    console.error(`[CalendarEvent] Failed to write calendar status for call ${callId}:`, (err as Error).message);
  }
}

export const calendarEventService = {
  async createEventForCall(callId: string): Promise<{ status: "created" | "skipped" | "failed"; reason?: string }> {
    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: { agent: true, student: true, rating: true }
    });

    if (!call) return { status: "failed", reason: "call not found" };
    // Idempotency: a re-rate can re-enqueue this job; never create twice.
    if (call.calendarStatus === "created") return { status: "skipped", reason: "event already created" };

    const agent = call.agent as unknown as
      | {
          calendarEnabled?: boolean;
          calendarCredentialId?: string | null;
          calendarHostEmail?: string | null;
          calendarEventName?: string | null;
          calendarEventDurationMinutes?: number | null;
        }
      | null;

    if (!agent?.calendarEnabled) return { status: "skipped", reason: "calendar tool not enabled for agent" };

    const hostEmail = (agent.calendarHostEmail ?? "").trim();
    if (!hostEmail) {
      await markCall(callId, { calendarStatus: "skipped", calendarError: "No host email configured on the agent." });
      return { status: "skipped", reason: "no host email" };
    }

    // ─── Resolve the service-account credential (agent override → org default) ─
    let credential = null as Awaited<ReturnType<typeof prisma.integrationCredential.findFirst>>;
    if (agent.calendarCredentialId) {
      credential = await prisma.integrationCredential.findUnique({ where: { id: agent.calendarCredentialId } });
      if (credential && credential.organizationId !== call.organizationId) credential = null;
    }
    if (!credential) {
      credential =
        (await prisma.integrationCredential.findFirst({
          where: { organizationId: call.organizationId, provider: CALENDAR_PROVIDER, isDefault: true }
        })) ??
        (await prisma.integrationCredential.findFirst({
          where: { organizationId: call.organizationId, provider: CALENDAR_PROVIDER }
        }));
    }
    if (!credential) {
      await markCall(callId, { calendarStatus: "skipped", calendarError: "No Google Calendar credential configured." });
      return { status: "skipped", reason: "no credential" };
    }

    const blob = decryptJson<ServiceAccountBlob>(credential.credentialsEncrypted);
    const serviceAccountJson = blob?.serviceAccountJson ?? "";
    if (!serviceAccountJson) {
      await markCall(callId, { calendarStatus: "failed", calendarError: "Credential could not be decrypted." });
      return { status: "failed", reason: "credential decrypt failed" };
    }

    // ─── Read the candidate-confirmed slot from the rating cells ──────────────
    const cells = (call.rating?.cells ?? null) as Record<string, PersistedCell> | null;
    const headers = call.rating?.columnHeaders ?? [];
    const dateRaw = readCell(cells, headers, "Available Date");
    const timeRaw = readCell(cells, headers, "Available Time");
    const dateStr = parseDate(dateRaw);
    const timeStr = parseTime(timeRaw);

    if (!dateStr || !timeStr) {
      await markCall(callId, {
        calendarStatus: "skipped",
        calendarError: `No clear date/time captured (date="${dateRaw}", time="${timeRaw}").`
      });
      return { status: "skipped", reason: "no parseable date/time" };
    }

    const startIso = `${dateStr}T${timeStr}:00+05:30`;
    const startMs = Date.parse(startIso);
    if (Number.isNaN(startMs)) {
      await markCall(callId, { calendarStatus: "skipped", calendarError: `Could not build a valid start time from ${startIso}.` });
      return { status: "skipped", reason: "invalid start time" };
    }
    const durationMin = Math.max(5, Math.round(agent.calendarEventDurationMinutes ?? 30));
    const endIso = formatIstRfc3339(new Date(startMs + durationMin * 60_000));

    // ─── Build event details (interpolate {name}/{role}/… in the title) ───────
    const candidateName = call.student?.name ?? call.targetName ?? "Candidate";
    const candidateEmail = ((call.student as unknown as { email?: string })?.email ?? call.targetEmail ?? "").trim();
    const vars = buildCallVariables(call);
    const titleTemplate = (agent.calendarEventName ?? "").trim() || "Interview with {name}";
    const summary = interpolateVariables(titleTemplate, vars).text;
    const description =
      `Auto-scheduled from the screening call with ${candidateName}.` +
      (candidateEmail ? `\nCandidate: ${candidateEmail}` : "") +
      (call.rating?.remarks ? `\n\nNotes: ${call.rating.remarks}` : "");

    const attendeeEmails: string[] = [];
    if (candidateEmail) attendeeEmails.push(candidateEmail);

    try {
      const result = await googleCalendarService.createEvent({
        serviceAccountJson,
        hostEmail,
        summary,
        description,
        startIso,
        endIso,
        attendeeEmails,
        requestId: `nxtdial-${callId}-${randomUUID()}`
      });

      await markCall(callId, {
        calendarStatus: "created",
        calendarEventId: result.eventId,
        calendarEventUrl: result.meetLink || result.htmlLink || null,
        calendarError: null
      });
      console.log(`[CalendarEvent] Created event for call ${callId} on ${hostEmail} @ ${startIso} (Meet: ${result.meetLink || "n/a"})`);
      return { status: "created" };
    } catch (err) {
      const msg = (err as Error).message;
      console.error(`[CalendarEvent] Failed to create event for call ${callId}:`, msg);
      await markCall(callId, { calendarStatus: "failed", calendarError: msg.slice(0, 500) });
      return { status: "failed", reason: msg };
    }
  }
};
