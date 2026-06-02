import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface WalletInfo {
  walletCredits: number;
  amountPaid: number;
  minutesUsed: number;
  minutesLimit: number;
  ratePerMin: number;
  spent: number;
  balance: number;
  currency: string;
}

export function useWallet() {
  return useQuery({
    queryKey: ["wallet"],
    // The balance chip shows everywhere — keep it reasonably fresh.
    refetchInterval: 60_000,
    queryFn: async () => {
      const res = await api.get<WalletInfo>("/wallet");
      return res.data;
    }
  });
}

export interface WalletUsage {
  currency: string;
  ratePerMin: number;
  walletCredits: number;
  amountPaid: number;
  spent: number;
  balance: number;
  minutesUsed: number;
  minutesLimit: number;
  byAgent: Array<{ agentId: string | null; name: string; minutes: number; cost: number }>;
  byCampaign: Array<{ campaignId: string | null; name: string; minutes: number; cost: number }>;
  projectedDaysRemaining: number | null;
  lowBalance: boolean;
  monthStart: string;
}

// F8: billing/usage breakdown — wallet burn-down + per-agent/campaign spend.
export function useWalletUsage() {
  return useQuery({
    queryKey: ["wallet", "usage"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const res = await api.get<WalletUsage>("/wallet/usage");
      return res.data;
    }
  });
}

export interface FundRequestPayload {
  name: string;
  email: string;
  phone?: string;
  requestedAmount?: number;
  message?: string;
}

export function useSubmitFundRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: FundRequestPayload) => {
      const res = await api.post<{ message: string }>("/wallet/fund-request", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "leads"] })
  });
}
