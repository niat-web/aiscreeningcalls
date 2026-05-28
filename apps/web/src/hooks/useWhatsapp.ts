/**
 * React Query hooks for the WhatsApp campaign feature. Completely separate
 * from the voice campaign hooks (useCampaigns.ts) so changes here can't
 * affect voice features.
 */

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface WhatsappTemplate {
  name: string;
  language: string;
  category: string;
  status: string;
  components: unknown[];
}

export interface WhatsappCampaign {
  id: string;
  organizationId: string;
  name: string;
  templateName: string;
  templateLanguage: string;
  variableMap: Record<string, string>;
  fromNumber: string;
  status: "draft" | "active" | "paused" | "completed";
  totalRecipients: number;
  sentCount: number;
  deliveredCount: number;
  readCount: number;
  failedCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappRecipient {
  id: string;
  campaignId: string;
  name: string;
  phone: string;
  email: string | null;
  metadataJson: Record<string, string> | null;
  status: "queued" | "sent" | "delivered" | "read" | "failed" | "undelivered";
  plivoMessageUuid: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  sentAt: string | null;
  deliveredAt: string | null;
  readAt: string | null;
  failedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// ─── Templates ─────────────────────────────────────────────────────────────

export function useWhatsappTemplates(category: "UTILITY" | "MARKETING" | "AUTHENTICATION" = "UTILITY") {
  return useQuery({
    queryKey: ["whatsapp", "templates", category],
    staleTime: 60_000,
    queryFn: async () => {
      const res = await api.get<{ templates: WhatsappTemplate[] }>(
        `/whatsapp/templates?category=${category}`
      );
      return res.data.templates;
    }
  });
}

// ─── Campaigns ─────────────────────────────────────────────────────────────

export function useWhatsappCampaigns() {
  return useQuery({
    queryKey: ["whatsapp", "campaigns"],
    refetchInterval: 15_000,
    queryFn: async () => {
      const res = await api.get<{ rows: WhatsappCampaign[] }>("/whatsapp/campaigns");
      return res.data.rows;
    }
  });
}

export function useWhatsappCampaign(id?: string) {
  return useQuery({
    queryKey: ["whatsapp", "campaigns", id],
    enabled: Boolean(id),
    // Poll fast while active so dashboard counters stay live.
    refetchInterval: 5_000,
    queryFn: async () => {
      const res = await api.get<WhatsappCampaign>(`/whatsapp/campaigns/${id}`);
      return res.data;
    }
  });
}

export function useWhatsappRecipients(id?: string) {
  return useQuery({
    queryKey: ["whatsapp", "campaigns", id, "recipients"],
    enabled: Boolean(id),
    refetchInterval: 5_000,
    queryFn: async () => {
      const res = await api.get<{ rows: WhatsappRecipient[] }>(
        `/whatsapp/campaigns/${id}/recipients`
      );
      return res.data.rows;
    }
  });
}

export function useCreateWhatsappCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      name: string;
      templateName: string;
      templateLanguage?: string;
      variableMap?: Record<string, string>;
      fromNumber?: string;
    }) => {
      const res = await api.post<WhatsappCampaign>("/whatsapp/campaigns", payload);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns"] });
    }
  });
}

export function useUploadWhatsappRecipients() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ campaignId, file }: { campaignId: string; file: File }) => {
      const formData = new FormData();
      formData.append("file", file);
      const res = await api.post<{ message: string; count: number; columns: string[] }>(
        `/whatsapp/campaigns/${campaignId}/recipients/upload`,
        formData,
        { headers: { "Content-Type": "multipart/form-data" } }
      );
      return res.data;
    },
    onSuccess: (_data, { campaignId }) => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns", campaignId] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns", campaignId, "recipients"] });
    }
  });
}

export function useSendWhatsappCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post<{ message: string; queued: number }>(
        `/whatsapp/campaigns/${campaignId}/send`
      );
      return res.data;
    },
    onSuccess: (_data, campaignId) => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns"] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns", campaignId] });
    }
  });
}

export function useRetryWhatsappCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post<{ message: string; requeued: number }>(
        `/whatsapp/campaigns/${campaignId}/retry`
      );
      return res.data;
    },
    onSuccess: (_data, campaignId) => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns", campaignId] });
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns", campaignId, "recipients"] });
    }
  });
}

export function usePauseWhatsappCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post(`/whatsapp/campaigns/${campaignId}/pause`);
      return res.data;
    },
    onSuccess: (_data, campaignId) => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns", campaignId] });
    }
  });
}

export function useResumeWhatsappCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      const res = await api.post(`/whatsapp/campaigns/${campaignId}/resume`);
      return res.data;
    },
    onSuccess: (_data, campaignId) => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns", campaignId] });
    }
  });
}

export interface QuickSendRecipient {
  name: string;
  phone: string;
  variables: string[];
}

export function useQuickSendWhatsapp() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: {
      templateName: string;
      templateLanguage?: string;
      campaignName?: string;
      recipients: QuickSendRecipient[];
    }) => {
      const res = await api.post<{ message: string; campaignId: string; queued: number }>(
        "/whatsapp/quick-send",
        payload
      );
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns"] });
    }
  });
}

export function useDeleteWhatsappCampaign() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (campaignId: string) => {
      await api.delete(`/whatsapp/campaigns/${campaignId}`);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["whatsapp", "campaigns"] });
    }
  });
}
