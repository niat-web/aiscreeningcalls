import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { KnowledgeBaseRecord, KnowledgeBaseSummary } from "@/types";

export function useKnowledgeBases() {
  return useQuery({
    queryKey: ["knowledge-base"],
    queryFn: async () => {
      const response = await api.get<KnowledgeBaseSummary[]>("/knowledge-base");
      return response.data;
    }
  });
}

export function useKnowledgeBase(id?: string) {
  return useQuery({
    queryKey: ["knowledge-base", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const response = await api.get<KnowledgeBaseRecord>(`/knowledge-base/${id}`);
      return response.data;
    }
  });
}

interface KnowledgeBaseInput {
  name: string;
  description?: string;
  content: string;
  sourceFileName?: string;
}

export function useCreateKnowledgeBase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: KnowledgeBaseInput) => {
      const response = await api.post<KnowledgeBaseRecord>("/knowledge-base", payload);
      return response.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["knowledge-base"] })
  });
}

export function useUpdateKnowledgeBase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: KnowledgeBaseInput & { id: string }) => {
      const response = await api.patch<KnowledgeBaseRecord>(`/knowledge-base/${id}`, payload);
      return response.data;
    },
    onSuccess: (kb) => {
      qc.invalidateQueries({ queryKey: ["knowledge-base"] });
      qc.setQueryData(["knowledge-base", kb.id], kb);
    }
  });
}

export function useDeleteKnowledgeBase() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/knowledge-base/${id}`);
      return id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["knowledge-base"] })
  });
}
