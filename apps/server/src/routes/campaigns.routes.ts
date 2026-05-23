import { Router } from "express";
import multer from "multer";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import {
  mapCall,
  mapCampaign,
  mapCampaignSummary,
  mapStudent,
  type CampaignStudentCounts
} from "../utils/viewModels.js";
import { parseContactCsv, csvSafeCell } from "../utils/csv.js";
import { computeCallWindowDelay } from "../utils/callWindow.js";
import { callQueue } from "../queues/callQueue.js";
import { checkQuota } from "../utils/quota.js";
import type { CallJobData } from "../workers/callWorker.js";

export const campaignRoutes = Router();

// In-memory CSV upload (max 5 MB)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// ─── List campaigns ───────────────────────────────────────────────────────────
campaignRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? "50"), 10)));
    const skip = (page - 1) * limit;
    const search = String(req.query.search ?? "").trim();
    const status = String(req.query.status ?? "").trim();

    const where: Record<string, unknown> = { organizationId: orgId };
    if (status) where.status = status;
    if (search) {
      where.OR = [
        { name: { contains: search, mode: "insensitive" } },
        { fromNumber: { contains: search } }
      ];
    }

    const paginated =
      req.query.page !== undefined || req.query.limit !== undefined || !!search || !!status;

    // Step 1: fetch campaigns WITHOUT inlined students. Cheap.
    const [campaigns, total] = await Promise.all([
      prisma.campaign.findMany({
        where,
        include: { agent: true },
        orderBy: { createdAt: "desc" },
        ...(paginated ? { skip, take: limit } : {})
      }),
      prisma.campaign.count({ where })
    ]);

    // Step 2: aggregate student counts for the campaigns we're returning,
    // in ONE groupBy query rather than N×M serialization. This used to
    // include every student of every campaign in the payload — for an org
    // with 50 campaigns × 1000 students that was 50,000 student records
    // shipped per page request.
    const campaignIds = campaigns.map((c) => c.id);
    const grouped = campaignIds.length
      ? await prisma.student.groupBy({
          by: ["campaignId", "latestStatus"],
          where: { campaignId: { in: campaignIds } },
          _count: { _all: true }
        })
      : [];

    const countsByCampaign = new Map<string, CampaignStudentCounts>();
    for (const id of campaignIds) {
      countsByCampaign.set(id, { total: 0, completed: 0, failed: 0, pending: 0 });
    }
    for (const row of grouped) {
      const c = countsByCampaign.get(row.campaignId);
      if (!c) continue;
      const n = row._count._all;
      c.total += n;
      if (row.latestStatus === "completed") c.completed += n;
      else if (["failed", "no-answer", "busy"].includes(row.latestStatus)) c.failed += n;
    }
    for (const c of countsByCampaign.values()) {
      c.pending = Math.max(0, c.total - c.completed - c.failed);
    }

    const rows = campaigns.map((c) =>
      mapCampaignSummary(
        c,
        countsByCampaign.get(c.id) ?? { total: 0, completed: 0, failed: 0, pending: 0 }
      )
    );
    if (!paginated) {
      res.json(rows);
      return;
    }
    res.json({ rows, total, page, limit });
  })
);

// ─── Create campaign ──────────────────────────────────────────────────────────
campaignRoutes.post(
  "/",
  requireRoles(["admin"]),
  asyncHandler(async (req, res) => {
    const { name, agentId, telephonyProvider, fromNumber, maxRetries, retryDelayMinutes, callWindowStart, callWindowEnd, timezone } = req.body as Record<string, unknown>;

    if (!name || !agentId || !telephonyProvider || !fromNumber) {
      res.status(400).json({ message: "name, agentId, telephonyProvider, and fromNumber are required." });
      return;
    }

    const agent = await prisma.agent.findFirst({
      where: { id: String(agentId), organizationId: req.auth!.organizationId }
    });
    if (!agent) {
      res.status(404).json({ message: "Agent not found." });
      return;
    }

    const campaign = await prisma.campaign.create({
      data: {
        organizationId: req.auth!.organizationId,
        agentId: String(agentId),
        name: String(name),
        telephonyProvider: String(telephonyProvider).toLowerCase(),
        fromNumber: String(fromNumber),
        maxRetries: Number(maxRetries ?? 3),
        retryDelayMinutes: Number(retryDelayMinutes ?? 30),
        callWindowStart: String(callWindowStart ?? "09:00"),
        callWindowEnd: String(callWindowEnd ?? "21:00"),
        timezone: String(timezone ?? "Asia/Kolkata"),
        status: "draft"
      },
      include: { agent: true, students: true }
    });

    res.status(201).json(mapCampaign(campaign));
  })
);

// ─── Get single campaign ──────────────────────────────────────────────────────
campaignRoutes.get(
  "/:campaignId",
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: { agent: true, students: true }
    });

    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    res.json(mapCampaign(campaign));
  })
);

// ─── Update campaign ──────────────────────────────────────────────────────────
campaignRoutes.patch(
  "/:campaignId",
  requireRoles(["admin"]),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });

    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    if (campaign.status === "active") {
      res.status(400).json({ message: "Cannot edit an active campaign. Pause it first." });
      return;
    }

    const { name, telephonyProvider, fromNumber, maxRetries, retryDelayMinutes, callWindowStart, callWindowEnd, timezone } = req.body as Record<string, unknown>;

    const updated = await prisma.campaign.update({
      where: { id: campaignId },
      data: {
        ...(name ? { name: String(name) } : {}),
        ...(telephonyProvider ? { telephonyProvider: String(telephonyProvider).toLowerCase() } : {}),
        ...(fromNumber ? { fromNumber: String(fromNumber) } : {}),
        ...(maxRetries !== undefined ? { maxRetries: Number(maxRetries) } : {}),
        ...(retryDelayMinutes !== undefined ? { retryDelayMinutes: Number(retryDelayMinutes) } : {}),
        ...(callWindowStart ? { callWindowStart: String(callWindowStart) } : {}),
        ...(callWindowEnd ? { callWindowEnd: String(callWindowEnd) } : {}),
        ...(timezone ? { timezone: String(timezone) } : {})
      },
      include: { agent: true, students: true }
    });

    res.json(mapCampaign(updated));
  })
);

// ─── Delete campaign ──────────────────────────────────────────────────────────
campaignRoutes.delete(
  "/:campaignId",
  requireRoles(["admin"]),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });

    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    if (campaign.status === "active") {
      res.status(400).json({ message: "Cannot delete an active campaign. Pause it first." });
      return;
    }

    await prisma.campaign.delete({ where: { id: campaignId } });
    res.status(204).send();
  })
);

// ─── Start campaign ───────────────────────────────────────────────────────────
campaignRoutes.post(
  "/:campaignId/start",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);

    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: { students: true }
    });

    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    if (!["draft", "paused"].includes(campaign.status)) {
      res.status(400).json({ message: `Campaign cannot be started from '${campaign.status}' status.` });
      return;
    }

    const pendingStudents = campaign.students.filter((s) => s.latestStatus === "pending");

    if (pendingStudents.length === 0) {
      res.status(400).json({ message: "No pending students to call. Upload students first." });
      return;
    }

    // Hard stop: no campaign calls once the monthly minute allowance is used up.
    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    // Activate campaign
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: "active" } });

    // Respect the campaign's daily calling window: if we're outside it, hold
    // every job with a Bull delay until the window next opens.
    const windowResult = computeCallWindowDelay(
      campaign.callWindowStart,
      campaign.callWindowEnd,
      campaign.timezone
    );

    // Create a Call record and queue a job for each pending student
    let queued = 0;
    for (const student of pendingStudents) {
      const call = await prisma.call.create({
        data: {
          organizationId: req.auth!.organizationId,
          campaignId,
          studentId: student.id,
          agentId: campaign.agentId,
          targetName: student.name,
          targetPhone: student.phone,
          telephonyProvider: campaign.telephonyProvider,
          status: "queued",
          startedAt: new Date()
        }
      });

      const jobData: CallJobData = {
        callId: call.id,
        organizationId: req.auth!.organizationId,
        campaignId,
        studentId: student.id,
        agentId: campaign.agentId,
        to: student.phone,
        from: campaign.fromNumber,
        provider: campaign.telephonyProvider
      };

      await callQueue.add(jobData, {
        attempts: campaign.maxRetries,
        backoff: { type: "fixed", delay: campaign.retryDelayMinutes * 60 * 1000 },
        ...(windowResult.delayMs > 0 ? { delay: windowResult.delayMs } : {}),
        removeOnComplete: 100,
        removeOnFail: 200
      });

      queued++;
    }

    const message = windowResult.insideWindow
      ? `Campaign started. ${queued} call(s) queued.`
      : `Campaign started. ${queued} call(s) scheduled — dialing begins at ${windowResult.opensAt} ${campaign.timezone}.`;

    res.json({ message, queued, scheduledFor: windowResult.insideWindow ? null : windowResult.opensAt });
  })
);

// ─── Pause campaign ───────────────────────────────────────────────────────────
// Pause is per-campaign (DB flag). The worker checks campaign.status before
// each call; if "paused", the call is marked "paused" in DB and the worker
// moves on. We do NOT pause the global Bull queue — that would block every
// other batch and campaign sharing the same worker.
campaignRoutes.post(
  "/:campaignId/pause",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });

    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    if (campaign.status !== "active") {
      res.status(400).json({ message: "Only active campaigns can be paused." });
      return;
    }

    await prisma.campaign.update({ where: { id: campaignId }, data: { status: "paused" } });
    res.json({ message: "Campaign paused." });
  })
);

// ─── Resume campaign ──────────────────────────────────────────────────────────
// Resuming re-queues any calls that were marked "paused" by the worker while
// the campaign was paused.
campaignRoutes.post(
  "/:campaignId/resume",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const campaign = await prisma.campaign.findUnique({
      where: { id: campaignId },
      include: { students: true }
    });

    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    if (campaign.status !== "paused") {
      res.status(400).json({ message: "Only paused campaigns can be resumed." });
      return;
    }

    // Hard stop: don't resume dialing once the monthly minutes are used up.
    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    await prisma.campaign.update({ where: { id: campaignId }, data: { status: "active" } });

    // Re-queue calls that were skipped while this campaign was paused —
    // honoring the calling window just like a fresh start.
    const windowResult = computeCallWindowDelay(
      campaign.callWindowStart,
      campaign.callWindowEnd,
      campaign.timezone
    );

    const skipped = await prisma.call.findMany({
      where: { campaignId, status: "paused" }
    });
    let requeued = 0;
    for (const call of skipped) {
      const targetPhone = call.targetPhone;
      const agentId = call.agentId ?? campaign.agentId;
      if (!targetPhone || !agentId) continue;
      const jobData: CallJobData = {
        callId: call.id,
        organizationId: call.organizationId,
        campaignId: call.campaignId ?? undefined,
        studentId: call.studentId ?? undefined,
        agentId,
        to: targetPhone,
        from: campaign.fromNumber,
        provider: campaign.telephonyProvider
      };
      await prisma.call.update({ where: { id: call.id }, data: { status: "queued" } });
      await callQueue.add(jobData, {
        attempts: 3,
        backoff: { type: "fixed", delay: 5 * 60 * 1000 },
        ...(windowResult.delayMs > 0 ? { delay: windowResult.delayMs } : {}),
        removeOnComplete: 100,
        removeOnFail: 200
      });
      requeued++;
    }

    const message = windowResult.insideWindow
      ? `Campaign resumed. ${requeued} call(s) re-queued.`
      : `Campaign resumed. ${requeued} call(s) scheduled — dialing resumes at ${windowResult.opensAt} ${campaign.timezone}.`;

    res.json({ message });
  })
);

// ─── Manually retry failed / no-answer / busy / timeout calls ────────────────
// User-triggered "try the unreachable students again" pass. Repeatable. Skips
// already-completed calls. Honors the campaign's calling window — if "now" is
// outside the window, the retried jobs are scheduled with a delay until the
// window next opens. The 15-second inter-call gap still applies via the
// worker for any call with a campaignId.
campaignRoutes.post(
  "/:campaignId/retry",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });

    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    const retryable = await prisma.call.findMany({
      where: {
        campaignId,
        status: { in: ["failed", "no-answer", "busy", "timeout"] }
      },
      select: {
        id: true,
        organizationId: true,
        campaignId: true,
        agentId: true,
        targetPhone: true,
        studentId: true
      }
    });

    if (retryable.length === 0) {
      res
        .status(400)
        .json({ message: "Nothing to retry — no failed / no-answer / busy / timeout calls." });
      return;
    }

    if (campaign.status !== "active") {
      await prisma.campaign.update({ where: { id: campaignId }, data: { status: "active" } });
    }

    // Respect the calling window the same way /start does.
    const windowResult = computeCallWindowDelay(
      campaign.callWindowStart,
      campaign.callWindowEnd,
      campaign.timezone
    );

    let requeued = 0;
    for (const call of retryable) {
      const targetPhone = call.targetPhone;
      const agentId = call.agentId ?? campaign.agentId;
      if (!targetPhone || !agentId) continue;

      await prisma.call.update({
        where: { id: call.id },
        data: {
          status: "queued",
          subStatus: null,
          startedAt: new Date(),
          endedAt: null,
          errorMessage: null
        }
      });

      const jobData: CallJobData = {
        callId: call.id,
        organizationId: call.organizationId,
        campaignId: call.campaignId ?? undefined,
        studentId: call.studentId ?? undefined,
        agentId,
        to: targetPhone,
        from: campaign.fromNumber,
        provider: campaign.telephonyProvider
      };

      await callQueue.add(jobData, {
        attempts: campaign.maxRetries,
        backoff: { type: "fixed", delay: campaign.retryDelayMinutes * 60 * 1000 },
        ...(windowResult.delayMs > 0 ? { delay: windowResult.delayMs } : {}),
        removeOnComplete: 100,
        removeOnFail: 200
      });
      requeued++;
    }

    const message = windowResult.insideWindow
      ? `Retrying ${requeued} call(s).`
      : `Retrying ${requeued} call(s) — dialing resumes at ${windowResult.opensAt} ${campaign.timezone}.`;

    res.json({ message, requeued });
  })
);

// ─── Upload students (CSV or JSON) ────────────────────────────────────────────
campaignRoutes.post(
  "/:campaignId/students/upload",
  requireRoles(["admin", "manager", "recruiter"]),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);

    const campaign = await prisma.campaign.findUnique({ where: { id: campaignId } });
    if (!campaign || campaign.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Campaign not found." });
      return;
    }

    type StudentInput = { name: string; phone: string; email?: string };
    let studentsData: StudentInput[] = [];

    const file = (req as unknown as { file?: Express.Multer.File }).file;

    if (file) {
      const parsed = parseContactCsv(file.buffer);
      if (parsed.error) {
        res.status(400).json({ message: parsed.error });
        return;
      }
      studentsData = parsed.rows;
    } else {
      // Accept JSON body: { students: [{name, phone, email?}] }
      const body = req.body as { students?: StudentInput[] };
      if (!Array.isArray(body.students) || body.students.length === 0) {
        res.status(400).json({ message: "Provide a CSV file or JSON body with a 'students' array." });
        return;
      }
      studentsData = body.students;
    }

    if (studentsData.length === 0) {
      res.status(400).json({ message: "No valid students found in the upload." });
      return;
    }

    const created = await prisma.student.createMany({
      data: studentsData.map((s) => ({
        campaignId,
        name: s.name,
        phone: s.phone,
        email: s.email ?? null,
        latestStatus: "pending"
      }))
    });

    await prisma.campaign.update({
      where: { id: campaignId },
      data: { totalStudents: { increment: created.count } }
    });

    res.json({ message: `${created.count} student(s) uploaded successfully.`, count: created.count });
  })
);

// ─── Get students ─────────────────────────────────────────────────────────────
campaignRoutes.get(
  "/:campaignId/students",
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const students = await prisma.student.findMany({
      where: {
        campaignId,
        campaign: { organizationId: req.auth!.organizationId }
      },
      orderBy: { createdAt: "desc" }
    });
    res.json(students.map(mapStudent));
  })
);

// ─── Get calls ────────────────────────────────────────────────────────────────
campaignRoutes.get(
  "/:campaignId/calls",
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);
    const calls = await prisma.call.findMany({
      where: { campaignId, organizationId: req.auth!.organizationId },
      include: {
        student: true,
        campaign: true,
        agent: true,
        turns: { orderBy: { sequence: "asc" } }
      },
      orderBy: { startedAt: "desc" }
    });
    res.json(calls.map(mapCall));
  })
);

// ─── Export campaign data ─────────────────────────────────────────────────────
campaignRoutes.get(
  "/:campaignId/export",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const campaignId = String(req.params.campaignId);

    const calls = await prisma.call.findMany({
      where: { campaignId, organizationId: req.auth!.organizationId },
      include: {
        student: true,
        turns: { orderBy: { sequence: "asc" } }
      },
      orderBy: { startedAt: "desc" }
    });

    const rows = calls.map((call) => ({
      studentName: call.student?.name ?? "",
      phone: call.student?.phone ?? "",
      status: call.status,
      duration: String(call.durationSeconds ?? 0),
      startedAt: call.startedAt ? call.startedAt.toISOString() : "",
      summary: call.summaryText ?? "",
      transcript: call.turns.map((t) => `${t.speaker}: ${t.text}`).join(" | "),
      extractedData: call.extractedDataJson ? JSON.stringify(call.extractedDataJson) : ""
    }));

    const headers = ["studentName", "phone", "status", "duration", "startedAt", "summary", "transcript", "extractedData"];
    const csv = [
      headers.join(","),
      // csvSafeCell quotes/escapes and neutralizes CSV-injection (= + - @ prefixes).
      ...rows.map((r) =>
        headers.map((h) => csvSafeCell(String(r[h as keyof typeof r]))).join(",")
      )
    ].join("\n");

    res.setHeader("Content-Type", "text/csv");
    res.setHeader("Content-Disposition", `attachment; filename="campaign-${campaignId}.csv"`);
    res.send(csv);
  })
);
