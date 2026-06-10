import { prisma } from "../db/prisma.js";
import { startCampaignCore } from "../services/campaigns/campaignStarter.js";

// Lightweight scheduled-campaign launcher. Campaigns can carry a future
// `scheduledStartAt`; this poll fires the SAME start logic the POST /:id/start
// route uses (via the shared startCampaignCore) once that instant arrives, so a
// campaign created today can auto-launch tomorrow morning without anyone
// clicking Start. startCampaignCore clears scheduledStartAt on launch so a
// campaign is never started twice.

const POLL_MS = 60_000;

// Guard against overlapping ticks if a launch run takes longer than the poll
// interval (e.g. a large campaign's createMany + addBulk).
let running = false;

async function tick(): Promise<void> {
  if (running) return;
  running = true;
  try {
    const now = new Date();
    const due = await prisma.campaign.findMany({
      where: {
        status: "draft",
        scheduledStartAt: { not: null, lte: now }
      },
      select: { id: true, name: true }
    });

    for (const campaign of due) {
      try {
        const result = await startCampaignCore(campaign.id);
        if (result.ok) {
          console.log(
            `[campaignScheduler] Auto-started scheduled campaign "${campaign.name}" (${campaign.id}) — ${result.queued} call(s) queued`
          );
        } else {
          // not-startable / no-students / quota: clear the schedule so we don't
          // re-attempt every minute. The user can reschedule once resolved.
          await prisma.campaign
            .update({ where: { id: campaign.id }, data: { scheduledStartAt: null } })
            .catch(() => {});
          console.warn(
            `[campaignScheduler] Scheduled campaign "${campaign.name}" (${campaign.id}) not started (${result.code}): ${result.message}`
          );
        }
      } catch (err) {
        console.error(
          `[campaignScheduler] Failed to auto-start campaign ${campaign.id}: ${(err as Error).message}`
        );
      }
    }
  } catch (err) {
    console.warn(`[campaignScheduler] Poll failed: ${(err as Error).message}`);
  } finally {
    running = false;
  }
}

let timer: ReturnType<typeof setInterval> | null = null;

/**
 * Start the 60s scheduled-campaign poll. Idempotent — calling twice is a no-op.
 * Wired from index.ts at boot, alongside the other workers.
 */
export function startCampaignScheduler(): void {
  if (timer) return;
  timer = setInterval(() => void tick(), POLL_MS);
  // Don't let the poll keep the process alive on its own during shutdown.
  timer.unref();
  console.log(`[campaignScheduler] Scheduled-campaign poll armed every ${POLL_MS / 1000}s`);
}
