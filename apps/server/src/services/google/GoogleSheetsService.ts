import { JWT } from "google-auth-library";
import { env } from "../../config/env.js";

// Scopes: create/edit spreadsheets + create the file & set sharing in Drive.
const SCOPES = [
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/drive"
];

interface ServiceAccountCreds {
  client_email: string;
  private_key: string;
}

let cachedClient: JWT | null = null;

/**
 * Build (and cache) a JWT auth client from the service-account JSON stored in
 * the GOOGLE_SERVICE_ACCOUNT_JSON env secret. Throws a clear error if it's
 * missing or malformed so the caller can surface a 500 with a useful message.
 */
function getClient(): JWT {
  if (cachedClient) return cachedClient;

  const raw = env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!raw) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON not configured for Google Sheets export");
  }

  let creds: ServiceAccountCreds;
  try {
    creds = JSON.parse(raw) as ServiceAccountCreds;
  } catch {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON");
  }
  if (!creds.client_email || !creds.private_key) {
    throw new Error("GOOGLE_SERVICE_ACCOUNT_JSON is missing client_email / private_key");
  }

  cachedClient = new JWT({
    email: creds.client_email,
    key: creds.private_key.replace(/\\n/g, "\n"),
    scopes: SCOPES
  });
  return cachedClient;
}

/**
 * Server-side Google Sheets export via a service account.
 *
 * A service account has no personal Drive, so it cannot create files in
 * "My Drive" (Google returns 403). We therefore create the spreadsheet inside a
 * SHARED DRIVE (env GOOGLE_SHEETS_SHARED_DRIVE_ID) where files are owned by the
 * drive, not the service account. The service account must be a member of that
 * Shared Drive (Content manager).
 *
 * Flow: Drive files.create (spreadsheet mime, parented to the Shared Drive) →
 * Sheets values.update (write the grid) → Drive permissions.create
 * (anyone-with-link can edit). Returns the shareable URL.
 */
export const googleSheetsService = {
  async createSheetWithData(
    title: string,
    values: string[][]
  ): Promise<{ url: string; spreadsheetId: string }> {
    const client = getClient();
    const sharedDriveId = env.GOOGLE_SHEETS_SHARED_DRIVE_ID;
    if (!sharedDriveId) {
      throw new Error("GOOGLE_SHEETS_SHARED_DRIVE_ID not configured for Google Sheets export");
    }

    // 1) Create the spreadsheet file INSIDE the Shared Drive (supportsAllDrives
    //    is required for shared-drive parents).
    const created = await client.request<{ id: string; webViewLink: string }>({
      url:
        "https://www.googleapis.com/drive/v3/files" +
        "?supportsAllDrives=true&fields=id,webViewLink",
      method: "POST",
      data: {
        name: title,
        mimeType: "application/vnd.google-apps.spreadsheet",
        parents: [sharedDriveId]
      }
    });
    const spreadsheetId = created.data.id;
    const url =
      created.data.webViewLink ||
      `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;

    // 2) A Drive-created spreadsheet has one default tab (name is locale-
    //    dependent, e.g. "Sheet1"). Read its real title so the write targets it.
    const meta = await client.request<{
      sheets?: Array<{ properties?: { title?: string } }>;
    }>({
      url: `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`,
      method: "GET"
    });
    const sheetTitle = meta.data.sheets?.[0]?.properties?.title || "Sheet1";

    // 3) Write the grid starting at A1 (RAW = verbatim).
    await client.request({
      url:
        `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}` +
        `/values/${encodeURIComponent(sheetTitle)}!A1?valueInputOption=RAW`,
      method: "PUT",
      data: { values }
    });

    // 4) Share: anyone with the link can EDIT. Best-effort — if the Workspace
    //    org policy blocks link-sharing, the sheet still exists in the Shared
    //    Drive (members can open it), so don't fail the whole export.
    try {
      await client.request({
        url:
          `https://www.googleapis.com/drive/v3/files/${spreadsheetId}/permissions` +
          `?supportsAllDrives=true`,
        method: "POST",
        data: { role: "writer", type: "anyone" }
      });
    } catch (e) {
      console.warn(
        "[GoogleSheets] anyone-with-link sharing was rejected (org policy?); " +
        "sheet created in the Shared Drive but not publicly shared:",
        (e as Error)?.message
      );
    }

    return { url, spreadsheetId };
  }
};
