import { ratingQueue, type RatingJobData } from "../queues/ratingQueue.js";
import { prisma } from "../db/prisma.js";
import { ratingService } from "../services/rating/RatingService.js";

const BATCH_SIZE = 20;
// How many calls a single tick will enqueue at most — drain bigger backlogs in
// pages of BATCH_SIZE up to this cap so one tick can clear a sizeable queue
// without holding Redis hostage with an unbounded scan.
const MAX_PER_TICK = 200;
// Failed calls are auto-retried up to this many attempts before being left
// alone (matches the "give up on permanently-failing transcripts" policy).
const MAX_RATING_ATTEMPTS = 3;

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

/**
 * Settle calls that are stuck "pending" with no transcript.
 *
 * enqueuePendingRatings only selects rows where `transcriptText` is not null,
 * so a terminal call that produced no transcript could never be picked up — it
 * sat at ratingStatus "pending" forever, inflating the Ratings page's pending
 * counter with work that no tick would ever do. finalizeCallRecord now settles
 * these at write time; this sweep clears the ones already in the table.
 *
 * Deliberately narrow: only terminal, rateable statuses with a genuinely absent
 * transcript. A call still in flight, or one that has a transcript and is
 * legitimately awaiting its turn, is untouched.
 */
export async function settleUnratableCalls(): Promise<number> {
  const result = await prisma.call.updateMany({
    where: {
      ratingStatus: "pending",
      status: { in: ["completed", "timeout", "silence-timeout"] },
      OR: [{ transcriptText: null }, { transcriptText: "" }]
    },
    data: { ratingStatus: "skipped" }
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
  const eligibleStatus = { in: ["completed", "timeout", "silence-timeout"] };

  // Auto-retry: resurrect failed calls that still have attempts left by flipping
  // them back to "pending" up front, so the normal pending selection below picks
  // them up. The rateCall catch path bumps ratingAttempts, so this naturally
  // stops once a transcript has exhausted its retries.
  await prisma.call
    .updateMany({
      where: {
        ...(organizationId ? { organizationId } : {}),
        ratingStatus: "failed",
        ratingAttempts: { lt: MAX_RATING_ATTEMPTS },
        status: eligibleStatus,
        transcriptText: { not: null }
      },
      data: { ratingStatus: "pending" }
    })
    .catch((err) =>
      console.error("[ratingWorker] failed-retry reset error:", (err as Error).message)
    );

  // Hoist the queue scan OUT of the loop — it used to run one full getJobs()
  // Redis fetch per pending call (O(n·m)). Fetch the in-flight set once.
  const existing = await ratingQueue.getJobs(["waiting", "active", "delayed"]);
  const queuedCallIds = new Set(
    existing.map((j) => j.data?.callId).filter((id): id is string => typeof id === "string")
  );

  // Drain the backlog in pages (oldest first → FIFO) up to MAX_PER_TICK so one
  // tick can clear a sizeable queue instead of nibbling 20 at a time.
  let enqueued = 0;
  let skip = 0;
  while (enqueued < MAX_PER_TICK) {
    const pending = await prisma.call.findMany({
      where: {
        ...(organizationId ? { organizationId } : {}),
        ratingStatus: "pending",
        status: eligibleStatus,
        transcriptText: { not: null }
      },
      select: { id: true },
      take: BATCH_SIZE,
      skip,
      orderBy: { endedAt: "asc" } // FIFO — grade the oldest pending calls first
    });
    if (pending.length === 0) break;
    skip += pending.length;

    for (const call of pending) {
      if (enqueued >= MAX_PER_TICK) break;
      if (queuedCallIds.has(call.id)) continue;
      // Deterministic jobId → Bull atomically rejects a duplicate add even when
      // two ticks (auto-tick + manual /reload) race, closing the TOCTOU window.
      await ratingQueue.add(
        { callId: call.id },
        {
          jobId: `rating:${call.id}`,
          attempts: 2,
          backoff: { type: "fixed", delay: 30_000 },
          removeOnComplete: 100,
          removeOnFail: 200,
          timeout: 60_000 // 60s hard timeout per rating job
        }
      );
      queuedCallIds.add(call.id);
      enqueued++;
    }

    // Fewer rows than a full page means we've reached the end of the backlog.
    if (pending.length < BATCH_SIZE) break;
  }
  return enqueued;
}

// Use Bull's built-in repeatable job instead of setInterval.
// This survives process restarts cleanly (no duplicate intervals).
// Interval + on/off are now read from PlatformConfig at boot so the
// super-admin can change them from the /platform/config page without
// redeploying. `reconfigureRatingAutoTick` is also exported for the
// platform route to call after a PATCH /config so the change takes
// effect immediately.

const RATING_TICK_JOB_ID = "rating-auto-tick";

/**
 * Remove any existing rating-auto-tick repeatable job. Safe to call even
 * when no such job exists.
 */
async function removeExistingAutoTick(): Promise<void> {
  try {
    const repeatable = await ratingQueue.getRepeatableJobs();
    for (const job of repeatable) {
      if (job.id === RATING_TICK_JOB_ID || job.name === "__default__") {
        // Bull identifies repeatable jobs by their repeat key — pass the
        // full descriptor back to removeRepeatableByKey().
        try {
          await ratingQueue.removeRepeatableByKey(job.key);
        } catch {
          // ignore
        }
      }
    }
  } catch (err) {
    console.warn(`[ratingWorker] removeExistingAutoTick failed: ${(err as Error).message}`);
  }
}

/**
 * Apply the current PlatformConfig to the rating auto-tick:
 *   - enabled=false → remove the repeatable job entirely (no more ticks)
 *   - enabled=true  → add the repeatable job with the chosen interval
 * Idempotent — always removes the previous job before adding the new one
 * so changing the interval doesn't leave two ticks running.
 */
export async function reconfigureRatingAutoTick(
  enabled: boolean,
  intervalMinutes: number
): Promise<void> {
  await removeExistingAutoTick();
  if (!enabled) {
    console.log(`[ratingWorker] Auto-tick DISABLED by platform config`);
    return;
  }
  const clamped = Math.max(1, Math.min(60, Math.round(intervalMinutes)));
  await ratingQueue
    .add(
      { callId: "__tick__" },
      {
        repeat: { every: clamped * 60 * 1000 },
        jobId: RATING_TICK_JOB_ID,
        removeOnComplete: true,
        removeOnFail: true
      }
    )
    .catch((err) =>
      console.warn(`[ratingWorker] add tick failed: ${(err as Error).message}`)
    );
  console.log(`[ratingWorker] Auto-tick armed every ${clamped} min`);
}

// Initial arming at boot — read from PlatformConfig, default to enabled
// every 5 min so behaviour matches the old hardcoded path if config is
// unreachable.
void (async () => {
  try {
    const cfg = await prisma.platformConfig.findFirst();
    const enabled = cfg?.ratingsAutoRefreshEnabled ?? true;
    const interval = cfg?.ratingsAutoRefreshIntervalMinutes ?? 5;
    await reconfigureRatingAutoTick(enabled, interval);
  } catch (err) {
    console.warn(
      `[ratingWorker] Could not read PlatformConfig at boot, defaulting to 5-min tick: ${(err as Error).message}`
    );
    await reconfigureRatingAutoTick(true, 5);
  }
})();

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
