import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface AuditEventRecord {
  id: string;
  action: string;
  method: string;
  path: string;
  statusCode: number;
  userEmail: string;
  userRole: string;
  createdAt: string;
}

export function useAuditLog() {
  return useQuery({
    queryKey: ["settings", "audit"],
    refetchInterval: 20_000,
    queryFn: async () => {
      const response = await api.get<AuditEventRecord[]>("/settings/audit");
      return response.data;
    }
  });
}
