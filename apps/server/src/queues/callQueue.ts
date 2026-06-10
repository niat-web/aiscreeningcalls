import Queue from "bull";
import type { JobOptions } from "bull";
import { env } from "../config/env.js";
import type { CallJobData } from "../workers/callWorker.js";

const isTls = env.REDIS_URL.startsWith("rediss://");

export const callQueue = new Queue("call-attempts", env.REDIS_URL, {
  redis: {
    tls: isTls ? {} : undefined,
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  },
});

// Deterministic per-call job id. A call can only ever have ONE live dial job:
// reusing "call:<callId>" as the Bull jobId means a re-enqueue (pause/resume,
// manual retry, auto final-retry, redeliver) for the same call collapses onto
// the same id instead of stacking a second job. Without this, overlapping
// pause/resume + retry paths could place two dials to the same candidate.
export function callJobId(callId: string): string {
  return `call:${callId}`;
}

// Enqueue (or RE-enqueue) the single dial job for a call. Removes any existing
// job with the same deterministic id first so we never end up with duplicate
// dials for one call. Use this everywhere a dial job is added instead of
// callQueue.add directly.
export async function enqueueCallJob(
  data: CallJobData,
  opts: JobOptions = {}
): Promise<void> {
  const id = callJobId(data.callId);
  try {
    const existing = await callQueue.getJob(id);
    if (existing) await existing.remove();
  } catch {
    // Best-effort de-dupe — a stuck/locked job that can't be removed (e.g. it's
    // actively processing) just means Bull will reject the duplicate add below;
    // either way we don't want a transient error to block the enqueue.
  }
  await callQueue.add(data, { ...opts, jobId: id });
}

// Bulk variant of enqueueCallJob: removes any existing jobs for these calls,
// then addBulk's them all with their deterministic ids in one round-trip.
// Mirrors callQueue.addBulk's shape so the campaign start/resume paths can swap
// over without restructuring.
export async function enqueueCallJobsBulk(
  jobs: Array<{ data: CallJobData; opts?: JobOptions }>
): Promise<void> {
  await Promise.all(
    jobs.map(async ({ data }) => {
      try {
        const existing = await callQueue.getJob(callJobId(data.callId));
        if (existing) await existing.remove();
      } catch {
        // Best-effort — see enqueueCallJob.
      }
    })
  );
  await callQueue.addBulk(
    jobs.map(({ data, opts }) => ({
      data,
      opts: { ...(opts ?? {}), jobId: callJobId(data.callId) }
    }))
  );
}
