import { ratingQueue, type RatingJobData } from "../queues/ratingQueue.js";
import { prisma } from "../db/prisma.js";
import { ratingService } from "../services/rating/RatingService.js";

const BATCH_SIZE = 20;

// Process up to 3 rating jobs concurrently (OpenAI rate-limit friendly)
ratingQueue.process(3, async (job) => {
  const { callId } = job.data as RatingJobData;

  // Skip the repeatable tick job — it triggers the misclassified-status
  // correction pass + then enqueuePendingRatings.
  if (callId === "__tick__") {
    void correctMisclassifiedSilenceTimeouts()
      .then((n) => {
        if (n > 0) console.log(`[ratingWorker] Auto-tick corrected ${n} mis-stamped silence-timeout call(s)`);
      })
      .catch((err) =>
        console.error("[ratingWorker] Auto-tick correction error:", (err as Error).message)
      );
    void enqueuePendingRatings()
      .then((n) => {
        if (n > 0) console.log(`[ratingWorker] Auto-tick enqueued ${n} pending ratings`);
      })
      .catch((err) => console.error("[ratingWorker] Auto-tick error:", (err as Error).message));
    return { callId, status: "tick" };
  }

  const result = await ratingService.rateCall(callId);
  return { callId, ...result };
});

/**
 * Heals calls whose status was incorrectly stamped as "no-answer" even though
 * the candidate clearly picked up (transcript present, duration > 0). These
 * are almost always silence-timeout calls — the candidate answered, talked,
 * then went quiet, and the call's downstream remap turned them into
 * "no-answer". Once corrected to "silence-timeout":
 *   • Ratings page picks them up (its filter accepts silence-timeout).
 *   • The next enqueuePendingRatings() tick queues them for grading.
 *   • Call History renders "Candidate went silent" instead of "No answer".
 *
 * Safe to run repeatedly — only touches the narrowly-defined misclassified
 * shape, never a real no-answer (those have no transcript and 0 duration).
 */
export async function correctMisclassifiedSilenceTimeouts(): Promise<number> {
  const result = await prisma.call.updateMany({
    where: {
      status: "no-answer",
      transcriptText: { not: null },
      durationSeconds: { gt: 0 }
    },
    data: { status: "silence-timeout" }
  });
  return result.count;
}

ratingQueue.on("completed", (job, result) => {
  console.log(`[ratingQueue] Job ${job.id} completed:`, result);
});

ratingQueue.on("failed", (job, err) => {
  console.error(`[ratingQueue] Job ${job.id} failed:`, err.message);
});

// Rate-limited: Redis-down errors fire every few hundred ms — log once
// every 30 seconds.
let lastRatingQueueErrorLogAt = 0;
ratingQueue.on("error", (err) => {
  const now = Date.now();
  if (now - lastRatingQueueErrorLogAt < 30_000) return;
  lastRatingQueueErrorLogAt = now;
  console.error(
    `[ratingQueue] Queue error: ${err.message || "(no message)"} (further errors suppressed for 30s)`
  );
});

// Detect stalled jobs (worker crashed mid-processing)
ratingQueue.on("stalled", (job) => {
  console.warn(`[ratingQueue] Job ${job.id} stalled — will be retried`);
});

/**
 * Enqueue all pending calls that are ready for rating.
 * Returns the number of jobs enqueued.
 */
export async function enqueuePendingRatings(organizationId?: string): Promise<number> {
  const pending = await prisma.call.findMany({
    where: {
      ...(organizationId ? { organizationId } : {}),
      ratingStatus: "pending",
      status: { in: ["completed", "timeout", "silence-timeout"] },
      transcriptText: { not: null }
    },
    select: { id: true },
    take: BATCH_SIZE,
    orderBy: { endedAt: "desc" }
  });

  if (pending.length === 0) return 0;

  for (const call of pending) {
    // Check if a job for this callId is already in the queue to prevent duplicates
    const existing = await ratingQueue.getJobs(["waiting", "active", "delayed"]);
    const alreadyQueued = existing.some((j) => j.data?.callId === call.id);
    if (alreadyQueued) continue;

    await ratingQueue.add(
      { callId: call.id },
      {
        attempts: 2,
        backoff: { type: "fixed", delay: 30_000 },
        removeOnComplete: 100,
        removeOnFail: 200,
        timeout: 60_000 // 60s hard timeout per rating job
      }
    );
  }
  return pending.length;
}

// Use Bull's built-in repeatable job instead of setInterval.
// This survives process restarts cleanly (no duplicate intervals).
void ratingQueue.add(
  { callId: "__tick__" },
  {
    repeat: { every: 5 * 60 * 1000 },
    jobId: "rating-auto-tick",
    removeOnComplete: true,
    removeOnFail: true
  }
).catch(() => undefined);

// Startup tick after 30s — heals any historical mis-stamped rows first, then
// enqueues anything newly eligible for rating.
setTimeout(() => {
  void correctMisclassifiedSilenceTimeouts()
    .then((n) => {
      if (n > 0) console.log(`[ratingWorker] Startup correction healed ${n} mis-stamped silence-timeout call(s)`);
    })
    .catch(() => undefined);
  void enqueuePendingRatings()
    .then((n) => {
      if (n > 0) console.log(`[ratingWorker] Startup tick enqueued ${n} pending ratings`);
    })
    .catch(() => undefined);
}, 30_000);
