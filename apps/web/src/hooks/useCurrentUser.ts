import { useQuery } from "@tanstack/react-query";
import type { AxiosError } from "axios";
import { api } from "@/lib/api";
import { useAuthStore } from "@/stores/authStore";
import type { CurrentUser } from "@/types";

export function isAuthError(error: unknown): boolean {
  const status = (error as AxiosError | undefined)?.response?.status;
  return status === 401;
}

export function useCurrentUser() {
  const token = useAuthStore((state) => state.token);

  return useQuery({
    queryKey: ["auth", "me"],
    enabled: Boolean(token),
    // Don't retry on a real 401 (token genuinely invalid) — that should
    // log the user out fast. Retry up to 2× for everything else
    // (dev server restart, transient network/server errors).
    retry: (failureCount, error) => {
      if (isAuthError(error)) return false;
      return failureCount < 2;
    },
    retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 8000),
    // Re-check session/role every 60s so demotions, promotions, and
    // deactivations propagate within a minute without forcing re-login.
    // The previous 10s interval + staleTime:0 meant /auth/me ran on EVERY
    // page-mount AND every 10 seconds in the background — at ~600ms per
    // request that was a measurable chunk of the perceived page latency.
    // Hard 401 responses still log the user out immediately (the response
    // interceptor in api.ts handles that), so a 60s loop doesn't extend
    // any security window meaningfully.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
    // Treat the cached value as fresh for 60s so a route change or remount
    // doesn't refire the request.
    staleTime: 60_000,
    queryFn: async () => {
      const response = await api.get<CurrentUser | null>("/auth/me");
      return response.data;
    }
  });
}
