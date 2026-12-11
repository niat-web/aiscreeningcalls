import { prisma } from "../db/prisma.js";
import { callQueue, enqueueCallJobsBulk } from "../queues/callQueue.js";
import { dispatchAnnouncementWaveIfReady } from "../services/batches/announcementWaveDispatcher.js";
import type { CallJobData } from "./callWorker.js";
import { reconcileCallSlots } from "./callSlotReconciler.js";
import type { JobOptions } from "bull";

/**
 * Self-healing reconciler for the call-dial queue.
 *
 * A call's dial depends on TWO things staying in sync: a DB row with
 * status="queued", and a matching Bull job in Redis. They can drift apart — a
 * Redis hiccup, a worker disconnect, or a machine restart can drop the Bull job
 * while the DB row stays "queued". When that happens the call is orphaned: it
 * shows "Queued" in the UI forever but nothing ever dials it.
 *
 * This poll (every 60s, like the campaign/batch schedulers) finds "queued" calls
 * belonging to ACTIVE batches/campaigns (plus standalone auto-callbacks) that
 * have NO live Bull job, and re-enqueues them. enqueueCallJobsBulk keys on the
 * deterministic jobId, so a call that DOES still have a job is a safe no-op —
 * there is no risk of double-dialing. Paused/draft parents are left untouched.
 */

// 15s (was 60s): a call that loses the concurrency/pacing race is deliberately
// left "queued" with no live Bull job (the in-worker defer can't safely re-add
// its own still-active jobId). This poll is the ONLY thing that re-dials those,
// so keep it snappy — an orphan heals within ~15s instead of stalling up to a
// minute. Still idempotent on the deterministic jobId, so no double-dial risk.
const POLL_MS = 15_000;
// Cap re-enqueues per tick so one poll can't fan out an unbounded burst.
const MAX_PER_TICK = 300;

const JOB_OPTS: JobOptions = {
  attempts: 3,
  backoff: { type: "fixed", delay: 5 * 60 * 1000 },
  removeOnComplete: 100,
  removeOnFail: 200
};

let running = false;

/** Call ids that currently have a live (waiting/active/delayed) Bull job. */
async function liveJobCallIds(): Promise<Set<string>> {
  const jobs = await callQueue.getJobs(["waiting", "active", "delayed"]);
  return new Set(
    jobs
      .map((j) => (j?.data as CallJobData | undefined)?.callId)
      .filter((id): id is string => typeof id === "string")
  );
}

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  // Keep each org's call-limit counter honest before anything is re-dialled.
  try {
    await reconcileCallSlots();
  } catch (err) {
    console.warn(`[callSlots] Check failed: ${(err as Error).message}`);
  }
  try {
    const live = await liveJobCallIds();
    let requeued = 0;

    // ── Active batches ──────────────────────────────────────────────────────
    const activeBatches = await prisma.batch.findMany({
      where: { status: "active" },
      select: { id: true, agentId: true, fromNumber: true, telephonyProvider: true }
    });
    for (const b of activeBatches) {
      if (requeued >= MAX_PER_TICK) break;
      // Wave-managed announcement batches: the dispatcher IS the refill
      // mechanism — it releases the next wave only when the previous one has
      // fully settled, and re-feeds any wave member whose job was dropped
      // (pacing-cap re-queue, Redis blip). Blast-enqueueing all queued calls
      // here would destroy the wave pacing, so hand off and skip.
      try {
        const wave = await dispatchAnnouncementWaveIfReady(b.id);
        if (wave.handled) {
          if (wave.dispatched > 0) {
            console.log(`[queueReconciler] Wave top-up: dispatched ${wave.dispatched} call(s) for batch ${b.id}`);
          }
          continue;
        }
      } catch (err) {
        console.warn(`[queueReconciler] Wave check failed for batch ${b.id}: ${(err as Error).message}`);
        continue; // don't fall through to blast-enqueue on a transient error
      }
      const queued = await prisma.call.findMany({
        // Guard against re-enqueuing a call that was already answered but is
        // stuck in "queued" — that would loop forever. CRITICAL Prisma-Mongo
        // quirk: `answeredAt: null` matches ONLY explicit BSON nulls, NOT
        // documents where the field was never written (fresh CSV uploads!).
        // Filtering on plain null silently excluded every fresh orphan, which
        // is why this reconciler never rescued stuck "Queued" calls. "Not
        // answered" must match unset OR null.
        where: {
          batchId: b.id,
          status: "queued",
          OR: [{ answeredAt: null }, { answeredAt: { isSet: false } }]
        },
        select: { id: true, organizationId: true, agentId: true, studentId: true, targetPhone: true },
        take: MAX_PER_TICK
      });
      const orphans = queued.filter(
        (c) => c.targetPhone && (c.agentId ?? b.agentId) && !live.has(c.id)
      );
      if (orphans.length > 0) {
        await enqueueCallJobsBulk(
          orphans.map((c) => ({
            data: {
              callId: c.id,
              organizationId: c.organizationId,
              studentId: c.studentId ?? undefined,
              agentId: c.agentId ?? b.agentId,
              to: c.targetPhone as string,
              from: b.fromNumber,
              provider: b.telephonyProvider
            } satisfies CallJobData,
            opts: JOB_OPTS
          }))
        );
        requeued += orphans.length;
        console.log(`[queueReconciler] Re-enqueued ${orphans.length} orphaned queued call(s) for batch ${b.id}`);
      }
    }

    // ── Active campaigns ────────────────────────────────────────────────────
    const activeCampaigns = await prisma.campaign.findMany({
      where: { status: "active" },
      select: { id: true, agentId: true, fromNumber: true, telephonyProvider: true }
    });
    for (const c of activeCampaigns) {
      if (requeued >= MAX_PER_TICK) break;
      const queued = await prisma.call.findMany({
        // Same unset-vs-null Prisma-Mongo quirk as the batch loop above.
        where: {
          campaignId: c.id,
          status: "queued",
          OR: [{ answeredAt: null }, { answeredAt: { isSet: false } }]
        },
        select: { id: true, organizationId: true, agentId: true, studentId: true, targetPhone: true },
        take: MAX_PER_TICK
      });
      const orphans = queued.filter(
        (call) => call.targetPhone && (call.agentId ?? c.agentId) && !live.has(call.id)
      );
      if (orphans.length > 0) {
        await enqueueCallJobsBulk(
          orphans.map((call) => ({
            data: {
              callId: call.id,
              organizationId: call.organizationId,
              campaignId: c.id,
              studentId: call.studentId ?? undefined,
              agentId: call.agentId ?? c.agentId,
              to: call.targetPhone as string,
              from: c.fromNumber,
              provider: c.telephonyProvider
            } satisfies CallJobData,
            opts: JOB_OPTS
          }))
        );
        requeued += orphans.length;
        console.log(`[queueReconciler] Re-enqueued ${orphans.length} orphaned queued call(s) for campaign ${c.id}`);
      }
    }

    // ── Standalone queued calls (auto-callbacks: no batch/campaign) ──────────
    if (requeued < MAX_PER_TICK) {
      const standalone = await prisma.call.findMany({
        // Same unset-vs-null Prisma-Mongo quirk as the batch loop above.
        where: {
          status: "queued",
          batchId: null,
          campaignId: null,
          agentId: { not: null },
          OR: [{ answeredAt: null }, { answeredAt: { isSet: false } }]
        },
        select: { id: true, organizationId: true, agentId: true, targetPhone: true, telephonyProvider: true },
        take: MAX_PER_TICK - requeued
      });
      const orphans = standalone.filter((c) => c.targetPhone && c.agentId && !live.has(c.id));
      if (orphans.length > 0) {
        await enqueueCallJobsBulk(
          orphans.map((c) => ({
            data: {
              callId: c.id,
              organizationId: c.organizationId,
              agentId: c.agentId as string,
              to: c.targetPhone as string,
              from: "", // callWorker resolves the agent's telephony number
              provider: c.telephonyProvider
            } satisfies CallJobData,
            opts: JOB_OPTS
          }))
        );
        requeued += orphans.length;
        console.log(`[queueReconciler] Re-enqueued ${orphans.length} orphaned standalone queued call(s)`);
      }
    }
  } catch (err) {
    console.warn(`[queueReconciler] Poll failed: ${(err as Error).message}`);
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Start the 60s queue-reconciliation poll. Idempotent — calling twice is a
 * no-op. Wired from index.ts at boot, alongside the campaign/batch schedulers.
 */
export function startCallQueueReconciler(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), POLL_MS);
  timer.unref();
  console.log(`[queueReconciler] Orphaned-queue reconciler armed every ${POLL_MS / 1000}s`);
}
