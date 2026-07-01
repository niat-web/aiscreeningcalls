import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface ApiKeyRecord {
  id: string;
  name: string;
  keyPrefix: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  dailyLimit: number | null;
  monthlyLimit: number | null;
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

export function useRenameApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ keyId, name }: { keyId: string; name: string }) => {
      const res = await api.patch<ApiKeyRecord>(`/settings/api-keys/${keyId}`, { name });
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings", "api-keys"] })
  });
}

// Update a key's per-key rate limits. Pass a number to override, or null to fall
// back to the workspace default.
export function useUpdateApiKeyLimits() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      keyId,
      dailyLimit,
      monthlyLimit
    }: {
      keyId: string;
      dailyLimit: number | null;
      monthlyLimit: number | null;
    }) => {
      const res = await api.patch<ApiKeyRecord>(`/settings/api-keys/${keyId}`, {
        dailyLimit,
        monthlyLimit
      });
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["settings", "api-keys"] });
      qc.invalidateQueries({ queryKey: ["settings", "api-usage"] });
    }
  });
}

// Hard-deletes the key (the endpoint removes the record).
export function useDeleteApiKey() {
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

export function useUpdateWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ hookId, url, events }: { hookId: string; url: string; events: string[] }) => {
      const res = await api.patch<WebhookRecord>(`/settings/webhooks/${hookId}`, { url, events });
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

// ─── API usage analytics (Developer → API Usage) ───────────────────────────
export type ApiUsageRange = "today" | "24h" | "7d" | "30d" | "year";

export const API_USAGE_RANGE_OPTIONS: { value: ApiUsageRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "24h", label: "Last 24 hours" },
  { value: "7d", label: "Last 7 days" },
  { value: "30d", label: "Last 30 days" },
  { value: "year", label: "Last 12 months" }
];

export interface ApiUsageBucket {
  label: string;
  total: number;
  success: number;
  failed: number;
  rateLimited: number;
}

export interface ApiUsageEndpointRow {
  method: string;
  route: string;
  total: number;
  success: number;
  failed: number;
  rateLimited: number;
}

export interface ApiUsageKeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  revoked: boolean;
  lastUsedAt: string | null;
  dailyLimit: number;
  monthlyLimit: number;
  hasCustomDaily: boolean;
  hasCustomMonthly: boolean;
  usedToday: number;
  usedMonth: number;
  remainingToday: number;
  remainingMonth: number;
  total: number;
  success: number;
  failed: number;
  rateLimited: number;
  /** Top endpoints this key hit in the selected range (sorted by count). */
  endpoints: ApiUsageEndpointRow[];
}

export interface ApiUsageResponse {
  range: ApiUsageRange;
  bucket: "day" | "month";
  from: string;
  to: string;
  defaults: { dailyLimit: number; monthlyLimit: number };
  totals: {
    total: number;
    success: number;
    failed: number;
    rateLimited: number;
    successRate: number | null;
  };
  series: ApiUsageBucket[];
  keys: ApiUsageKeyRow[];
}

export function useApiUsage(range: ApiUsageRange) {
  return useQuery({
    queryKey: ["settings", "api-usage", range],
    queryFn: async () => {
      const res = await api.get<ApiUsageResponse>("/settings/api-usage", { params: { range } });
      return res.data;
    }
  });
}
