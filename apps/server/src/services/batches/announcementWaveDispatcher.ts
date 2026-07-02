import { prisma } from "../../db/prisma.js";
import { callQueue, enqueueCallJobsBulk } from "../../queues/callQueue.js";
import type { CallJobData } from "../../workers/callWorker.js";
import type { JobOptions } from "bull";

/**
 * WAVE-BASED dialing for ANNOUNCEMENT (one-way) batches.
 *
 * Instead of enqueueing every call of the batch up-front and letting the
 * pacing gate stagger an ever-flowing stream (which overlaps ~audioLength/gap
 * calls at once), announcement batches are dialed in strict WAVES:
 *
 *   1. Dial exactly `waveSize` calls (org.announcementMaxConcurrentCalls),
 *      spaced `announcementCallGapSeconds` apart by the existing pacing gate.
 *   2. Wait until EVERY call in the wave reaches a terminal status
 *      (completed / no-answer / busy / failed / timeout) — reported by the
 *      Plivo status webhook, which is the DB's source of truth.
 *   3. Only then dispatch the next wave. Repeat until the batch drains.
 *
 * Trigger points (all funnel through dispatchAnnouncementWaveIfReady, which
 * is idempotent and race-safe):
 *   - batch start / resume        → first wave
 *   - every terminal status webhook → next wave the instant the last wave
 *                                     call settles (real-time, no polling lag)
 *   - the 15s queue reconciler     → safety net if a webhook is ever missed
 *
 * Race safety: concurrent triggers pick the SAME oldest-first queued calls,
 * and enqueueCallJobsBulk collapses onto the deterministic "call:<id>" jobId,
 * so double-dispatch can never double-dial. Over-calling is impossible: a new
 * wave is only released when zero calls are on the line AND zero wave jobs
 * are still sitting in Bull.
 *
 * Scope: ONLY batches whose agent is conversationEngine="announcement" AND
 * whose org has announcementMaxConcurrentCalls > 0 (the wave size). Everything
 * else — two-way batches, campaigns, orgs with waveSize 0 — keeps the exact
 * legacy behaviour (handled: false → callers fall through to their old path).
 */

// A ringing/in-progress row older than this no longer blocks the next wave.
// Announcement calls live ~90s worst-case (ring ~35s + audio ~55s); a row
// stuck "ringing" for 5+ minutes means its webhook was lost — without this
// guard one lost webhook would freeze the whole batch forever.
const STALE_IN_FLIGHT_MS = 5 * 60 * 1000;

const WAVE_JOB_OPTS: JobOptions = {
  attempts: 3,
  backoff: { type: "fixed", delay: 5 * 60 * 1000 },
  removeOnComplete: 100,
  removeOnFail: 200
};

export interface WaveDispatchResult {
  /** true = this batch is wave-managed (announcement + waveSize>0); callers must NOT bulk-enqueue. */
  handled: boolean;
  /** How many calls the new wave dialed (0 = wave still in flight, or nothing left). */
  dispatched: number;
}

const NOT_HANDLED: WaveDispatchResult = { handled: false, dispatched: 0 };

export async function dispatchAnnouncementWaveIfReady(batchId: string): Promise<WaveDispatchResult> {
  const batch = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { id: true, status: true, agentId: true, fromNumber: true, telephonyProvider: true }
  });
  if (!batch?.agentId) return NOT_HANDLED;

  const agent = await prisma.agent.findUnique({
    where: { id: batch.agentId },
    select: { conversationEngine: true, organizationId: true }
  });
  if (agent?.conversationEngine !== "announcement") return NOT_HANDLED;

  const org = await prisma.organization.findUnique({
    where: { id: agent.organizationId },
    select: { announcementMaxConcurrentCalls: true }
  });
  const waveSize = org?.announcementMaxConcurrentCalls ?? 0;
  if (waveSize <= 0) return NOT_HANDLED; // wave mode off → legacy continuous flow

  // Wave-managed batch from here on (handled: true even when we dispatch 0).
  if (batch.status !== "active") return { handled: true, dispatched: 0 };

  // ── Gate 1: any call of this batch still on the line? ─────────────────────
  // ringing / in-progress rows are calls that have been dialed but not yet
  // settled by the status webhook. Ignore stale rows (lost webhook, see above).
  const staleCutoff = new Date(Date.now() - STALE_IN_FLIGHT_MS);
  const dialedInFlight = await prisma.call.count({
    where: {
      batchId,
      status: { in: ["ringing", "in-progress"] },
      startedAt: { gte: staleCutoff }
    }
  });
  if (dialedInFlight > 0) return { handled: true, dispatched: 0 };

  // ── Candidates: oldest queued calls, deterministic order ──────────────────
  // Deliberately NO answeredAt filter (unlike the reconciler): status "queued"
  // is the operator's explicit intent, and answeredAt often carries over from a
  // PREVIOUS attempt (answered mid-play → paused → re-queued). Filtering on it
  // made those calls permanently undialable and froze whole batches. Re-dialing
  // an announcement is harmless — it's a broadcast, not a conversation.
  const queued = await prisma.call.findMany({
    where: { batchId, status: "queued" },
    select: { id: true, organizationId: true, agentId: true, studentId: true, targetPhone: true },
    orderBy: { createdAt: "asc" },
    take: Math.max(waveSize * 3, 50) // enough to intersect with live jobs + fill a wave
  });
  if (queued.length === 0) return { handled: true, dispatched: 0 };

  // ── Gate 2: wave already dispatched but not yet picked up / dialed? ────────
  // A queued row with a live Bull job is a wave member waiting for a worker or
  // for its pacing-gate turn. If any exist, the current wave is still going.
  const liveJobs = await callQueue.getJobs(["waiting", "active", "delayed"]);
  const liveIds = new Set(
    liveJobs
      .map((j) => (j?.data as CallJobData | undefined)?.callId)
      .filter((id): id is string => typeof id === "string")
  );
  if (queued.some((c) => liveIds.has(c.id))) return { handled: true, dispatched: 0 };

  // ── All clear: release the next wave ───────────────────────────────────────
  const wave = queued.filter((c) => c.targetPhone && (c.agentId ?? batch.agentId)).slice(0, waveSize);
  if (wave.length === 0) return { handled: true, dispatched: 0 };

  await enqueueCallJobsBulk(
    wave.map((call) => ({
      data: {
        callId: call.id,
        organizationId: call.organizationId,
        studentId: call.studentId ?? undefined,
        agentId: (call.agentId ?? batch.agentId) as string,
        to: call.targetPhone as string,
        from: batch.fromNumber,
        provider: batch.telephonyProvider
      } satisfies CallJobData,
      opts: WAVE_JOB_OPTS
    }))
  );
  console.log(
    `[announceWave] Batch ${batchId}: dispatched wave of ${wave.length} call(s) (wave size ${waveSize})`
  );
  return { handled: true, dispatched: wave.length };
}
