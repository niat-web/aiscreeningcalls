import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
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
  /** Column filters from the table headers (JSON, see lib/ratingsColumns). */
  columnFilters?: string;
  /** Column sort from the table headers: "<columnKey>:asc|desc". */
  sort?: string;
}

/** Query string for the ratings endpoints (list, export, column values). */
export function ratingsQueryParams(filters: RatingsFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.source && filters.source !== "all") params.set("source", filters.source);
  if (filters.agentId) params.set("agentId", filters.agentId);
  if (filters.campaignId) params.set("campaignId", filters.campaignId);
  if (filters.batchId) params.set("batchId", filters.batchId);
  if (filters.search) params.set("search", filters.search);
  if (filters.page) params.set("page", String(filters.page));
  if (filters.limit) params.set("limit", String(filters.limit));
  if (filters.columnFilters) params.set("filters", filters.columnFilters);
  if (filters.sort) params.set("sort", filters.sort);
  return params;
}

export function useRatings(filters: RatingsFilters = {}) {
  return useQuery({
    queryKey: ["ratings", filters],
    // Keep showing the previous page/filter result while the next one loads
    // so the table doesn't flash back to the skeleton on every keystroke.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const qs = ratingsQueryParams(filters).toString();
      const response = await api.get<RatingsResponse>(`/ratings${qs ? `?${qs}` : ""}`);
      return response.data;
    },
    // Auto-refresh every 5 minutes, same cadence as the backend tick
    refetchInterval: 5 * 60 * 1000,
    refetchIntervalInBackground: false
  });
}

/**
 * GET /api/ratings/column-values — the distinct values of one column (with
 * counts) under the table's other filters, for a header's filter checklist.
 * Only fetched while that column's filter menu is open.
 */
export function useRatingColumnValues(column: string, scope: RatingsFilters, enabled: boolean) {
  return useQuery({
    queryKey: ["ratings", "column-values", column, scope],
    enabled,
    staleTime: 30_000,
    queryFn: async () => {
      const params = ratingsQueryParams({ ...scope, page: undefined, limit: undefined, sort: undefined });
      params.set("column", column);
      const response = await api.get<{ values: Array<{ value: string; count: number }> }>(
        `/ratings/column-values?${params.toString()}`
      );
      return response.data.values;
    }
  });
}

// GET /api/ratings/stats — org-wide counts (not page-scoped). avgOverall is
// optional: older servers don't send it, callers must fall back gracefully.
export interface RatingsStats {
  total: number;
  rated: number;
  pending: number;
  failed: number;
  skipped: number;
  avgOverall?: number | null;
}

export function useRatingsStats() {
  return useQuery({
    queryKey: ["ratings", "stats"],
    queryFn: async () => {
      const res = await api.get<RatingsStats>("/ratings/stats");
      return res.data;
    },
    // Same cadence as the ratings list so the stat cards stay in step.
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

/**
 * Bulk re-rate: re-runs the rating for a set of calls. There is no dedicated
 * bulk endpoint on the server, so we fan out the existing per-call
 * `POST /ratings/:callId/regenerate` over the supplied ids (capped at 500 by
 * the caller). Each enqueue is independent — one failing id doesn't abort the
 * rest — and we report how many were successfully queued. After enqueueing we
 * re-poll the ratings queries the same way a single regenerate does, so the
 * fresh ratings appear as the background jobs complete.
 */
export function useBulkRegenerateRatings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (callIds: string[]) => {
      let enqueued = 0;
      await Promise.all(
        callIds.map(async (callId) => {
          try {
            await api.post(`/ratings/${callId}/regenerate`);
            enqueued += 1;
          } catch {
            // Skip ids that fail to enqueue (e.g. deleted) — the rest proceed.
          }
        })
      );
      return { enqueued, total: callIds.length };
    },
    onSuccess: () => {
      pollRatingsWhileJobRuns(queryClient);
    }
  });
}
