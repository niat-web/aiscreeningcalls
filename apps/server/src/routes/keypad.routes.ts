import { Router } from "express";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { requireRoles } from "../middleware/auth.middleware.js";

export const keypadRoutes = Router();

keypadRoutes.get(
  "/responses",
  asyncHandler(async (req, res) => {
    const organizationId = req.auth!.organizationId;
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 100));
    const page = Math.max(1, Number(req.query.page) || 1);

    const [rows, total, actionRows] = await Promise.all([
      prisma.keypadResponse.findMany({
        where: { organizationId },
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit
      }),
      prisma.keypadResponse.count({ where: { organizationId } }),
      prisma.keypadResponse.findMany({ where: { organizationId }, select: { action: true }, take: 2000 })
    ]);

    const summary: Record<string, number> = {};
    for (const row of actionRows) summary[row.action] = (summary[row.action] ?? 0) + 1;

    res.json({
      rows: rows.map((row) => ({
        id: row.id,
        phone: row.phone,
        digit: row.digit,
        action: row.action,
        label: row.label ?? "",
        callId: row.callId ?? null,
        createdAt: row.createdAt.toISOString()
      })),
      total,
      page,
      limit,
      summary
    });
  })
);

keypadRoutes.get(
  "/suppressions",
  asyncHandler(async (req, res) => {
    const rows = await prisma.callSuppression.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }]
      },
      orderBy: { createdAt: "desc" },
      take: 500
    });

    res.json({
      rows: rows.map((row) => ({
        id: row.id,
        phone: row.phone,
        reason: row.reason,
        expiresAt: row.expiresAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString()
      }))
    });
  })
);

keypadRoutes.delete(
  "/suppressions/:id",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    await prisma.callSuppression.deleteMany({
      where: { id: String(req.params.id), organizationId: req.auth!.organizationId }
    });
    res.json({ ok: true });
  })
);
