import { prisma } from "../../db/prisma.js";
import { enqueueCallJobsBulk } from "../../queues/callQueue.js";
import { checkQuota } from "../../utils/quota.js";
import { dispatchAnnouncementWaveIfReady } from "./announcementWaveDispatcher.js";
import type { CallJobData } from "../../workers/callWorker.js";

/**
 * Shared core of "launch a batch's already-uploaded pending items" — used by
 * BOTH the manual POST /:batchId/start (no-file path) and the scheduled-start
 * worker, so the dialing behaviour is identical and never drifts between the
 * two. Mirrors startCampaignCore.
 *
 * It enqueues calls that were previously uploaded via POST /items (status
 * "pending"); it does NOT parse a CSV (that's the route's file path). Clears
 * scheduledStartAt on launch so a scheduled batch is never started twice.
 */
export type StartBatchResult =
  | { ok: true; queued: number }
  | { ok: false; code: "not-startable" | "no-items" | "quota"; message: string };

export async function startBatchCore(batchId: string): Promise<StartBatchResult> {
  const batch = await prisma.batch.findUnique({ where: { id: batchId } });
  if (!batch) {
    return { ok: false, code: "not-startable", message: "Batch not found." };
  }

  if (!["draft", "paused"].includes(batch.status)) {
    return {
      ok: false,
      code: "not-startable",
      message: `Batch cannot be started from '${batch.status}' status.`
    };
  }

  // Hard stop: no batch calls once the monthly minute allowance is used up.
  const minuteQuota = await checkQuota(batch.organizationId, "minutes");
  if (!minuteQuota.ok) {
    return { ok: false, code: "quota", message: minuteQuota.message ?? "Monthly minute limit reached." };
  }

  const pending = await prisma.call.findMany({ where: { batchId, status: "pending" } });
  if (pending.length === 0) {
    return { ok: false, code: "no-items", message: "No items to launch. Upload a CSV first." };
  }

  // Activate, reset the final-retry flag so this run can sweep again on
  // completion, and clear the schedule so the poll never re-fires this batch.
  await prisma.batch.update({
    where: { id: batchId },
    data: { status: "active", totalItems: pending.length, finalRetryDone: false, scheduledStartAt: null }
  });

  const launchable = pending.filter((c) => c.targetPhone && (c.agentId ?? batch.agentId));
  if (launchable.length > 0) {
    await prisma.call.updateMany({
      where: { id: { in: launchable.map((c) => c.id) } },
      data: { status: "queued", startedAt: new Date() }
    });
    // Announcement batches with a wave size dial in strict waves: only the
    // first wave is enqueued now; each subsequent wave is released by the
    // terminal-status webhook / reconciler once the previous wave fully
    // settles. Everything else takes the legacy enqueue-all path below.
    const wave = await dispatchAnnouncementWaveIfReady(batchId);
    if (wave.handled) {
      return { ok: true, queued: launchable.length };
    }
    await enqueueCallJobsBulk(
      launchable.map((call) => ({
        data: {
          callId: call.id,
          organizationId: call.organizationId,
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

  return { ok: true, queued: launchable.length };
}
