import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import {
  Plus, Trash2, Save, FlaskConical,
  Building2, BarChart3, ReceiptText, PhoneCall, Sparkles, Database, Users, Code2, Gauge
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  useSettings, useSaveGemini, useSaveCartesia, useSaveStorage,
  useTestAI, useTestStorage, useAgentUsage, type UsagePeriod
} from "@/hooks/useSettings";
import { useCreateTeamMember, useUpdateTeamMember, useDeleteTeamMember } from "@/hooks/useTeam";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { AiServicesPanel } from "@/components/settings/AiServicesPanel";
import { TelephonyCredentialsManager } from "@/components/settings/TelephonyCredentialsManager";
import { DeveloperPanel } from "@/components/settings/DeveloperPanel";
import { ApiUsagePanel } from "@/components/settings/ApiUsagePanel";
import { API_USAGE_RANGE_OPTIONS, type ApiUsageRange } from "@/hooks/useDeveloper";
import { InvoicesPanel } from "@/components/settings/InvoicesPanel";
import { OrganizationPlanCard } from "@/components/settings/OrganizationPlanCard";
import { toast } from "@/components/ui/Toast";

interface SettingsPageProps {
  tab: "workspace" | "usage" | "invoices" | "providers" | "ai-services" | "storage" | "team" | "developer" | "api-usage";
}

// Title + subtitle shown at the top of the right-hand content column, per tab.
const SETTINGS_PAGE_META: Record<SettingsPageProps["tab"], { title: string; subtitle: string }> = {
  workspace: { title: "Workspace", subtitle: "Your workspace identity and access model." },
  usage: { title: "Usage", subtitle: "Plan limits and per-agent usage this month." },
  invoices: { title: "Invoices", subtitle: "Monthly usage statements for your workspace." },
  providers: { title: "Providers", subtitle: "Telephony provider credentials." },
  "ai-services": { title: "AI Services", subtitle: "LLM, speech-to-text, text-to-speech & voices." },
  storage: { title: "Storage", subtitle: "Call-recording storage (AWS S3)." },
  team: { title: "Users & Roles", subtitle: "Workspace members and their access." },
  developer: { title: "Developer", subtitle: "API keys and webhooks." },
  "api-usage": { title: "API Usage", subtitle: "Request volume, success rate, and per-key rate limits." }
};

function SaveBtn({ onClick, isPending, label }: { onClick: () => void; isPending: boolean; label?: string }) {
  return (
    <Button variant="primary" onClick={onClick} disabled={isPending} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 12 }}>
      <Save size={14} />
      <span>{isPending ? "Saving..." : label || "Save Changes"}</span>
    </Button>
  );
}

function TestBtn({ onClick, isPending }: { onClick: () => void; isPending: boolean }) {
  return (
    <Button onClick={onClick} disabled={isPending} style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 12 }}>
      <FlaskConical size={14} />
      <span>{isPending ? "Testing..." : "Test Connection"}</span>
    </Button>
  );
}

export default function SettingsPage({ tab }: SettingsPageProps) {
  const { data, isLoading } = useSettings();
  const { data: currentUser } = useCurrentUser();
  const { data: platformStatus } = usePlatformStatus();
  const isSuperAdmin = Boolean(currentUser?.isPlatformAdmin);
  const canSeeInfra = isSuperAdmin || Boolean(platformStatus?.showInfraToOrgs);
  const canSeeDeveloper = isSuperAdmin || Boolean(platformStatus?.showDeveloperApiToOrgs);
  const infraTab = tab === "providers" || tab === "ai-services";
  const tabBlocked = (infraTab && !canSeeInfra) || (tab === "developer" && !canSeeDeveloper);

  // AI state
  const [geminiKey, setGeminiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState("");
  const [geminiVoice, setGeminiVoice] = useState("");
  const [cartesiaKey, setCartesiaKey] = useState("");
  const [cartesiaVoice, setCartesiaVoice] = useState("");
  const [cartesiaStt, setCartesiaStt] = useState("");
  const [cartesiaTts, setCartesiaTts] = useState("");

  // Storage state
  const [awsKeyId, setAwsKeyId] = useState("");
  const [awsSecret, setAwsSecret] = useState("");
  const [awsRegion, setAwsRegion] = useState("");
  const [awsBucket, setAwsBucket] = useState("");

  // API Usage period — lifted here so the dropdown can live in the page header.
  const [apiUsageRange, setApiUsageRange] = useState<ApiUsageRange>("24h");

  // Team state
  const [showUserForm, setShowUserForm] = useState(false);
  const [newUserName, setNewUserName] = useState("");
  const [newUserEmail, setNewUserEmail] = useState("");
  const [newUserPassword, setNewUserPassword] = useState("");
  const [newUserRole, setNewUserRole] = useState("recruiter");
  const createTeamMember = useCreateTeamMember();
  const updateTeamMember = useUpdateTeamMember();
  const deleteTeamMember = useDeleteTeamMember();
  // Delete-confirmation state for team members.
  const [pendingMemberDelete, setPendingMemberDelete] = useState<{ id: string; name: string } | null>(null);

  function handleConfirmMemberDelete() {
    if (!pendingMemberDelete) return;
    deleteTeamMember.mutate(pendingMemberDelete.id, {
      onSuccess: () => {
        setPendingMemberDelete(null);
        toast.success("User deleted.");
      },
      onError: (err) => {
        setPendingMemberDelete(null);
        toast.error((err as unknown as { response?: { data?: { message?: string } } })?.response?.data?.message || "Failed to delete user.");
      }
    });
  }

  function handleAddUser() {
    if (!newUserName.trim() || !newUserEmail.trim() || !newUserPassword.trim()) {
      toast.error("Name, email, and password are required.");
      return;
    }
    createTeamMember.mutate(
      { name: newUserName.trim(), email: newUserEmail.trim(), password: newUserPassword, role: newUserRole },
      {
        onSuccess: () => { setNewUserName(""); setNewUserEmail(""); setNewUserPassword(""); setNewUserRole("recruiter"); setShowUserForm(false); toast.success("User created."); },
        onError: (err) => { const msg = (err as unknown as { response?: { data?: { message?: string } } })?.response?.data?.message || "Failed to create user."; toast.error(msg); }
      }
    );
  }

  // Mutations
  const saveGemini = useSaveGemini();
  const saveCartesia = useSaveCartesia();
  const saveStorage = useSaveStorage();
  const testAI = useTestAI();
  const testStorage = useTestStorage();

  // Hydrate from server data
  useEffect(() => {
    if (!data) return;
    setGeminiKey(data.aiServices.gemini?.apiKey ?? "");
    setGeminiModel(data.aiServices.gemini?.defaultModel ?? "gemini-2.0-flash-live-001");
    setGeminiVoice(data.aiServices.gemini?.defaultVoice ?? "Kore");
    setCartesiaKey(data.aiServices.cartesia?.apiKey ?? "");
    setCartesiaVoice(data.aiServices.cartesia?.defaultVoiceId ?? "");
    setCartesiaStt(data.aiServices.cartesia?.sttModel ?? "ink-whisper");
    setCartesiaTts(data.aiServices.cartesia?.ttsModel ?? "sonic-2");
    setAwsKeyId(data.storage.accessKeyId);
    setAwsSecret(data.storage.secretAccessKey);
    setAwsRegion(data.storage.region);
    setAwsBucket(data.storage.bucketName);
  }, [data]);

  function handleTest(mutation: typeof testAI) {
    mutation.mutate(undefined, {
      onSuccess: (r) => toast.success(r.message),
      onError: () => toast.error("Test failed.")
    });
  }

  if (isLoading) {
    return (
      <div className="page-stack">
        <PageHeader title="Settings" subtitle="Configure provider credentials, AI services, and workspace access" />
        <Card className="form-card">Loading settings...</Card>
      </div>
    );
  }

  const pageMeta = SETTINGS_PAGE_META[tab];
  // The workspace owner (earliest-created member) is the only one who can change
  // roles or remove members; other admins can only add new users.
  const ownerId = data?.team.find((m) => m.isOwner)?.id;
  const iAmOwner = Boolean(currentUser?.id && currentUser.id === ownerId);

  return (
    <div className="settings-page">
      <aside className="settings-nav">
        <div className="settings-nav__header">
          <h1 className="settings-nav__title">Settings</h1>
          <p className="settings-nav__subtitle">Provider credentials, AI services &amp; workspace access</p>
        </div>
          {/* Account settings — only the workspace identity lives here. */}
          <div className="settings-nav__group">
            <div className="settings-nav__label">Account settings</div>
            <NavLink to="/settings/workspace" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><Building2 size={16} /><span>Workspace</span></NavLink>
          </div>

          {/* Organization settings — everything else. Providers & AI Services
              are managed centrally by the super-admin; org admins/managers never
              see those two and just inherit the credentials in the agent-builder. */}
          <div className="settings-nav__group">
            <div className="settings-nav__label">Organization settings</div>
            <NavLink to="/settings/usage" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><BarChart3 size={16} /><span>Usage</span></NavLink>
            <NavLink to="/settings/invoices" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><ReceiptText size={16} /><span>Invoices</span></NavLink>
            {isSuperAdmin ? (
              <NavLink to="/settings/providers" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><PhoneCall size={16} /><span>Providers</span></NavLink>
            ) : null}
            {isSuperAdmin ? (
              <NavLink to="/settings/ai-services" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><Sparkles size={16} /><span>AI Services</span></NavLink>
            ) : null}
            <NavLink to="/settings/storage" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><Database size={16} /><span>Storage</span></NavLink>
            <NavLink to="/settings/team" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><Users size={16} /><span>Users &amp; Roles</span></NavLink>
          </div>

          {/* Developers — API keys, webhooks and usage analytics. */}
          {canSeeDeveloper ? (
            <div className="settings-nav__group">
              <div className="settings-nav__label">Developers</div>
              <NavLink to="/settings/developer" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><Code2 size={16} /><span>Developer</span></NavLink>
              <NavLink to="/settings/api-usage" className={({ isActive }) => (isActive ? "settings-nav__item settings-nav__item--active" : "settings-nav__item")}><Gauge size={16} /><span>API Usage</span></NavLink>
            </div>
          ) : null}
        </aside>

        <div className="settings-content">
          {/* The Developer tab shows its own tab row, so the shared title/
              subtitle bar is hidden there. */}
          {tab === "developer" ? null : (
            <div className="settings-content__header">
              <div>
                <h2 className="settings-content__title">{pageMeta.title}</h2>
                <p className="settings-content__subtitle">{pageMeta.subtitle}</p>
              </div>
              {tab === "team" ? (
                <Button variant="primary" onClick={() => setShowUserForm(true)}>
                  <Plus size={14} /> Add User
                </Button>
              ) : null}
              {tab === "api-usage" && canSeeDeveloper ? (
                <label className="apiu__period">
                  <span>Period</span>
                  <Select
                    value={apiUsageRange}
                    onChange={(e) => setApiUsageRange(e.target.value as ApiUsageRange)}
                  >
                    {API_USAGE_RANGE_OPTIONS.map((r) => (
                      <option key={r.value} value={r.value}>{r.label}</option>
                    ))}
                  </Select>
                </label>
              ) : null}
            </div>
          )}
          <div className="settings-content__body">

      {/* ─── Workspace ─────────────────────────────────────────────── */}
      {/* Plan & Usage card was moved to the dedicated Usage tab so this
          page focuses on workspace identity + access, not consumption. */}
      {tab === "workspace" ? (
        <div className="tab-stack">
          <Card className="form-card">
            <div className="section-title">Workspace Account</div>
            <div className="form-grid form-grid--2">
              <label className="field"><span>Workspace Name</span><Input value={currentUser?.organization?.name ?? ""} readOnly /></label>
              <label className="field"><span>Workspace Slug</span><Input value={currentUser?.organization?.slug ?? ""} readOnly /></label>
              <label className="field"><span>Primary Admin</span><Input value={currentUser?.name ?? ""} readOnly /></label>
              <label className="field"><span>Role</span><Input value={currentUser?.role ?? ""} readOnly /></label>
            </div>
          </Card>
          <Card className="form-card">
            <div className="section-title">Access Model</div>
            <div className="data-table data-table--workspace">
              <div className="data-table__head data-table__head--workspace"><span>Role</span><span>Scope</span><span>Expected Access</span></div>
              <div className="data-table__row data-table__row--workspace"><span>Admin</span><span>Workspace</span><span>Full platform controls</span></div>
              <div className="data-table__row data-table__row--workspace"><span>Manager</span><span>Operational</span><span>Campaigns, agents, calls, batches</span></div>
              <div className="data-table__row data-table__row--workspace"><span>Recruiter</span><span>Execution</span><span>Calls, campaigns, candidates</span></div>
              <div className="data-table__row data-table__row--workspace"><span>Viewer</span><span>Read only</span><span>Reporting, history, monitoring</span></div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* ─── Usage ─────────────────────────────────────────────────── */}
      {tab === "usage" ? <UsageTab /> : null}

      {/* ─── Invoices ──────────────────────────────────────────────── */}
      {tab === "invoices" ? <InvoicesPanel /> : null}

      {/* Gated section the current role/plan cannot access. */}
      {tabBlocked ? (
        <Card className="form-card">
          This section is managed by the platform administrator and isn't available
          for your workspace.
        </Card>
      ) : null}

      {/* ─── Developer ─────────────────────────────────────────────── */}
      {tab === "developer" && canSeeDeveloper ? <DeveloperPanel /> : null}

      {tab === "api-usage" && canSeeDeveloper ? <ApiUsagePanel range={apiUsageRange} /> : null}

      {/* ─── Providers ─────────────────────────────────────────────── */}
      {tab === "providers" && canSeeInfra ? (
        <TelephonyCredentialsManager />
      ) : null}

      {/* AI Services */}
      {tab === "ai-services" && canSeeInfra ? <AiServicesPanel /> : null}

      {/* ─── Storage ───────────────────────────────────────────────── */}
      {tab === "storage" ? (
        <div className="tab-stack">
          <Card className="form-card">
            <div className="section-title">AWS S3</div>
            <div className="form-grid form-grid--2">
              <label className="field"><span>Access Key ID</span><Input value={awsKeyId} onChange={(e) => setAwsKeyId(e.target.value)} /></label>
              <label className="field"><span>Secret Access Key</span><Input value={awsSecret} onChange={(e) => setAwsSecret(e.target.value)} /></label>
              <label className="field"><span>Region</span><Input value={awsRegion} onChange={(e) => setAwsRegion(e.target.value)} /></label>
              <label className="field"><span>Bucket Name</span><Input value={awsBucket} onChange={(e) => setAwsBucket(e.target.value)} /></label>
            </div>
          </Card>
          <div style={{ display: "flex", gap: 10 }}>
            <SaveBtn onClick={() => saveStorage.mutate({ accessKeyId: awsKeyId, secretAccessKey: awsSecret, region: awsRegion, bucketName: awsBucket }, { onSuccess: () => toast.success("Storage settings saved.") })} isPending={saveStorage.isPending} />
            <TestBtn onClick={() => handleTest(testStorage)} isPending={testStorage.isPending} />
          </div>
        </div>
      ) : null}

      {/* ─── Team ──────────────────────────────────────────────────── */}
      {tab === "team" ? (
        <div className="tab-stack">
          {data?.team.length ? (
            <Card className="form-card" style={{ padding: 0 }}>
              <div className="data-table data-table--team">
                <div className="data-table__head data-table__head--team">
                  <span>User</span>
                  <span>Email</span>
                  <span>Role</span>
                  <span style={{ textAlign: "right" }}>Actions</span>
                </div>
                {data.team.map((member) => {
                  const isMe = member.id === currentUser?.id;
                  // Only the owner can change/remove other (non-owner) members.
                  const canManage = iAmOwner && !member.isOwner;
                  return (
                    <div key={member.id} className="data-table__row data-table__row--team">
                      <span className="team-cell-user">
                        <span className="team-cell-user__avatar">{member.name.charAt(0).toUpperCase()}</span>
                        <span className="team-cell-user__name">{member.name}</span>
                        {member.isOwner ? <StatusBadge tone="success">Owner</StatusBadge> : null}
                        {isMe && !member.isOwner ? <StatusBadge tone="info">You</StatusBadge> : null}
                      </span>

                      <span className="team-cell-email">{member.email}</span>

                      <span>
                        {canManage ? (
                          <Select
                            value={member.role}
                            onChange={(e) => updateTeamMember.mutate(
                              { userId: member.id, payload: { role: e.target.value } },
                              {
                                onSuccess: () => toast.success(`Role updated to ${e.target.value}.`),
                                onError: (err) => toast.error((err as unknown as { response?: { data?: { message?: string } } })?.response?.data?.message || "Failed to update role.")
                              }
                            )}
                            style={{ width: "100%", fontSize: 13 }}
                          >
                            <option value="admin">Admin</option>
                            <option value="manager">Manager</option>
                            <option value="recruiter">Recruiter</option>
                            <option value="viewer">Viewer</option>
                          </Select>
                        ) : (
                          <span className="team-cell-role">{member.role.charAt(0).toUpperCase() + member.role.slice(1)}</span>
                        )}
                      </span>

                      <span style={{ textAlign: "right" }}>
                        {canManage ? (
                          <Button
                            onClick={() => setPendingMemberDelete({ id: member.id, name: member.name })}
                            disabled={deleteTeamMember.isPending}
                          >
                            <Trash2 size={13} />
                          </Button>
                        ) : null}
                      </span>
                    </div>
                  );
                })}
              </div>
            </Card>
          ) : (
            <EmptyState compact title="No users yet" description="Add team members to collaborate on screening operations." />
          )}

          {/* Add User — opens in a modal instead of inline. */}
          <Modal
            open={showUserForm}
            onClose={() => setShowUserForm(false)}
            title="Add user"
            subtitle="Create a new workspace member and assign their role."
            footer={
              <>
                <Button onClick={() => setShowUserForm(false)}>Cancel</Button>
                <Button variant="primary" onClick={handleAddUser} disabled={createTeamMember.isPending}>
                  {createTeamMember.isPending ? "Creating…" : "Create user"}
                </Button>
              </>
            }
          >
            <div className="form-grid form-grid--2">
              <label className="field"><span>Full Name *</span><Input placeholder="John Doe" value={newUserName} onChange={(e) => setNewUserName(e.target.value)} /></label>
              <label className="field"><span>Email *</span><Input placeholder="john@company.com" type="email" value={newUserEmail} onChange={(e) => setNewUserEmail(e.target.value)} /></label>
              <label className="field"><span>Password *</span><Input placeholder="Min 8 characters" type="password" value={newUserPassword} onChange={(e) => setNewUserPassword(e.target.value)} /></label>
              <label className="field"><span>Role</span>
                <Select value={newUserRole} onChange={(e) => setNewUserRole(e.target.value)}>
                  <option value="admin">Admin</option>
                  <option value="manager">Manager</option>
                  <option value="recruiter">Recruiter</option>
                  <option value="viewer">Viewer</option>
                </Select>
              </label>
            </div>
          </Modal>
        </div>
      ) : null}

      {/* Delete confirmations — portal-rendered, replace window.confirm. */}
      <ConfirmDialog
        open={Boolean(pendingMemberDelete)}
        tone="danger"
        title={`Delete ${pendingMemberDelete?.name ?? "this user"}?`}
        description="This removes the member from your workspace. They will no longer be able to sign in."
        confirmLabel="Delete user"
        cancelLabel="Cancel"
        isLoading={deleteTeamMember.isPending}
        onConfirm={handleConfirmMemberDelete}
        onCancel={() => setPendingMemberDelete(null)}
      />
        </div>
      </div>
    </div>
  );
}

// ─── Usage tab ───────────────────────────────────────────────────────────
// Lives in its own component so the per-agent fetch only fires when the
// user actually opens the Usage tab. Shows Plan & Usage (moved from the
// Workspace tab) plus a per-agent breakdown of this month's call-minutes.
const PERIOD_LABELS: Record<UsagePeriod, string> = {
  this_month: "This month",
  last_month: "Last month",
  last_6_months: "Last 6 months",
  custom: "Custom range"
};

function UsageTab() {
  const [period, setPeriod] = useState<UsagePeriod>("this_month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  // For a custom range, only query with the dates once BOTH are filled —
  // otherwise the server falls back to the current month.
  const customReady = period !== "custom" || (Boolean(from) && Boolean(to));
  const { data, isLoading } = useAgentUsage(
    period,
    customReady ? from : undefined,
    customReady ? to : undefined
  );
  const rows = data?.rows ?? [];
  const totalCalls = data?.totalCalls ?? 0;
  const totalMinutes = data?.totalMinutes ?? 0;
  const totalAmount = data?.totalAmount ?? 0;

  return (
    <div className="tab-stack">
      <OrganizationPlanCard />

      <Card className="form-card">
        <div className="plan-head" style={{ marginBottom: 14 }}>
          <div>
            <div className="section-title" style={{ marginBottom: 2 }}>
              Usage by agent
            </div>
            <p className="plan-head__sub">
              Calls, minutes and amount consumed by each agent for the selected period.
              Agents with no calls still appear so you can see which ones are idle.
            </p>
          </div>
          <div className="plan-head__badges" style={{ flexWrap: "wrap", gap: 10, alignItems: "center" }}>
            <Select
              value={period}
              onChange={(e) => setPeriod(e.target.value as UsagePeriod)}
              aria-label="Usage period"
              style={{ width: 160 }}
            >
              {(Object.keys(PERIOD_LABELS) as UsagePeriod[]).map((p) => (
                <option key={p} value={p}>
                  {PERIOD_LABELS[p]}
                </option>
              ))}
            </Select>
            <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
              <strong style={{ color: "var(--text-primary)" }}>{totalCalls.toLocaleString("en-IN")}</strong> calls
              {" · "}
              <strong style={{ color: "var(--text-primary)" }}>{totalMinutes.toLocaleString("en-IN")}</strong> min
              {" · "}
              <strong style={{ color: "var(--text-primary)" }}>₹{totalAmount.toLocaleString("en-IN")}</strong>
            </span>
          </div>
        </div>

        {period === "custom" ? (
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: 10,
              marginBottom: 16
            }}
          >
            <label className="field" style={{ gap: 4 }}>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>From</span>
              <input type="date" className="app-input" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label className="field" style={{ gap: 4 }}>
              <span style={{ fontSize: 12, color: "var(--text-muted)" }}>To</span>
              <input type="date" className="app-input" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} />
            </label>
            {!customReady ? (
              <span style={{ fontSize: 12, color: "var(--text-muted)", alignSelf: "flex-end", paddingBottom: 8 }}>
                Pick both dates to apply the range.
              </span>
            ) : null}
          </div>
        ) : null}

        {isLoading ? (
          <p style={{ fontSize: 13, color: "var(--text-muted)" }}>Loading agent usage…</p>
        ) : rows.length === 0 ? (
          <EmptyState
            compact
            title="No agents yet"
            description="Create an agent from the Agent Setup page to start tracking per-agent usage here."
          />
        ) : (
          <div className="data-table data-table--agent-usage">
            <div className="data-table__head data-table__head--agent-usage">
              <span>Agent</span>
              <span style={{ textAlign: "right" }}>Calls</span>
              <span style={{ textAlign: "right" }}>Total minutes</span>
              <span style={{ textAlign: "right" }}>Amount used</span>
              <span style={{ textAlign: "right" }}>Share</span>
            </div>
            {rows.map((row) => {
              const pct =
                totalMinutes > 0
                  ? Math.round((row.totalMinutes / totalMinutes) * 100)
                  : 0;
              return (
                <div key={row.agentId} className="data-table__row data-table__row--agent-usage">
                  <span style={{ fontWeight: 600, color: "var(--text-primary)" }}>
                    {row.agentName}
                  </span>
                  <span style={{ textAlign: "right" }}>
                    {row.calls.toLocaleString("en-IN")}
                  </span>
                  <span style={{ textAlign: "right", fontWeight: 600 }}>
                    {row.totalMinutes.toLocaleString("en-IN")} min
                  </span>
                  <span style={{ textAlign: "right", fontWeight: 600, color: "var(--text-primary)" }}>
                    ₹{row.amount.toLocaleString("en-IN")}
                  </span>
                  <span style={{ textAlign: "right", color: "var(--text-muted)" }}>
                    {pct}%
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
