import { callQueue, enqueueCallJob } from "../queues/callQueue.js";
import { dispatchAnnouncementWaveIfReady } from "../services/batches/announcementWaveDispatcher.js";
import { prisma } from "../db/prisma.js";
import { createTelephonyProviderFromCredential } from "../services/telephony/TelephonyFactory.js";
import { env } from "../config/env.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";
import { prewarmWelcomeAudio } from "../websocket/MediaBridgeServer.js";
import { waitForCallCompletion } from "./callCompletion.js";
import { setCallContext, setAgentConfigCache, setCallFieldsCache } from "../services/telephony/callContextCache.js";
import { saveDialContext } from "../services/telephony/dialContextStore.js";
import { checkQuota } from "../utils/quota.js";
import { acquireOrgQuotaLock, tryAcquireOrgCallSlot, releaseOrgCallSlot, tryAcquireAnnouncementDialSlot, reserveGlobalDialSlot } from "../utils/redisLock.js";
import { isPhoneSuppressed } from "../services/keypad/keypad.js";

export interface CallJobData {
  callId: string;
  organizationId: string;
  campaignId?: string;
  studentId?: string;
  agentId: string;
  to: string;
  from: string;
  provider: string;
}

// Gap held between back-to-back batch / campaign calls. Gives the candidate
// time to hang up cleanly, the audio bridge time to flush, and the provider
// time to release the channel before the next dial. Doesn't apply to one-off
// test calls (no batchId / campaignId), which can fire immediately.
const BATCH_CALL_GAP_MS = 15_000;

// Platform-wide ceiling on how many calls this worker process will run at once.
// This is the absolute cap across ALL orgs on a single machine — it bounds RAM
// (each live call holds warm LLM/STT/TTS sessions + audio buffers) and protects
// the telephony account's total concurrent-channel limit. Per-org fairness is
// enforced separately by each org's Organization.maxConcurrentCalls (below).
// Tune via CALL_WORKER_CONCURRENCY; default 1 preserves the old strictly-
// sequential behaviour until it's deliberately raised.
const CALL_WORKER_CONCURRENCY = Math.max(1, env.CALL_WORKER_CONCURRENCY ?? 1);

// When an org is at its concurrency ceiling, this worker re-checks for a freed
// slot on this interval (holding its own worker slot meanwhile). Short enough to
// claim a slot promptly, long enough not to hammer Redis.
const ORG_CONCURRENCY_REQUEUE_DELAY_MS = 3_000;

// Hard cap on how long a single job will wait for an org slot before giving up
// and deferring the call back to the queue. Bounds how long one worker slot can
// be tied up waiting (CALL_WORKER_CONCURRENCY slots are finite).
//
// Now env-tunable (default 15s, was a hardcoded 60s). The old value livelocked
// the fleet: with 16 workers against an org ceiling of 2, fourteen workers each
// pinned themselves for a full minute while the 15s reconciler re-enqueued the
// very calls they had just deferred — the whole fleet burned to run 2 calls.
// Shorter waits free the worker fast enough that the queue keeps cycling, and
// a slot that frees mid-wait is still caught by the 3s re-check below.
const ORG_CONCURRENCY_MAX_WAIT_MS = env.ORG_CONCURRENCY_MAX_WAIT_MS;

// Statuses that mean "the candidate never had a real conversation" — these
// are the ones eligible for the final retry pass after the initial run.
// "completed" + "canceled" are intentionally excluded.
const RETRYABLE_STATUSES = ["failed", "no-answer", "busy", "timeout"];

// Statuses that mean the call genuinely happened (or definitively resolved).
// Used to (a) avoid clobbering a real outcome with "failed" if a post-dial step
// throws, and (b) avoid re-dialing a call the candidate already engaged with.
const TERMINAL_REAL = ["completed", "silence-timeout", "no-answer", "busy", "canceled", "timeout"];

// Once-per-batch retry pass: after every call in the batch has reached a
// terminal status, re-dial any candidate whose call ended in failed /
// no-answer / busy / timeout. This is the user-visible "give every
// unreachable candidate one more shot" behavior. The retry pass itself uses
// subStatus="final-retry" so we never loop — second-pass calls don't trigger
// a third pass even if they also fail.
export async function triggerFinalRetryIfBatchDone(batchId: string): Promise<void> {
  // 0. If the batch itself is paused, never finalize — the operator paused it
  //    on purpose and Resume must stay available. (Announcement calls that were
  //    skipped while paused carry status="paused"; finalizing here would strand
  //    them and hide the Resume button.)
  const batchStatus = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { status: true }
  });
  if (batchStatus?.status === "paused") return;

  // 1. Are any calls in this batch still in flight OR paused (not yet dialed)?
  //    "in-progress" is included so an answered announcement/two-way call that
  //    is still live doesn't let the batch finalize early; "paused" is included
  //    so a partially-paused batch never flips to completed with undialed items.
  const inFlight = await prisma.call.count({
    where: { batchId, status: { in: ["pending", "queued", "ringing", "in-progress", "paused"] } }
  });
  if (inFlight > 0) return;

  // 2. Have we already done the retry pass for this batch? Detected by the
  //    subStatus marker we set when enqueuing retries.
  const alreadyRetried = await prisma.call.count({
    where: { batchId, subStatus: "final-retry" }
  });
  if (alreadyRetried > 0) {
    // Pass already ran — finalize the batch as completed. Idempotent, so it's
    // safe even if two settling calls reach here at once.
    await prisma.batch.update({ where: { id: batchId }, data: { status: "completed" } });
    console.log(`[callWorker] Batch ${batchId} marked completed (retry pass already done)`);
    return;
  }

  // 2b. Atomically claim the retry pass. When the batch's last few calls settle
  //     near-simultaneously, each worker can pass the inFlight/alreadyRetried
  //     guards before any of them has marked calls "final-retry" — without this
  //     gate they'd ALL enqueue the retry pass and double-dial. Flip
  //     finalRetryDone false→true in one atomic updateMany; only the worker
  //     that flips it (count === 1) proceeds. The flag is reset to false on
  //     batch (re)start/resume/retry so a future run can sweep again.
  const claim = await prisma.batch.updateMany({
    where: { id: batchId, finalRetryDone: false },
    data: { finalRetryDone: true }
  });
  if (claim.count !== 1) {
    console.log(`[callWorker] Batch ${batchId} final-retry pass already claimed — skipping`);
    return;
  }

  // 3. Find the eligible calls.
  const toRetry = await prisma.call.findMany({
    where: { batchId, status: { in: RETRYABLE_STATUSES } },
    select: {
      id: true,
      organizationId: true,
      agentId: true,
      targetPhone: true,
      studentId: true
    }
  });

  if (toRetry.length === 0) {
    // Nothing to retry — finalize batch.
    await prisma.batch.update({ where: { id: batchId }, data: { status: "completed" } });
    console.log(`[callWorker] Batch ${batchId} marked completed (no retries needed)`);
    return;
  }

  // 4. Look up the batch's dial config (provider + fromNumber).
  const batchRow = await prisma.batch.findUnique({
    where: { id: batchId },
    select: { telephonyProvider: true, fromNumber: true }
  });
  if (!batchRow) return;

  // 5. Mark every retryable call "queued" first, THEN hand off. Wave-managed
  //    announcement batches release the retries in waves (the dispatcher +
  //    terminal-webhook chain drains them just like the first pass); everything
  //    else keeps the legacy enqueue-each behaviour. attempts=1 → no Bull-level
  //    retries on the retry pass; subStatus marks them so we don't loop.
  const retryable = toRetry.filter((c) => c.targetPhone && c.agentId);
  let requeued = 0;
  for (const c of retryable) {
    await prisma.call.update({
      where: { id: c.id },
      data: {
        status: "queued",
        subStatus: "final-retry",
        startedAt: new Date(),
        endedAt: null,
        // Clear the prior attempt's duration so a re-queued call shows "--"
        // (not a stale "0m 7s") while it waits to be re-dialed. answeredAt is
        // attempt-scoped too — a stale value hides the re-queued call from the
        // wave dispatcher / reconciler (both skip answered "queued" rows).
        durationSeconds: null,
        errorMessage: null,
        answeredAt: null
      }
    });
    requeued++;
  }

  const wave = await dispatchAnnouncementWaveIfReady(batchId).catch(() => ({ handled: false, dispatched: 0 }));
  if (!wave.handled) {
    for (const c of retryable) {
      await enqueueCallJob(
        {
          callId: c.id,
          organizationId: c.organizationId,
          studentId: c.studentId ?? undefined,
          agentId: c.agentId as string,
          to: c.targetPhone as string,
          from: batchRow.fromNumber,
          provider: batchRow.telephonyProvider
        } satisfies CallJobData,
        {
          attempts: 1,
          removeOnComplete: 100,
          removeOnFail: 200
        }
      );
    }
  }

  console.log(
    `[callWorker] Final retry pass for batch ${batchId}: re-queued ${requeued} call(s)` +
    (wave.handled ? ` (wave dialing, first wave ${wave.dispatched})` : "")
  );
}

// Campaign equivalent of triggerFinalRetryIfBatchDone. Campaigns previously had
// NO finalization or final-retry pass (only batches did), so a campaign's
// status stayed "active" forever and unreachable candidates never got a second
// shot. This mirrors the batch logic: once no calls are in flight, re-dial the
// failed/no-answer/busy/timeout calls once (subStatus="final-retry"), then mark
// the campaign "completed".
export async function triggerFinalRetryIfCampaignDone(campaignId: string): Promise<void> {
  const campaignStatus = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { status: true }
  });
  if (campaignStatus?.status === "paused") return;

  const inFlight = await prisma.call.count({
    where: { campaignId, status: { in: ["pending", "queued", "ringing", "in-progress", "paused"] } }
  });
  if (inFlight > 0) return;

  const alreadyRetried = await prisma.call.count({
    where: { campaignId, subStatus: "final-retry" }
  });
  if (alreadyRetried > 0) {
    // Idempotent finalize — safe under concurrency.
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: "completed" } });
    console.log(`[callWorker] Campaign ${campaignId} marked completed (retry pass already done)`);
    return;
  }

  // Atomically claim the retry pass — same race guard as the batch path. Only
  // the worker that flips finalRetryDone false→true proceeds to enqueue the
  // retries; the flag is reset on campaign (re)start/resume/retry.
  const claim = await prisma.campaign.updateMany({
    where: { id: campaignId, finalRetryDone: false },
    data: { finalRetryDone: true }
  });
  if (claim.count !== 1) {
    console.log(`[callWorker] Campaign ${campaignId} final-retry pass already claimed — skipping`);
    return;
  }

  const toRetry = await prisma.call.findMany({
    where: { campaignId, status: { in: RETRYABLE_STATUSES } },
    select: { id: true, organizationId: true, agentId: true, targetPhone: true, studentId: true }
  });

  if (toRetry.length === 0) {
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: "completed" } });
    console.log(`[callWorker] Campaign ${campaignId} marked completed (no retries needed)`);
    return;
  }

  const campaignRow = await prisma.campaign.findUnique({
    where: { id: campaignId },
    select: { telephonyProvider: true, fromNumber: true }
  });
  if (!campaignRow) return;

  let requeued = 0;
  for (const c of toRetry) {
    if (!c.targetPhone || !c.agentId) continue;
    await prisma.call.update({
      where: { id: c.id },
      data: {
        status: "queued",
        subStatus: "final-retry",
        startedAt: new Date(),
        endedAt: null,
        // Clear the prior attempt's duration so a re-queued call shows "--"
        // (not a stale "0m 7s") while it waits to be re-dialed. answeredAt is
        // attempt-scoped too — a stale value hides the re-queued call from the
        // wave dispatcher / reconciler (both skip answered "queued" rows).
        durationSeconds: null,
        errorMessage: null,
        answeredAt: null
      }
    });
    await enqueueCallJob(
      {
        callId: c.id,
        organizationId: c.organizationId,
        campaignId,
        studentId: c.studentId ?? undefined,
        agentId: c.agentId,
        to: c.targetPhone,
        from: campaignRow.fromNumber,
        provider: campaignRow.telephonyProvider
      } satisfies CallJobData,
      { attempts: 1, removeOnComplete: 100, removeOnFail: 200 }
    );
    requeued++;
  }

  console.log(
    `[callWorker] Final retry pass for campaign ${campaignId}: re-enqueued ${requeued} call(s)`
  );
}

// Concurrency is platform-wide (CALL_WORKER_CONCURRENCY) and per-org fairness is
// enforced below via Organization.maxConcurrentCalls + a shared Redis counter.
// With CALL_WORKER_CONCURRENCY=1 this is identical to the old strictly-
// sequential behaviour. Raising it lets independent calls (across orgs, or
// within one org up to its ceiling) run at the same time on this machine.
callQueue.process(CALL_WORKER_CONCURRENCY, async (job) => {
  const data = job.data as CallJobData;
  const { callId, studentId, agentId, to, from, provider } = data;

  console.log(`[callWorker] Processing call ${callId} → ${to} via ${provider}`);

  // Per-org dial-time quota lock release. Hoisted so the catch can release it
  // too if the dial throws before the normal release. Defaults to a no-op until
  // the lock is actually acquired below.
  let releaseQuotaLockOnce: () => Promise<void> = async () => {};

  // Per-org live-call concurrency slot release. Hoisted like the quota lock so
  // both the success path and the outer catch release exactly once. No-op until
  // a slot is actually reserved below.
  let releaseCallSlotOnce: () => Promise<void> = async () => {};

  try {
    // Per-batch / per-campaign pause: if the parent batch or campaign is
    // paused, mark this call as "paused" and finish the job successfully so
    // the queue keeps moving for other batches/campaigns. The resume endpoint
    // re-enqueues these calls.
    const callRow = await prisma.call.findUnique({
      where: { id: callId },
      // target*/metadataJson ride along in this SAME query (no extra round
      // trip) so the dial-context caches can hand them to the media bridge —
      // letting pickup skip its own Call fetch on the welcome critical path.
      select: {
        batchId: true, campaignId: true, status: true, answeredAt: true, providerCallId: true,
        targetName: true, targetPhone: true, targetEmail: true, metadataJson: true
      }
    });
    if (callRow?.batchId) {
      const batch = await prisma.batch.findUnique({
        where: { id: callRow.batchId },
        select: { status: true }
      });
      if (batch?.status === "paused") {
        console.log(`[callWorker] Skipping call ${callId} — batch is paused`);
        await prisma.call.update({ where: { id: callId }, data: { status: "paused" } });
        return { success: true, skipped: "batch_paused" };
      }
    }
    if (callRow?.campaignId) {
      const campaign = await prisma.campaign.findUnique({
        where: { id: callRow.campaignId },
        select: { status: true }
      });
      if (campaign?.status === "paused") {
        console.log(`[callWorker] Skipping call ${callId} — campaign is paused`);
        await prisma.call.update({ where: { id: callId }, data: { status: "paused" } });
        return { success: true, skipped: "campaign_paused" };
      }
    }

    // Honor keypad snooze/opt-out actions before reserving quota or placing a
    // billable provider call.
    if (callRow?.targetPhone && (await isPhoneSuppressed(data.organizationId, callRow.targetPhone))) {
      console.log(`[callWorker] Skipping call ${callId} — ${callRow.targetPhone} is snoozed or opted out`);
      await prisma.call.update({
        where: { id: callId },
        data: {
          status: "skipped",
          subStatus: "suppressed",
          ratingStatus: "skipped",
          endedAt: new Date()
        }
      });
      if (studentId) {
        await prisma.student.update({
          where: { id: studentId },
          data: { latestStatus: "skipped", lastCalledAt: new Date() }
        });
      }
      if (callRow.batchId) await triggerFinalRetryIfBatchDone(callRow.batchId);
      if (callRow.campaignId) await triggerFinalRetryIfCampaignDone(callRow.campaignId);
      return { success: true, skipped: "suppressed" };
    }

    // Idempotency guard: never re-dial a call the candidate already engaged
    // with (answeredAt set) or that definitively resolved. Prevents a Bull
    // retry or a re-enqueue from placing a second call to someone who was
    // already reached. (failed / no-answer / busy with no answeredAt remain
    // re-dialable — those are exactly what the retry passes target.)
    //
    // Also skip a call that's genuinely mid-dial RIGHT NOW: status
    // "ringing"/"in-progress". Do NOT key this off providerCallId alone — a
    // retried/re-queued call still carries the providerCallId from its PREVIOUS
    // attempt, so treating "has providerCallId" as in-flight wrongly skips
    // EVERY retry (the call sits in "queued" forever, never re-dialed).
    // Duplicate concurrent dials are already prevented by the deterministic
    // jobId ("call:<id>") + the dial-time Redis lock; a real in-flight dial
    // always shows status ringing/in-progress (or answeredAt), caught below.
    const dialInFlight =
      Boolean(callRow) && ["ringing", "in-progress"].includes(callRow!.status);
    if (
      callRow &&
      (callRow.answeredAt ||
        ["completed", "silence-timeout", "canceled"].includes(callRow.status) ||
        dialInFlight)
    ) {
      // A call that was already answered (answeredAt set) but is still sitting in
      // a pre-dial status ("queued"/"paused"/"placing") would otherwise be
      // skipped here on every tick AND re-enqueued by the reconciler forever —
      // an infinite loop that never dials and never settles. Settle it to
      // "completed" once so it leaves the queue for good. (Not touched when it's
      // genuinely mid-dial — ringing/in-progress — or already terminal.)
      const PRE_DIAL = ["queued", "paused", "placing"];
      if (callRow.answeredAt && !dialInFlight && PRE_DIAL.includes(callRow.status)) {
        await prisma.call
          .update({ where: { id: callId }, data: { status: "completed" } })
          .catch(() => undefined);
        console.log(`[callWorker] Call ${callId} was answered but stuck in "${callRow.status}" — settled to "completed"`);
        return { success: true, skipped: "settled_answered", status: "completed" };
      }
      console.log(`[callWorker] Call ${callId} already handled (status=${callRow.status}) — skipping re-dial`);
      return { success: true, skipped: "already_handled", status: callRow.status };
    }

    // Serialize the dial-time quota gate per org with a short Redis lock so two
    // workers (on different machines) can't both pass checkQuota for the same
    // org before either has placed its call — that races past the monthly cap.
    // Degrades to no-op (current behaviour) when Redis is unreachable. Held only
    // across the quota check + dial, then released BEFORE the long
    // waitForCallCompletion so it never blocks other dials for the same org. The
    // release is idempotent and also fires from the outer catch.
    const releaseQuotaLock = await acquireOrgQuotaLock(data.organizationId);
    let quotaLockReleased = false;
    releaseQuotaLockOnce = async () => {
      if (quotaLockReleased) return;
      quotaLockReleased = true;
      await releaseQuotaLock();
    };

    // Re-check the monthly-minute quota at dial time (NOT just at start/resume).
    // A campaign that was under quota when started can blow past the cap across
    // retries / the final-retry pass — gate every actual dial. On failure we
    // mark the call failed and return success (no rethrow) so the queue keeps
    // draining without spending more minutes or triggering Bull retries.
    const dialQuota = await checkQuota(data.organizationId, "minutes");
    if (!dialQuota.ok) {
      console.warn(`[callWorker] Quota exceeded for org ${data.organizationId} — not dialing call ${callId}`);
      await prisma.call.update({
        where: { id: callId },
        data: {
          status: "failed",
          subStatus: "quota-exceeded",
          errorMessage: dialQuota.message ?? "Monthly minute limit reached.",
          endedAt: new Date()
        }
      });
      if (studentId) {
        await prisma.student.update({
          where: { id: studentId },
          data: { latestStatus: "failed", lastCalledAt: new Date() }
        });
      }
      await releaseQuotaLockOnce();
      return { success: true, skipped: "quota_exceeded" };
    }

    // ─── Per-org live-call concurrency gate ──────────────────────────────────
    // Reserve one of this org's concurrency slots (shared across machines via
    // Redis). The ceiling is the super-admin-controlled
    // Organization.maxConcurrentCalls. When the org is already at its ceiling we
    // do NOT re-enqueue (that would collide with this job's deterministic
    // "call:<id>" jobId while it's still active) — instead we hold this worker
    // slot and re-check until a slot frees or a cap is hit. The dial-time quota
    // lock is released first so waiting here never blocks other dials for this
    // org. Fails open (slot granted immediately) when Redis is down, exactly
    // like the quota lock.
    const [orgRow, engineRow] = await Promise.all([
      prisma.organization.findUnique({
        where: { id: data.organizationId },
        select: { maxConcurrentCalls: true, announcementMaxConcurrentCalls: true }
      }),
      // Tiny lookup for the engine so announcement calls can use their own
      // concurrency ceiling. (The full agent is loaded later; this is just the
      // one field we need before the slot is acquired.)
      prisma.agent.findUnique({ where: { id: agentId }, select: { conversationEngine: true } })
    ]);
    // Announcement (one-way) calls can use their OWN concurrency ceiling so a
    // bulk blast runs more in parallel than the two-way limit. Falls back to
    // maxConcurrentCalls when the announcement ceiling is 0/unset. Two-way calls
    // always use maxConcurrentCalls.
    const isAnnouncementCall = engineRow?.conversationEngine === "announcement";
    const announcementConc = orgRow?.announcementMaxConcurrentCalls ?? 0;
    const orgConcurrencyLimit =
      isAnnouncementCall && announcementConc > 0
        ? Math.max(1, announcementConc)
        : Math.max(1, orgRow?.maxConcurrentCalls ?? 1);

    // Two-way calls use the shared per-org concurrency counter as a hard ceiling.
    // Announcement (one-way) calls DELIBERATELY skip it. Reasons:
    //   1) It never actually capped announcements — the slot is released at dial
    //      time (fast-return below), so it never bounded how many play at once.
    //   2) It was actively HARMFUL: holding a slot across the acquire→dial window
    //      leaks it whenever a worker is killed or Redis blips (rolling deploy,
    //      OOM, network hiccup). Leaked slots inflate the shared counter until it
    //      sticks at the ceiling, after which EVERY dial is rejected and the whole
    //      blast silently halts (calls stuck "queued", batch still Active) until
    //      the 30-min TTL expires. That was the "dialing just stopped" stall.
    // Announcement outflow is fully paced by the gap gate below (≈ one dial per
    // gapSeconds → ≈ callDuration ÷ gap running at once), which can't wedge.
    let slotGranted = isAnnouncementCall
      ? true
      : await tryAcquireOrgCallSlot(data.organizationId, orgConcurrencyLimit);
    if (!slotGranted) {
      // Release the quota lock before waiting so a queued call for THIS org isn't
      // blocked on the lock while we wait for one of its in-flight calls to end.
      await releaseQuotaLockOnce();
      const waitDeadline = Date.now() + ORG_CONCURRENCY_MAX_WAIT_MS;
      while (!slotGranted && Date.now() < waitDeadline) {
        // Bail out early if the parent batch/campaign was paused while we waited.
        if (callRow?.batchId) {
          const b = await prisma.batch.findUnique({ where: { id: callRow.batchId }, select: { status: true } });
          if (b?.status === "paused") {
            await prisma.call.update({ where: { id: callId }, data: { status: "paused" } }).catch(() => {});
            return { success: true, skipped: "batch_paused_while_waiting" };
          }
        }
        await new Promise((r) => setTimeout(r, ORG_CONCURRENCY_REQUEUE_DELAY_MS));
        slotGranted = await tryAcquireOrgCallSlot(data.organizationId, orgConcurrencyLimit);
      }
      if (!slotGranted) {
        // Still no slot after the cap — leave the call dialable and let the next
        // queue drain / final-retry pass pick it up rather than dialing over the
        // org's ceiling. Re-acquire the quota lock path is unnecessary here.
        console.warn(
          `[callWorker] Org ${data.organizationId} still at concurrency limit (${orgConcurrencyLimit}) ` +
          `after ${ORG_CONCURRENCY_MAX_WAIT_MS}ms — deferring call ${callId}`
        );
        // Leave the DB row "queued" and let THIS job finish. We must NOT re-add
        // via enqueueCallJob here: this job still holds the deterministic jobId
        // ("call:<id>"), so getJob() returns ourselves, remove() fails on the
        // locked active job, and add() is silently rejected as a duplicate — the
        // net effect is a call stranded in "queued" with NO live dial job behind
        // it (the "stuck Queued forever" bug). The orphaned-queue reconciler
        // (runs every 15s over active batches/campaigns) re-enqueues it cleanly
        // once this job has completed and released its jobId.
        await prisma.call.update({ where: { id: callId }, data: { status: "queued" } }).catch(() => {});
        return { success: true, skipped: "org_concurrency_limit" };
      }
    }
    // Slot reserved — ensure it's released exactly once when the call settles
    // (success path below) or on any error (outer catch).
    let callSlotReleased = false;
    releaseCallSlotOnce = async () => {
      if (callSlotReleased) return;
      callSlotReleased = true;
      // Announcement calls never took a slot (see above), so releasing would
      // wrongly decrement the shared counter — make it a no-op for them.
      if (isAnnouncementCall) return;
      await releaseOrgCallSlot(data.organizationId);
    };

    // Mark call as ringing
    await prisma.call.update({
      where: { id: callId },
      data: { status: "ringing", startedAt: new Date() }
    });

    // Build WebSocket media stream URL (http→ws, https→wss)
    const wsUrl = env.SERVER_URL.replace(/^http/, "ws");
    const mediaStreamUrl = `${wsUrl}/ws/media/${callId}`;

    // Resolve the telephony credential for this agent (DB first, env fallback).
    // When the agent has a linked credential, its phone number overrides the
    // job's `from` — unless the job explicitly supplied one (e.g. campaign).
    const agent = await prisma.agent.findUnique({ where: { id: agentId } });
    // Any dial (test call, batch, or campaign) is agent activity — bump the
    // inactivity clock so the agent stays out of the "Inactive" bucket and in
    // the boot welcome prewarm. Fire-and-forget: must never delay the dial.
    if (agent) {
      prisma.agent
        .update({ where: { id: agentId }, data: { lastActiveAt: new Date() } })
        .catch((err) => console.warn(`[callWorker] lastActiveAt bump failed for ${agentId}: ${(err as Error).message}`));
    }

    // ── ANNOUNCEMENT-ONLY dial pacing (super-admin per-org gap) ──────────────
    // For announcement (one-way) agents, honour the org's
    // announcementCallGapSeconds so bulk blasts go out at "one call every N
    // seconds" instead of all at once. TWO-WAY conversation agents skip this
    // entirely — their pacing stays exactly as before (maxConcurrentCalls). The
    // gate is a shared Redis cooldown; when the window is held we wait exactly
    // the remaining time, then re-check, producing a steady one-per-gap cadence
    // across both machines. Bounded by ORG_CONCURRENCY_MAX_WAIT_MS so a call is
    // never held indefinitely; if the wait is exhausted the call is re-queued.
    if (agent?.conversationEngine === "announcement") {
      const orgPace = await prisma.organization.findUnique({
        where: { id: data.organizationId },
        select: { announcementCallGapSeconds: true, announcementPacedAgentIds: true }
      });
      const gapSeconds = Math.max(0, orgPace?.announcementCallGapSeconds ?? 0);
      // Scope: empty list = pace ALL announcement agents; non-empty = pace ONLY
      // the listed agents (others dial with no gap). Two-way is already excluded
      // by the engine check above.
      const pacedIds = orgPace?.announcementPacedAgentIds ?? [];
      const agentIsPaced = pacedIds.length === 0 || pacedIds.includes(agentId);
      if (gapSeconds > 0 && agentIsPaced) {
        const paceDeadline = Date.now() + ORG_CONCURRENCY_MAX_WAIT_MS;
        for (;;) {
          const gate = await tryAcquireAnnouncementDialSlot(data.organizationId, gapSeconds);
          if (gate.allowed) break;
          if (Date.now() + gate.waitMs > paceDeadline) {
            // Would exceed our max hold — re-queue this announcement call for a
            // later drain instead of holding the worker slot any longer.
            console.log(
              `[callWorker] Announcement pacing: org ${data.organizationId} gap=${gapSeconds}s — ` +
              `re-queuing call ${callId} (waited past cap)`
            );
            // Same rule as the concurrency defer above: do NOT enqueueCallJob from
            // inside this still-active job (self-jobId collision → silent no-op →
            // stranded "queued"). Release our slot/lock, leave the row "queued",
            // and let the 15s orphaned-queue reconciler re-dial it cleanly.
            await prisma.call.update({ where: { id: callId }, data: { status: "queued" } }).catch(() => {});
            await releaseCallSlotOnce();
            await releaseQuotaLockOnce();
            return { success: true, skipped: "announcement_pacing" };
          }
          await new Promise((r) => setTimeout(r, gate.waitMs + 25));
        }
      }
    }
    const telephonyCred = await resolveTelephonyCredential(
      data.organizationId,
      provider,
      agent?.telephonyCredentialId ?? null
    );
    const fromNumber = from || telephonyCred.fromNumber || "";
    if (!fromNumber) {
      throw new Error(`No from-number available for ${provider} — configure one in Settings → Telephony.`);
    }

    // Dial the candidate. While the phone rings (typically 3–20 s) we
    // pre-render the welcome audio in the background so the candidate hears
    // it within ~500 ms of pickup instead of waiting 3–4 s for a cold TTS
    // handshake. See prewarmWelcomeAudio for why.
    const telephonyProvider = createTelephonyProviderFromCredential(telephonyCred);

    // Stash everything the /answer webhook needs in memory so it doesn't have
    // to hit the DB on the critical path. Shaves ~350ms off the audio-arrival
    // latency on every call.
    if (agent && telephonyCred.authToken) {
      setCallContext(callId, {
        authToken: telephonyCred.authToken,
        engine: agent.conversationEngine,
        agentId: agent.id,
        organizationId: data.organizationId,
        // Filled in below after the recording decision runs.
        shouldRecord: false
      });
    }

    // Stash the FULL agent object (the same one we just loaded) so the media
    // WebSocket handler can skip its own `prisma.call.findUnique({ include:
    // agent })` on the pickup→welcome critical path. Falls back to that DB read
    // on any cache miss, so this is a pure latency win with no behaviour change.
    if (agent) {
      setAgentConfigCache(callId, agent);
    }

    // Recording decision: BOTH platform master switch AND per-agent toggle
    // must be ON. Either off → no recording is requested from the provider,
    // saving storage, transfer cost, and complying with consent/privacy.
    let shouldRecord = false;
    let platformRecOn = false;
    let agentRecOn = false;
    try {
      const platformConfig = await prisma.platformConfig.findFirst({
        select: { recordingsEnabled: true }
      });
      platformRecOn = Boolean(platformConfig?.recordingsEnabled);
      agentRecOn = Boolean((agent as unknown as { recordingEnabled?: boolean })?.recordingEnabled);
      shouldRecord = platformRecOn && agentRecOn;
    } catch (err) {
      console.warn(`[callWorker] Could not resolve recording flag for call ${callId}: ${(err as Error).message}`);
    }
    console.log(
      `[callWorker] Recording decision for call ${callId}: ` +
      `platform=${platformRecOn} agent=${agentRecOn} → record=${shouldRecord}`
    );

    // Re-set the cache with the final shouldRecord flag. MediaBridge reads
    // this when the WS opens to decide whether to spin up the audio recorder.
    if (agent && telephonyCred.authToken) {
      const finalCtx = {
        authToken: telephonyCred.authToken,
        engine: agent.conversationEngine,
        agentId: agent.id,
        organizationId: data.organizationId,
        shouldRecord
      };
      setCallContext(callId, finalCtx);

      // Call-row fields for {variable} interpolation — already loaded above in
      // the pause-check query, so caching them is free.
      const callFields = {
        targetName: callRow?.targetName ?? null,
        targetPhone: callRow?.targetPhone ?? data.to ?? null,
        targetEmail: callRow?.targetEmail ?? null,
        metadataJson: callRow?.metadataJson ?? null
      };
      setCallFieldsCache(callId, callFields);

      // Cross-machine twin: whichever Fly machine receives Plivo's webhook/WS
      // restores this from Redis in ~1ms instead of falling back to Atlas.
      // Fire-and-forget, fail-open — never delays the dial.
      saveDialContext(callId, { ctx: finalCtx, agent, callFields });
    }

    // ─── Provider dial-rate gate (Plivo CPS) ─────────────────────────────────
    // LAST gate before the dial, deliberately. Everything above decides WHETHER
    // this call may be placed; this decides WHEN, so a call never holds a
    // provider slot while it is still failing some other check.
    //
    // Plivo caps calls-STARTED-per-second per account (2 CPS here) and rejects
    // the overflow rather than queueing it — which is what turns a burst of free
    // workers into a screenful of "failed" calls with no duration and no hangup
    // cause. The gate reserves an evenly-spaced slot on a shared timeline, so
    // the whole fleet dials at a steady cadence no matter how many workers are
    // idle. Reservation is FIFO by arrival, so it is fair across organisations
    // AND across agents inside one organisation — no batch can jump the queue by
    // being bigger. This is what makes raising maxConcurrentCalls to 10 safe.
    const dialSlot = await reserveGlobalDialSlot(env.DIAL_MIN_INTERVAL_MS, env.DIAL_MAX_WAIT_MS);
    if (!dialSlot.allowed) {
      // The queue is longer than we are willing to pin a worker for. Leave the
      // row dialable and let the 15s reconciler pick it up — same defer pattern
      // as the org-concurrency and announcement-pacing paths above, and for the
      // same reason: never re-enqueue from inside a still-active job (the
      // deterministic jobId would collide and strand the call in "queued").
      console.log(
        `[callWorker] Dial gate queue ${dialSlot.waitMs}ms > cap — deferring call ${callId}`
      );
      await prisma.call.update({ where: { id: callId }, data: { status: "queued" } }).catch(() => {});
      await releaseCallSlotOnce();
      await releaseQuotaLockOnce();
      return { success: true, skipped: "dial_rate_limit" };
    }
    if (dialSlot.waitMs > 0) {
      await new Promise((r) => setTimeout(r, dialSlot.waitMs));
    }

    const result = await telephonyProvider.makeOutboundCall({
      to,
      from: fromNumber,
      callId,
      mediaStreamUrl,
      record: shouldRecord
    });

    // Fire-and-forget — must NOT block this worker's success path. Errors are
    // logged inside prewarmWelcomeAudio; the bridge still works without the
    // cache (falls back to live streaming on miss).
    if (agent?.conversationEngine !== "keypad") {
      void prewarmWelcomeAudio(agentId);
    }

    // Store the provider's call ID for webhook correlation
    await prisma.call.update({
      where: { id: callId },
      data: { providerCallId: result.providerCallId }
    });

    // Dial is placed and recorded — release the per-org quota lock now, BEFORE
    // the (up to 10-minute) waitForCallCompletion below, so the next dial for
    // this org isn't blocked on this call's whole lifetime.
    await releaseQuotaLockOnce();

    console.log(`[callWorker] Call ${callId} dialed. Provider call ID: ${result.providerCallId}`);

    // ── ANNOUNCEMENT (one-way) PARALLEL FAST-RETURN ─────────────────────────
    // Announcement calls just play a message and hang up — nothing happens
    // after the dial that the worker needs to wait for. Blocking on
    // waitForCallCompletion (up to ~58s) here is what serialized the batch and
    // capped it at ~1 call/min. Instead, RETURN as soon as the dial is placed:
    // Bull immediately picks up the next job, which is spaced by the
    // announcement pacing gate at the top of this worker (e.g. 10s). The result
    // is exactly the desired behavior — a NEW call starts every N seconds while
    // previous announcement calls keep playing in the background (parallel), up
    // to the org's maxConcurrentCalls ceiling. The concurrency slot is released
    // here at dial time; the call's own MediaBridge session ends it later. This
    // path is ONLY for announcement engine — two-way conversation calls fall
    // through to the sequential wait below, UNCHANGED.
    if (agent?.conversationEngine === "announcement") {
      await releaseCallSlotOnce();
      // Best-effort final-retry check runs off the settled status, not here —
      // the periodic reconciler + status webhook still drive batch completion.
      if (callRow?.batchId) {
        triggerFinalRetryIfBatchDone(callRow.batchId).catch((e) =>
          console.warn(`[callWorker] final-retry check failed for batch ${callRow.batchId}: ${(e as Error).message}`)
        );
      }
      return { success: true, callId, providerCallId: result.providerCallId, finalStatus: "dialed" };
    }

    // True sequential batches (TWO-WAY conversation calls): hold this job open
    // until the call reaches a terminal state so the next candidate isn't dialed
    // while this one is still on the line. Unchanged from before.
    const finalStatus = await waitForCallCompletion(callId, {
      timeoutMs: 10 * 60_000,
      pollMs: 15_000
    });
    console.log(`[callWorker] Call ${callId} settled with status=${finalStatus} — ready for next job`);

    // Call is off the line — free this org's concurrency slot immediately so a
    // waiting call for the same org can dial, even while we hold the pacing gap
    // below. (The gap only paces THIS worker slot; releasing the org counter now
    // is what lets the org run up to maxConcurrentCalls in parallel.)
    await releaseCallSlotOnce();

    // For batch / campaign calls, hold the worker for BATCH_CALL_GAP_MS
    // before returning so the NEXT dial is paced — Bull only picks up the
    // next job once this one's processor resolves. Test calls (no batchId /
    // campaignId) skip the gap so single dials remain snappy.
    if (callRow?.batchId || callRow?.campaignId) {
      console.log(`[callWorker] Holding ${BATCH_CALL_GAP_MS}ms gap before next call`);
      await new Promise((resolve) => setTimeout(resolve, BATCH_CALL_GAP_MS));
    }

    // After every batch call settles, see whether this was the last one and,
    // if so, kick off a single retry pass for failed/no-answer/busy/timeout
    // calls. Safe to call repeatedly — internal guard skips if not done /
    // already retried.
    if (callRow?.batchId) {
      try {
        await triggerFinalRetryIfBatchDone(callRow.batchId);
      } catch (e) {
        console.warn(
          `[callWorker] triggerFinalRetryIfBatchDone failed for batch ${callRow.batchId}: ${(e as Error).message}`
        );
      }
    }
    if (callRow?.campaignId) {
      try {
        await triggerFinalRetryIfCampaignDone(callRow.campaignId);
      } catch (e) {
        console.warn(
          `[callWorker] triggerFinalRetryIfCampaignDone failed for campaign ${callRow.campaignId}: ${(e as Error).message}`
        );
      }
    }

    return { success: true, callId, providerCallId: result.providerCallId, finalStatus };
  } catch (err) {
    const error = err as Error;
    console.error(`[callWorker] Call ${callId} failed:`, error.message);

    // Release the per-org quota lock if the dial threw before its normal
    // release (idempotent — no-op if already released or never acquired).
    await releaseQuotaLockOnce();

    // Release the per-org concurrency slot too (idempotent — no-op if never
    // reserved or already released on the success path).
    await releaseCallSlotOnce();

    // Re-read the current state. If the call already reached a real outcome
    // (candidate answered, or a terminal status was set by the webhook/bridge),
    // a post-dial step just threw — do NOT clobber the real outcome with
    // "failed" and do NOT rethrow (which would make Bull re-dial a call that
    // already happened).
    const current = await prisma.call.findUnique({
      where: { id: callId },
      select: { status: true, answeredAt: true, batchId: true, campaignId: true }
    });
    const alreadyHandled = Boolean(
      current && (current.answeredAt || TERMINAL_REAL.includes(current.status))
    );

    if (!alreadyHandled) {
      await prisma.call.update({
        where: { id: callId },
        data: { status: "failed", errorMessage: error.message, endedAt: new Date() }
      });
      if (studentId) {
        await prisma.student.update({
          where: { id: studentId },
          data: { latestStatus: "failed", lastCalledAt: new Date() }
        });
      }
    } else {
      console.warn(`[callWorker] Post-outcome error for already-handled call ${callId}: ${error.message}`);
    }

    // Fire the final-retry/finalize pass for whichever parent this call belongs
    // to (best-effort — never mask the original error).
    try {
      if (current?.batchId) await triggerFinalRetryIfBatchDone(current.batchId);
      if (current?.campaignId) await triggerFinalRetryIfCampaignDone(current.campaignId);
    } catch {
      // Best-effort.
    }

    if (alreadyHandled) {
      return { success: true, callId, note: "error_after_outcome", status: current!.status };
    }
    throw err; // Genuine pre-outcome failure — let Bull handle retries.
  }
});

callQueue.on("completed", (job) => {
  console.log(`[callQueue] Job ${job.id} completed.`);
});

callQueue.on("failed", (job, err) => {
  // Bull fires "failed" on every attempt — only call it "permanent" once
  // all retry attempts are exhausted.
  const attempts = job.opts?.attempts ?? 1;
  const exhausted = job.attemptsMade >= attempts;
  const label = exhausted ? "permanently failed" : `attempt ${job.attemptsMade}/${attempts} failed`;
  console.error(`[callQueue] Job ${job.id} ${label}:`, err.message);
});

// Rate-limit the Redis-down spam: when Redis is unreachable Bull fires this
// every few hundred ms. Log only once every 30 seconds so the console
// remains readable.
let lastCallQueueErrorLogAt = 0;
callQueue.on("error", (err) => {
  const e = err as Error & { code?: string; address?: string; port?: number };
  const now = Date.now();
  if (now - lastCallQueueErrorLogAt < 30_000) return;
  lastCallQueueErrorLogAt = now;
  console.error(
    `[callQueue] Queue error: ${e.message || "(no message)"}${
      e.code ? ` [code=${e.code}]` : ""
    }${e.address ? ` [target=${e.address}:${e.port}]` : ""} (further errors suppressed for 30s)`
  );
});
