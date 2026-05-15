import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface OrganizationData {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  limits: {
    maxAgents: number;
    maxSeats: number;
    monthlyMinuteLimit: number;
    maxConcurrentCalls: number;
  };
  usage: {
    agents: number;
    seats: number;
    monthMinutes: number;
  };
}

export function useOrganization() {
  return useQuery({
    queryKey: ["settings", "organization"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const response = await api.get<OrganizationData>("/settings/organization");
      return response.data;
    }
  });
}
