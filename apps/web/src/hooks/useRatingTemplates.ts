import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { RatingTemplateRecord } from "@/types";

export interface RatingTemplateInput {
  name: string;
  description?: string;
  prompt: string;
  columnHeaders: string[];
}

export function useRatingTemplates() {
  return useQuery({
    queryKey: ["rating-templates"],
    queryFn: async () => {
      const response = await api.get<RatingTemplateRecord[]>("/rating-templates");
      return response.data;
    }
  });
}

export function useRatingTemplate(id?: string) {
  return useQuery({
    queryKey: ["rating-templates", id],
    enabled: Boolean(id),
    queryFn: async () => {
      const response = await api.get<RatingTemplateRecord>(`/rating-templates/${id}`);
      return response.data;
    }
  });
}

export function useCreateRatingTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: RatingTemplateInput) => {
      const response = await api.post<RatingTemplateRecord>("/rating-templates", payload);
      return response.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rating-templates"] })
  });
}

export function useUpdateRatingTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: RatingTemplateInput & { id: string }) => {
      const response = await api.patch<RatingTemplateRecord>(`/rating-templates/${id}`, payload);
      return response.data;
    },
    onSuccess: (t) => {
      qc.invalidateQueries({ queryKey: ["rating-templates"] });
      qc.setQueryData(["rating-templates", t.id], t);
    }
  });
}

export function useDeleteRatingTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/rating-templates/${id}`);
      return id;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rating-templates"] })
  });
}

export function useCloneRatingTemplate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const response = await api.post<RatingTemplateRecord>(`/rating-templates/${id}/clone`);
      return response.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["rating-templates"] })
  });
}
