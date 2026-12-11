import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/api";

export interface PlatformOrg {
  id: string;
  name: string;
  slug: string;
  plan: string;
  status: string;
  /** Super-admin revenue flag — true once the org has settled its bill. */
  revenuePaid: boolean;
  primaryAdmin: { name: string; email: string } | null;
  createdAt: string;
  limits: {
    maxAgents: number;
    maxSeats: number;
    monthlyMinuteLimit: number;
    maxConcurrentCalls: number;
    /** Min seconds between announcement (one-way) dials. 0 = no pacing. Two-way unaffected. */
    announcementCallGapSeconds?: number;
    /** Max simultaneous announcement calls. 0 = fall back to maxConcurrentCalls. */
    announcementMaxConcurrentCalls?: number;
    /** Announcement agent ids the gap applies to. Empty = all announcement agents. */
    announcementPacedAgentIds?: string[];
  };
  usage: {
    seats: number;
    agents: number;
    monthMinutes: number;
  };
}

export interface OrgStatsRow extends PlatformOrg {
  agentTypes: { oneWay: number; twoWay: number };
  revenue: { amountPaid: number; amountUsed: number; walletCredits: number };
  calls: {
    total: number;
    success: number;
    failed: number;
    pending: number;
    durationSeconds: number;
    billedMinutes: number;
    avgCallDurationSeconds: number;
    completionRate: number;
  };
  ratingsGenerated: number;
  // Per-source breakdowns: batch vs campaign. `count` = number of batches/
  // campaigns; `uploaded` = total contacts/students uploaded across them;
  // success/failed/noAnswer/queue = call outcomes from that source over the range.
  batch: {
    count: number;
    uploaded: number;
    success: number;
    failed: number;
    noAnswer: number;
    queue: number;
  };
  campaign: {
    count: number;
    uploaded: number;
    success: number;
    failed: number;
    noAnswer: number;
    queue: number;
  };
}

/** Cross-org executive stats over a time range (Org Stats report page). */
export function useOrgStats(range: string, start?: string, end?: string) {
  return useQuery({
    queryKey: ["platform", "org-stats", range, start, end],
    queryFn: async () => {
      const res = await api.get<OrgStatsRow[]>("/platform/org-stats", {
        params: { range, ...(start ? { start } : {}), ...(end ? { end } : {}) }
      });
      return res.data;
    }
  });
}

export interface OrgUpdatePayload {
  // Organization-detail edits — rename / suspend the workspace.
  name?: string;
  plan?: string;
  status?: string;
  maxAgents?: number;
  maxSeats?: number;
  monthlyMinuteLimit?: number;
  maxConcurrentCalls?: number;
  // Announcement-only dial pacing (min seconds between one-way dials). Two-way
  // conversation calls are never affected by this.
  announcementCallGapSeconds?: number;
  announcementMaxConcurrentCalls?: number;
  // Which announcement agents the gap applies to. [] = all announcement agents.
  announcementPacedAgentIds?: string[];
  // For the "custom" plan — quotas are derived server-side from this budget.
  monthlyBudget?: number;
  // Super-admin revenue flag — whether the org has settled its bill.
  revenuePaid?: boolean;
  // Prepaid wallet (₹) — absolute SET of the balance (legacy / back-compat).
  walletCredits?: number;
  // Prepaid wallet (₹) — additive TOP-UP. The safe way to fulfil an "Add more
  // funds" request: the server increments the balance and writes a ledger row,
  // so concurrent top-ups can't clobber each other. Takes precedence over
  // walletCredits when both are sent.
  addWalletCredits?: number;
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
      const res = await api.patch<PlatformOrg>(`/platform/organizations/${orgId}`, payload);
      return res.data;
    },
    // Merge the fresh server row straight into the cached list so the drawer
    // shows the saved values INSTANTLY — even if a peer server machine's own
    // 60s cache would still return the pre-edit snapshot on the next refetch.
    // Then invalidate (org list + detail + stats) so everything reconciles.
    onSuccess: (updated) => {
      if (updated?.id) {
        qc.setQueryData<PlatformOrg[]>(["platform", "organizations"], (prev) =>
          prev ? prev.map((o) => (o.id === updated.id ? { ...o, ...updated } : o)) : prev
        );
        qc.invalidateQueries({ queryKey: ["platform", "organization", updated.id] });
      }
      qc.invalidateQueries({ queryKey: ["platform", "organizations"] });
      qc.invalidateQueries({ queryKey: ["platform", "org-stats"] });
    }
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

export interface PlatformUser {
  id: string;
  name: string;
  email: string;
  organizationName: string;
}

/** All promotable users (non-super-admins) for the "promote existing user" picker. */
export function usePlatformUsers(enabled = true) {
  return useQuery({
    queryKey: ["platform", "users"],
    enabled,
    queryFn: async () => {
      const res = await api.get<PlatformUser[]>("/platform/users");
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

// ─── Platform config (super-admin governance) ────────────────────────────

export interface PlatformConfig {
  registrationEnabled: boolean;
  showInfraToOrgs: boolean;
  showDeveloperApiToOrgs: boolean;
  maintenanceMode: boolean;
  /** Optional ISO end time for maintenance — banner reads "…until <date>". null = none. */
  maintenanceUntil?: string | null;
  /** When false the rating worker stops polling for pending ratings entirely. */
  ratingsAutoRefreshEnabled: boolean;
  /** Polling interval in minutes (1-60) when enabled. */
  ratingsAutoRefreshIntervalMinutes: number;
  /** Platform-wide kill switch for call recordings. Agents can only record when this is ON. */
  /** Default daily API-key request cap for ALL orgs (a key can override it). */
  apiKeyDailyLimitDefault?: number;
  /** Default monthly API-key request cap for ALL orgs (a key can override it). */
  apiKeyMonthlyLimitDefault?: number;
  /** Days of inactivity before an agent is flagged inactive & skipped by prewarm (1-365). */
  agentInactivityDays?: number;
  /** Model that writes post-call ratings (one of ratingModelOptions). */
  ratingModel?: string;
  /** Models the super-admin can choose for ratings (read-only, from the server). */
  ratingModelOptions?: { id: string; label: string; provider: "gemini" | "anthropic" }[];
  /** Whether ANTHROPIC_API_KEY is set on the server (needed for Claude models). */
  anthropicKeyConfigured?: boolean;
}

// ─── All Calls (cross-org call list, super-admin) ──────────────────────────
export interface PlatformCallRow {
  id: string;
  organizationName: string;
  agentName: string;
  candidateName: string;
  phone: string;
  email: string;
  sourceType: "campaign" | "batch" | "test";
  sourceName: string;
  status: string;
  durationSeconds: number | null;
  startedAt: string;
}

export interface PlatformCallsResponse {
  rows: PlatformCallRow[];
  total: number;
  page: number;
  limit: number;
}

export function usePlatformCalls(params: {
  page: number;
  limit: number;
  search: string;
  status: string;
  orgIds?: string[];
  agentIds?: string[];
}) {
  const { page, limit, search, status, orgIds = [], agentIds = [] } = params;
  const orgIdsKey = orgIds.join(",");
  const agentIdsKey = agentIds.join(",");
  return useQuery({
    queryKey: ["platform", "calls", page, limit, search, status, orgIdsKey, agentIdsKey],
    queryFn: async () => {
      const res = await api.get<PlatformCallsResponse>("/platform/calls", {
        params: {
          page,
          limit,
          ...(search ? { search } : {}),
          ...(status ? { status } : {}),
          ...(orgIdsKey ? { orgIds: orgIdsKey } : {}),
          ...(agentIdsKey ? { agentIds: agentIdsKey } : {})
        }
      });
      return res.data;
    }
  });
}

// All agents across all orgs (lite) — powers the All Calls agent filter.
export interface PlatformAgentOption {
  id: string;
  name: string;
  organizationName: string;
}
export function usePlatformAgentOptions() {
  return useQuery({
    queryKey: ["platform", "agent-options"],
    queryFn: async () => {
      const res = await api.get<PlatformAgentOption[]>("/platform/agents");
      return res.data;
    }
  });
}

// Announcement agents for an org — drives the pacing multi-select in the org
// Edit drawer. Only fetched while the drawer is open for that org.
export interface AnnouncementAgentOption {
  id: string;
  name: string;
}
export function useOrgAnnouncementAgents(orgId: string | null) {
  return useQuery({
    queryKey: ["platform", "org-announcement-agents", orgId],
    enabled: Boolean(orgId),
    queryFn: async () => {
      const res = await api.get<AnnouncementAgentOption[]>(
        `/platform/organizations/${orgId}/announcement-agents`
      );
      return res.data;
    }
  });
}

// Public status — readable by anyone (register page, in-app gating, banner).
export function usePlatformStatus() {
  return useQuery({
    queryKey: ["platform", "status"],
    staleTime: 60_000,
    queryFn: async () => {
      const res = await api.get<PlatformConfig>("/auth/platform-status");
      return res.data;
    }
  });
}

// Full config — super-admin only (the Config page).
export function usePlatformConfig() {
  return useQuery({
    queryKey: ["platform", "config"],
    queryFn: async () => {
      const res = await api.get<PlatformConfig>("/platform/config");
      return res.data;
    }
  });
}

export function useUpdatePlatformConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: Partial<PlatformConfig>) => {
      const res = await api.patch<PlatformConfig>("/platform/config", payload);
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["platform", "config"] });
      qc.invalidateQueries({ queryKey: ["platform", "status"] });
    }
  });
}

export interface CreateOrgPayload {
  organizationName: string;
  plan: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
  // For the "custom" plan — quotas are derived server-side from this budget.
  monthlyBudget?: number;
  // This org's own outbound Plivo caller ID (distinct per organization).
  plivoPhoneNumber?: string;
}

export function useCreateOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: CreateOrgPayload) => {
      const res = await api.post("/platform/organizations", payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "organizations"] })
  });
}

export function useDeleteOrganization() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (orgId: string) => {
      await api.delete(`/platform/organizations/${orgId}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "organizations"] })
  });
}

// ─── Per-organization drill-down (super-admin tracking) ──────────────────────

export interface OrgDetail {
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
    /** Min seconds between announcement (one-way) dials. 0 = no pacing. Two-way unaffected. */
    announcementCallGapSeconds?: number;
    /** Max simultaneous announcement calls. 0 = fall back to maxConcurrentCalls. */
    announcementMaxConcurrentCalls?: number;
    /** Announcement agent ids the gap applies to. Empty = all announcement agents. */
    announcementPacedAgentIds?: string[];
  };
  usage: {
    seats: number;
    agents: number;
    campaigns: number;
    batches: number;
    calls: number;
    ratings: number;
    monthMinutes: number;
  };
  users: {
    id: string;
    name: string;
    email: string;
    role: string;
    isActive: boolean;
    isPlatformAdmin: boolean;
    createdAt: string;
  }[];
  agents: {
    id: string;
    name: string;
    status: string;
    conversationEngine: string;
    language: string;
    llmProvider: string;
    llmModel: string;
    sttProvider: string;
    sttModel: string;
    ttsProvider: string;
    ttsModel: string;
    ttsVoiceId: string | null;
    telephonyProvider: string;
    ratingTemplate: string;
    createdAt: string;
  }[];
  campaigns: {
    id: string;
    name: string;
    status: string;
    agentName: string;
    totalStudents: number;
    createdAt: string;
  }[];
  batches: {
    id: string;
    name: string;
    status: string;
    agentName: string;
    totalItems: number;
    processedItems: number;
    successCount: number;
    failedCount: number;
    createdAt: string;
  }[];
  workspace: {
    aiCredentials: { id: string; provider: string; name: string; isDefault: boolean }[];
    telephony: { id: string; provider: string; displayName: string; isDefault: boolean; status: string }[];
    numbers: { id: string; phoneNumber: string; label: string; isActive: boolean }[];
    voices: { id: string; name: string; provider: string; voiceId: string; language: string }[];
  };
  recentCalls: {
    id: string;
    targetName: string | null;
    targetPhone: string | null;
    status: string;
    durationSeconds: number | null;
    agentName: string;
    startedAt: string;
  }[];
  ratings: {
    id: string;
    candidateName: string | null;
    candidatePhone: string | null;
    overallRating: number | null;
    template: string | null;
    agentName: string;
    generatedAt: string;
  }[];
}

export function useOrgDetail(orgId: string | undefined) {
  return useQuery({
    queryKey: ["platform", "organization", orgId],
    enabled: Boolean(orgId),
    queryFn: async () => {
      const res = await api.get<OrgDetail>(`/platform/organizations/${orgId}`);
      return res.data;
    }
  });
}

// ─── Landing-page lead / interest responses ──────────────────────────────

export interface LeadSubmission {
  name: string;
  email: string;
  company?: string;
  message?: string;
  source?: string;
}

// Public — submitted from the landing-page CTA form.
export function useSubmitLead() {
  return useMutation({
    mutationFn: async (payload: LeadSubmission) => {
      const res = await api.post("/auth/leads", payload);
      return res.data;
    }
  });
}

export interface LeadResponse {
  id: string;
  name: string;
  email: string;
  company: string | null;
  message: string | null;
  source: string;
  status: string;
  phone: string | null;
  organizationId: string | null;
  organizationName: string | null;
  requestedAmount: number | null;
  /** "fund_request" = existing org adding funds · "new_lead" = new prospect. */
  requestType: string;
  createdAt: string;
}

/**
 * Landing-page leads & fund requests. `enabled` lets non-super-admin callers
 * (e.g. the dashboard notification bell mounted for everyone) skip the
 * platform-only request. Polls so new responses surface without a refresh.
 */
export function usePlatformLeads(enabled = true) {
  return useQuery({
    queryKey: ["platform", "leads"],
    enabled,
    refetchInterval: 60_000,
    queryFn: async () => {
      const res = await api.get<LeadResponse[]>("/platform/leads");
      return res.data;
    }
  });
}

export function useUpdateLeadStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const res = await api.patch(`/platform/leads/${id}`, { status });
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "leads"] })
  });
}

// ─── Stage 4: super-admin cross-org Numbers + Templates ─────────────────

export interface OrgNumberRecord {
  id: string;
  provider: string;
  phoneNumber: string;
  label: string;
  isActive: boolean;
  isDefaultOutbound: boolean;
  assignedAgentId?: string;
  assignedAgentName?: string;
}

export function useOrgNumbers(orgId: string | undefined) {
  return useQuery({
    queryKey: ["platform", "org-numbers", orgId],
    enabled: Boolean(orgId),
    queryFn: async () => {
      const res = await api.get<OrgNumberRecord[]>(`/platform/organizations/${orgId}/numbers`);
      return res.data;
    }
  });
}

export function useCreateOrgNumber(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: { phoneNumber: string; provider?: string; label?: string }) => {
      const res = await api.post<OrgNumberRecord>(`/platform/organizations/${orgId}/numbers`, payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "org-numbers", orgId] })
  });
}

export function useUpdateOrgNumber(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ numberId, payload }: { numberId: string; payload: Partial<OrgNumberRecord> }) => {
      const res = await api.patch<OrgNumberRecord>(`/platform/organizations/${orgId}/numbers/${numberId}`, payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "org-numbers", orgId] })
  });
}

export function useDeleteOrgNumber(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (numberId: string) => {
      await api.delete(`/platform/organizations/${orgId}/numbers/${numberId}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "org-numbers", orgId] })
  });
}

export interface OrgRatingTemplate {
  id: string;
  organizationId: string;
  slug: string;
  name: string;
  description: string;
  prompt: string;
  columnHeaders: string[];
  isSystem: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OrgRatingTemplateInput {
  name: string;
  description?: string;
  prompt: string;
  columnHeaders: string[];
}

export function useOrgRatingTemplates(orgId: string | undefined) {
  return useQuery({
    queryKey: ["platform", "org-templates", orgId],
    enabled: Boolean(orgId),
    queryFn: async () => {
      const res = await api.get<OrgRatingTemplate[]>(`/platform/organizations/${orgId}/rating-templates`);
      return res.data;
    }
  });
}

export function useCreateOrgRatingTemplate(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (payload: OrgRatingTemplateInput) => {
      const res = await api.post<OrgRatingTemplate>(`/platform/organizations/${orgId}/rating-templates`, payload);
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "org-templates", orgId] })
  });
}

export function useUpdateOrgRatingTemplate(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...payload }: OrgRatingTemplateInput & { id: string }) => {
      const res = await api.patch<OrgRatingTemplate>(
        `/platform/organizations/${orgId}/rating-templates/${id}`,
        payload
      );
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "org-templates", orgId] })
  });
}

export function useDeleteOrgRatingTemplate(orgId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/platform/organizations/${orgId}/rating-templates/${id}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "org-templates", orgId] })
  });
}

// ─── API Tracking (super-admin) — keys & webhooks across every org ───────────

export interface PlatformApiKeyRow {
  id: string;
  organizationId: string;
  organizationName: string;
  name: string;
  keyPrefix: string;
  active: boolean;
  lastUsedAt: string | null;
  createdAt: string;
  orgTotalKeys: number;
  orgActiveKeys: number;
}

export interface PlatformWebhookRow {
  id: string;
  organizationId: string;
  organizationName: string;
  url: string;
  events: string[];
  isActive: boolean;
  createdAt: string;
  orgTotalHooks: number;
  orgActiveHooks: number;
}

export interface PlatformApiKeysResponse {
  keys: PlatformApiKeyRow[];
  summary: { totalKeys: number; activeKeys: number; organizations: number };
}

export interface PlatformWebhooksResponse {
  webhooks: PlatformWebhookRow[];
  summary: { totalWebhooks: number; activeWebhooks: number; organizations: number };
}

export function usePlatformApiKeys() {
  return useQuery({
    queryKey: ["platform", "api-keys"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await api.get<PlatformApiKeysResponse>("/platform/api-keys");
      return res.data;
    }
  });
}

export function usePlatformWebhooks() {
  return useQuery({
    queryKey: ["platform", "webhooks"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const res = await api.get<PlatformWebhooksResponse>("/platform/webhooks");
      return res.data;
    }
  });
}

export function usePlatformDeleteApiKey() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (keyId: string) => {
      await api.delete(`/platform/api-keys/${keyId}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "api-keys"] })
  });
}

export function usePlatformToggleWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ hookId, isActive }: { hookId: string; isActive: boolean }) => {
      const res = await api.patch(`/platform/webhooks/${hookId}`, { isActive });
      return res.data;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "webhooks"] })
  });
}

export function usePlatformDeleteWebhook() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (hookId: string) => {
      await api.delete(`/platform/webhooks/${hookId}`);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["platform", "webhooks"] })
  });
}
