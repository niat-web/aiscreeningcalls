import { prisma } from "../db/prisma.js";
import { startBatchCore } from "../services/batches/batchStarter.js";

// Lightweight scheduled-batch launcher. Batches can carry a future
// `scheduledStartAt`; this poll fires the SAME start logic the no-file POST
// /:batchId/start route uses (via the shared startBatchCore) once that instant
// arrives, so a batch prepared today can auto-launch later without anyone
// clicking Start. startBatchCore clears scheduledStartAt on launch so a batch is
// never started twice. Mirrors campaignScheduler.

const POLL_MS = 60_000;

// Guard against overlapping ticks if a launch run takes longer than the poll
// interval (e.g. a large batch's updateMany + addBulk).
let running = false;

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const due = await prisma.batch.findMany({
      where: {
        status: "draft",
        scheduledStartAt: { not: null, lte: now }
      },
      select: { id: true, name: true }
    });

    for (const batch of due) {
      try {
        const result = await startBatchCore(batch.id);
        if (result.ok) {
          console.log(
            `[batchScheduler] Auto-started scheduled batch "${batch.name}" (${batch.id}) — ${result.queued} call(s) queued`
          );
        } else {
          // not-startable / no-items / quota: clear the schedule so we don't
          // re-attempt every minute. The user can reschedule once resolved.
          await prisma.batch
            .update({ where: { id: batch.id }, data: { scheduledStartAt: null } })
            .catch(() => {});
          console.warn(
            `[batchScheduler] Scheduled batch "${batch.name}" (${batch.id}) not started (${result.code}): ${result.message}`
          );
        }
      } catch (err) {
        console.error(
          `[batchScheduler] Failed to auto-start batch ${batch.id}: ${(err as Error).message}`
        );
      }
    }
  } catch (err) {
    console.warn(`[batchScheduler] Poll failed: ${(err as Error).message}`);
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Start the 60s scheduled-batch poll. Idempotent — calling twice is a no-op.
 * Wired from index.ts at boot, alongside the campaign scheduler.
 */
export function startBatchScheduler(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), POLL_MS);
  timer.unref();
  console.log(`[batchScheduler] Scheduled-batch poll armed every ${POLL_MS / 1000}s`);
}
