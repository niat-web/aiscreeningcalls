import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { istInvoiceMonths, monthLabel, parseYearMonth, yearMonthKey } from "../utils/billing.js";
import { ensureInvoicePdf, InvoiceS3NotConfiguredError } from "../services/invoices/InvoicePdfService.js";
import { resolveS3Service } from "../services/storage/S3StorageService.js";

export const invoiceRoutes = Router();

// ─── GET /api/invoices ───────────────────────────────────────────────────────
// Lists one entry per IST calendar month from the org's signup month up to and
// INCLUDING last month (the current in-progress month is excluded). Newest
// first. Powers the Settings → Invoices page.
invoiceRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const org = await prisma.organization.findUnique({
      where: { id: orgId },
      select: { createdAt: true }
    });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }

    const months = istInvoiceMonths(org.createdAt).map(({ year, month }) => ({
      month: yearMonthKey(year, month),
      label: monthLabel(year, month)
    }));

    res.json({ invoices: months });
  })
);

// ─── GET /api/invoices/:month?mode=view|download ─────────────────────────────
// Generates (and stores in S3 as a blob) the invoice PDF for the org + month,
// then returns a presigned URL. `view` serves it inline (open in a new tab);
// `download` serves it as an attachment with a friendly filename.
invoiceRoutes.get(
  "/:month",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const parsed = parseYearMonth(String(req.params.month));
    if (!parsed) {
      res.status(400).json({ message: "Invalid month. Expected YYYY-MM." });
      return;
    }

    const mode = req.query.mode === "download" ? "download" : "view";

    try {
      const { url, filename, data } = await ensureInvoicePdf(orgId, parsed.year, parsed.month);

      const disposition =
        mode === "download"
          ? `attachment; filename="${filename}"`
          : `inline; filename="${filename}"`;

      const s3 = await resolveS3Service(orgId);
      const signed = s3
        ? await s3.getPresignedUrlFromBucketUrl(url, 3600, {
            responseContentDisposition: disposition,
            responseContentType: "application/pdf"
          })
        : null;

      if (!signed) {
        res.status(409).json({ message: "Could not sign the invoice URL. Check Settings → Storage." });
        return;
      }

      res.json({
        url: signed,
        filename,
        month: data.month,
        label: data.monthLabel,
        total: data.totalAmount,
        currency: data.currency
      });
    } catch (err) {
      if (err instanceof InvoiceS3NotConfiguredError) {
        res.status(409).json({
          message: "Invoices need AWS S3 storage. Configure it under Settings → Storage."
        });
        return;
      }
      throw err;
    }
  })
);
