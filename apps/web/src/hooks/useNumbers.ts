import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { NumberRecord } from "@/types";

export interface UseNumbersOptions {
  /** When "inbound", server filters out outbound-only numbers and numbers
   *  already assigned to other agents. */
  for?: "inbound";
  /** Used with `for=inbound` so the current agent's own assigned number
   *  stays visible (to be unassigned). */
  agentId?: string;
}

export function useNumbers(opts?: UseNumbersOptions) {
  const params = new URLSearchParams();
  if (opts?.for) params.set("for", opts.for);
  if (opts?.agentId) params.set("agentId", opts.agentId);
  const qs = params.toString();
  return useQuery({
    queryKey: ["numbers", opts?.for ?? "all", opts?.agentId ?? ""],
    queryFn: async () => {
      const response = await api.get<NumberRecord[]>(
        qs ? `/numbers?${qs}` : "/numbers"
      );
      return response.data;
    }
  });
}

export function useCreateNumber() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: { phoneNumber: string; provider: string; label?: string }) => {
      const response = await api.post<NumberRecord>("/numbers", payload);
      return response.data;
    },
    onSuccess: () => {
      // Invalidates all variants ("numbers"/{filter}/{agentId}) since useQuery
      // partial-key matching on the array prefix wipes filtered caches too.
      queryClient.invalidateQueries({ queryKey: ["numbers"] });
    }
  });
}

export function useUpdateNumber() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ numberId, payload }: { numberId: string; payload: Partial<NumberRecord> }) => {
      const response = await api.patch<NumberRecord>(`/numbers/${numberId}`, payload);
      return response.data;
    },
    onSuccess: (number) => {
      // Invalidates all variants ("numbers"/{filter}/{agentId}) since useQuery
      // partial-key matching on the array prefix wipes filtered caches too.
      queryClient.invalidateQueries({ queryKey: ["numbers"] });
      queryClient.setQueryData(["numbers", number.id], number);
    }
  });
}

export function useDeleteNumber() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (numberId: string) => {
      await api.delete(`/numbers/${numberId}`);
    },
    onSuccess: () => {
      // Invalidates all variants ("numbers"/{filter}/{agentId}) since useQuery
      // partial-key matching on the array prefix wipes filtered caches too.
      queryClient.invalidateQueries({ queryKey: ["numbers"] });
    }
  });
}
