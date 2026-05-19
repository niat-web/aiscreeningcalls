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
