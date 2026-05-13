import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface ProviderBalance {
  provider: "plivo" | "deepgram" | "cartesia" | "gemini";
  configured: boolean;
  available: boolean;
  balance?: number;
  currency?: string;
  raw?: Record<string, unknown>;
  error?: string;
  fetchedAt: string;
}

export function useBalances() {
  return useQuery({
    queryKey: ["balances"],
    queryFn: async () => {
      const response = await api.get<{ balances: ProviderBalance[] }>("/balances");
      return response.data.balances;
    },
    staleTime: 60_000,        // refetch after 1 min
    refetchOnWindowFocus: false
  });
}
