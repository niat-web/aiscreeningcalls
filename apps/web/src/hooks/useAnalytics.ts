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

export function useAnalytics() {
  return useQuery({
    queryKey: ["dashboard", "analytics"],
    queryFn: async () => {
      const response = await api.get<AnalyticsData>("/dashboard/analytics");
      return response.data;
    }
  });
}
