import { Router } from "express";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mapCall, summarizeTranscript } from "../utils/viewModels.js";
import { enqueueCallJob } from "../queues/callQueue.js";
import { removeCallJob, hangupCall } from "../utils/callControl.js";
import { checkQuota } from "../utils/quota.js";
import { resolveS3Service } from "../services/storage/S3StorageService.js";
import type { CallJobData } from "../workers/callWorker.js";

export const callRoutes = Router();

// ─── Recording presigned URL ────────────────────────────────────────────────
// Returns a short-lived pre-signed S3 URL for the call's recording so the
// browser can play it without the bucket being public. The stored URL on
// Call.recordingUrl is the raw bucket URL (private 403 from browser); we
// resign per-request so the bucket never has to be opened up.
callRoutes.get(
  "/:callId/recording-url",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);
    const call = await prisma.call.findUnique({
      where: { id: callId },
      select: { organizationId: true, recordingUrl: true }
    });
    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }
    if (!call.recordingUrl) {
      res.status(404).json({ message: "This call has no recording." });
      return;
    }
    const s3 = await resolveS3Service(call.organizationId);
    if (!s3) {
      res.status(503).json({ message: "Storage is not configured for this org." });
      return;
    }
    const url = await s3.getPresignedUrlFromBucketUrl(call.recordingUrl);
    if (!url) {
      res.status(500).json({ message: "Could not generate playable URL." });
      return;
    }
    res.json({ url, expiresInSeconds: 3600 });
  })
);

callRoutes.get(
  "/",
  asyncHandler(async (req, res) => {
    const orgId = req.auth!.organizationId;
    const page = Math.max(1, parseInt(String(req.query.page ?? "1"), 10));
    const limit = Math.min(200, Math.max(1, parseInt(String(req.query.limit ?? "50"), 10)));
    const skip = (page - 1) * limit;
    const search = String(req.query.search ?? "").trim().toLowerCase();
    const status = String(req.query.status ?? "").trim();
    const provider = String(req.query.provider ?? "").trim();

    const where: Record<string, unknown> = { organizationId: orgId };
    if (status) where.status = status;
    if (provider) where.telephonyProvider = provider;

    // Search runs against call ID prefix, target/student phone, and target
    // name. For free-text search we OR across the indexable fields; the
    // candidate-name search is post-filtered after mapCall because Student
    // joins make it expensive to query inline.
    if (search) {
      const or: Record<string, unknown>[] = [
        { id: { startsWith: search } },
        { providerCallId: { contains: search, mode: "insensitive" } },
        { targetPhone: { contains: search } },
        { targetName: { contains: search, mode: "insensitive" } }
      ];
      // F3: also search the call's transcript and summary text, so a recruiter
      // can find "everyone who mentioned Kubernetes" rather than only by
      // name/phone. Gate these on a search term of >= 3 chars: a 1-2 char term
      // (e.g. "a", "hi") matches nearly every transcript, returning the whole
      // table and forcing a slow full-text scan. Short terms stay on the cheap
      // name/phone/id fields only.
      if (search.length >= 3) {
        or.push(
          { transcriptText: { contains: search, mode: "insensitive" } },
          { summaryText: { contains: search, mode: "insensitive" } }
        );
      }
      where.OR = or;
    }

    // Run rows + counts in parallel so the stat cards (Total / Completed /
    // Failed / Avg Duration) stay accurate against the FULL filtered set
    // instead of the visible page.
    const [calls, total, completedCount, failedCount, durationAgg] = await Promise.all([
      prisma.call.findMany({
        where,
        // Intentionally NO `turns` join here — the list cards don't render
        // transcripts. The detail / right-panel use GET /api/calls/:id which
        // does include turns. Dropping this cut the wire payload from
        // ~400 KB to ~40 KB and the query time from ~3 s to ~300 ms.
        include: {
          student: true,
          campaign: true,
          agent: true
        },
        orderBy: { startedAt: "desc" },
        skip,
        take: limit
      }),
      prisma.call.count({ where }),
      prisma.call.count({ where: { ...where, status: "completed" } }),
      prisma.call.count({
        where: { ...where, status: { in: ["failed", "no-answer", "busy"] } }
      }),
      prisma.call.aggregate({
        where: { ...where, durationSeconds: { gt: 0 } },
        _avg: { durationSeconds: true }
      })
    ]);

    res.json({
      rows: calls.map(mapCall),
      total,
      page,
      limit,
      stats: {
        total,
        completedCount,
        failedCount,
        avgDurationSeconds: Math.round(durationAgg._avg.durationSeconds ?? 0)
      }
    });
  })
);

callRoutes.get(
  "/:callId",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: {
        student: true,
        campaign: true,
        agent: true,
        turns: {
          orderBy: { sequence: "asc" }
        }
      }
    });

    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }

    res.json(mapCall(call));
  })
);

callRoutes.get(
  "/:callId/transcript",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: {
        turns: {
          orderBy: { sequence: "asc" }
        }
      }
    });

    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }

    res.json({
      transcriptText: call.transcriptText ?? summarizeTranscript(call.turns),
      turns: call.turns
    });
  })
);

// Fixed: return actual recording URL from DB
callRoutes.get(
  "/:callId/recording",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    const call = await prisma.call.findUnique({
      where: { id: callId },
      select: { id: true, organizationId: true, recordingUrl: true }
    });

    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }

    res.json({ url: call.recordingUrl ?? null, callId });
  })
);

callRoutes.get(
  "/:callId/turns",
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    const turns = await prisma.callTurn.findMany({
      where: {
        callId,
        call: {
          organizationId: req.auth!.organizationId
        }
      },
      orderBy: { sequence: "asc" }
    });

    res.json(turns);
  })
);

// Fixed: actually re-queue the call through Bull
callRoutes.post(
  "/:callId/redeliver-webhook",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    const call = await prisma.call.findUnique({
      where: { id: callId },
      include: { student: true }
    });

    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }

    if (!call.agentId) {
      res.status(400).json({ message: "Call has no agent assigned — cannot retry." });
      return;
    }

    // Hard stop: no retries once the monthly minute allowance is used up.
    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    // Find a from-number for this provider
    const fromNumber = await prisma.phoneNumber.findFirst({
      where: {
        organizationId: call.organizationId,
        provider: call.telephonyProvider,
        isActive: true
      },
      orderBy: { isDefaultOutbound: "desc" }
    });

    if (!fromNumber) {
      res.status(400).json({ message: `No active ${call.telephonyProvider} number found.` });
      return;
    }

    // Reset call status
    await prisma.call.update({
      where: { id: callId },
      data: { status: "queued", errorMessage: null, errorCode: null, endedAt: null, durationSeconds: null }
    });

    const jobData: CallJobData = {
      callId: call.id,
      organizationId: call.organizationId,
      campaignId: call.campaignId ?? undefined,
      studentId: call.studentId ?? undefined,
      agentId: call.agentId,
      to: call.student?.phone ?? call.targetPhone ?? "",
      from: fromNumber.phoneNumber,
      provider: call.telephonyProvider
    };

    // Use the deterministic-id enqueue so re-delivering twice (or overlapping a
    // batch/campaign retry for the same call) can't stack two dial jobs.
    await enqueueCallJob(jobData, {
      attempts: 1,
      removeOnComplete: 100,
      removeOnFail: 200
    });

    res.json({ message: `Call ${callId} re-queued successfully.` });
  })
);

// ─── Cancel a single call ─────────────────────────────────────────────────────
// Per-call kill switch:
//   - queued / pending / paused → drop its Bull job so it never dials, mark it
//     "canceled".
//   - ringing / in-progress with a providerCallId → hang up the live PSTN leg
//     via the provider and mark subStatus "cancel-requested" (the status
//     webhook finalizes the call's status). This is the first caller of
//     PlivoProvider.hangupCall, which previously had no callers — agent-ended
//     and queued calls could keep a phone line up / billing.
callRoutes.post(
  "/:callId/cancel",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const callId = String(req.params.callId);

    const call = await prisma.call.findUnique({
      where: { id: callId },
      select: {
        organizationId: true,
        agentId: true,
        status: true,
        telephonyProvider: true,
        providerCallId: true
      }
    });

    if (!call || call.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Call not found." });
      return;
    }

    // Already-settled calls have nothing to cancel.
    if (["completed", "failed", "no-answer", "busy", "canceled", "silence-timeout", "timeout"].includes(call.status)) {
      res.status(400).json({ message: `Call is already '${call.status}' — nothing to cancel.` });
      return;
    }

    // Not-yet-dialed → drop the job and mark canceled.
    if (["queued", "pending", "paused"].includes(call.status)) {
      await removeCallJob(callId);
      await prisma.call.update({
        where: { id: callId },
        data: { status: "canceled", endedAt: new Date() }
      });
      res.json({ message: "Call canceled.", action: "dequeued" });
      return;
    }

    // Live (ringing / in-progress) → hang up the PSTN leg. The status webhook
    // finalizes the call; we just flag the intent so the UI shows it.
    if (call.providerCallId) {
      await prisma.call.update({
        where: { id: callId },
        data: { subStatus: "cancel-requested" }
      });
      await hangupCall({
        organizationId: call.organizationId,
        agentId: call.agentId,
        provider: call.telephonyProvider,
        providerCallId: call.providerCallId
      });
      res.json({ message: "Hangup requested.", action: "hangup" });
      return;
    }

    // Ringing/in-progress but no providerCallId yet — best we can do is flag it;
    // the worker's idempotency guard / webhook will settle it.
    await prisma.call.update({
      where: { id: callId },
      data: { subStatus: "cancel-requested" }
    });
    res.json({ message: "Cancel requested.", action: "flagged" });
  })
);
