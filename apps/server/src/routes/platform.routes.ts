import { Router } from "express";
import bcrypt from "bcryptjs";
import { z } from "zod";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export const platformRoutes = Router();

// ─── List every organization with usage stats ────────────────────────────────
platformRoutes.get(
  "/organizations",
  asyncHandler(async (_req, res) => {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [orgs, monthCalls] = await Promise.all([
      prisma.organization.findMany({
        orderBy: { createdAt: "desc" },
        include: { _count: { select: { users: true, agents: true } } }
      }),
      prisma.call.findMany({
        where: { startedAt: { gte: monthStart } },
        select: { organizationId: true, durationSeconds: true }
      })
    ]);

    // Aggregate this-month minutes per organization in one pass.
    const minutesByOrg = new Map<string, number>();
    for (const call of monthCalls) {
      const prev = minutesByOrg.get(call.organizationId) ?? 0;
      minutesByOrg.set(call.organizationId, prev + (call.durationSeconds ?? 0));
    }

    res.json(
      orgs.map((org) => ({
        id: org.id,
        name: org.name,
        slug: org.slug,
        plan: org.plan,
        status: org.status,
        createdAt: org.createdAt.toISOString(),
        limits: {
          maxAgents: org.maxAgents,
          maxSeats: org.maxSeats,
          monthlyMinuteLimit: org.monthlyMinuteLimit,
          maxConcurrentCalls: org.maxConcurrentCalls
        },
        usage: {
          seats: org._count.users,
          agents: org._count.agents,
          monthMinutes: Math.round((minutesByOrg.get(org.id) ?? 0) / 60)
        }
      }))
    );
  })
);

const VALID_PLANS = ["starter", "growth", "enterprise", "custom"];
const VALID_STATUSES = ["active", "suspended"];

// Custom plan: the admin enters a monthly budget and every quota is derived
// automatically at ₹5 / call-minute. Keep this in sync with the live preview
// in EditOrgModal (apps/web · PlatformPage.tsx).
const CUSTOM_RATE_PER_MIN = 5;
function deriveCustomQuota(monthlyBudget: number) {
  const minutes = Math.max(0, Math.floor(monthlyBudget / CUSTOM_RATE_PER_MIN));
  return {
    monthlyMinuteLimit: minutes,
    maxSeats: Math.max(1, Math.floor(minutes / 100)),
    maxAgents: Math.max(1, Math.floor(minutes / 250)),
    maxConcurrentCalls: Math.max(1, Math.floor(minutes / 800))
  };
}

// ─── Update an organization's plan / status / quotas ─────────────────────────
platformRoutes.patch(
  "/organizations/:orgId",
  asyncHandler(async (req, res) => {
    const orgId = String(req.params.orgId);
    const org = await prisma.organization.findUnique({ where: { id: orgId } });
    if (!org) {
      res.status(404).json({ message: "Organization not found." });
      return;
    }

    const body = req.body as Record<string, unknown>;
    const data: Record<string, unknown> = {};

    if (typeof body.plan === "string" && VALID_PLANS.includes(body.plan)) {
      data.plan = body.plan;
    }
    if (typeof body.status === "string" && VALID_STATUSES.includes(body.status)) {
      data.status = body.status;
    }

    if (data.plan === "custom" && body.monthlyBudget !== undefined) {
      // Custom plan — derive every quota from the entered monthly budget.
      const derived = deriveCustomQuota(Math.max(0, Number(body.monthlyBudget) || 0));
      data.maxAgents = derived.maxAgents;
      data.maxSeats = derived.maxSeats;
      data.monthlyMinuteLimit = derived.monthlyMinuteLimit;
      data.maxConcurrentCalls = derived.maxConcurrentCalls;
    } else {
      if (body.maxAgents !== undefined) data.maxAgents = Math.max(0, Number(body.maxAgents) || 0);
      if (body.maxSeats !== undefined) data.maxSeats = Math.max(1, Number(body.maxSeats) || 1);
      if (body.monthlyMinuteLimit !== undefined) {
        data.monthlyMinuteLimit = Math.max(0, Number(body.monthlyMinuteLimit) || 0);
      }
      if (body.maxConcurrentCalls !== undefined) {
        data.maxConcurrentCalls = Math.max(1, Number(body.maxConcurrentCalls) || 1);
      }
    }

    if (Object.keys(data).length === 0) {
      res.status(400).json({ message: "No valid fields to update." });
      return;
    }

    const updated = await prisma.organization.update({ where: { id: orgId }, data });

    res.json({
      id: updated.id,
      name: updated.name,
      plan: updated.plan,
      status: updated.status,
      limits: {
        maxAgents: updated.maxAgents,
        maxSeats: updated.maxSeats,
        monthlyMinuteLimit: updated.monthlyMinuteLimit,
        maxConcurrentCalls: updated.maxConcurrentCalls
      }
    });
  })
);

// ─── Platform administrators (super-admins) ──────────────────────────────────
// A super-admin has cross-org access to the whole platform. An org "admin"
// (role) only manages their own organization. Only an existing super-admin
// can promote or revoke another super-admin.
platformRoutes.get(
  "/admins",
  asyncHandler(async (_req, res) => {
    const admins = await prisma.user.findMany({
      where: { isPlatformAdmin: true },
      select: { id: true, name: true, email: true, organizationId: true, createdAt: true },
      orderBy: { createdAt: "asc" }
    });

    const orgIds = [...new Set(admins.map((a) => a.organizationId))];
    const orgs = await prisma.organization.findMany({
      where: { id: { in: orgIds } },
      select: { id: true, name: true }
    });
    const orgName = new Map(orgs.map((o) => [o.id, o.name]));

    res.json(
      admins.map((a) => ({
        id: a.id,
        name: a.name,
        email: a.email,
        organizationName: orgName.get(a.organizationId) ?? "—",
        createdAt: a.createdAt.toISOString()
      }))
    );
  })
);

platformRoutes.post(
  "/admins",
  asyncHandler(async (req, res) => {
    const { email } = req.body as { email?: string };
    if (!email || !email.trim()) {
      res.status(400).json({ message: "An email address is required." });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { email: email.toLowerCase().trim() }
    });
    if (!user) {
      res.status(404).json({ message: "No user found with that email address." });
      return;
    }
    if (user.isPlatformAdmin) {
      res.status(409).json({ message: "That user is already a super-admin." });
      return;
    }

    await prisma.user.update({
      where: { id: user.id },
      data: { isPlatformAdmin: true }
    });

    res.status(201).json({ id: user.id, name: user.name, email: user.email });
  })
);

// ─── Create a brand-new super-admin account directly ─────────────────────────
// Unlike POST /admins (which promotes an existing user), this creates the login
// from scratch. The new account joins the creating super-admin's organization
// and is flagged isPlatformAdmin so it has cross-org access immediately.
const createAdminSchema = z.object({
  name: z.string().trim().min(2),
  email: z.string().trim().email(),
  password: z.string().min(8)
});

platformRoutes.post(
  "/admins/create",
  asyncHandler(async (req, res) => {
    const parsed = createAdminSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: "A name, a valid email, and a password of at least 8 characters are required."
      });
      return;
    }
    const name = parsed.data.name;
    const email = parsed.data.email.toLowerCase();

    const existing = await prisma.user.findUnique({ where: { email }, select: { id: true } });
    if (existing) {
      res.status(409).json({
        message: "An account with this email already exists — use 'Add super-admin' to promote it instead."
      });
      return;
    }

    // The new super-admin joins the creating super-admin's organization.
    const creator = await prisma.user.findUnique({
      where: { id: req.auth!.userId },
      select: { organizationId: true }
    });
    if (!creator) {
      res.status(400).json({ message: "Could not resolve your organization." });
      return;
    }

    const passwordHash = await bcrypt.hash(parsed.data.password, 10);
    const user = await prisma.user.create({
      data: {
        organizationId: creator.organizationId,
        name,
        email,
        passwordHash,
        role: "admin",
        isPlatformAdmin: true
      },
      select: { id: true, name: true, email: true }
    });

    res.status(201).json(user);
  })
);

platformRoutes.delete(
  "/admins/:userId",
  asyncHandler(async (req, res) => {
    const userId = String(req.params.userId);

    if (userId === req.auth!.userId) {
      res.status(400).json({ message: "You cannot revoke your own super-admin access." });
      return;
    }

    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || !user.isPlatformAdmin) {
      res.status(404).json({ message: "Super-admin not found." });
      return;
    }

    await prisma.user.update({
      where: { id: userId },
      data: { isPlatformAdmin: false }
    });

    res.status(204).send();
  })
);
