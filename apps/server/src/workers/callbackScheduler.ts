import { prisma } from "../db/prisma.js";
import { enqueueCallJob } from "../queues/callQueue.js";
import { checkQuota } from "../utils/quota.js";
import type { CallJobData } from "./callWorker.js";

// Auto-callback dialer. RatingService stamps the SOURCE call with
// callbackStatus="scheduled" + callbackScheduledFor when a candidate asked to be
// called back at a specific time (and the agent has autoCallbackEnabled). This
// poll fires once that instant arrives: it creates a FRESH callback call
// (isCallback=true, no batch/campaign so it never disturbs batch retry /
// completion accounting) and enqueues it through the normal dial pipeline.
//
// Mirrors campaignScheduler / batchScheduler (60s poll, overlap guard). Runs on
// every machine, so claims are done with an atomic conditional update — only one
// machine wins a given callback, preventing a double dial.

const POLL_MS = 60_000;
// Cap per tick so one poll can't fan out an unbounded number of dials at once.
const MAX_PER_TICK = 100;

let running = false;

/** Set the source call's callback outcome (skipped/failed) with a reason. */
async function markSource(callId: string, status: string, error?: string): Promise<void> {
  await prisma.call
    .update({ where: { id: callId }, data: { callbackStatus: status, callbackError: error ?? null } })
    .catch(() => {});
}

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const due = await prisma.call.findMany({
      where: { callbackStatus: "scheduled", callbackScheduledFor: { not: null, lte: now } },
      take: MAX_PER_TICK,
      orderBy: { callbackScheduledFor: "asc" }
    });

    for (const source of due) {
      // Atomic claim: only the machine that flips scheduled→placing proceeds.
      // MongoDB applies the conditional update atomically per document, so a
      // second machine's updateMany matches 0 rows and skips.
      const claim = await prisma.call.updateMany({
        where: { id: source.id, callbackStatus: "scheduled" },
        data: { callbackStatus: "placing" }
      });
      if (claim.count === 0) continue;

      let createdCallId: string | null = null;
      try {
        if (!source.agentId) {
          await markSource(source.id, "skipped", "source call has no agent");
          continue;
        }
        const to = source.targetPhone;
        if (!to) {
          await markSource(source.id, "skipped", "source call has no phone number");
          continue;
        }

        // Respect the org's monthly-minute quota — never place a callback that
        // would push the org past its allowance.
        const quota = await checkQuota(source.organizationId, "minutes");
        if (!quota.ok) {
          await markSource(source.id, "skipped", quota.message ?? "monthly minute limit reached");
          continue;
        }

        // Fresh callback call. Deliberately carries NO batchId/campaignId so it
        // can never affect batch/campaign completion or final-retry accounting.
        // Copies personalization (metadataJson) so the welcome/prompt still fill
        // in {name}/{role}/… correctly. from="" lets callWorker resolve the
        // agent's configured telephony number (same as a normal dial).
        const callback = await prisma.call.create({
          data: {
            organizationId: source.organizationId,
            agentId: source.agentId,
            studentId: source.studentId ?? null,
            targetName: source.targetName ?? null,
            targetPhone: to,
            targetEmail: source.targetEmail ?? null,
            telephonyProvider: source.telephonyProvider,
            metadataJson: source.metadataJson ?? undefined,
            status: "queued",
            startedAt: new Date(),
            isCallback: true,
            callbackSourceCallId: source.id
          }
        });
        createdCallId = callback.id;

        await enqueueCallJob(
          {
            callId: callback.id,
            organizationId: source.organizationId,
            agentId: source.agentId,
            to,
            from: "",
            provider: source.telephonyProvider
          } satisfies CallJobData,
          {
            attempts: 3,
            backoff: { type: "fixed", delay: 5 * 60 * 1000 },
            removeOnComplete: 100,
            removeOnFail: 200
          }
        );

        await prisma.call.update({ where: { id: source.id }, data: { callbackStatus: "placed" } });
        console.log(
          `[callbackScheduler] Placed callback for source call ${source.id} → new call ${callback.id} (${to})`
        );
      } catch (err) {
        // Clean up a half-created callback so it doesn't sit as an orphan
        // "queued" row that never dials, then revert the source to "scheduled"
        // so the next tick retries (transient failures only).
        if (createdCallId) {
          await prisma.call
            .update({
              where: { id: createdCallId },
              data: { status: "failed", errorMessage: "callback enqueue failed" }
            })
            .catch(() => {});
        }
        await prisma.call
          .update({ where: { id: source.id }, data: { callbackStatus: "scheduled" } })
          .catch(() => {});
        console.error(
          `[callbackScheduler] Failed to place callback for ${source.id}: ${(err as Error).message}`
        );
      }
    }
  } catch (err) {
    console.warn(`[callbackScheduler] Poll failed: ${(err as Error).message}`);
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Start the 60s due-callback poll. Idempotent — calling twice is a no-op.
 * Wired from index.ts at boot, alongside the campaign/batch schedulers.
 */
export function startCallbackScheduler(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), POLL_MS);
  timer.unref();
  console.log(`[callbackScheduler] Due-callback poll armed every ${POLL_MS / 1000}s`);
}
