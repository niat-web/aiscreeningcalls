/**
 * Recordings page backend.
 * Returns the org's calls that have a `recordingUrl` set, joined with
 * agent + student so the UI can render a flat table without N+1 queries.
 *
 * Mounted at /api/recordings (see app.ts).
 */

import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { formatDuration, formatRelativeTime } from "../utils/viewModels.js";

export const recordingsRoutes = Router();

recordingsRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? "50"), 10)));
    const skip = (page - 1) * limit;
    const search = String(req.query.search ?? "").trim().toLowerCase();

    const where = {
      organizationId: orgId,
      recordingUrl: { not: null }
    } as const;

    const [total, rows] = await Promise.all([
      prisma.call.count({ where }),
      prisma.call.findMany({
        where,
        orderBy: { startedAt: "desc" },
        skip,
        take: limit,
        include: {
          agent: { select: { name: true } },
          student: { select: { name: true, phone: true } }
        }
      })
    ]);

    let items = rows.map((c) => ({
      id: c.id,
      date: formatRelativeTime(c.startedAt ?? c.createdAt),
      candidate: c.student?.name ?? c.targetName ?? "—",
      phone: c.student?.phone ?? c.targetPhone ?? "—",
      source: c.telephonyProvider ?? "—",
      agent: c.agent?.name ?? "—",
      duration: formatDuration(c.durationSeconds),
      durationSeconds: c.durationSeconds ?? 0,
      status: c.status,
      // The stored URL is the raw private S3 URL — copyable for sharing, but
      // not playable without a presigned URL. Frontend hits the dedicated
      // /api/calls/:id/recording-url endpoint to get a playable signed link.
      recordingUrl: c.recordingUrl,
      startedAt: c.startedAt
    }));

    if (search) {
      const q = search;
      items = items.filter(
        (i) =>
          i.candidate.toLowerCase().includes(q) ||
          i.phone.toLowerCase().includes(q) ||
          i.agent.toLowerCase().includes(q) ||
          i.id.toLowerCase().includes(q)
      );
    }

    res.json({ rows: items, total, page, limit });
  })
);
