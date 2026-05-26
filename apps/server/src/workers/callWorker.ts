import { callQueue } from "../queues/callQueue.js";
import { prisma } from "../db/prisma.js";
import { createTelephonyProviderFromCredential } from "../services/telephony/TelephonyFactory.js";
import { env } from "../config/env.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";
import { prewarmWelcomeAudio } from "../websocket/MediaBridgeServer.js";
import { waitForCallCompletion } from "./callCompletion.js";
import { setCallContext } from "../services/telephony/callContextCache.js";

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

// Statuses that mean "the candidate never had a real conversation" — these
// are the ones eligible for the final retry pass after the initial run.
// "completed" + "canceled" are intentionally excluded.
const RETRYABLE_STATUSES = ["failed", "no-answer", "busy", "timeout"];

// Once-per-batch retry pass: after every call in the batch has reached a
// terminal status, re-dial any candidate whose call ended in failed /
// no-answer / busy / timeout. This is the user-visible "give every
// unreachable candidate one more shot" behavior. The retry pass itself uses
// subStatus="final-retry" so we never loop — second-pass calls don't trigger
// a third pass even if they also fail.
async function triggerFinalRetryIfBatchDone(batchId: string): Promise<void> {
  // 1. Are any calls in this batch still in flight? If so, do nothing.
  const inFlight = await prisma.call.count({
    where: { batchId, status: { in: ["pending", "queued", "ringing"] } }
  });
  if (inFlight > 0) return;

  // 2. Have we already done the retry pass for this batch? Detected by the
  //    subStatus marker we set when enqueuing retries.
  const alreadyRetried = await prisma.call.count({
    where: { batchId, subStatus: "final-retry" }
  });
  if (alreadyRetried > 0) {
    // Pass already ran — finalize the batch as completed.
    await prisma.batch.update({ where: { id: batchId }, data: { status: "completed" } });
    console.log(`[callWorker] Batch ${batchId} marked completed (retry pass already done)`);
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

  // 5. Re-enqueue each one. attempts=1 → no Bull-level retries on the retry
  //    pass; subStatus marks them so we don't loop.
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
        errorMessage: null
      }
    });
    await callQueue.add(
      {
        callId: c.id,
        organizationId: c.organizationId,
        studentId: c.studentId ?? undefined,
        agentId: c.agentId,
        to: c.targetPhone,
        from: batchRow.fromNumber,
        provider: batchRow.telephonyProvider
      } satisfies CallJobData,
      {
        attempts: 1,
        removeOnComplete: 100,
        removeOnFail: 200
      }
    );
    requeued++;
  }

  console.log(
    `[callWorker] Final retry pass for batch ${batchId}: re-enqueued ${requeued} call(s)`
  );
}

// Process calls strictly sequentially: one call must fully complete (success
// or failure) before the next job starts. Avoids provider rate-limits and
// keeps the media-bridge load predictable.
callQueue.process(1, async (job) => {
  const data = job.data as CallJobData;
  const { callId, studentId, agentId, to, from, provider } = data;

  console.log(`[callWorker] Processing call ${callId} → ${to} via ${provider}`);

  try {
    // Per-batch / per-campaign pause: if the parent batch or campaign is
    // paused, mark this call as "paused" and finish the job successfully so
    // the queue keeps moving for other batches/campaigns. The resume endpoint
    // re-enqueues these calls.
    const callRow = await prisma.call.findUnique({
      where: { id: callId },
      select: { batchId: true, campaignId: true }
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
      setCallContext(callId, {
        authToken: telephonyCred.authToken,
        engine: agent.conversationEngine,
        agentId: agent.id,
        organizationId: data.organizationId,
        shouldRecord
      });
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
    void prewarmWelcomeAudio(agentId);

    // Store the provider's call ID for webhook correlation
    await prisma.call.update({
      where: { id: callId },
      data: { providerCallId: result.providerCallId }
    });

    console.log(`[callWorker] Call ${callId} dialed. Provider call ID: ${result.providerCallId}`);

    // True sequential batches: hold this job open until the call reaches a
    // terminal state (completed / no-answer / busy / failed) so the next
    // candidate isn't dialed while this one is still on the line. The
    // webhook handler emits the event; a periodic DB poll inside
    // waitForCallCompletion catches missed webhooks; a 10-minute hard cap
    // prevents a stuck call from freezing the queue.
    const finalStatus = await waitForCallCompletion(callId, {
      timeoutMs: 10 * 60_000,
      pollMs: 15_000
    });
    console.log(`[callWorker] Call ${callId} settled with status=${finalStatus} — ready for next job`);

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

    return { success: true, callId, providerCallId: result.providerCallId, finalStatus };
  } catch (err) {
    const error = err as Error;
    console.error(`[callWorker] Call ${callId} failed:`, error.message);

    // Mark the call as failed in DB
    await prisma.call.update({
      where: { id: callId },
      data: {
        status: "failed",
        errorMessage: error.message,
        endedAt: new Date()
      }
    });

    // Update student status if linked
    if (studentId) {
      await prisma.student.update({
        where: { id: studentId },
        data: { latestStatus: "failed", lastCalledAt: new Date() }
      });
    }

    // Still need to check whether this failure was the last call in the
    // batch — if so, fire the retry pass. Look up batchId fresh because the
    // earlier `callRow` may be undefined if the lookup itself failed.
    try {
      const row = await prisma.call.findUnique({
        where: { id: callId },
        select: { batchId: true }
      });
      if (row?.batchId) {
        await triggerFinalRetryIfBatchDone(row.batchId);
      }
    } catch {
      // Best-effort — don't mask the original error.
    }

    throw err; // Let Bull handle retries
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
