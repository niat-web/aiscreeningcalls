import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface PlatformOrg {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  createdAt: string;
  limits: {
    maxAgents: number;
    maxSeats: number;
    monthlyMinuteLimit: number;
    maxConcurrentCalls: number;
  };
  usage: {
    seats: number;
    agents: number;
    monthMinutes: number;
  };
}

export interface OrgUpdatePayload {
  plan?: string;
  status?: string;
  maxAgents?: number;
  maxSeats?: number;
  monthlyMinuteLimit?: number;
  maxConcurrentCalls?: number;
  // For the "custom" plan — quotas are derived server-side from this budget.
  monthlyBudget?: number;
}

export function usePlatformOrganizations() {
  return useQuery({
    queryKey: ["platform", "organizations"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await api.get<PlatformOrg[]>("/platform/organizations");
      return res.data;
    }
  });
}

export function useUpdateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ orgId, payload }: { orgId: string; payload: OrgUpdatePayload }) => {
      const res = await api.patch(`/platform/organizations/${orgId}`, payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "organizations"] })
  });
}

// ─── Super-admins ────────────────────────────────────────────────────────

export interface PlatformAdmin {
  id: string;
  name: string;
  email: string;
  organizationName: string;
  createdAt: string;
}

export function usePlatformAdmins() {
  return useQuery({
    queryKey: ["platform", "admins"],
    queryFn: async () => {
      const res = await api.get<PlatformAdmin[]>("/platform/admins");
      return res.data;
    }
  });
}

export function useGrantPlatformAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (email: string) => {
      const res = await api.post("/platform/admins", { email });
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "admins"] })
  });
}

export interface CreateAdminPayload {
  name: string;
  email: string;
  password: string;
}

export function useCreatePlatformAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateAdminPayload) => {
      const res = await api.post("/platform/admins/create", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "admins"] })
  });
}

export function useRevokePlatformAdmin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (userId: string) => {
      await api.delete(`/platform/admins/${userId}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "admins"] })
  });
}
