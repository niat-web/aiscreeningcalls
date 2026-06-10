import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { RatingDetail, RatingsResponse } from "@/types";

export interface RatingsFilters {
  source?: "all" | "test" | "campaign";
  agentId?: string;
  campaignId?: string;
  batchId?: string;
  search?: string;
  page?: number;
  limit?: number;
}

export function useRatings(filters: RatingsFilters = {}) {
  return useQuery({
    queryKey: ["ratings", filters],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filters.source && filters.source !== "all") params.set("source", filters.source);
      if (filters.agentId) params.set("agentId", filters.agentId);
      if (filters.campaignId) params.set("campaignId", filters.campaignId);
      if (filters.batchId) params.set("batchId", filters.batchId);
      if (filters.search) params.set("search", filters.search);
      if (filters.page) params.set("page", String(filters.page));
      if (filters.limit) params.set("limit", String(filters.limit));
      const qs = params.toString();
      const response = await api.get<RatingsResponse>(`/ratings${qs ? `?${qs}` : ""}`);
      return response.data;
    },
    // Auto-refresh every 5 minutes, same cadence as the backend tick
    refetchInterval: 5 * 60 * 1000,
    refetchIntervalInBackground: false
  });
}

export interface RatingsAnalytics {
  leaderboard: Array<{ agentId: string | null; agentName: string; avgRating: number | null; ratedCount: number }>;
  distribution: Array<{ bucket: number; count: number }>;
  totalRated: number;
  avgOverall: number | null;
}

// F2: org-wide ratings intelligence (agent leaderboard, score distribution).
export function useRatingsAnalytics() {
  return useQuery({
    queryKey: ["ratings", "analytics"],
    staleTime: 60_000,
    queryFn: async () => {
      const res = await api.get<RatingsAnalytics>("/ratings/analytics");
      return res.data;
    }
  });
}

export function useRatingsByPhone(phone?: string) {
  return useQuery({
    queryKey: ["ratings", "by-phone", phone],
    enabled: Boolean(phone),
    queryFn: async () => {
      const response = await api.get<{ phone: string; rows: import("@/types").RatingRow[]; total: number }>(
        `/ratings/by-phone/${encodeURIComponent(phone!)}`
      );
      return response.data;
    }
  });
}

export function useRatingDetail(callId?: string) {
  return useQuery({
    queryKey: ["ratings", "detail", callId],
    enabled: Boolean(callId),
    queryFn: async () => {
      const response = await api.get<RatingDetail>(`/ratings/${callId}`);
      return response.data;
    }
  });
}

/**
 * The rating job runs in the background and typically finishes in 5–20s (one
 * Gemini call). A single immediate invalidation would still show "pending", and
 * the next auto-refetch is 5 minutes away — so after enqueueing, re-poll the
 * ratings queries a few times over the next minute so the fresh rating appears
 * in the table within seconds of completing.
 */
function pollRatingsWhileJobRuns(queryClient: ReturnType<typeof useQueryClient>) {
  queryClient.invalidateQueries({ queryKey: ["ratings"] });
  for (const delayMs of [4000, 9000, 16000, 30000, 60000]) {
    setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: ["ratings"] });
    }, delayMs);
  }
}

export function useReloadRatings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => {
      const response = await api.post<{ enqueued: number }>("/ratings/reload");
      return response.data;
    },
    onSuccess: () => {
      pollRatingsWhileJobRuns(queryClient);
    }
  });
}

export function useRegenerateRating() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (callId: string) => {
      const response = await api.post(`/ratings/${callId}/regenerate`);
      return response.data;
    },
    onSuccess: () => {
      pollRatingsWhileJobRuns(queryClient);
    }
  });
}
