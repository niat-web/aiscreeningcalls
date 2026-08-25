import PDFDocument from "pdfkit";
import { prisma } from "../../db/prisma.js";
import { resolveS3Service } from "../storage/S3StorageService.js";
import { INVOICE_RATE_PER_MIN, istMonthRange, minutesFromSeconds, monthLabel, yearMonthKey } from "../../utils/billing.js";

// Server-side monthly invoice generation. Builds a per-organization usage
// statement for one calendar month, renders it to a PDF with pdfkit, and stores
// the PDF as a blob in the org's S3 bucket. Amounts use INVOICE_RATE_PER_MIN
// (₹4/min) — intentionally separate from the wallet rate.

export interface InvoiceLineItem {
  agentName: string;
  calls: number;
  minutes: number;
  amount: number;
}

export interface InvoiceData {
  orgName: string;
  orgSlug: string;
  plan: string;
  month: string; // "YYYY-MM"
  monthLabel: string; // "May 2026"
  invoiceNumber: string;
  issueDate: Date;
  periodStart: Date;
  periodEnd: Date; // exclusive (start of next month)
  ratePerMin: number;
  items: InvoiceLineItem[];
  totalCalls: number;
  totalMinutes: number;
  totalAmount: number;
  currency: string; // "INR"
}

/** Thrown when the org has no S3 storage configured, so the PDF blob cannot be stored. */
export class InvoiceS3NotConfiguredError extends Error {
  constructor() {
    super("S3 storage is not configured for this organization.");
    this.name = "InvoiceS3NotConfiguredError";
  }
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const MONTH_ABBR = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** PDF amounts use "Rs." — the core Helvetica font has no ₹ (U+20B9) glyph. */
function money(n: number): string {
  return `Rs. ${Math.round(n).toLocaleString("en-IN")}`;
}

/** "31 May 2026" in IST. */
function fmtIstDate(d: Date): string {
  const ist = new Date(d.getTime() + IST_OFFSET_MS);
  return `${ist.getUTCDate()} ${MONTH_ABBR[ist.getUTCMonth()]} ${ist.getUTCFullYear()}`;
}

/**
 * Gather one organization's usage for a single IST calendar month and shape it
 * into invoice data. Line items include only agents that had usage that month.
 */
export async function buildInvoiceData(orgId: string, year: number, month: number): Promise<InvoiceData> {
  const org = await prisma.organization.findUnique({
    where: { id: orgId },
    select: { name: true, slug: true, plan: true }
  });
  if (!org) throw new Error("Organization not found");

  const { start, end } = istMonthRange(year, month);

  const agents = await prisma.agent.findMany({
    where: { organizationId: orgId },
    select: { id: true, name: true }
  });

  const groups = agents.length
    ? await prisma.call.groupBy({
        by: ["agentId"],
        where: {
          organizationId: orgId,
          agentId: { in: agents.map((a) => a.id) },
          startedAt: { gte: start, lt: end }
        },
        _count: { _all: true },
        _sum: { durationSeconds: true }
      })
    : [];

  const byAgent = new Map<string, { calls: number; durationSeconds: number }>();
  for (const g of groups) {
    if (!g.agentId) continue;
    byAgent.set(g.agentId, { calls: g._count._all, durationSeconds: g._sum.durationSeconds ?? 0 });
  }

  const items: InvoiceLineItem[] = agents
    .map((a) => {
      const u = byAgent.get(a.id) ?? { calls: 0, durationSeconds: 0 };
      const minutes = Math.round(u.durationSeconds / 60);
      return { agentName: a.name, calls: u.calls, minutes, amount: minutes * INVOICE_RATE_PER_MIN };
    })
    .filter((i) => i.calls > 0 || i.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);

  const totalCalls = items.reduce((s, i) => s + i.calls, 0);
  // Billed total: convert the summed SECONDS once (the single rounding policy)
  // instead of summing per-agent rounded minutes — per-agent rows stay display
  // values, but the total line never drifts from what the wallet charges.
  let totalSeconds = 0;
  for (const u of byAgent.values()) totalSeconds += u.durationSeconds;
  const totalMinutes = minutesFromSeconds(totalSeconds);
  const totalAmount = totalMinutes * INVOICE_RATE_PER_MIN;

  const slugUpper = org.slug.replace(/[^a-z0-9]/gi, "").toUpperCase().slice(0, 10) || "ORG";
  const invoiceNumber = `INV-${slugUpper}-${year}${String(month + 1).padStart(2, "0")}`;

  return {
    orgName: org.name,
    orgSlug: org.slug,
    plan: org.plan,
    month: yearMonthKey(year, month),
    monthLabel: monthLabel(year, month),
    invoiceNumber,
    issueDate: new Date(end.getTime() - 1), // last instant of the billed month
    periodStart: start,
    periodEnd: end,
    ratePerMin: INVOICE_RATE_PER_MIN,
    items,
    totalCalls,
    totalMinutes,
    totalAmount,
    currency: "INR"
  };
}

// ─── PDF layout constants (A4, 50pt margins) ──────────────────────────────────
const PAGE_LEFT = 50;
const PAGE_RIGHT = 545; // 595.28 − 50
const COL_AGENT_X = 50;
const COL_CALLS_R = 360; // right edge of Calls column
const COL_MINS_R = 450; // right edge of Minutes column
const COL_AMOUNT_R = 545; // right edge of Amount column
const ACCENT = "#4f46e5";
const INK = "#111827";
const MUTED = "#6b7280";
const LINE = "#e5e7eb";

function drawInvoice(doc: PDFKit.PDFDocument, data: InvoiceData): void {
  // ── Header ───────────────────────────────────────────────────────────────
  doc.fillColor(ACCENT).font("Helvetica-Bold").fontSize(22).text("NxtDial AI", PAGE_LEFT, 50);
  doc.fillColor(MUTED).font("Helvetica").fontSize(9).text("AI Voice Screening Platform", PAGE_LEFT, 76);

  doc.fillColor(INK).font("Helvetica-Bold").fontSize(20).text("INVOICE", PAGE_LEFT, 50, { align: "right" });
  doc
    .fillColor(MUTED)
    .font("Helvetica")
    .fontSize(9)
    .text(`Invoice #: ${data.invoiceNumber}`, PAGE_LEFT, 78, { align: "right" })
    .text(`Issue date: ${fmtIstDate(data.issueDate)}`, { align: "right" })
    .text(`Billing period: ${data.monthLabel}`, { align: "right" });

  doc.moveTo(PAGE_LEFT, 110).lineTo(PAGE_RIGHT, 110).strokeColor(LINE).lineWidth(1).stroke();

  // ── Bill To ────────────────────────────────────────────────────────────────
  doc.fillColor(MUTED).font("Helvetica-Bold").fontSize(9).text("BILL TO", PAGE_LEFT, 126);
  doc.fillColor(INK).font("Helvetica-Bold").fontSize(13).text(data.orgName, PAGE_LEFT, 140);
  doc
    .fillColor(MUTED)
    .font("Helvetica")
    .fontSize(9)
    .text(`Workspace: ${data.orgSlug}`, PAGE_LEFT, 158)
    .text(`Plan: ${data.plan.charAt(0).toUpperCase() + data.plan.slice(1)}`);

  // ── Table header ─────────────────────────────────────────────────────────
  const headY = 196;
  doc.rect(PAGE_LEFT, headY, PAGE_RIGHT - PAGE_LEFT, 22).fill(ACCENT);
  doc.fillColor("#ffffff").font("Helvetica-Bold").fontSize(9);
  doc.text("AGENT", COL_AGENT_X + 8, headY + 7);
  doc.text("CALLS", COL_CALLS_R - 90, headY + 7, { width: 90, align: "right" });
  doc.text("MINUTES", COL_MINS_R - 90, headY + 7, { width: 90, align: "right" });
  doc.text("AMOUNT", COL_AMOUNT_R - 95 - 8, headY + 7, { width: 95, align: "right" });

  // ── Table rows ─────────────────────────────────────────────────────────────
  let y = headY + 22;
  doc.font("Helvetica").fontSize(10);
  if (data.items.length === 0) {
    doc.fillColor(MUTED).fontSize(10).text("No billable usage in this period.", COL_AGENT_X + 8, y + 10);
    y += 36;
  } else {
    data.items.forEach((item, idx) => {
      const rowH = 22;
      if (idx % 2 === 1) {
        doc.rect(PAGE_LEFT, y, PAGE_RIGHT - PAGE_LEFT, rowH).fill("#f9fafb");
      }
      doc.fillColor(INK).font("Helvetica").fontSize(10);
      doc.text(item.agentName, COL_AGENT_X + 8, y + 6, { width: COL_CALLS_R - 90 - (COL_AGENT_X + 8), ellipsis: true });
      doc.text(String(item.calls), COL_CALLS_R - 90, y + 6, { width: 90, align: "right" });
      doc.text(String(item.minutes), COL_MINS_R - 90, y + 6, { width: 90, align: "right" });
      doc.text(money(item.amount), COL_AMOUNT_R - 95 - 8, y + 6, { width: 95, align: "right" });
      y += rowH;
    });
  }

  doc.moveTo(PAGE_LEFT, y).lineTo(PAGE_RIGHT, y).strokeColor(LINE).lineWidth(1).stroke();

  // ── Totals ───────────────────────────────────────────────────────────────
  y += 14;
  doc.fillColor(MUTED).font("Helvetica").fontSize(10);
  doc.text(`Total calls: ${data.totalCalls.toLocaleString("en-IN")}`, COL_AGENT_X + 8, y);
  doc.text(`Total minutes: ${data.totalMinutes.toLocaleString("en-IN")}`, COL_AGENT_X + 8, y + 16);

  doc.fillColor(INK).font("Helvetica-Bold").fontSize(11).text("TOTAL", COL_MINS_R - 90, y + 4, { width: 90, align: "right" });
  doc
    .fillColor(ACCENT)
    .font("Helvetica-Bold")
    .fontSize(14)
    .text(money(data.totalAmount), COL_AMOUNT_R - 95 - 8, y, { width: 95, align: "right" });

  // ── Footer note ────────────────────────────────────────────────────────────
  const noteY = y + 60;
  doc
    .fillColor(MUTED)
    .font("Helvetica")
    .fontSize(8.5)
    .text(
      `Rate: Rs. ${data.ratePerMin} per minute. Amounts are computed from connected call minutes in ${data.monthLabel}. ` +
        "This statement is generated automatically by NxtDial AI.",
      PAGE_LEFT,
      noteY,
      { width: PAGE_RIGHT - PAGE_LEFT }
    );

  doc
    .fillColor(MUTED)
    .fontSize(8)
    .text(`Generated ${fmtIstDate(new Date())} · NxtDial AI`, PAGE_LEFT, 790, {
      width: PAGE_RIGHT - PAGE_LEFT,
      align: "center"
    });
}

/** Render invoice data to a PDF Buffer. */
export function renderInvoicePdf(data: InvoiceData): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    try {
      const doc = new PDFDocument({ size: "A4", margin: 50 });
      const chunks: Buffer[] = [];
      doc.on("data", (c: Buffer) => chunks.push(c));
      doc.on("end", () => resolve(Buffer.concat(chunks)));
      doc.on("error", reject);
      drawInvoice(doc, data);
      doc.end();
    } catch (err) {
      reject(err as Error);
    }
  });
}

/**
 * Build + render the invoice for one org/month and store it as a blob in S3 at
 * `invoices/{orgId}/{YYYY-MM}.pdf`. A CLOSED (fully past) month is immutable,
 * so an already-stored PDF is reused instead of re-rendering + re-uploading on
 * every view; the current in-progress month always regenerates so it reflects
 * live usage. Returns the stored bucket URL plus a download filename + the
 * data. Throws InvoiceS3NotConfiguredError when the org has no S3 storage.
 */
export async function ensureInvoicePdf(
  orgId: string,
  year: number,
  month: number
): Promise<{ url: string; filename: string; data: InvoiceData }> {
  const s3 = await resolveS3Service(orgId);
  if (!s3) throw new InvoiceS3NotConfiguredError();

  const data = await buildInvoiceData(orgId, year, month);
  const filename = `invoice-${data.orgSlug}-${data.month}.pdf`;
  const subKey = `invoices/${orgId}/${data.month}.pdf`;

  const monthIsClosed = istMonthRange(year, month).end.getTime() <= Date.now();
  if (monthIsClosed) {
    const existingUrl = await s3.objectExists(subKey);
    if (existingUrl) return { url: existingUrl, filename, data };
  }

  const buffer = await renderInvoicePdf(data);
  const url = await s3.uploadBuffer(subKey, buffer, "application/pdf");
  return { url, filename, data };
}
