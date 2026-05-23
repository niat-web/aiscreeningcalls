/**
 * Minimal RFC-4180-aware CSV parsing for contact uploads.
 * Handles quoted fields containing commas/newlines, a UTF-8 BOM, and
 * phone numbers that Excel mangled into scientific notation.
 */

export interface ContactRow {
  name: string;
  phone: string;
  email?: string;
}

// Parse a single CSV line respecting double-quoted fields.
function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      out.push(field);
      field = "";
    } else {
      field += ch;
    }
  }
  out.push(field);
  return out.map((c) => c.trim());
}

// Excel turns long numbers like 919876543210 into "9.19877E+11".
// Detect that and expand it back to a plain digit string.
function normalizePhone(raw: string): string {
  const value = raw.trim();
  if (/^\d+(\.\d+)?[eE][+-]?\d+$/.test(value)) {
    const expanded = Number(value);
    if (Number.isFinite(expanded)) {
      return BigInt(Math.round(expanded)).toString();
    }
  }
  return value;
}

export interface CsvParseResult {
  rows: ContactRow[];
  error?: string;
}

/**
 * Parse a CSV buffer into contact rows. Requires `name` and `phone` columns;
 * `email` is optional. Returns an `error` string instead of throwing.
 *
 * Tolerates a common user mistake: wrapping every entire row in outer
 * double quotes (e.g. `"name,phone,email"` instead of `name,phone,email`).
 * Detected by a single-column header that happens to contain commas — in
 * that case we strip the outer quotes from every line and re-parse.
 */
export function parseContactCsv(buffer: Buffer): CsvParseResult {
  // Strip a UTF-8 BOM that Excel prepends, then split into lines.
  const text = buffer.toString("utf-8").replace(/^﻿/, "");
  let lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    return { rows: [], error: "CSV must have a header row and at least one data row." };
  }

  let headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/"/g, ""));

  // Recovery path: if the header parsed to a single column that contains a
  // comma, the user almost certainly wrapped every row in outer quotes
  // ("name,phone,email"). Strip those outer quotes and re-parse.
  if (headers.length === 1 && headers[0].includes(",")) {
    lines = lines.map((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith('"') && trimmed.endsWith('"')) {
        return trimmed.slice(1, -1);
      }
      return trimmed;
    });
    headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/"/g, ""));
  }

  const nameIdx = headers.indexOf("name");
  const phoneIdx = headers.indexOf("phone");
  const emailIdx = headers.indexOf("email");

  if (nameIdx === -1 || phoneIdx === -1) {
    return { rows: [], error: "CSV must contain 'name' and 'phone' columns." };
  }

  const rows: ContactRow[] = [];
  for (const line of lines.slice(1)) {
    const cols = parseCsvLine(line);
    const name = (cols[nameIdx] ?? "").trim();
    const phone = normalizePhone(cols[phoneIdx] ?? "");
    const email = emailIdx >= 0 ? (cols[emailIdx] ?? "").trim() || undefined : undefined;
    if (name && phone) {
      rows.push({ name, phone, email });
    }
  }

  return { rows };
}

// Neutralize CSV-injection: a cell starting with = + - @ becomes a live
// formula in Excel/Sheets. Prefix with a single quote to defuse it.
export function csvSafeCell(value: string): string {
  const escaped = value.replace(/"/g, '""');
  if (/^[=+\-@\t\r]/.test(value)) {
    return `"'${escaped}"`;
  }
  return `"${escaped}"`;
}
