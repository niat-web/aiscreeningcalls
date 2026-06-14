import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface AnalyticsData {
  funnel: Array<{ stage: string; count: number; pct: number }>;
  cost: {
    monthLabel: string;
    monthCost: number;
    monthCalls: number;
    monthMinutes: number;
    costPerCall: number;
  };
  outcomes: { completed: number; failed: number; noAnswer: number };
}

/**
 * Dashboard analytics. The Cost card can be scoped to any month/year by
 * passing `month` (0-11) and `year`; omit both for the current month.
 */
export function useAnalytics(month?: number, year?: number) {
  return useQuery({
    queryKey: ["dashboard", "analytics", month ?? null, year ?? null],
    queryFn: async () => {
      const params =
        month != null && year != null ? { month, year } : undefined;
      const response = await api.get<AnalyticsData>("/dashboard/analytics", { params });
      return response.data;
    }
  });
}

// ─── Analytics page (deep, agent-comparative overview) ──────────────────────
export interface AnalyticsAgentRow {
  agentId: string | null;
  agentName: string;
  total: number;
  completed: number;
  failed: number;
  noAnswer: number;
  avgDurationSeconds: number | null;
  over15: number;
  over30: number;
  over60: number;
  rated: number;
  avgRating: number | null;
}

export interface AnalyticsOverview {
  range: { from: string | null; to: string | null };
  totals: {
    total: number;
    connected: number;
    connectedPct: number;
    completed: number;
    completedPct: number;
    failed: number;
    noAnswer: number;
    busy: number;
    avgDurationSeconds: number | null;
    totalMinutes: number;
    totalCost: number;
    rated: number;
    avgRating: number | null;
  };
  durationBuckets: { le15: number; le30: number; over60: number };
  outcomes: Array<{ status: string; count: number; pct: number }>;
  perAgent: AnalyticsAgentRow[];
  ratingDistribution: Array<{ bucket: number; count: number }>;
}

/**
 * Org-wide analytics for the Analytics page. Optional date range (ISO strings)
 * and agent filter; omit the range for all-time.
 */
export function useAnalyticsOverview(params: { from?: string; to?: string; agentId?: string }) {
  const { from, to, agentId } = params;
  return useQuery({
    queryKey: ["analytics", "overview", from ?? null, to ?? null, agentId ?? null],
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      if (agentId) qs.set("agentId", agentId);
      const url = qs.toString() ? `/analytics/overview?${qs.toString()}` : "/analytics/overview";
      const response = await api.get<AnalyticsOverview>(url);
      return response.data;
    }
  });
}
