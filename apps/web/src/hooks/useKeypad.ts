import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface KeypadResponseRow {
  id: string;
  phone: string;
  digit: string;
  action: string;
  label: string;
  callId: string | null;
  createdAt: string;
}

export interface KeypadSuppressionRow {
  id: string;
  phone: string;
  reason: string;
  expiresAt: string | null;
  createdAt: string;
}

export function useKeypadResponses() {
  return useQuery({
    queryKey: ["keypad", "responses"],
    queryFn: async () => {
      const response = await api.get<{
        rows: KeypadResponseRow[];
        total: number;
        summary: Record<string, number>;
      }>("/keypad/responses");
      return response.data;
    },
    refetchInterval: 30_000
  });
}

export function useKeypadSuppressions() {
  return useQuery({
    queryKey: ["keypad", "suppressions"],
    queryFn: async () => {
      const response = await api.get<{ rows: KeypadSuppressionRow[] }>("/keypad/suppressions");
      return response.data.rows;
    },
    refetchInterval: 30_000
  });
}

export function useClearKeypadSuppression() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => api.delete(`/keypad/suppressions/${id}`),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["keypad", "suppressions"] })
  });
}
