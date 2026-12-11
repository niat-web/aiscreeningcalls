import { prisma } from "../db/prisma.js";
import { readOrgCallSlots, reconcileOrgCallSlots } from "../utils/redisLock.js";

/**
 * Keeps each org's live-call counter (the per-org concurrency gate in Redis)
 * equal to the real number of two-way outbound calls on the line, read from
 * the database. Runs every 15s from the queue reconciler.
 *
 *  - Counter BELOW the real count: some live calls were never counted, which
 *    is how an org with a limit of 5 ended up with 7 calls at once. Raised
 *    immediately, so no further call dials until the org is back under its
 *    limit.
 *  - Counter ABOVE the real count: a slot leaked (e.g. a worker died mid-call)
 *    and the org can dial fewer calls than its limit. A worker legitimately
 *    holds a slot up to ~15s after its call ends (it polls the call status),
 *    so this is only corrected once the same excess has lasted three checks
 *    in a row (~45s).
 *
 * Inbound calls and one-way announcement calls never take a slot, so they are
 * left out of the count.
 */

const LIVE_STATUSES = ["ringing", "in-progress"];
// Calls are capped at 10 minutes; anything "live" older than this is a stale
// row the boot reaper hasn't cleaned yet and must not block dialing.
const LIVE_WINDOW_MS = 15 * 60_000;
const EXCESS_CONFIRM_TICKS = 3;

const excessStreak = new Map<string, { ticks: number; min: number }>();

export async function reconcileCallSlots(): Promise<void> {
  const since = new Date(Date.now() - LIVE_WINDOW_MS);
  const [orgs, liveCalls] = await Promise.all([
    prisma.organization.findMany({ select: { id: true } }),
    prisma.call.findMany({
      where: { status: { in: LIVE_STATUSES }, startedAt: { gte: since } },
      select: { organizationId: true, agentId: true, subStatus: true }
    })
  ]);

  const agentIds = [...new Set(liveCalls.map((c) => c.agentId).filter((id): id is string => !!id))];
  const announcementAgents = new Set(
    agentIds.length === 0
      ? []
      : (
          await prisma.agent.findMany({
            where: { id: { in: agentIds }, conversationEngine: "announcement" },
            select: { id: true }
          })
        ).map((a) => a.id)
  );

  const liveByOrg = new Map<string, number>();
  for (const c of liveCalls) {
    if (c.subStatus === "inbound") continue;
    if (c.agentId && announcementAgents.has(c.agentId)) continue;
    liveByOrg.set(c.organizationId, (liveByOrg.get(c.organizationId) ?? 0) + 1);
  }

  for (const { id: orgId } of orgs) {
    const counter = await readOrgCallSlots(orgId);
    if (counter === null) return; // Redis unavailable — try again next tick
    const live = liveByOrg.get(orgId) ?? 0;

    if (counter < live) {
      excessStreak.delete(orgId);
      const next = await reconcileOrgCallSlots(orgId, live, 0);
      console.warn(
        `[callSlots] Org ${orgId}: ${live} calls on the line but the limit counter read ${counter} — raised to ${next ?? "?"}`
      );
      continue;
    }

    if (counter > live) {
      const s = excessStreak.get(orgId) ?? { ticks: 0, min: Number.POSITIVE_INFINITY };
      s.ticks += 1;
      s.min = Math.min(s.min, counter - live);
      excessStreak.set(orgId, s);
      if (s.ticks >= EXCESS_CONFIRM_TICKS) {
        excessStreak.delete(orgId);
        const next = await reconcileOrgCallSlots(orgId, live, s.min);
        console.warn(
          `[callSlots] Org ${orgId}: limit counter held ${s.min} slot(s) with no call behind them for ~45s — lowered to ${next ?? "?"}`
        );
      }
      continue;
    }

    excessStreak.delete(orgId);
  }
}
