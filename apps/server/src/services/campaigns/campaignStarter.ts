import crypto from "node:crypto";
import { prisma } from "../../db/prisma.js";
import { computeCallWindowDelay } from "../../utils/callWindow.js";
import { enqueueCallJobsBulk } from "../../queues/callQueue.js";
import { checkQuota } from "../../utils/quota.js";
import type { CallJobData } from "../../workers/callWorker.js";

/**
 * Shared core of "start a campaign" — used by BOTH the POST /:id/start route
 * and the scheduled-start worker so the dialing behaviour is identical and
 * never drifts between the two. Validates status / pending students / quota,
 * flips the campaign active, resets the final-retry flag, clears any scheduled
 * start, then bulk-creates Call rows + enqueues their dial jobs honoring the
 * calling window.
 */
export type StartCampaignResult =
  | { ok: true; queued: number; insideWindow: boolean; opensAt: string | null; timezone: string }
  | { ok: false; code: "not-startable" | "no-students" | "quota"; message: string };

export async function startCampaignCore(campaignId: string): Promise<StartCampaignResult> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { students: true }
  });

  if (!campaign) {
    return { ok: false, code: "not-startable", message: "Campaign not found." };
  }

  if (!["draft", "paused"].includes(campaign.status)) {
    return {
      ok: false,
      code: "not-startable",
      message: `Campaign cannot be started from '${campaign.status}' status.`
    };
  }

  const pendingStudents = campaign.students.filter((s) => s.latestStatus === "pending");
  if (pendingStudents.length === 0) {
    return { ok: false, code: "no-students", message: "No pending students to call. Upload students first." };
  }

  // Hard stop: no campaign calls once the monthly minute allowance is used up.
  const minuteQuota = await checkQuota(campaign.organizationId, "minutes");
  if (!minuteQuota.ok) {
    return { ok: false, code: "quota", message: minuteQuota.message ?? "Monthly minute limit reached." };
  }

  // Activate the campaign, reset the final-retry flag so this run can sweep
  // again on completion, and clear scheduledStartAt (the launch is happening
  // now — whether triggered manually or by the scheduler).
  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: "active", finalRetryDone: false, scheduledStartAt: null }
  });

  // Respect the campaign's daily calling window: if we're outside it, hold
  // every job with a Bull delay until the window next opens.
  const windowResult = computeCallWindowDelay(
    campaign.callWindowStart,
    campaign.callWindowEnd,
    campaign.timezone
  );

  // Bulk-create Call rows and enqueue all jobs. Pre-generate ids so createMany
  // + the bulk enqueue need no re-fetch, and the deterministic job ids de-dupe.
  const orgId = campaign.organizationId;
  const callRows = pendingStudents.map((student) => ({
    id: crypto.randomUUID(),
    organizationId: orgId,
    campaignId,
    studentId: student.id,
    agentId: campaign.agentId,
    targetName: student.name,
    targetPhone: student.phone,
    telephonyProvider: campaign.telephonyProvider,
    status: "queued",
    startedAt: new Date(),
    // Carry the student's CSV-derived variables onto the call so the live
    // bridge can substitute {role}, {date}, … in the welcome/prompt.
    ...(student.metadataJson
      ? { metadataJson: student.metadataJson as Record<string, string> }
      : {})
  }));
  await prisma.call.createMany({ data: callRows });

  await enqueueCallJobsBulk(
    callRows.map((row, i) => ({
      data: {
        callId: row.id,
        organizationId: orgId,
        campaignId,
        studentId: pendingStudents[i].id,
        agentId: campaign.agentId,
        to: pendingStudents[i].phone,
        from: campaign.fromNumber,
        provider: campaign.telephonyProvider
      } satisfies CallJobData,
      opts: {
        attempts: campaign.maxRetries,
        backoff: { type: "fixed" as const, delay: campaign.retryDelayMinutes * 60 * 1000 },
        ...(windowResult.delayMs > 0 ? { delay: windowResult.delayMs } : {}),
        removeOnComplete: 100,
        removeOnFail: 200
      }
    }))
  );

  return {
    ok: true,
    queued: callRows.length,
    insideWindow: windowResult.insideWindow,
    opensAt: windowResult.opensAt,
    timezone: campaign.timezone
  };
}
