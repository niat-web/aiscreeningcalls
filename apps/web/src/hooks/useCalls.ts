import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import type { CallRecord } from "@/types";

export interface CallListResponse {
  rows: CallRecord[];
  total: number;
  page: number;
  limit: number;
  stats: {
    total: number;
    completedCount: number;
    failedCount: number;
    avgDurationSeconds: number;
  };
}

export interface CallListParams {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
  provider?: string;
}

export function useCalls(params: CallListParams = {}) {
  const { page = 1, limit = 50, search, status, provider } = params;
  return useQuery({
    queryKey: ["calls", { page, limit, search, status, provider }],
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const qs = new URLSearchParams();
      qs.set("page", String(page));
      qs.set("limit", String(limit));
      if (search) qs.set("search", search);
      if (status) qs.set("status", status);
      if (provider) qs.set("provider", provider);
      const response = await api.get<CallListResponse>(`/calls?${qs.toString()}`);
      return response.data;
    }
  });
}

export function useCall(callId?: string) {
  return useQuery({
    queryKey: ["calls", callId],
    enabled: Boolean(callId),
    queryFn: async () => {
      const response = await api.get<CallRecord>(`/calls/${callId}`);
      return response.data;
    }
  });
}
