import { Router } from "express";
import multer from "multer";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mapBatch, mapCall } from "../utils/viewModels.js";
import { parseContactCsv } from "../utils/csv.js";
import { callQueue } from "../queues/callQueue.js";
import { checkQuota } from "../utils/quota.js";
import type { CallJobData } from "../workers/callWorker.js";

export const batchRoutes = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

interface BatchCounts {
  processedItems: number;
  successCount: number;
  failedCount: number;
}

function emptyCounts(): BatchCounts {
  return { processedItems: 0, successCount: 0, failedCount: 0 };
}

// Fold a (status, count) pair into batch progress counters.
function applyStatus(counts: BatchCounts, status: string, n: number) {
  if (status === "completed") {
    counts.successCount += n;
    counts.processedItems += n;
  } else if (status === "failed" || status === "no-answer") {
    counts.failedCount += n;
    counts.processedItems += n;
  }
}

// Live progress counters per batch, derived from the Call table (the worker
// does not maintain the stored columns). One grouped query for the whole org.
async function computeAllBatchCounts(organizationId: string): Promise<Map<string, BatchCounts>> {
  const grouped = await prisma.call.groupBy({
    by: ["batchId", "status"],
    where: { organizationId, batchId: { not: null } },
    _count: { _all: true }
  });
  const map = new Map<string, BatchCounts>();
  for (const row of grouped) {
    if (!row.batchId) continue;
    const counts = map.get(row.batchId) ?? emptyCounts();
    applyStatus(counts, row.status, row._count._all);
    map.set(row.batchId, counts);
  }
  return map;
}

async function computeOneBatchCounts(batchId: string): Promise<BatchCounts> {
  const grouped = await prisma.call.groupBy({
    by: ["status"],
    where: { batchId },
    _count: { _all: true }
  });
  const counts = emptyCounts();
  for (const row of grouped) {
    applyStatus(counts, row.status, row._count._all);
  }
  return counts;
}

// ─── List batches ─────────────────────────────────────────────────────────────
batchRoutes.get(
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

    const paginated = req.query.page !== undefined || req.query.limit !== undefined || !!search || !!status;

    const [batches, total, agents] = await Promise.all([
      prisma.batch.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...(paginated ? { skip, take: limit } : {})
      }),
      prisma.batch.count({ where }),
      prisma.agent.findMany({
        where: { organizationId: orgId },
        select: { id: true, name: true }
      })
    ]);

    const agentNames = new Map(agents.map((a) => [a.id, a.name]));
    const countsByBatch = await computeAllBatchCounts(orgId);
    const rows = batches.map((b) => mapBatch(b, agentNames.get(b.agentId), countsByBatch.get(b.id)));

    // Back-compat: legacy callers without ?page= get a plain array.
    if (!paginated) {
      res.json(rows);
      return;
    }
    res.json({ rows, total, page, limit });
  })
);

// ─── Create batch ─────────────────────────────────────────────────────────────
batchRoutes.post(
  "/",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const { name, agentId, telephonyProvider, fromNumber } = req.body as Record<string, unknown>;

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

    const batch = await prisma.batch.create({
      data: {
        organizationId: req.auth!.organizationId,
        agentId: String(agentId),
        name: String(name),
        telephonyProvider: String(telephonyProvider).toLowerCase(),
        fromNumber: String(fromNumber),
        status: "draft"
      }
    });

    res.status(201).json(mapBatch(batch, agent.name));
  })
);

// ─── Get single batch ─────────────────────────────────────────────────────────
batchRoutes.get(
  "/:batchId",
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    const agent = await prisma.agent.findFirst({
      where: { id: batch.agentId, organizationId: req.auth!.organizationId },
      select: { name: true }
    });

    const counts = await computeOneBatchCounts(batch.id);
    res.json(mapBatch(batch, agent?.name, counts));
  })
);

// ─── Update batch ─────────────────────────────────────────────────────────────
batchRoutes.patch(
  "/:batchId",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    if (batch.status === "active") {
      res.status(400).json({ message: "Cannot edit an active batch. Pause it first." });
      return;
    }

    const { name, telephonyProvider, fromNumber } = req.body as Record<string, unknown>;

    const updated = await prisma.batch.update({
      where: { id: batchId },
      data: {
        ...(name ? { name: String(name) } : {}),
        ...(telephonyProvider ? { telephonyProvider: String(telephonyProvider).toLowerCase() } : {}),
        ...(fromNumber ? { fromNumber: String(fromNumber) } : {})
      }
    });

    const agent = await prisma.agent.findFirst({
      where: { id: updated.agentId },
      select: { name: true }
    });

    res.json(mapBatch(updated, agent?.name));
  })
);

// ─── Delete batch ─────────────────────────────────────────────────────────────
batchRoutes.delete(
  "/:batchId",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    if (batch.status === "active") {
      res.status(400).json({ message: "Cannot delete an active batch. Pause it first." });
      return;
    }

    await prisma.batch.delete({ where: { id: batchId } });
    res.status(204).send();
  })
);

// ─── Upload items (CSV) without dialing ────────────────────────────────────
// Creates pending Call rows for each CSV/JSON row but does NOT queue them
// for dialing — that's the Launch step. Lets the user upload a CSV, see the
// rows in /items, and then explicitly launch when ready.
//
// Re-uploading on a draft batch REPLACES the existing pending rows so the
// user can fix a bad CSV without piling on duplicates.
batchRoutes.post(
  "/:batchId/items",
  requireRoles(["admin", "manager", "recruiter"]),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    if (!["draft", "paused"].includes(batch.status)) {
      res.status(400).json({
        message: `Items can only be uploaded while the batch is draft or paused. Current status: '${batch.status}'.`
      });
      return;
    }

    type ItemInput = { name: string; phone: string; email?: string };
    let items: ItemInput[] = [];

    const file = (req as unknown as { file?: Express.Multer.File }).file;
    if (file) {
      const parsed = parseContactCsv(file.buffer);
      if (parsed.error) {
        res.status(400).json({ message: parsed.error });
        return;
      }
      items = parsed.rows.map((r) => ({ name: r.name, phone: r.phone, email: r.email }));
    } else {
      const body = req.body as { items?: ItemInput[] };
      if (!Array.isArray(body.items) || body.items.length === 0) {
        res.status(400).json({ message: "Provide a CSV file or JSON 'items' array." });
        return;
      }
      items = body.items;
    }

    if (items.length === 0) {
      res.status(400).json({ message: "No valid items found." });
      return;
    }

    // Replace any prior pending rows (only — never touch already-dialed rows).
    await prisma.call.deleteMany({
      where: { batchId, status: "pending" }
    });

    for (const item of items) {
      await prisma.call.create({
        data: {
          organizationId: req.auth!.organizationId,
          agentId: batch.agentId,
          batchId: batch.id,
          targetName: item.name,
          targetPhone: item.phone,
          targetEmail: item.email ?? null,
          telephonyProvider: batch.telephonyProvider,
          status: "pending"
        }
      });
    }

    await prisma.batch.update({
      where: { id: batchId },
      data: { totalItems: items.length }
    });

    res.json({ message: `${items.length} item(s) uploaded.`, count: items.length });
  })
);

// ─── Start batch ──────────────────────────────────────────────────────────────
// Accepts: { items: [{ name, phone, email? }] } in body OR uploaded CSV file
// OR no body at all → enqueue existing pending rows from /items upload.
batchRoutes.post(
  "/:batchId/start",
  requireRoles(["admin", "manager", "recruiter"]),
  upload.single("file"),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    if (!["draft", "paused"].includes(batch.status)) {
      res.status(400).json({ message: `Batch cannot be started from '${batch.status}' status.` });
      return;
    }

    type ItemInput = { name: string; phone: string; email?: string };

    const file = (req as unknown as { file?: Express.Multer.File }).file;
    const body = req.body as { items?: ItemInput[] };
    const hasBodyItems = Array.isArray(body?.items) && body.items.length > 0;

    // Hard stop: no batch calls once the monthly minute allowance is used up.
    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    // Path A: File or JSON items provided — legacy single-step flow.
    // Creates Call rows AND enqueues them in one shot.
    if (file || hasBodyItems) {
      let items: ItemInput[] = [];
      if (file) {
        const parsed = parseContactCsv(file.buffer);
        if (parsed.error) {
          res.status(400).json({ message: parsed.error });
          return;
        }
        items = parsed.rows.map((r) => ({ name: r.name, phone: r.phone, email: r.email }));
      } else {
        items = body.items!;
      }

      if (items.length === 0) {
        res.status(400).json({ message: "No valid items found." });
        return;
      }

      // Replace any leftover pending rows from a prior /items upload so we
      // don't double-dial the same phones.
      await prisma.call.deleteMany({ where: { batchId, status: "pending" } });

      await prisma.batch.update({
        where: { id: batchId },
        data: { status: "active", totalItems: items.length }
      });

      let queued = 0;
      for (const item of items) {
        const call = await prisma.call.create({
          data: {
            organizationId: req.auth!.organizationId,
            agentId: batch.agentId,
            batchId: batch.id,
            targetName: item.name,
            targetPhone: item.phone,
            targetEmail: item.email ?? null,
            telephonyProvider: batch.telephonyProvider,
            status: "queued",
            startedAt: new Date()
          }
        });

        const jobData: CallJobData = {
          callId: call.id,
          organizationId: req.auth!.organizationId,
          agentId: batch.agentId,
          to: item.phone,
          from: batch.fromNumber,
          provider: batch.telephonyProvider
        };

        await callQueue.add(jobData, {
          attempts: 3,
          backoff: { type: "fixed", delay: 5 * 60 * 1000 },
          removeOnComplete: 100,
          removeOnFail: 200
        });
        queued++;
      }

      res.json({ message: `Batch started. ${queued} call(s) queued.`, queued });
      return;
    }

    // Path B: No file/items in this request — enqueue rows that were already
    // uploaded via POST /items (status="pending"). This is the new two-step
    // flow: upload first, launch later.
    const pending = await prisma.call.findMany({
      where: { batchId, status: "pending" }
    });

    if (pending.length === 0) {
      res.status(400).json({
        message: "No items to launch. Upload a CSV first, or include items in this request."
      });
      return;
    }

    await prisma.batch.update({
      where: { id: batchId },
      data: { status: "active", totalItems: pending.length }
    });

    let queued = 0;
    for (const call of pending) {
      const targetPhone = call.targetPhone;
      const agentId = call.agentId ?? batch.agentId;
      if (!targetPhone || !agentId) continue;

      await prisma.call.update({
        where: { id: call.id },
        data: { status: "queued", startedAt: new Date() }
      });

      const jobData: CallJobData = {
        callId: call.id,
        organizationId: call.organizationId,
        agentId,
        to: targetPhone,
        from: batch.fromNumber,
        provider: batch.telephonyProvider
      };

      await callQueue.add(jobData, {
        attempts: 3,
        backoff: { type: "fixed", delay: 5 * 60 * 1000 },
        removeOnComplete: 100,
        removeOnFail: 200
      });
      queued++;
    }

    res.json({ message: `Batch started. ${queued} call(s) queued.`, queued });
  })
);

// ─── Pause batch ──────────────────────────────────────────────────────────────
// Pause is per-batch (DB flag). The worker checks batch.status before each
// call; if "paused", the call is marked "paused" in DB and the worker moves on.
// We do NOT pause the global Bull queue — that would block every other batch
// and campaign sharing the same worker.
batchRoutes.post(
  "/:batchId/pause",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    if (batch.status !== "active") {
      res.status(400).json({ message: "Only active batches can be paused." });
      return;
    }

    await prisma.batch.update({ where: { id: batchId }, data: { status: "paused" } });
    res.json({ message: "Batch paused." });
  })
);

// ─── Resume batch ─────────────────────────────────────────────────────────────
// Resuming re-queues any calls that were marked "paused" by the worker while
// the batch was paused. Bull will pick them up sequentially as usual.
batchRoutes.post(
  "/:batchId/resume",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    if (batch.status !== "paused") {
      res.status(400).json({ message: "Only paused batches can be resumed." });
      return;
    }

    // Hard stop: don't resume dialing once the monthly minutes are used up.
    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    await prisma.batch.update({ where: { id: batchId }, data: { status: "active" } });

    // Re-queue all calls that were skipped while this batch was paused.
    const skipped = await prisma.call.findMany({
      where: { batchId, status: "paused" }
    });
    let requeued = 0;
    for (const call of skipped) {
      const targetPhone = call.targetPhone;
      const agentId = call.agentId ?? batch.agentId;
      if (!targetPhone || !agentId) continue;
      const jobData: CallJobData = {
        callId: call.id,
        organizationId: call.organizationId,
        studentId: call.studentId ?? undefined,
        agentId,
        to: targetPhone,
        from: batch.fromNumber,
        provider: batch.telephonyProvider
      };
      await prisma.call.update({ where: { id: call.id }, data: { status: "queued" } });
      await callQueue.add(jobData, {
        attempts: 3,
        backoff: { type: "fixed", delay: 5 * 60 * 1000 },
        removeOnComplete: 100,
        removeOnFail: 200
      });
      requeued++;
    }

    res.json({ message: `Batch resumed. ${requeued} call(s) re-queued.` });
  })
);

// ─── Manually retry failed / no-answer / busy / timeout calls ────────────────
// User-triggered "try the unreachable candidates again" pass. Different from
// the AUTO final-retry pass that runs once after a batch first completes —
// this is on-demand and REPEATABLE (the user can click Retry as many times
// as they want). Skips already-completed calls. Re-enqueued jobs flow through
// the same sequential worker, so they still respect the 15-second gap.
batchRoutes.post(
  "/:batchId/retry",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    // Hard stop: monthly minute quota check (same as start/resume).
    const minuteQuota = await checkQuota(req.auth!.organizationId, "minutes");
    if (!minuteQuota.ok) {
      res.status(403).json({ message: minuteQuota.message });
      return;
    }

    // Find all calls in this batch that didn't reach the candidate.
    // "completed" calls are intentionally left alone — don't re-dial happy
    // candidates. "canceled" is also skipped (intentionally stopped).
    const retryable = await prisma.call.findMany({
      where: {
        batchId,
        status: { in: ["failed", "no-answer", "busy", "timeout"] }
      },
      select: {
        id: true,
        organizationId: true,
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

    // Flip the batch back to "active" so the worker doesn't skip these calls
    // when they fire. (After they all settle, the auto-completion check will
    // mark it Completed again.)
    if (batch.status !== "active") {
      await prisma.batch.update({ where: { id: batchId }, data: { status: "active" } });
    }

    let requeued = 0;
    for (const call of retryable) {
      const targetPhone = call.targetPhone;
      const agentId = call.agentId ?? batch.agentId;
      if (!targetPhone || !agentId) continue;

      // Reset to "queued" + clear the final-retry marker so this becomes a
      // fresh manual attempt (and the auto pass guard doesn't refuse to run
      // again later if needed). Also clear any prior error message.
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
        studentId: call.studentId ?? undefined,
        agentId,
        to: targetPhone,
        from: batch.fromNumber,
        provider: batch.telephonyProvider
      };

      // attempts: 3 with 5-min backoff — matches the original /start flow so
      // a retried call gets Bull-level retries too if a transient dial fails.
      await callQueue.add(jobData, {
        attempts: 3,
        backoff: { type: "fixed", delay: 5 * 60 * 1000 },
        removeOnComplete: 100,
        removeOnFail: 200
      });
      requeued++;
    }

    res.json({ message: `Retrying ${requeued} call(s).`, requeued });
  })
);

// ─── Get batch calls ──────────────────────────────────────────────────────────
batchRoutes.get(
  "/:batchId/items",
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    const calls = await prisma.call.findMany({
      where: {
        organizationId: req.auth!.organizationId,
        batchId
      },
      include: {
        student: true,
        campaign: true,
        agent: true,
        turns: { orderBy: { sequence: "asc" } }
      },
      orderBy: { startedAt: "asc" },
      take: 500
    });

    res.json(calls.map(mapCall));
  })
);
