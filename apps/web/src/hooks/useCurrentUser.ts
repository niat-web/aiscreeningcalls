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
    // Re-check session/role every 10s so demotions, promotions, and
    // deactivations propagate without forcing the user to re-login.
    refetchInterval: 10_000,
    refetchOnWindowFocus: true,
    staleTime: 0,
    queryFn: async () => {
      const response = await api.get<CurrentUser | null>("/auth/me");
      return response.data;
    }
  });
}
