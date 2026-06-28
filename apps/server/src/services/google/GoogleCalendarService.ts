import { JWT } from "google-auth-library";

/**
 * Google Calendar v3 client built from a per-org service-account JSON using
 * DOMAIN-WIDE DELEGATION: the JWT impersonates the host user (`subject`) so the
 * event is created on that user's real Workspace calendar (e.g. @nxtwave.in /
 * @nxtwave.co.in), with a Google Meet link and invited attendees.
 *
 * This mirrors the auth construction in GoogleSheetsService.ts (same `JWT` +
 * raw `client.request` style) — no extra dependency (`googleapis`) is needed.
 *
 * One-time admin setup (NOT code): the service account's Client ID must be
 * authorized for domain-wide delegation with scope
 * `https://www.googleapis.com/auth/calendar.events` in the Google Workspace
 * Admin console for each Workspace domain whose users are impersonated.
 */

const CALENDAR_SCOPES = ["https://www.googleapis.com/auth/calendar.events"];

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
  project_id?: string;
}

export interface CreateCalendarEventInput {
  /** Raw service-account JSON string (decrypted from IntegrationCredential). */
  serviceAccountJson: string;
  /** Workspace user to impersonate — the calendar owner / organizer. */
  hostEmail: string;
  summary: string;
  description?: string;
  /** RFC3339 start, e.g. "2026-06-25T15:00:00+05:30". */
  startIso: string;
  /** RFC3339 end. */
  endIso: string;
  timeZone?: string;
  /** Attendee emails (candidate, etc.). The host is added automatically. */
  attendeeEmails: string[];
  /** Idempotency key for the Meet conference create request. */
  requestId: string;
}

export interface CreateCalendarEventResult {
  eventId: string;
  htmlLink: string;
  meetLink: string;
}

/** Parse + validate a service-account JSON blob. Throws a clear error. */
export function parseServiceAccount(serviceAccountJson: string): ServiceAccountCreds {
  let creds: ServiceAccountCreds;
  try {
    creds = JSON.parse(serviceAccountJson) as ServiceAccountCreds;
  } catch {
    throw new Error("Service account is not valid JSON");
  }
  if (!creds.client_email || !creds.private_key) {
    throw new Error("Service account JSON is missing client_email / private_key");
  }
  return creds;
}

function buildDelegatedClient(creds: ServiceAccountCreds, hostEmail: string): JWT {
  return new JWT({
    email: creds.client_email,
    // Un-escape literal "\n" in the stored key, exactly like GoogleSheetsService.
    key: creds.private_key.replace(/\\n/g, "\n"),
    scopes: CALENDAR_SCOPES,
    subject: hostEmail // domain-wide delegation: act as the host user
  });
}

export const googleCalendarService = {
  /**
   * Create a calendar event with a Google Meet link on the host's primary
   * calendar and invite the attendees. Returns the event id + links.
   */
  async createEvent(input: CreateCalendarEventInput): Promise<CreateCalendarEventResult> {
    const creds = parseServiceAccount(input.serviceAccountJson);
    const client = buildDelegatedClient(creds, input.hostEmail);
    const timeZone = input.timeZone || "Asia/Kolkata";

    // De-dupe + drop blanks; never invite the host twice.
    const attendees = Array.from(
      new Set(
        input.attendeeEmails
          .map((e) => e.trim().toLowerCase())
          .filter((e) => e && e !== input.hostEmail.trim().toLowerCase())
      )
    ).map((email) => ({ email }));

    // conferenceDataVersion=1 (query param) is REQUIRED to actually attach a
    // Meet link; sendUpdates=all emails the invite to attendees.
    const res = await client.request<{
      id: string;
      htmlLink?: string;
      hangoutLink?: string;
      conferenceData?: { entryPoints?: Array<{ uri?: string }> };
    }>({
      url:
        "https://www.googleapis.com/calendar/v3/calendars/primary/events" +
        "?conferenceDataVersion=1&sendUpdates=all",
      method: "POST",
      data: {
        summary: input.summary,
        description: input.description ?? "",
        start: { dateTime: input.startIso, timeZone },
        end: { dateTime: input.endIso, timeZone },
        attendees,
        conferenceData: {
          createRequest: {
            requestId: input.requestId,
            conferenceSolutionKey: { type: "hangoutsMeet" }
          }
        }
      }
    });

    const eventId = res.data.id;
    const htmlLink = res.data.htmlLink ?? "";
    const meetLink =
      res.data.hangoutLink ??
      res.data.conferenceData?.entryPoints?.find((p) => p.uri)?.uri ??
      "";

    return { eventId, htmlLink, meetLink };
  },

  /**
   * Non-destructive connectivity check: build the delegated client for the host
   * and do a READ-ONLY call to the host's primary calendar. This verifies the
   * service-account key is valid, domain-wide delegation is authorized, and the
   * host can be impersonated — WITHOUT creating any event. Throws a clear error
   * (the Google API message) on any failure so the UI can show exactly what's
   * misconfigured.
   */
  async testConnection(input: { serviceAccountJson: string; hostEmail: string }): Promise<{ calendarId: string }> {
    const creds = parseServiceAccount(input.serviceAccountJson);
    const host = input.hostEmail.trim();
    if (!host) throw new Error("A host email is required to test the connection.");
    const client = buildDelegatedClient(creds, host);
    const res = await client.request<{ id?: string }>({
      url: "https://www.googleapis.com/calendar/v3/calendars/primary",
      method: "GET"
    });
    return { calendarId: res.data.id ?? "primary" };
  }
};
