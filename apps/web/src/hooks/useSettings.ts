import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { SettingsRecord } from "@/types";

export function useSettings() {
  return useQuery({
    queryKey: ["settings"],
    // Poll so the Users & Roles list reflects changes made by other admins
    // within ~60s without manual refresh. The previous 10s + staleTime:0
    // ran a roundtrip every 10 seconds on the Settings page AND on every
    // remount — too aggressive for a screen that rarely changes.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    staleTime: 30_000,
    queryFn: async () => {
      const response = await api.get<SettingsRecord>("/settings");
      return response.data;
    }
  });
}

export interface AgentUsageRow {
  agentId: string;
  agentName: string;
  calls: number;
  totalSeconds: number;
  totalMinutes: number;
}

export interface AgentUsageResponse {
  rows: AgentUsageRow[];
  totalCalls: number;
  totalMinutes: number;
  monthStart: string;
}

/**
 * Per-agent usage breakdown for the current calendar month. Powers the
 * Settings → Usage page's "Usage by agent" table. Includes zero-call
 * agents so users can see which agents are idle.
 */
export function useAgentUsage() {
  return useQuery({
    queryKey: ["settings", "agent-usage"],
    refetchInterval: 60_000,
    staleTime: 30_000,
    queryFn: async () => {
      const res = await api.get<AgentUsageResponse>("/settings/agent-usage");
      return res.data;
    }
  });
}

export function useSaveProviders() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Record<string, unknown>) => {
      const res = await api.put("/settings/providers", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] })
  });
}

export function useSaveOpenAI() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { apiKey: string; defaultModel: string }) => {
      const res = await api.put("/settings/openai", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] })
  });
}

export function useSaveGemini() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { apiKey: string; defaultModel: string; defaultVoice: string }) => {
      const res = await api.put("/settings/gemini", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] })
  });
}

export function useSaveCartesia() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { apiKey: string; defaultVoiceId: string; sttModel: string; ttsModel: string }) => {
      const res = await api.put("/settings/cartesia", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] })
  });
}

export function useSaveDeepgram() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { apiKey: string; defaultModel: string }) => {
      const res = await api.put("/settings/deepgram", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] })
  });
}

export function useSaveElevenLabs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { apiKey: string; defaultModel: string }) => {
      const res = await api.put("/settings/elevenlabs", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] })
  });
}

export function useSaveStorage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { accessKeyId: string; secretAccessKey: string; region: string; bucketName: string }) => {
      const res = await api.put("/settings/storage", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["settings"] })
  });
}

export function useTestProviders() {
  return useMutation({
    mutationFn: async () => {
      const res = await api.post<{ success: boolean; message: string }>("/settings/providers/test");
      return res.data;
    }
  });
}

export function useTestAI() {
  return useMutation({
    mutationFn: async () => {
      const res = await api.post<{ success: boolean; message: string }>("/settings/ai-services/test");
      return res.data;
    }
  });
}

export function useTestStorage() {
  return useMutation({
    mutationFn: async () => {
      const res = await api.post<{ success: boolean; message: string }>("/settings/storage/test");
      return res.data;
    }
  });
}
