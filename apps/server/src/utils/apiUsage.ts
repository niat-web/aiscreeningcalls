import { prisma } from "../db/prisma.js";

/**
 * DB-only API-key usage metering (no Redis).
 *
 * Every API-key request increments a per-day aggregate doc (ApiUsageDaily) with
 * an atomic upsert + $inc — race-safe across machines because MongoDB guarantees
 * single-document atomicity. The SAME docs power both:
 *   1. rate-limit enforcement (sum today / this IST month vs the key's limits), and
 *   2. the Developer → API Usage dashboard (success/failed/429 over time).
 *
 * All windows are IST calendar windows ("today" / "this month") to match the
 * rest of the product's reporting. Everything fails OPEN: if the DB hiccups we
 * allow the request rather than hard-blocking the API (mirrors redisLock /
 * tokenBlacklist behaviour elsewhere).
 */

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** IST "YYYY-MM-DD" for a given instant (defaults to now). */
export function istDateKey(at: Date = new Date()): string {
  return new Date(at.getTime() + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** First/last IST date keys of the month containing `dateKey` (inclusive). */
export function istMonthRange(dateKey: string): { from: string; to: string } {
  const month = dateKey.slice(0, 7); // "YYYY-MM"
  return { from: `${month}-01`, to: `${month}-31` };
}

export interface QuotaDecision {
  allowed: boolean;
  blockedBy: "daily" | "monthly" | null;
  dailyUsed: number;
  monthlyUsed: number;
  dailyLimit: number;
  monthlyLimit: number;
  /** Epoch seconds when the binding window resets (used for Retry-After). */
  resetAt: number;
}

/** Seconds until the next IST midnight — when the daily window rolls over. */
function secondsUntilIstMidnight(now: Date): number {
  const istNow = new Date(now.getTime() + IST_OFFSET_MS);
  const nextMidnight = new Date(istNow);
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return Math.max(1, Math.round((nextMidnight.getTime() - istNow.getTime()) / 1000));
}

/**
 * Count this request against the key's daily + monthly quota. Increments `total`
 * on today's doc, then evaluates the day and month sums against the limits.
 * Returns a decision; the caller turns `allowed=false` into a 429. Fails open.
 */
export async function consumeQuota(
  apiKeyId: string,
  organizationId: string,
  dailyLimit: number,
  monthlyLimit: number
): Promise<QuotaDecision> {
  const now = new Date();
  const today = istDateKey(now);
  const resetAt = Math.floor(now.getTime() / 1000) + secondsUntilIstMidnight(now);

  try {
    // Atomic: bump today's total and read back the new value.
    const todayDoc = await prisma.apiUsageDaily.upsert({
      where: { apiKeyId_date: { apiKeyId, date: today } },
      create: { apiKeyId, organizationId, date: today, total: 1 },
      update: { total: { increment: 1 } },
      select: { total: true }
    });
    const dailyUsed = todayDoc.total;

    // Month-to-date sum (≤31 small docs). Bounded and cheap at this scale.
    const { from, to } = istMonthRange(today);
    const agg = await prisma.apiUsageDaily.aggregate({
      where: { apiKeyId, date: { gte: from, lte: to } },
      _sum: { total: true }
    });
    const monthlyUsed = agg._sum.total ?? dailyUsed;

    let blockedBy: QuotaDecision["blockedBy"] = null;
    if (dailyUsed > dailyLimit) blockedBy = "daily";
    else if (monthlyUsed > monthlyLimit) blockedBy = "monthly";

    return {
      allowed: blockedBy === null,
      blockedBy,
      dailyUsed,
      monthlyUsed,
      dailyLimit,
      monthlyLimit,
      resetAt
    };
  } catch {
    // Fail open — never let a metering failure take down the API.
    return {
      allowed: true,
      blockedBy: null,
      dailyUsed: 0,
      monthlyUsed: 0,
      dailyLimit,
      monthlyLimit,
      resetAt
    };
  }
}

/**
 * Record the outcome of an API-key request on today's aggregate (called once the
 * response has been sent). Categorizes by status code: 2xx = success, 429 =
 * rateLimited, everything else = failed. Best-effort / fire-and-forget.
 */
export async function recordOutcome(
  apiKeyId: string,
  organizationId: string,
  statusCode: number
): Promise<void> {
  const today = istDateKey();
  const bucket =
    statusCode === 429 ? "rateLimited" : statusCode < 400 ? "success" : "failed";
  try {
    await prisma.apiUsageDaily.upsert({
      where: { apiKeyId_date: { apiKeyId, date: today } },
      create: { apiKeyId, organizationId, date: today, [bucket]: 1 },
      update: { [bucket]: { increment: 1 } }
    });
  } catch {
    // Swallow — usage stats are best-effort; never affect the request.
  }
}

/**
 * Record the outcome against a per-endpoint daily counter (ApiUsageEndpointDaily)
 * so the API Usage page can show which endpoints a key is hitting. `route` is the
 * matched pattern ("/api/agents/:agentId/test-call"), NOT the raw URL, so the doc
 * set stays bounded. Best-effort / fire-and-forget; never affects the request.
 */
export async function recordEndpointOutcome(
  apiKeyId: string,
  organizationId: string,
  method: string,
  route: string,
  statusCode: number
): Promise<void> {
  if (!route) return; // no matched route (404 before routing) — nothing meaningful to bucket
  const today = istDateKey();
  const bucket =
    statusCode === 429 ? "rateLimited" : statusCode < 400 ? "success" : "failed";
  try {
    await prisma.apiUsageEndpointDaily.upsert({
      where: { apiKeyId_date_method_route: { apiKeyId, date: today, method, route } },
      create: {
        apiKeyId,
        organizationId,
        date: today,
        method,
        route,
        total: 1,
        [bucket]: 1
      },
      update: { total: { increment: 1 }, [bucket]: { increment: 1 } }
    });
  } catch {
    // Swallow — usage stats are best-effort; never affect the request.
  }
}
