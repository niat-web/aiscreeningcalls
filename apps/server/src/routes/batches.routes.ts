import { Router } from "express";
import crypto from "node:crypto";
import multer from "multer";
import { requireRoles } from "../middleware/auth.middleware.js";
import { prisma } from "../db/prisma.js";
import { asyncHandler } from "../utils/asyncHandler.js";
import { mapBatch, mapCall } from "../utils/viewModels.js";
import { parseContactCsv } from "../utils/csv.js";
import { callQueue, callJobId, enqueueCallJobsBulk } from "../queues/callQueue.js";
import { stopCallsForParent } from "../utils/callControl.js";
import { checkQuota } from "../utils/quota.js";
import { startBatchCore } from "../services/batches/batchStarter.js";
import { dispatchAnnouncementWaveIfReady } from "../services/batches/announcementWaveDispatcher.js";
import type { CallJobData } from "../workers/callWorker.js";

export const batchRoutes = Router();

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });

// Parse an optional scheduledStartAt body value (ISO 8601) into a Date. Returns
// a Date when valid, null when explicitly cleared (null / ""), or undefined when
// absent (so it's left untouched on update). Mirrors the campaign helper.
function parseScheduledStartAt(raw: unknown): Date | null | undefined {
  if (raw === undefined) return undefined;
  if (raw === null || raw === "") return null;
  const d = new Date(String(raw));
  if (Number.isNaN(d.getTime())) return undefined;
  return d;
}

interface BatchCounts {
  processedItems: number;
  successCount: number;
  failedCount: number;
  // Total airtime across ALL calls in the batch (sum of durationSeconds).
  // Summed server-side so the Overview "Duration" stat reflects the whole
  // batch — the frontend previously summed the /items list, which is capped
  // at 500 rows ordered by startedAt, so a large batch's completed calls
  // (bumped to a later startedAt at dial time) fell outside the window and
  // the total read 0s.
  totalDurationSeconds: number;
}

function emptyCounts(): BatchCounts {
  return { processedItems: 0, successCount: 0, failedCount: 0, totalDurationSeconds: 0 };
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
    _count: { _all: true },
    _sum: { durationSeconds: true }
  });
  const map = new Map<string, BatchCounts>();
  for (const row of grouped) {
    if (!row.batchId) continue;
    const counts = map.get(row.batchId) ?? emptyCounts();
    applyStatus(counts, row.status, row._count._all);
    counts.totalDurationSeconds += row._sum.durationSeconds ?? 0;
    map.set(row.batchId, counts);
  }
  return map;
}

async function computeOneBatchCounts(batchId: string): Promise<BatchCounts> {
  const grouped = await prisma.call.groupBy({
    by: ["status"],
    where: { batchId },
    _count: { _all: true },
    _sum: { durationSeconds: true }
  });
  const counts = emptyCounts();
  for (const row of grouped) {
    applyStatus(counts, row.status, row._count._all);
    counts.totalDurationSeconds += row._sum.durationSeconds ?? 0;
  }
  return counts;
}

// Org-wide aggregate stats across all batch calls, for the list page's stat
// cards (mirrors how Call History returns data.stats). successCount /
// failedCount / totalItems are derived from the Call table in one groupBy so
// the cards reflect the whole org's batches, not just the visible page.
async function computeBatchOrgStats(
  organizationId: string
): Promise<{ totalItems: number; successCount: number; failedCount: number }> {
  const grouped = await prisma.call.groupBy({
    by: ["status"],
    where: { organizationId, batchId: { not: null } },
    _count: { _all: true }
  });
  let totalItems = 0;
  let successCount = 0;
  let failedCount = 0;
  for (const row of grouped) {
    const n = row._count._all;
    totalItems += n;
    if (row.status === "completed") successCount += n;
    else if (["failed", "no-answer", "busy"].includes(row.status)) failedCount += n;
  }
  return { totalItems, successCount, failedCount };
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
    // ADD an org-wide aggregate stats object for the list page's stat cards.
    // Existing fields are untouched.
    const stats = await computeBatchOrgStats(orgId);
    res.json({ rows, total, page, limit, stats });
  })
);

// ─── Create batch ─────────────────────────────────────────────────────────────
batchRoutes.post(
  "/",
  requireRoles(["admin", "manager", "recruiter"]),
  asyncHandler(async (req, res) => {
    const { name, agentId, telephonyProvider, fromNumber, scheduledStartAt } = req.body as Record<string, unknown>;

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

    const scheduled = parseScheduledStartAt(scheduledStartAt);

    const batch = await prisma.batch.create({
      data: {
        organizationId: req.auth!.organizationId,
        agentId: String(agentId),
        name: String(name),
        telephonyProvider: String(telephonyProvider).toLowerCase(),
        fromNumber: String(fromNumber),
        status: "draft",
        ...(scheduled !== undefined ? { scheduledStartAt: scheduled } : {})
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

    // Cascade-delete the batch's calls and their child records, mirroring the
    // campaign DELETE. Call.batchId is a plain field (no Prisma relation), so
    // deleting the batch alone would orphan every Call/CallTurn/CallRating that
    // referenced it. callIds lists can be large (10k+ on a big batch), so chunk
    // the child deleteManys by 500 to stay under Mongo's query-size limits.
    const callIds = (
      await prisma.call.findMany({ where: { batchId }, select: { id: true } })
    ).map((c) => c.id);

    const CHUNK = 500;
    for (let i = 0; i < callIds.length; i += CHUNK) {
      const ids = callIds.slice(i, i + CHUNK);
      await prisma.callRating.deleteMany({ where: { callId: { in: ids } } });
      await prisma.callTurn.deleteMany({ where: { callId: { in: ids } } });
    }
    await prisma.call.deleteMany({ where: { batchId } });
    await prisma.batch.delete({ where: { id: batchId } });

    // Best-effort: drop any still-queued/delayed/paused dial jobs for these
    // calls so a deleted batch never fires a call after the fact. Deterministic
    // job ids let us remove them precisely by id.
    void Promise.allSettled(
      callIds.map(async (id) => {
        try {
          const job = await callQueue.getJob(callJobId(id));
          if (job) await job.remove();
        } catch {
          /* best-effort */
        }
      })
    );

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

    type ItemInput = { name: string; phone: string; email?: string; metadata?: Record<string, string> };
    let items: ItemInput[] = [];

    const file = (req as unknown as { file?: Express.Multer.File }).file;
    if (file) {
      const parsed = parseContactCsv(file.buffer);
      if (parsed.error) {
        res.status(400).json({ message: parsed.error });
        return;
      }
      items = parsed.rows.map((r) => ({ name: r.name, phone: r.phone, email: r.email, metadata: r.metadata }));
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

    // Bulk-insert the pending rows in one round-trip instead of N awaited
    // creates (which blocked the request for seconds on large uploads).
    await prisma.call.createMany({
      data: items.map((item) => ({
        organizationId: req.auth!.organizationId,
        agentId: batch.agentId,
        batchId: batch.id,
        targetName: item.name,
        targetPhone: item.phone,
        targetEmail: item.email ?? null,
        telephonyProvider: batch.telephonyProvider,
        status: "pending",
        ...(item.metadata && Object.keys(item.metadata).length > 0
          ? { metadataJson: item.metadata }
          : {})
      }))
    });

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

    type ItemInput = { name: string; phone: string; email?: string; metadata?: Record<string, string> };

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
        items = parsed.rows.map((r) => ({ name: r.name, phone: r.phone, email: r.email, metadata: r.metadata }));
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

      // Reset the final-retry flag so a fresh run can sweep unreachable
      // candidates again after it completes.
      await prisma.batch.update({
        where: { id: batchId },
        data: { status: "active", totalItems: items.length, finalRetryDone: false }
      });

      // Create all Call rows + enqueue all jobs in BULK. Pre-generate ids so
      // createMany + the bulk enqueue need no re-fetch, and the deterministic
      // job id ("call:<id>") de-dupes against any leftover job.
      const orgId = req.auth!.organizationId;
      const callRows = items.map((item) => ({
        id: crypto.randomUUID(),
        organizationId: orgId,
        agentId: batch.agentId,
        batchId: batch.id,
        targetName: item.name,
        targetPhone: item.phone,
        targetEmail: item.email ?? null,
        telephonyProvider: batch.telephonyProvider,
        status: "queued",
        startedAt: new Date(),
        ...(item.metadata && Object.keys(item.metadata).length > 0
          ? { metadataJson: item.metadata }
          : {})
      }));
      await prisma.call.createMany({ data: callRows });

      await enqueueCallJobsBulk(
        callRows.map((row) => ({
          data: {
            callId: row.id,
            organizationId: orgId,
            agentId: batch.agentId,
            to: row.targetPhone,
            from: batch.fromNumber,
            provider: batch.telephonyProvider
          } satisfies CallJobData,
          opts: {
            attempts: 3,
            backoff: { type: "fixed" as const, delay: 5 * 60 * 1000 },
            removeOnComplete: 100,
            removeOnFail: 200
          }
        }))
      );
      const queued = callRows.length;

      res.json({ message: `Batch started. ${queued} call(s) queued.`, queued });
      return;
    }

    // Path B: No file/items in this request — enqueue rows that were already
    // uploaded via POST /items (status="pending"). This is the two-step flow:
    // upload first, launch later. Shared with the scheduled-start worker via
    // startBatchCore so behaviour never drifts (it also clears scheduledStartAt).
    const result = await startBatchCore(batchId);
    if (!result.ok) {
      const status = result.code === "quota" ? 403 : result.code === "no-items" ? 400 : 400;
      res.status(status).json({ message: result.message });
      return;
    }

    res.json({ message: `Batch started. ${result.queued} call(s) queued.`, queued: result.queued });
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

// ─── Stop batch NOW ───────────────────────────────────────────────────────────
// Hard stop, stronger than pause: drop every still-queued/delayed dial job,
// mark all pending/queued/paused calls "canceled", AND hang up any call that's
// already ringing / in-progress via its providerCallId. The parent is left
// "paused" so the dashboard reflects that it was intentionally halted. Plain
// pause only flips the DB flag — in-flight calls keep billing until they end
// on their own; this endpoint cuts them immediately.
batchRoutes.post(
  "/:batchId/stop",
  requireRoles(["admin", "manager"]),
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    const result = await stopCallsForParent({ batchId });
    await prisma.batch.update({ where: { id: batchId }, data: { status: "paused" } });

    res.json({
      message: `Batch stopped. ${result.canceled} pending call(s) canceled, ${result.hungUp} live call(s) hung up.`,
      ...result
    });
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

    // Reset the final-retry flag so the post-resume completion can sweep again.
    await prisma.batch.update({
      where: { id: batchId },
      data: { status: "active", finalRetryDone: false }
    });

    // Re-queue calls that were skipped while paused (status "paused") AND any
    // that are stuck in "queued" with no live dial job behind them — this latter
    // case happens when a Redis/worker blip drops the Bull job while the DB row
    // stays "queued", orphaning it (Resume would otherwise skip these forever).
    // enqueueCallJobsBulk is idempotent on the deterministic jobId, so a row that
    // somehow still has a live job is simply re-added safely.
    const skipped = await prisma.call.findMany({
      where: { batchId, status: { in: ["paused", "queued"] } }
    });
    const resumable = skipped.filter((c) => c.targetPhone && (c.agentId ?? batch.agentId));
    if (resumable.length > 0) {
      await prisma.call.updateMany({
        where: { id: { in: resumable.map((c) => c.id) } },
        // answeredAt/endedAt are attempt-scoped: they belong to the PREVIOUS
        // attempt (e.g. a call answered mid-play, then paused/re-queued). They
        // MUST be cleared on re-queue — the wave dispatcher and the queue
        // reconciler both skip "queued" rows with answeredAt set (guard against
        // re-dialing answered calls), so a stale answeredAt makes a re-queued
        // call permanently undialable and freezes the whole batch.
        data: { status: "queued", durationSeconds: null, answeredAt: null, endedAt: null }
      });
      // Wave-managed announcement batches resume in waves too: mark everything
      // queued (done above), release only the next wave, and let the webhook /
      // reconciler chain drive the rest. Legacy batches fall through.
      const wave = await dispatchAnnouncementWaveIfReady(batchId);
      if (wave.handled) {
        res.json({ message: `Batch resumed. ${resumable.length} call(s) re-queued (wave dialing).` });
        return;
      }
      await enqueueCallJobsBulk(
        resumable.map((call) => ({
          data: {
            callId: call.id,
            organizationId: call.organizationId,
            studentId: call.studentId ?? undefined,
            agentId: call.agentId ?? batch.agentId,
            to: call.targetPhone as string,
            from: batch.fromNumber,
            provider: batch.telephonyProvider
          } satisfies CallJobData,
          opts: {
            attempts: 3,
            backoff: { type: "fixed" as const, delay: 5 * 60 * 1000 },
            removeOnComplete: 100,
            removeOnFail: 200
          }
        }))
      );
    }
    const requeued = resumable.length;

    res.json({ message: `Batch resumed. ${requeued} call(s) re-queued.` });
  })
);

// ─── Retry filters (shared by the preview and the retry itself) ──────────────
// The Retry dialog lets the user pick which outcomes to re-dial and, optionally,
// which call-length ranges. Each group maps to call rows:
//   no-answer / busy / failed / timeout → that call status
//   partial   → status "completed" but the line dropped before the agent's
//               goodbye (endReason stop / disconnected)
//   completed → every other "completed" call (agent finished, time limit,
//               candidate went silent, or older calls with no endReason)
const RETRY_GROUPS = ["no-answer", "busy", "failed", "timeout", "partial", "completed"] as const;
type RetryGroup = (typeof RETRY_GROUPS)[number];
// What the Retry button did before the dialog existed; still the default when
// a caller (e.g. an API integration) sends no filters.
const DEFAULT_RETRY_GROUPS: RetryGroup[] = ["no-answer", "busy", "failed", "timeout"];
const PARTIAL_END_REASONS = ["stop", "disconnected"];

// Call-length ranges, [min, max) in seconds. Calls that never connected count
// as 0 s. Picking none means any length.
const LENGTH_BUCKETS = {
  "under-30": [0, 30],
  "30-60": [30, 60],
  "60-120": [60, 120],
  "over-120": [120, Infinity]
} as const;
type LengthBucket = keyof typeof LENGTH_BUCKETS;
const LENGTH_BUCKET_KEYS = Object.keys(LENGTH_BUCKETS) as LengthBucket[];

function retryGroupOf(call: { status: string; endReason: string | null }): RetryGroup | null {
  if (call.status === "completed") {
    return PARTIAL_END_REASONS.includes(call.endReason ?? "") ? "partial" : "completed";
  }
  return (RETRY_GROUPS as readonly string[]).includes(call.status) ? (call.status as RetryGroup) : null;
}

// Read a list from a JSON array or a comma-separated query value.
function readList(raw: unknown): string[] | null {
  if (raw === undefined || raw === null || raw === "") return null;
  return [...new Set((Array.isArray(raw) ? raw : String(raw).split(",")).map((v) => String(v).trim()).filter(Boolean))];
}

// Parse { statuses, lengths } from a body or query string. Unknown names are
// rejected rather than ignored, so a typo can't silently widen or empty the
// selection.
function parseRetryFilters(
  rawStatuses: unknown,
  rawLengths: unknown
): { groups: RetryGroup[]; lengths: LengthBucket[] } | { error: string } {
  let groups: RetryGroup[] = DEFAULT_RETRY_GROUPS;
  const statusList = readList(rawStatuses);
  if (statusList) {
    const bad = statusList.filter((v) => !(RETRY_GROUPS as readonly string[]).includes(v));
    if (bad.length > 0) return { error: `Unknown status: ${bad.join(", ")}.` };
    if (statusList.length === 0) return { error: "Select at least one status to retry." };
    groups = statusList as RetryGroup[];
  }
  const lengthList = readList(rawLengths) ?? [];
  const badLengths = lengthList.filter((v) => !(LENGTH_BUCKET_KEYS as string[]).includes(v));
  if (badLengths.length > 0) return { error: `Unknown call length: ${badLengths.join(", ")}.` };
  return { groups, lengths: lengthList as LengthBucket[] };
}

// Every call in the batch that has finished, with what the filters need.
async function loadRetryableCalls(batchId: string) {
  return prisma.call.findMany({
    where: { batchId, status: { in: ["completed", "no-answer", "busy", "failed", "timeout"] } },
    select: {
      id: true,
      organizationId: true,
      agentId: true,
      targetPhone: true,
      studentId: true,
      status: true,
      endReason: true,
      durationSeconds: true,
      callbackStatus: true,
      calendarStatus: true
    }
  });
}
type RetryableCall = Awaited<ReturnType<typeof loadRetryableCalls>>[number];

// A connected call is never re-dialled if it already led somewhere: a callback
// is booked or about to be placed, or an interview was put on the calendar.
function isProtected(call: RetryableCall): boolean {
  return ["scheduled", "placing"].includes(call.callbackStatus ?? "") || call.calendarStatus === "created";
}

function lengthBucketOf(call: RetryableCall): LengthBucket {
  const seconds = call.durationSeconds ?? 0;
  return LENGTH_BUCKET_KEYS.find((k) => seconds >= LENGTH_BUCKETS[k][0] && seconds < LENGTH_BUCKETS[k][1]) ?? "over-120";
}

// No lengths picked means any length.
function withinLength(call: RetryableCall, lengths: LengthBucket[]): boolean {
  return lengths.length === 0 || lengths.includes(lengthBucketOf(call));
}

// ─── Preview: how many calls each retry choice would re-dial ─────────────────
// Feeds the counts in the Retry dialog. Counts come from the whole batch (the
// items list in the UI is capped at 500 rows, so it can't be used for this).
// counts: per status, within the chosen lengths. lengthCounts: per length
// range, within the chosen statuses. total: calls matching both.
batchRoutes.get(
  "/:batchId/retry-preview",
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId }, select: { organizationId: true } });
    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }
    const parsed = parseRetryFilters(req.query.statuses, req.query.lengths);
    if ("error" in parsed) {
      res.status(400).json({ message: parsed.error });
      return;
    }
    const counts = Object.fromEntries(RETRY_GROUPS.map((g) => [g, 0])) as Record<RetryGroup, number>;
    const lengthCounts = Object.fromEntries(LENGTH_BUCKET_KEYS.map((k) => [k, 0])) as Record<LengthBucket, number>;
    let total = 0;
    let protectedCount = 0;
    for (const call of await loadRetryableCalls(batchId)) {
      const group = retryGroupOf(call);
      if (!group) continue;
      const statusMatch = parsed.groups.includes(group);
      const lengthMatch = withinLength(call, parsed.lengths);
      if (isProtected(call)) {
        if (statusMatch && lengthMatch) protectedCount++;
        continue;
      }
      if (lengthMatch) counts[group]++;
      if (statusMatch) lengthCounts[lengthBucketOf(call)]++;
      if (statusMatch && lengthMatch) total++;
    }
    res.json({ counts, lengthCounts, total, protectedCount });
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

    // Which calls to re-dial: the statuses picked in the Retry dialog, and
    // optionally only some call-length ranges. With no filters this is the
    // old behaviour — failed / no-answer / busy / timeout, any length.
    // "canceled" is never retried (it was stopped on purpose).
    const body = (req.body ?? {}) as { statuses?: unknown; lengths?: unknown };
    const filters = parseRetryFilters(body.statuses, body.lengths);
    if ("error" in filters) {
      res.status(400).json({ message: filters.error });
      return;
    }
    const retryable = (await loadRetryableCalls(batchId)).filter((c) => {
      const group = retryGroupOf(c);
      return group !== null && filters.groups.includes(group) && withinLength(c, filters.lengths) && !isProtected(c);
    });

    if (retryable.length === 0) {
      res.status(400).json({ message: "No calls match the selected filters." });
      return;
    }

    // Flip the batch back to "active" so the worker doesn't skip these calls
    // when they fire, and reset the final-retry flag so the auto-pass can sweep
    // again after these manual retries settle. (After they all settle, the
    // auto-completion check marks it Completed again.)
    if (batch.status !== "active" || batch.finalRetryDone) {
      await prisma.batch.update({
        where: { id: batchId },
        data: { status: "active", finalRetryDone: false }
      });
    }

    const eligible = retryable.filter((c) => c.targetPhone && (c.agentId ?? batch.agentId));
    if (eligible.length > 0) {
      // Reset to "queued" + clear the final-retry marker so these become fresh
      // manual attempts (and the auto pass guard doesn't refuse to run again
      // later). Also clear any prior error message.
      await prisma.call.updateMany({
        where: { id: { in: eligible.map((c) => c.id) } },
        // answeredAt cleared for the same reason as resume: it's attempt-scoped
        // and a stale value makes the re-queued call invisible to the wave
        // dispatcher / reconciler (both skip answered "queued" rows).
        data: { status: "queued", subStatus: null, endReason: null, startedAt: new Date(), endedAt: null, durationSeconds: null, errorMessage: null, answeredAt: null }
      });
      // A call that had connected is re-dialled on the same row, so clear the
      // earlier conversation first. Otherwise the new call's turns would be
      // added after the old ones, and the old rating would stay attached (the
      // rating worker only picks up "pending" calls, so it would never re-rate).
      const connectedIds = eligible.filter((c) => c.status === "completed").map((c) => c.id);
      if (connectedIds.length > 0) {
        await prisma.callRating.deleteMany({ where: { callId: { in: connectedIds } } });
        await prisma.callTurn.deleteMany({ where: { callId: { in: connectedIds } } });
        await prisma.call.updateMany({
          where: { id: { in: connectedIds } },
          data: {
            transcriptText: null,
            summaryText: null,
            extractedDataJson: null,
            sentiment: null,
            engagementScore: null,
            ratingStatus: "pending",
            ratingAttempts: 0,
            callbackStatus: null,
            callbackScheduledFor: null,
            callbackError: null,
            calendarStatus: null,
            calendarEventId: null,
            calendarEventUrl: null,
            calendarError: null
          }
        });
      }
      // Wave-managed announcement batches retry in waves too — dispatch the
      // first wave and let the webhook/reconciler chain drain the rest.
      const retryWave = await dispatchAnnouncementWaveIfReady(batchId);
      if (retryWave.handled) {
        res.json({ message: `Retrying ${eligible.length} call(s) (wave dialing).`, requeued: eligible.length });
        return;
      }
      await enqueueCallJobsBulk(
        eligible.map((call) => ({
          data: {
            callId: call.id,
            organizationId: call.organizationId,
            studentId: call.studentId ?? undefined,
            agentId: call.agentId ?? batch.agentId,
            to: call.targetPhone as string,
            from: batch.fromNumber,
            provider: batch.telephonyProvider
          } satisfies CallJobData,
          // attempts: 3 with 5-min backoff — matches the original /start flow so
          // a retried call gets Bull-level retries too if a transient dial fails.
          opts: {
            attempts: 3,
            backoff: { type: "fixed" as const, delay: 5 * 60 * 1000 },
            removeOnComplete: 100,
            removeOnFail: 200
          }
        }))
      );
    }
    const requeued = eligible.length;

    res.json({ message: `Retrying ${requeued} call(s).`, requeued });
  })
);

// ─── Get batch results (machine-readable, for API integrations) ─────────────
// Unlike /items (display-formatted for the UI), this returns raw values for
// every call in the batch — including unanswered/failed ones — together with
// the rating, so an external system can sync outcomes by polling one endpoint.
batchRoutes.get(
  "/:batchId/results",
  asyncHandler(async (req, res) => {
    const batchId = String(req.params.batchId);
    const batch = await prisma.batch.findUnique({ where: { id: batchId } });

    if (!batch || batch.organizationId !== req.auth!.organizationId) {
      res.status(404).json({ message: "Batch not found." });
      return;
    }

    const calls = await prisma.call.findMany({
      where: { organizationId: req.auth!.organizationId, batchId },
      include: { rating: true },
      orderBy: { startedAt: "asc" }
    });

    const iso = (value: Date | null | undefined) => (value ? value.toISOString() : null);
    res.json({
      batch: {
        id: batch.id,
        name: batch.name,
        status: batch.status,
        agentId: batch.agentId,
        totalItems: batch.totalItems
      },
      calls: calls.map((call) => ({
        callId: call.id,
        name: call.targetName,
        phone: call.targetPhone,
        email: call.targetEmail,
        status: call.status,
        subStatus: call.subStatus,
        startedAt: iso(call.startedAt),
        answeredAt: iso(call.answeredAt),
        endedAt: iso(call.endedAt),
        durationSeconds: call.durationSeconds ?? null,
        summary: call.summaryText ?? null,
        metadata: call.metadataJson ?? null,
        errorMessage: call.errorMessage ?? null,
        ratingStatus: call.ratingStatus,
        rating: call.rating
          ? {
              overallRating: call.rating.overallRating ?? null,
              remarks: call.rating.remarks ?? null,
              followUpStatus: call.rating.followUpStatus ?? null,
              callBack: call.rating.callBack ?? null,
              columnHeaders: call.rating.columnHeaders ?? [],
              cells: call.rating.cells ?? null
            }
          : null
      }))
    });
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
        agent: true
        // `turns` intentionally NOT included: the Items tab renders only
        // name/phone/email/status/duration/started/callId — never the
        // transcript. Loading every call's turns bloated the payload (and
        // risked OOM on a large batch) for data the UI doesn't show. mapCall
        // degrades to an empty transcript when turns are absent.
      },
      orderBy: { startedAt: "asc" }
      // No take-cap: return EVERY item in the batch. A 1000-item batch used to
      // show only the first 500. Dropping the turns include above keeps each
      // row small, so returning all rows stays memory-safe even for big batches.
    });

    res.json(calls.map(mapCall));
  })
);
