// Client-side CSV preview/validation that MIRRORS the server's
// parseContactCsv (apps/server/src/utils/csv.ts). Keeping the two in sync means
// the on-screen preview reflects exactly what the backend will accept: same
// header rules (lowercased, requires `name` + `phone`, `email` optional), same
// outer-quote recovery, and the same Excel scientific-notation phone fix. This
// is a pre-flight check only — the server remains the source of truth.

export interface ContactRow {
  name: string;
  phone: string; // normalized to +91XXXXXXXXXX when valid, else the raw value
  email?: string;
  phoneValid: boolean; // true only when it's a valid Indian (+91) mobile
}

export interface CsvPreviewResult {
  ok: boolean;
  error?: string;
  columns: string[];
  rows: ContactRow[]; // rows with a name + phone present (valid OR bad-format)
  skipped: number; // data rows dropped for a missing name or phone
  invalidPhone: number; // rows whose phone isn't a valid +91 10-digit number
  totalData: number; // total data rows seen (excluding the header)
}

// Validate + normalize to the required Indian mobile format: +91 followed by a
// 10-digit number starting 6-9, no spaces (e.g. +916303639014). We accept a few
// loose inputs (missing +, leading 0, spaces/dashes) and tighten them — but a
// genuinely different country code (e.g. +1) is rejected, never auto-converted.
function normalizeIndianPhone(raw: string): { ok: boolean; value: string } {
  let s = raw.replace(/[\s\-()]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (/^\+91[6-9]\d{9}$/.test(s)) return { ok: true, value: s };
  if (/^91[6-9]\d{9}$/.test(s)) return { ok: true, value: "+" + s };
  if (/^0?[6-9]\d{9}$/.test(s)) return { ok: true, value: "+91" + s.replace(/^0/, "") };
  return { ok: false, value: raw.trim() };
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

export function parseContactCsv(text: string): CsvPreviewResult {
  // Strip a UTF-8 BOM that Excel prepends, then split into non-empty lines.
  const clean = text.replace(/^﻿/, "");
  let lines = clean.split(/\r?\n/).filter((l) => l.trim().length > 0);

  if (lines.length < 2) {
    return {
      ok: false,
      error: "CSV must have a header row and at least one data row.",
      columns: [],
      rows: [],
      skipped: 0,
      invalidPhone: 0,
      totalData: 0
    };
  }

  let headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/"/g, ""));

  // Recovery path: the user wrapped every row in outer quotes ("name,phone").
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
  const totalData = lines.length - 1;

  if (nameIdx === -1 || phoneIdx === -1) {
    return {
      ok: false,
      error: "CSV must contain 'name' and 'phone' columns.",
      columns: headers,
      rows: [],
      skipped: totalData,
      invalidPhone: 0,
      totalData
    };
  }

  const rows: ContactRow[] = [];
  let skipped = 0;
  let invalidPhone = 0;
  for (const line of lines.slice(1)) {
    const cols = parseCsvLine(line);
    const name = (cols[nameIdx] ?? "").trim();
    const rawPhone = normalizePhone(cols[phoneIdx] ?? "");
    const email = emailIdx >= 0 ? (cols[emailIdx] ?? "").trim() || undefined : undefined;
    if (name && rawPhone) {
      // Keep bad-format rows in the table (flagged) so the user can see and fix
      // exactly which numbers are wrong — don't silently drop them.
      const norm = normalizeIndianPhone(rawPhone);
      rows.push({ name, phone: norm.value, email, phoneValid: norm.ok });
      if (!norm.ok) invalidPhone++;
    } else {
      skipped++;
    }
  }

  if (rows.length === 0) {
    return {
      ok: false,
      error: "No valid rows found — every row is missing a name or phone.",
      columns: headers,
      rows,
      skipped,
      invalidPhone,
      totalData
    };
  }

  // Phone format is mandatory: any invalid (+91 10-digit) number blocks import.
  return { ok: invalidPhone === 0, columns: headers, rows, skipped, invalidPhone, totalData };
}
