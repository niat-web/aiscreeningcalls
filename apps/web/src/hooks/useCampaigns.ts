import { keepPreviousData, useMutation, useQuery, useQueryClient, type UseQueryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CallRecord, CampaignRecord, StudentRecord } from "@/types";

export interface CampaignListParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
}

// Org-wide aggregates the server attaches alongside the paginated rows.
// Optional + loosely named so the UI degrades gracefully against older API
// responses that don't include it yet.
export interface CampaignListStats {
  successCount?: number;
  completedStudents?: number;
  failedCount?: number;
  failedStudents?: number;
  totalStudents?: number;
}

export interface CampaignListResponse {
  rows: CampaignRecord[];
  total: number;
  page: number;
  limit: number;
  stats?: CampaignListStats;
}

export function useCampaigns(params: CampaignListParams = {}) {
  const { page, limit, search, status } = params;
  const isPaginated = page !== undefined || limit !== undefined || !!search || !!status;
  return useQuery({
    queryKey: ["campaigns", { page, limit, search, status }],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const qs = new URLSearchParams();
      if (page !== undefined) qs.set("page", String(page));
      if (limit !== undefined) qs.set("limit", String(limit));
      if (search) qs.set("search", search);
      if (status) qs.set("status", status);
      const url = qs.toString() ? `/campaigns?${qs.toString()}` : "/campaigns";
      const response = await api.get<CampaignListResponse | CampaignRecord[]>(url);
      if (isPaginated) return response.data as CampaignListResponse;
      const rows = response.data as CampaignRecord[];
      return { rows, total: rows.length, page: 1, limit: rows.length } satisfies CampaignListResponse;
    }
  });
}

export interface CampaignQueryOptions {
  /**
   * Forwarded to React Query — lets the detail page poll while the campaign
   * is actively dialing (e.g. 5000) and stop once it's terminal (false).
   * Accepts the function form so the interval can be derived from the
   * fetched status.
   */
  refetchInterval?: UseQueryOptions<CampaignRecord>["refetchInterval"];
}

export function useCampaign(campaignId?: string, options: CampaignQueryOptions = {}) {
  return useQuery({
    queryKey: ["campaigns", campaignId],
    enabled: Boolean(campaignId),
    refetchInterval: options.refetchInterval,
    queryFn: async () => {
      const response = await api.get<CampaignRecord>(`/campaigns/${campaignId}`);
      return response.data;
    }
  });
}

export function useCreateCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: {
      name: string;
      agentId: string;
      telephonyProvider: string;
      fromNumber: string;
      // Optional ISO datetime to schedule the campaign's start. Only sent when
      // the user picks a "Schedule start" time on the create form.
      scheduledStartAt?: string;
    }) => {
      const response = await api.post<CampaignRecord>("/campaigns", payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    }
  });
}

export function useUpdateCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ campaignId, payload }: { campaignId: string; payload: Partial<{ name: string; telephonyProvider: string; fromNumber: string; callWindowStart: string; callWindowEnd: string; timezone: string }> }) => {
      const response = await api.patch<CampaignRecord>(`/campaigns/${campaignId}`, payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    }
  });
}

export function useDeleteCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (campaignId: string) => {
      await api.delete(`/campaigns/${campaignId}`);
      return campaignId;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["campaigns"] });
    }
  });
}

export function useCampaignCalls(campaignId?: string) {
  return useQuery({
    queryKey: ["campaigns", campaignId, "calls"],
    enabled: Boolean(campaignId),
    queryFn: async () => {
      const response = await api.get<CallRecord[]>(`/campaigns/${campaignId}/calls`);
      return response.data;
    }
  });
}

export function useCampaignStudents(campaignId?: string) {
  return useQuery({
    queryKey: ["campaigns", campaignId, "students"],
    enabled: Boolean(campaignId),
    queryFn: async () => {
      const response = await api.get<StudentRecord[]>(`/campaigns/${campaignId}/students`);
      return response.data;
    }
  });
}

// Invalidate everything tied to a campaign after an operation.
function invalidateCampaign(qc: ReturnType<typeof useQueryClient>, campaignId: string) {
  qc.invalidateQueries({ queryKey: ["campaigns"] });
  qc.invalidateQueries({ queryKey: ["campaigns", campaignId] });
  qc.invalidateQueries({ queryKey: ["campaigns", campaignId, "students"] });
  qc.invalidateQueries({ queryKey: ["campaigns", campaignId, "calls"] });
}

export function useUploadStudents() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ campaignId, file }: { campaignId: string; file: File }) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await api.post<{ message: string; count: number }>(
        `/campaigns/${campaignId}/students/upload`,
        formData,
        { headers: { "Content-Type": "multipart/form-data" } }
      );
      return res.data;
    },
    onSuccess: (_data, { campaignId }) => invalidateCampaign(qc, campaignId)
  });
}

export function useStartCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post<{ message: string; queued: number }>(`/campaigns/${campaignId}/start`);
      return res.data;
    },
    onSuccess: (_data, campaignId) => invalidateCampaign(qc, campaignId)
  });
}

export function usePauseCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post<{ message: string }>(`/campaigns/${campaignId}/pause`);
      return res.data;
    },
    onSuccess: (_data, campaignId) => invalidateCampaign(qc, campaignId)
  });
}

export function useResumeCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post<{ message: string }>(`/campaigns/${campaignId}/resume`);
      return res.data;
    },
    onSuccess: (_data, campaignId) => invalidateCampaign(qc, campaignId)
  });
}

/**
 * Manual on-demand retry: re-dials every call in this campaign that ended
 * in failed / no-answer / busy / timeout. Repeatable. Honors the campaign's
 * calling window — if "now" is outside, retried jobs are scheduled to fire
 * when the window next opens.
 */
export function useRetryCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post<{ message: string; requeued: number }>(
        `/campaigns/${campaignId}/retry`
      );
      return res.data;
    },
    onSuccess: (_data, campaignId) => invalidateCampaign(qc, campaignId)
  });
}

// Fetches the export CSV with the auth header, then triggers a browser download.
export function useExportCampaign() {
  return useMutation({
    mutationFn: async ({ campaignId, campaignName }: { campaignId: string; campaignName: string }) => {
      const res = await api.get(`/campaigns/${campaignId}/export`, { responseType: "blob" });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement("a");
      a.href = url;
      const safeName = campaignName.replace(/[^\w-]+/g, "-").toLowerCase();
      a.download = `campaign-${safeName}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    }
  });
}
