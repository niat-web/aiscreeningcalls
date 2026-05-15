import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface ApiKeyCreated extends ApiKeyRecord {
  key: string;
}

export interface WebhookRecord {
  id: string;
  url: string;
  events: string[];
  isActive: boolean;
  secret: string;
  createdAt: string;
}

export const WEBHOOK_EVENT_OPTIONS = [
  { value: "call.completed", label: "Call completed" },
  { value: "call.failed", label: "Call failed" },
  { value: "rating.created", label: "Rating created" }
];

// ─── API keys ────────────────────────────────────────────────────────────

export function useApiKeys() {
  return useQuery({
    queryKey: ["settings", "api-keys"],
    queryFn: async () => {
      const res = await api.get<ApiKeyRecord[]>("/settings/api-keys");
      return res.data;
    }
  });
}

export function useCreateApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) => {
      const res = await api.post<ApiKeyCreated>("/settings/api-keys", { name });
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings", "api-keys"] })
  });
}

export function useRevokeApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (keyId: string) => {
      await api.delete(`/settings/api-keys/${keyId}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings", "api-keys"] })
  });
}

// ─── Webhooks ────────────────────────────────────────────────────────────

export function useWebhooks() {
  return useQuery({
    queryKey: ["settings", "webhooks"],
    queryFn: async () => {
      const res = await api.get<WebhookRecord[]>("/settings/webhooks");
      return res.data;
    }
  });
}

export function useCreateWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { url: string; events: string[] }) => {
      const res = await api.post<WebhookRecord>("/settings/webhooks", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings", "webhooks"] })
  });
}

export function useToggleWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ hookId, isActive }: { hookId: string; isActive: boolean }) => {
      const res = await api.patch<WebhookRecord>(`/settings/webhooks/${hookId}`, { isActive });
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings", "webhooks"] })
  });
}

export function useDeleteWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (hookId: string) => {
      await api.delete(`/settings/webhooks/${hookId}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings", "webhooks"] })
  });
}
