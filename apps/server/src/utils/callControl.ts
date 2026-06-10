import { prisma } from "../db/prisma.js";
import { callQueue, callJobId } from "../queues/callQueue.js";
import { createTelephonyProviderFromCredential } from "../services/telephony/TelephonyFactory.js";
import { resolveTelephonyCredential } from "../services/credentials/CredentialResolver.js";

/**
 * Shared call-control helpers for the per-call cancel + batch/campaign
 * "stop now" endpoints. These reach past the soft DB-flag pause to actually:
 *   - drop still-queued/delayed Bull jobs so they never dial, and
 *   - hang up the live PSTN leg via the telephony provider for calls already
 *     ringing / in-progress (otherwise a "paused" parent leaves in-flight calls
 *     billing until the candidate or silence-timeout ends them).
 */

// Statuses where the call hasn't reached the candidate yet — safe to cancel
// outright (drop the job, mark canceled).
export const PENDING_STATUSES = ["pending", "queued", "paused"] as const;

// Statuses where a live telephony leg may exist and should be hung up.
export const LIVE_STATUSES = ["ringing", "in-progress"] as const;

// Best-effort remove the deterministic dial job for a single call.
export async function removeCallJob(callId: string): Promise<void> {
  try {
    const job = await callQueue.getJob(callJobId(callId));
    if (job) await job.remove();
  } catch {
    /* best-effort — a job that's actively processing can't be removed here */
  }
}

// Best-effort hang up a live call's PSTN leg via its provider. Resolves the
// org's telephony credential (DB → env), builds the provider, and DELETEs the
// call. Swallows all errors — this is a side-effect on the cleanup path and
// must never block the response.
export async function hangupCall(args: {
  organizationId: string;
  agentId: string | null;
  provider: string;
  providerCallId: string;
}): Promise<void> {
  try {
    const agent = args.agentId
      ? await prisma.agent.findUnique({
          where: { id: args.agentId },
          select: { telephonyCredentialId: true }
        })
      : null;
    const cred = await resolveTelephonyCredential(
      args.organizationId,
      args.provider,
      agent?.telephonyCredentialId ?? null
    );
    const telephony = createTelephonyProviderFromCredential(cred);
    await telephony.hangupCall(args.providerCallId);
  } catch (err) {
    console.warn(`[callControl] hangupCall failed for ${args.providerCallId}: ${(err as Error).message}`);
  }
}

interface StopResult {
  canceled: number;
  hungUp: number;
}

/**
 * Stop every still-pending or live call for a parent (batch or campaign):
 *   - drop queued/delayed Bull jobs,
 *   - mark pending/queued/paused Call rows "canceled",
 *   - hang up ringing/in-progress calls via their providerCallId.
 * Pass exactly one of batchId / campaignId.
 */
export async function stopCallsForParent(parent: {
  batchId?: string;
  campaignId?: string;
}): Promise<StopResult> {
  const where = parent.batchId
    ? { batchId: parent.batchId }
    : { campaignId: parent.campaignId };

  const calls = await prisma.call.findMany({
    where: {
      ...where,
      status: { in: [...PENDING_STATUSES, ...LIVE_STATUSES] }
    },
    select: {
      id: true,
      organizationId: true,
      agentId: true,
      status: true,
      telephonyProvider: true,
      providerCallId: true
    }
  });

  const pending = calls.filter((c) => (PENDING_STATUSES as readonly string[]).includes(c.status));
  const live = calls.filter(
    (c) => (LIVE_STATUSES as readonly string[]).includes(c.status) && c.providerCallId
  );

  // Drop queued/delayed jobs for the pending calls so they never dial.
  await Promise.allSettled(pending.map((c) => removeCallJob(c.id)));

  // Mark every still-pending/queued/paused row canceled in one write.
  if (pending.length > 0) {
    await prisma.call.updateMany({
      where: { id: { in: pending.map((c) => c.id) } },
      data: { status: "canceled", endedAt: new Date() }
    });
  }

  // Hang up the live legs. The status webhook finalizes their status.
  if (live.length > 0) {
    await prisma.call.updateMany({
      where: { id: { in: live.map((c) => c.id) } },
      data: { subStatus: "cancel-requested" }
    });
    await Promise.allSettled(
      live.map((c) =>
        hangupCall({
          organizationId: c.organizationId,
          agentId: c.agentId,
          provider: c.telephonyProvider,
          providerCallId: c.providerCallId as string
        })
      )
    );
  }

  return { canceled: pending.length, hungUp: live.length };
}
