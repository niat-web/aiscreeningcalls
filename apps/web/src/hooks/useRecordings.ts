import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface RecordingRow {
  id: string;
  date: string;
  candidate: string;
  phone: string;
  source: string;
  agent: string;
  duration: string;
  durationSeconds: number;
  status: string;
  recordingUrl: string | null;
  startedAt: string | null;
}

interface RecordingsResponse {
  rows: RecordingRow[];
  total: number;
  page: number;
  limit: number;
}

export function useRecordings(params: { page?: number; limit?: number; search?: string } = {}) {
  const { page = 1, limit = 50, search = "" } = params;
  return useQuery({
    queryKey: ["recordings", page, limit, search],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await api.get<RecordingsResponse>("/recordings", {
        params: { page, limit, search }
      });
      return res.data;
    }
  });
}
