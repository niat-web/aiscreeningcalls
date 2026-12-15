import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { BatchRecord, CallRecord } from "@/types";

export interface BatchListParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
}

// Org-wide aggregates the server attaches alongside the paginated rows.
// Optional so the UI degrades gracefully against older API responses.
export interface BatchListStats {
  successCount?: number;
  failedCount?: number;
  totalItems?: number;
}

export interface BatchListResponse {
  rows: BatchRecord[];
  total: number;
  page: number;
  limit: number;
  stats?: BatchListStats;
}

/**
 * Paginated batches list. Pass any of page/limit/search/status to opt in to
 * the new envelope shape (rows + total). Call with no args for the legacy
 * "all batches" plain array (kept for any existing consumer that hasn't
 * migrated yet).
 */
export function useBatches(params: BatchListParams = {}) {
  const { page, limit, search, status } = params;
  const isPaginated = page !== undefined || limit !== undefined || !!search || !!status;
  return useQuery({
    queryKey: ["batches", { page, limit, search, status }],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (page !== undefined) qs.set("page", String(page));
      if (limit !== undefined) qs.set("limit", String(limit));
      if (search) qs.set("search", search);
      if (status) qs.set("status", status);
      const url = qs.toString() ? `/batches?${qs.toString()}` : "/batches";
      const response = await api.get<BatchListResponse | BatchRecord[]>(url);
      if (isPaginated) {
        return response.data as BatchListResponse;
      }
      // Legacy shape — wrap as envelope so callers can read .rows uniformly
      const rows = response.data as BatchRecord[];
      return { rows, total: rows.length, page: 1, limit: rows.length } satisfies BatchListResponse;
    }
  });
}

export interface BatchQueryOptions {
  /**
   * Forwarded to React Query — lets the detail page poll while the batch is
   * actively dialing (e.g. 5000) and stop once it's terminal (false).
   * Accepts the function form so the interval can be derived from the
   * fetched status.
   */
  refetchInterval?: UseQueryOptions<BatchRecord>["refetchInterval"];
}

export function useBatch(batchId?: string, options: BatchQueryOptions = {}) {
  return useQuery({
    queryKey: ["batches", batchId],
    enabled: Boolean(batchId),
    refetchInterval: options.refetchInterval,
    queryFn: async () => {
      const response = await api.get<BatchRecord>(`/batches/${batchId}`);
      return response.data;
    }
  });
}

export function useCreateBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: {
      name: string;
      agentId: string;
      telephonyProvider: string;
      fromNumber: string;
      scheduledStartAt?: string;
    }) => {
      const response = await api.post<BatchRecord>("/batches", payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
    }
  });
}

export function useUpdateBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      batchId,
      payload
    }: {
      batchId: string;
      payload: { name?: string; telephonyProvider?: string; fromNumber?: string };
    }) => {
      const response = await api.patch<BatchRecord>(`/batches/${batchId}`, payload);
      return response.data;
    },
    onSuccess: (_data, { batchId }) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
    }
  });
}

export function useDeleteBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (batchId: string) => {
      await api.delete(`/batches/${batchId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
    }
  });
}

export function usePauseBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (batchId: string) => {
      const response = await api.post<{ message: string }>(`/batches/${batchId}/pause`);
      return response.data;
    },
    onSuccess: (_data, batchId) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
    }
  });
}

/** Outcome groups the Retry dialog can re-dial (server: RETRY_GROUPS). */
export type RetryGroup = "no-answer" | "busy" | "failed" | "timeout" | "partial" | "completed";

/** Call-length ranges the Retry dialog can pick (server: LENGTH_BUCKETS). */
export type RetryLength = "under-30" | "30-60" | "60-120" | "over-120";

export interface RetryPreview {
  /** Per status, within the chosen lengths. */
  counts: Record<RetryGroup, number>;
  /** Per length range, within the chosen statuses. */
  lengthCounts: Record<RetryLength, number>;
  /** Calls matching both the chosen statuses and lengths. */
  total: number;
  /** Connected calls left out because a callback or calendar interview is booked. */
  protectedCount: number;
}

/**
 * How many calls each Retry-dialog choice would re-dial, for the whole batch.
 * Only runs while the dialog is open and at least one status is chosen.
 */
export function useBatchRetryPreview(
  batchId: string | undefined,
  statuses: RetryGroup[],
  lengths: RetryLength[],
  enabled: boolean
) {
  return useQuery({
    queryKey: ["batches", batchId, "retry-preview", statuses, lengths],
    queryFn: async () => {
      const response = await api.get<RetryPreview>(`/batches/${batchId}/retry-preview`, {
        params: { statuses: statuses.join(","), ...(lengths.length > 0 ? { lengths: lengths.join(",") } : {}) }
      });
      return response.data;
    },
    enabled: Boolean(batchId) && enabled && statuses.length > 0,
    placeholderData: keepPreviousData
  });
}

/**
 * Manual on-demand retry: re-dials the calls in this batch that match the
 * chosen outcome groups and call-length ranges (none = any length).
 * Repeatable — each submit fires another retry pass.
 */
export function useRetryBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      batchId,
      statuses,
      lengths
    }: {
      batchId: string;
      statuses: RetryGroup[];
      lengths: RetryLength[];
    }) => {
      const response = await api.post<{ message: string; requeued: number }>(
        `/batches/${batchId}/retry`,
        { statuses, lengths }
      );
      return response.data;
    },
    onSuccess: (_data, { batchId }) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId, "items"] });
    }
  });
}

export function useResumeBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (batchId: string) => {
      const response = await api.post<{ message: string }>(`/batches/${batchId}/resume`);
      return response.data;
    },
    onSuccess: (_data, batchId) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
    }
  });
}

export function useStartBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ batchId, file }: { batchId: string; file?: File }) => {
      // With file → legacy combined "upload + launch" flow.
      // Without file → launch already-uploaded pending items.
      let response;
      if (file) {
        const formData = new FormData();
        formData.append("file", file);
        response = await api.post(`/batches/${batchId}/start`, formData, {
          headers: { "Content-Type": "multipart/form-data" }
        });
      } else {
        response = await api.post(`/batches/${batchId}/start`);
      }
      return response.data as { message: string; queued: number };
    },
    onSuccess: (_data, { batchId }) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId, "items"] });
    }
  });
}

/**
 * Upload CSV items to a draft batch WITHOUT starting any dials. Items are
 * persisted with status="pending" and become visible in the Items tab. The
 * user then clicks Launch Batch (which calls /start without a file) to
 * actually start dialing.
 *
 * Re-uploading replaces existing pending rows so the user can fix a bad CSV.
 */
export function useUploadBatchItems() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ batchId, file }: { batchId: string; file: File }) => {
      const formData = new FormData();
      formData.append("file", file);
      const response = await api.post(`/batches/${batchId}/items`, formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      return response.data as { message: string; count: number };
    },
    onSuccess: (_data, { batchId }) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId, "items"] });
    }
  });
}

export function useBatchItems(batchId?: string, isActive = false) {
  return useQuery({
    queryKey: ["batches", batchId, "items"],
    enabled: Boolean(batchId),
    // Poll every 5s while the batch is actively dialing so the items table
    // updates without manual refresh; stop polling once it's terminal.
    // (Pending uploads don't need polling — they don't change until launched.)
    refetchInterval: isActive ? 5_000 : false,
    // Don't keep stale data when the active flag flips — refetch immediately.
    refetchOnMount: "always",
    queryFn: async () => {
      const response = await api.get<CallRecord[]>(`/batches/${batchId}/items`);
      return response.data;
    }
  });
}
