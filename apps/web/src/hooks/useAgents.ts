import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { AgentRecord } from "@/types";

export function useAgents() {
  return useQuery({
    queryKey: ["agents"],
    queryFn: async () => {
      const response = await api.get<AgentRecord[]>("/agents");
      return response.data;
    }
  });
}

export function useAgent(agentId?: string) {
  return useQuery({
    queryKey: ["agents", agentId],
    enabled: Boolean(agentId) && agentId !== "new",
    queryFn: async () => {
      const response = await api.get<AgentRecord>(`/agents/${agentId}`);
      return response.data;
    }
  });
}

export function useCreateAgent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: Partial<AgentRecord>) => {
      const response = await api.post<AgentRecord>("/agents", payload);
      return response.data;
    },
    onSuccess: (agent) => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.setQueryData(["agents", agent.id], agent);
    }
  });
}

// AI Agent Builder: the editable blueprint returned by POST /agents/generate.
export interface GeneratedAgentBlueprint {
  agentName: string;
  welcomeMessage: string;
  systemPrompt: string;
  ratingTemplate: {
    name: string;
    description: string;
    prompt: string;
    columnHeaders: string[];
  };
}

// Generate a full agent (welcome + structured prompt + rating template) from a
// plain-English use case via Gemini 2.5 Flash. Persists NOTHING — the page saves
// via useCreateRatingTemplate + useCreateAgent after the user reviews/edits.
export interface GenerateAgentInput {
  useCase: string;
  personaName?: string;
  // Optional structured hints from the builder form.
  callingFromCompany?: string;
  roleTitle?: string;
  clientCompany?: string;
  questionCount?: string;
  focusAreas?: string;
}

export function useGenerateAgent() {
  return useMutation({
    mutationFn: async (input: GenerateAgentInput) => {
      const response = await api.post<GeneratedAgentBlueprint>("/agents/generate", input);
      return response.data;
    }
  });
}

export function useUpdateAgent(agentId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: Partial<AgentRecord>) => {
      const response = await api.patch<AgentRecord>(`/agents/${agentId}`, payload);
      return response.data;
    },
    onSuccess: (agent) => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.setQueryData(["agents", agent.id], agent);
    }
  });
}

export function useDeleteAgent() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (agentId: string) => {
      await api.delete(`/agents/${agentId}`);
      return agentId;
    },
    onSuccess: (agentId) => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.removeQueries({ queryKey: ["agents", agentId] });
    }
  });
}

// Reactivate an inactive agent — bumps its activity so it drops the "Inactive"
// badge and re-enters the server's welcome prewarm.
export function useActivateAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (agentId: string) => {
      const response = await api.post<AgentRecord>(`/agents/${agentId}/activate`);
      return response.data;
    },
    onSuccess: (agent) => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.setQueryData(["agents", agent.id], agent);
    }
  });
}

// Manually mark an agent inactive — it's skipped by the server's boot welcome
// prewarm (no Cartesia renders / cache slots) until reactivated.
export function useDeactivateAgent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (agentId: string) => {
      const response = await api.post<AgentRecord>(`/agents/${agentId}/deactivate`);
      return response.data;
    },
    onSuccess: (agent) => {
      queryClient.invalidateQueries({ queryKey: ["agents"] });
      queryClient.setQueryData(["agents", agent.id], agent);
    }
  });
}

export function useAgentTestCall(agentId?: string) {
  return useMutation({
    mutationFn: async (payload: {
      phoneNumber: string;
      mode: "call" | "browser";
      variables?: Record<string, string>;
    }) => {
      const response = await api.post<{ message: string }>(`/agents/${agentId}/test-call`, payload);
      return response.data;
    }
  });
}
