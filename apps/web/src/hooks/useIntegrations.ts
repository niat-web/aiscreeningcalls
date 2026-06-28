import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export type IntegrationProviderId = "google_calendar";

export interface IntegrationCredential {
  id: string;
  provider: IntegrationProviderId;
  name: string;
  isDefault: boolean;
  status: string;
  /** Service-account client_email — display only (non-secret). */
  serviceAccountEmail: string;
  /** Service-account project_id — display only (non-secret). */
  projectId: string;
  /** True when a service-account JSON is stored (the raw key is never returned). */
  hasCredentials: boolean;
  /** Number of agents currently using this credential. */
  agentsUsing?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateIntegrationPayload {
  provider: IntegrationProviderId;
  name: string;
  serviceAccountJson: string;
  isDefault?: boolean;
}

export interface UpdateIntegrationPayload {
  name?: string;
  serviceAccountJson?: string;
  isDefault?: boolean;
}

export function useIntegrations(provider?: IntegrationProviderId) {
  return useQuery({
    queryKey: ["integrations", provider ?? "all"],
    queryFn: async () => {
      const url = provider ? `/integrations?provider=${provider}` : "/integrations";
      const response = await api.get<{ credentials: IntegrationCredential[] }>(url);
      return response.data.credentials;
    }
  });
}

export function useCreateIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateIntegrationPayload) => {
      const response = await api.post<{ credential: IntegrationCredential }>("/integrations", payload);
      return response.data.credential;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    }
  });
}

export function useUpdateIntegration(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (payload: UpdateIntegrationPayload) => {
      const response = await api.patch<{ credential: IntegrationCredential }>(`/integrations/${id}`, payload);
      return response.data.credential;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    }
  });
}

export function useDeleteIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/integrations/${id}`);
      return id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    }
  });
}

export interface TestIntegrationResult {
  ok: boolean;
  message: string;
  calendarId?: string;
}

export function useTestIntegration() {
  return useMutation({
    mutationFn: async ({ id, hostEmail }: { id: string; hostEmail: string }) => {
      const response = await api.post<TestIntegrationResult>(`/integrations/${id}/test`, { hostEmail });
      return response.data;
    }
  });
}

export function useSetDefaultIntegration() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post<{ credential: IntegrationCredential }>(`/integrations/${id}/set-default`);
      return response.data.credential;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["integrations"] });
    }
  });
}
