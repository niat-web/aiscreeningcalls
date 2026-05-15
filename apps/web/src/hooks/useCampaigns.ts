import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CallRecord, CampaignRecord, StudentRecord } from "@/types";

export function useCampaigns() {
  return useQuery({
    queryKey: ["campaigns"],
    queryFn: async () => {
      const response = await api.get<CampaignRecord[]>("/campaigns");
      return response.data;
    }
  });
}

export function useCampaign(campaignId?: string) {
  return useQuery({
    queryKey: ["campaigns", campaignId],
    enabled: Boolean(campaignId),
    queryFn: async () => {
      const response = await api.get<CampaignRecord>(`/campaigns/${campaignId}`);
      return response.data;
    }
  });
}

export function useCreateCampaign() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: { name: string; agentId: string; telephonyProvider: string; fromNumber: string }) => {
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
