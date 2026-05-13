import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { BatchRecord, CallRecord } from "@/types";

export function useBatches() {
  return useQuery({
    queryKey: ["batches"],
    queryFn: async () => {
      const response = await api.get<BatchRecord[]>("/batches");
      return response.data;
    }
  });
}

export function useBatch(batchId?: string) {
  return useQuery({
    queryKey: ["batches", batchId],
    enabled: Boolean(batchId),
    queryFn: async () => {
      const response = await api.get<BatchRecord>(`/batches/${batchId}`);
      return response.data;
    }
  });
}

export function useCreateBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (payload: { name: string; agentId: string; telephonyProvider: string; fromNumber: string }) => {
      const response = await api.post<BatchRecord>("/batches", payload);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
    }
  });
}

export function useUpdateBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      batchId,
      payload
    }: {
      batchId: string;
      payload: { name?: string; telephonyProvider?: string; fromNumber?: string };
    }) => {
      const response = await api.patch<BatchRecord>(`/batches/${batchId}`, payload);
      return response.data;
    },
    onSuccess: (_data, { batchId }) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
    }
  });
}

export function useDeleteBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (batchId: string) => {
      await api.delete(`/batches/${batchId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
    }
  });
}

export function usePauseBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (batchId: string) => {
      const response = await api.post<{ message: string }>(`/batches/${batchId}/pause`);
      return response.data;
    },
    onSuccess: (_data, batchId) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
    }
  });
}

export function useResumeBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (batchId: string) => {
      const response = await api.post<{ message: string }>(`/batches/${batchId}/resume`);
      return response.data;
    },
    onSuccess: (_data, batchId) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
    }
  });
}

export function useStartBatch() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ batchId, file }: { batchId: string; file: File }) => {
      const formData = new FormData();
      formData.append("file", file);
      const response = await api.post(`/batches/${batchId}/start`, formData, {
        headers: { "Content-Type": "multipart/form-data" }
      });
      return response.data as { message: string; queued: number };
    },
    onSuccess: (_data, { batchId }) => {
      queryClient.invalidateQueries({ queryKey: ["batches"] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId] });
      queryClient.invalidateQueries({ queryKey: ["batches", batchId, "items"] });
    }
  });
}

export function useBatchItems(batchId?: string, isActive = false) {
  return useQuery({
    queryKey: ["batches", batchId, "items"],
    enabled: Boolean(batchId),
    // Poll every 5s while the batch is actively dialing so the items table
    // updates without manual refresh; stop polling once it's terminal.
    refetchInterval: isActive ? 5_000 : false,
    queryFn: async () => {
      const response = await api.get<CallRecord[]>(`/batches/${batchId}/items`);
      return response.data;
    }
  });
}
