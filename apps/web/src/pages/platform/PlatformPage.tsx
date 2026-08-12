import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, Navigate, useLocation, useNavigate } from "react-router-dom";
import { BarChart3, Building2, ChevronRight, Inbox, KeyRound, PauseCircle, PhoneCall, PlayCircle, Pencil, Plus, ShieldCheck, SlidersHorizontal, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { BrandLoader } from "@/components/ui/BrandLoader";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  useCreateOrganization,
  useCreatePlatformAdmin,
  useDeleteOrganization,
  useGrantPlatformAdmin,
  usePlatformAdmins,
  usePlatformOrganizations,
  usePlatformUsers,
  useRevokePlatformAdmin,
  useUpdateOrganization,
  useOrgAnnouncementAgents,
  type OrgUpdatePayload,
  type PlatformAdmin,
  type PlatformOrg
} from "@/hooks/usePlatform";
import { MultiSelect } from "@/components/ui/MultiSelect";
import { toast } from "@/components/ui/Toast";

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom"
};

// Monthly amount per named plan = bundled minutes × ₹4. Custom = the org's
// entered budget. An org's amount is always (monthlyMinuteLimit × ₹4).
const PLAN_AMOUNTS: Record<string, number> = {
  starter: 2000,
  growth: 20000,
  enterprise: 80000
};

// ₹4 / call-minute. Mirrors deriveCustomQuota() in apps/server platform.routes.ts —
// the server is authoritative; this only powers the live preview in the modal.
const CUSTOM_RATE = 4;
function deriveCustomQuota(monthlyBudget: number) {
  const minutes = Math.max(0, Math.floor(monthlyBudget / CUSTOM_RATE));
  return {
    minutes,
    seats: Math.max(1, Math.floor(minutes / 100)),
    agents: Math.max(1, Math.floor(minutes / 250)),
    concurrent: Math.max(1, Math.floor(minutes / 800))
  };
}

function UsageCell({ used, limit, unit }: { used: number; limit: number; unit?: string }) {
  const pct = limit > 0 ? Math.round((used / limit) * 100) : 0;
  const state = pct >= 100 ? "full" : pct >= 80 ? "near" : "ok";
  return (
    <span className="plat-cell-usage" data-state={state}>
      <strong>{used.toLocaleString("en-IN")}</strong>
      <span className="plat-cell-usage__sep">/</span>
      <span>{limit.toLocaleString("en-IN")}{unit ? ` ${unit}` : ""}</span>
    </span>
  );
}

export default function PlatformPage() {
  const navigate = useNavigate();
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const { data: orgs = [], isLoading } = usePlatformOrganizations();
  const { data: admins = [] } = usePlatformAdmins();
  const updateOrg = useUpdateOrganization();
  const deleteOrg = useDeleteOrganization();
  const revokeAdmin = useRevokePlatformAdmin();
  const [editing, setEditing] = useState<PlatformOrg | null>(null);
  const [orgToDelete, setOrgToDelete] = useState<PlatformOrg | null>(null);
  const [adminToRevoke, setAdminToRevoke] = useState<PlatformAdmin | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [addOrgOpen, setAddOrgOpen] = useState(false);
  // Section lives in the URL (/platform/organizations, /platform/super-admins)
  // so it is linkable and survives a refresh, matching how every other
  // multi-section page in the app already works.
  // Read from the pathname rather than a param: these are two literal routes
  // (/platform/organizations and /platform/super-admins), not a :section param,
  // because /platform/organizations/:orgId already exists and a param route
  // here would shadow it.
  const { pathname } = useLocation();
  const activeSection: "organizations" | "admins" =
    pathname === "/platform/super-admins" ? "admins" : "organizations";
  const setActiveSection = (s: "organizations" | "admins") =>
    navigate(s === "admins" ? "/platform/super-admins" : "/platform/organizations");

  const summary = useMemo(() => {
    return {
      total: orgs.length,
      active: orgs.filter((o) => o.status === "active").length,
      suspended: orgs.filter((o) => o.status === "suspended").length
    };
  }, [orgs]);

  // Guard: only platform admins. Wait for the user query before deciding.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  function handleToggleStatus(org: PlatformOrg) {
    const next = org.status === "active" ? "suspended" : "active";
    updateOrg.mutate(
      { orgId: org.id, payload: { status: next } },
      { onError: () => toast.error("Failed to update organization status.") }
    );
  }

  function handleConfirmRevoke() {
    if (!adminToRevoke) return;
    revokeAdmin.mutate(adminToRevoke.id, {
      onSuccess: () => setAdminToRevoke(null),
      onError: () => {
        setAdminToRevoke(null);
        toast.error("Failed to revoke super-admin access.");
      }
    });
  }

  function handleConfirmDeleteOrg() {
    if (!orgToDelete) return;
    deleteOrg.mutate(orgToDelete.id, {
      onSuccess: () => {
        setOrgToDelete(null);
        toast.success("Organization deleted.");
      },
      onError: (err) => {
        setOrgToDelete(null);
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          "Failed to delete organization.";
        toast.error(msg);
      }
    });
  }

  return (
    <div className="settings-page plat-page plat-page--compact">
      <aside className="settings-nav">
        <div className="settings-nav__header">
          <h1 className="settings-nav__title">Platform</h1>
          <p className="settings-nav__subtitle">Manage every organization on the platform</p>
          <span className="plat-superadmin-tag plat-superadmin-tag--nav">
            <ShieldCheck size={13} />
            <span>Super-admin</span>
          </span>
        </div>
        <nav className="settings-nav__group">
          <div className="settings-nav__label">Administration</div>
          <button
            type="button"
            className={`settings-nav__item ${activeSection === "organizations" ? "settings-nav__item--active" : ""}`}
            onClick={() => setActiveSection("organizations")}
          >
            <Building2 size={16} />
            <span>Organizations</span>
          </button>
          <NavLink
            to="/platform/org-stats"
            className={({ isActive }) => `settings-nav__item ${isActive ? "settings-nav__item--active" : ""}`}
          >
            <BarChart3 size={16} />
            <span>Org Stats</span>
          </NavLink>
          <button
            type="button"
            className={`settings-nav__item ${activeSection === "admins" ? "settings-nav__item--active" : ""}`}
            onClick={() => setActiveSection("admins")}
          >
            <ShieldCheck size={16} />
            <span>Super-admins</span>
          </button>
          <NavLink
            to="/platform/responses"
            className={({ isActive }) => `settings-nav__item ${isActive ? "settings-nav__item--active" : ""}`}
          >
            <Inbox size={16} />
            <span>Responses</span>
          </NavLink>
          <NavLink
            to="/platform/calls"
            className={({ isActive }) => `settings-nav__item ${isActive ? "settings-nav__item--active" : ""}`}
          >
            <PhoneCall size={16} />
            <span>All Calls</span>
          </NavLink>
          <NavLink
            to="/platform/api-tracking"
            className={({ isActive }) => `settings-nav__item ${isActive ? "settings-nav__item--active" : ""}`}
          >
            <KeyRound size={16} />
            <span>API Tracking</span>
          </NavLink>
          <NavLink
            to="/platform/config"
            className={({ isActive }) => `settings-nav__item ${isActive ? "settings-nav__item--active" : ""}`}
          >
            <SlidersHorizontal size={16} />
            <span>Config</span>
          </NavLink>
        </nav>
      </aside>

      <div className="settings-content">
        <div className="settings-content__header">
          <div>
            <h2 className="settings-content__title">
              {activeSection === "organizations" ? "Organizations" : "Super-admins"}
            </h2>
            <p className="settings-content__subtitle">
              {activeSection === "organizations"
                ? "Every workspace on the platform — plan, usage and status"
                : "Platform-wide administrators with cross-org access"}
            </p>
          </div>
          {activeSection === "organizations" ? (
            <Button variant="primary" onClick={() => setAddOrgOpen(true)}>
              <Plus size={14} />
              <span>Create organization</span>
            </Button>
          ) : (
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              <Plus size={14} />
              <span>Add super-admin</span>
            </Button>
          )}
        </div>

        <div className="settings-content__body">
          {activeSection === "admins" ? (
            admins.length > 0 ? (
              <Card className="form-card plat-table-card">
                <div className="data-table data-table--admins">
                  <div className="data-table__head">
                    <span>Super-admin</span>
                    <span>Email</span>
                    <span>Organization</span>
                    <span>Access</span>
                    <span className="plat-cell-actions plat-cell-actions--head">Actions</span>
                  </div>
                  {admins.map((admin) => {
                    const isSelf = admin.id === currentUser?.id;
                    return (
                      <div key={admin.id} className="data-table__row">
                        <div className="plat-admin-name">
                          <strong>{admin.name}</strong>
                          {isSelf ? <span className="plat-self-tag">You</span> : null}
                        </div>
                        <span className="plat-admin-email">{admin.email}</span>
                        <span>{admin.organizationName}</span>
                        <span><StatusBadge tone="info">Super-admin</StatusBadge></span>
                        <div className="plat-cell-actions">
                          {isSelf ? (
                            <span className="plat-admin-self-note">—</span>
                          ) : (
                            <button
                              type="button"
                              className="plat-row-btn plat-row-btn--red"
                              onClick={() => setAdminToRevoke(admin)}
                              title="Revoke super-admin"
                            >
                              <Trash2 size={13} />
                              <span>Revoke</span>
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Card>
            ) : (
              <EmptyState
                compact
                title="No super-admins"
                description="Add a super-admin to grant platform-wide access."
              />
            )
          ) : (
            <>
              <div className="ch-stats plat-stats">
                <div className="ch-stat">
                  <div className="ch-stat__icon ch-stat__icon--blue"><Building2 size={16} /></div>
                  <div><div className="ch-stat__value">{summary.total}</div><div className="ch-stat__label">Organizations</div></div>
                </div>
                <div className="ch-stat">
                  <div className="ch-stat__icon ch-stat__icon--green"><PlayCircle size={16} /></div>
                  <div><div className="ch-stat__value">{summary.active}</div><div className="ch-stat__label">Active</div></div>
                </div>
                <div className="ch-stat">
                  <div className="ch-stat__icon ch-stat__icon--red"><PauseCircle size={16} /></div>
                  <div><div className="ch-stat__value">{summary.suspended}</div><div className="ch-stat__label">Suspended</div></div>
                </div>
              </div>

              {isLoading ? <BrandLoader variant="inline" label="Loading organizations" /> : null}
              {!isLoading && orgs.length === 0 ? (
                <EmptyState title="No organizations" description="Organizations will appear here as workspaces are created." />
              ) : null}

              {!isLoading && orgs.length > 0 ? (
                <Card className="form-card plat-table-card">
                  <div className="data-table data-table--platform">
            <div className="data-table__head">
              <span>Organization</span>
              <span>Plan</span>
              <span>Amount Paid</span>
              <span>Status</span>
              <span>Agents</span>
              <span>Seats</span>
              <span>Minutes (month)</span>
              <span>Concurrent</span>
              <span className="plat-cell-actions plat-cell-actions--head">Actions</span>
            </div>
            {orgs.map((org) => {
              const suspended = org.status === "suspended";
              return (
                <div
                  key={org.id}
                  role="button"
                  tabIndex={0}
                  title={`Open ${org.name}`}
                  className={`data-table__row data-table__row--clickable ${suspended ? "data-table__row--suspended" : ""}`}
                  onClick={() => navigate(`/platform/organizations/${org.id}/overview`)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      navigate(`/platform/organizations/${org.id}/overview`);
                    }
                  }}
                >
                  <div className="plat-org">
                    <div className="plat-org__icon">
                      <Building2 size={15} />
                    </div>
                    <div className="plat-org__text">
                      <span className="plat-org__name">{org.name}</span>
                      <span
                        className="plat-org__slug"
                        title={org.primaryAdmin?.email ?? undefined}
                      >
                        {org.primaryAdmin ? org.primaryAdmin.name : "No primary admin"}
                      </span>
                    </div>
                    <ChevronRight size={15} className="plat-org__chev" />
                  </div>
                  <span>
                    <span className="plan-badge">{PLAN_LABELS[org.plan] ?? org.plan}</span>
                  </span>
                  <span className="plat-cell-num">
                    ₹{(org.limits.monthlyMinuteLimit * CUSTOM_RATE).toLocaleString("en-IN")}
                  </span>
                  <span>
                    <StatusBadge tone={suspended ? "danger" : "success"}>
                      {suspended ? "Suspended" : "Active"}
                    </StatusBadge>
                  </span>
                  <UsageCell used={org.usage.agents} limit={org.limits.maxAgents} />
                  <UsageCell used={org.usage.seats} limit={org.limits.maxSeats} />
                  <UsageCell
                    used={org.usage.monthMinutes}
                    limit={org.limits.monthlyMinuteLimit}
                    unit="min"
                  />
                  <span className="plat-cell-num">{org.limits.maxConcurrentCalls}</span>
                  <div className="plat-cell-actions" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      className="plat-row-btn"
                      onClick={() => setEditing(org)}
                      title="Edit organization details & plan"
                    >
                      <Pencil size={13} />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      className={`plat-row-btn ${suspended ? "plat-row-btn--green" : "plat-row-btn--red"}`}
                      onClick={() => handleToggleStatus(org)}
                      disabled={updateOrg.isPending}
                      title={suspended ? "Reactivate organization" : "Suspend organization"}
                    >
                      {suspended ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                      <span>{suspended ? "Reactivate" : "Suspend"}</span>
                    </button>
                    <button
                      type="button"
                      className="plat-row-btn plat-row-btn--red"
                      onClick={() => setOrgToDelete(org)}
                      title="Delete organization"
                    >
                      <Trash2 size={13} />
                      <span>Delete</span>
                    </button>
                  </div>
                </div>
              );
            })}
                  </div>
                </Card>
              ) : null}
            </>
          )}
        </div>
      </div>

      <AddSuperAdminModal open={addOpen} onClose={() => setAddOpen(false)} />

      <CreateOrgModal open={addOrgOpen} onClose={() => setAddOrgOpen(false)} />

      <EditOrgModal
        org={editing}
        isSaving={updateOrg.isPending}
        onCancel={() => setEditing(null)}
        onSave={(payload) => {
          if (!editing) return;
          updateOrg.mutate(
            { orgId: editing.id, payload },
            {
              onSuccess: () => {
                setEditing(null);
                toast.success("Organization updated.");
              },
              onError: () => toast.error("Failed to update organization.")
            }
          );
        }}
      />

      <ConfirmDialog
        open={Boolean(adminToRevoke)}
        tone="danger"
        title={`Revoke super-admin from ${adminToRevoke?.name}?`}
        description="They will lose cross-org platform access. Their organization role is unchanged. This can be granted again later."
        confirmLabel="Revoke access"
        cancelLabel="Cancel"
        isLoading={revokeAdmin.isPending}
        onConfirm={handleConfirmRevoke}
        onCancel={() => setAdminToRevoke(null)}
      />

      <ConfirmDialog
        open={Boolean(orgToDelete)}
        tone="danger"
        title={`Delete ${orgToDelete?.name}?`}
        description="This permanently removes the organization and everything inside it — users, agents, campaigns, batches, calls, ratings, and credentials. This cannot be undone."
        confirmLabel="Delete organization"
        cancelLabel="Cancel"
        isLoading={deleteOrg.isPending}
        onConfirm={handleConfirmDeleteOrg}
        onCancel={() => setOrgToDelete(null)}
      />
    </div>
  );
}

// ─── Edit organization dialog — two tabs: details + plan ──────────────

interface EditOrgModalProps {
  org: PlatformOrg | null;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (payload: OrgUpdatePayload) => void;
}

function EditOrgModal({ org, isSaving, onCancel, onSave }: EditOrgModalProps) {
  const [tab, setTab] = useState<"org" | "plan">("org");
  const [name, setName] = useState("");
  const [status, setStatus] = useState("active");
  const [plan, setPlan] = useState("starter");
  const [maxAgents, setMaxAgents] = useState(3);
  const [maxSeats, setMaxSeats] = useState(5);
  const [monthlyMinuteLimit, setMonthlyMinuteLimit] = useState(500);
  const [maxConcurrentCalls, setMaxConcurrentCalls] = useState(1);
  const [announcementCallGapSeconds, setAnnouncementCallGapSeconds] = useState(0);
  const [announcementMaxConcurrentCalls, setAnnouncementMaxConcurrentCalls] = useState(0);
  const [announcementPacedAgentIds, setAnnouncementPacedAgentIds] = useState<string[]>([]);
  const [monthlyBudget, setMonthlyBudget] = useState(50000);
  const [amountPaid, setAmountPaid] = useState(false);
  // Announcement agents for this org — powers the "apply pacing to which agents"
  // multi-select. Fetched only while the drawer is open.
  const { data: announcementAgents = [] } = useOrgAnnouncementAgents(org?.id ?? null);

  // Re-seed every field each time a different org is opened, and reset
  // back to the first ("Organization details") tab.
  useEffect(() => {
    if (org) {
      setTab("org");
      setName(org.name);
      setStatus(org.status);
      setPlan(org.plan);
      setMaxAgents(org.limits.maxAgents);
      setMaxSeats(org.limits.maxSeats);
      setMonthlyMinuteLimit(org.limits.monthlyMinuteLimit);
      setMaxConcurrentCalls(org.limits.maxConcurrentCalls);
      setAnnouncementCallGapSeconds(org.limits.announcementCallGapSeconds ?? 0);
      setAnnouncementMaxConcurrentCalls(org.limits.announcementMaxConcurrentCalls ?? 0);
      setAnnouncementPacedAgentIds(org.limits.announcementPacedAgentIds ?? []);
      setMonthlyBudget(
        org.plan === "custom" ? org.limits.monthlyMinuteLimit * CUSTOM_RATE : 50000
      );
      setAmountPaid(org.revenuePaid ?? false);
    }
  }, [org]);

  const derived = deriveCustomQuota(monthlyBudget);

  useEffect(() => {
    if (!org) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape" && !isSaving) onCancel();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [org, isSaving, onCancel]);

  if (!org) return null;

  function handleSave() {
    if (name.trim().length < 2) {
      toast.error("Organization name must be at least 2 characters.");
      setTab("org");
      return;
    }
    // `revenuePaid` is persisted on the org record itself — it travels with
    // the normal save so every super-admin and device sees the same state.
    onSave(
      plan === "custom"
        ? { name: name.trim(), status, plan, monthlyBudget, revenuePaid: amountPaid, announcementCallGapSeconds, announcementMaxConcurrentCalls, announcementPacedAgentIds }
        : {
            name: name.trim(),
            status,
            plan,
            maxAgents,
            maxSeats,
            monthlyMinuteLimit,
            maxConcurrentCalls,
            announcementCallGapSeconds,
            announcementMaxConcurrentCalls,
            announcementPacedAgentIds,
            revenuePaid: amountPaid
          }
    );
  }

  const createdLabel = new Date(org.createdAt).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric"
  });

  return createPortal(
    <div className="org-drawer__backdrop" onClick={() => !isSaving && onCancel()}>
      <div
        className="org-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="org-edit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="confirm-dialog__close org-drawer__close"
          aria-label="Close"
          onClick={onCancel}
          disabled={isSaving}
        >
          <X size={16} />
        </button>

        <h3 id="org-edit-title" className="confirm-dialog__title batch-edit-dialog__title">
          Edit {org.name}
        </h3>
        <p className="confirm-dialog__description batch-edit-dialog__sub">
          Update this organization's details and plan. Changes apply immediately on save.
        </p>

        <div className="plat-modal-tabs">
          <button
            type="button"
            className={`plat-modal-tab ${tab === "org" ? "is-active" : ""}`}
            onClick={() => setTab("org")}
          >
            Organization details
          </button>
          <button
            type="button"
            className={`plat-modal-tab ${tab === "plan" ? "is-active" : ""}`}
            onClick={() => setTab("plan")}
          >
            Plan details
          </button>
        </div>

        <div className="batch-edit-dialog__form">
          {tab === "org" ? (
            <>
              <label className="field">
                <span>Organization name</span>
                <Input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Acme Inc."
                />
              </label>
              <label className="field">
                <span>Status</span>
                <Select value={status} onChange={(e) => setStatus(e.target.value)}>
                  <option value="active">Active</option>
                  <option value="suspended">Suspended</option>
                </Select>
                <small style={{ color: "var(--text-muted)", fontSize: 11 }}>
                  Suspending an organization blocks its users from signing in and halts new calls.
                </small>
              </label>
              <div className="form-grid form-grid--2">
                <label className="field">
                  <span>Workspace URL slug</span>
                  <Input readOnly value={org.slug} />
                </label>
                <label className="field">
                  <span>Created</span>
                  <Input readOnly value={createdLabel} />
                </label>
              </div>
              <label className="field">
                <span>Primary admin</span>
                <Input
                  readOnly
                  value={
                    org.primaryAdmin
                      ? `${org.primaryAdmin.name} · ${org.primaryAdmin.email}`
                      : "No primary admin"
                  }
                />
              </label>
            </>
          ) : (
            <>
              <div className="plat-derived">
                <div className="plat-derived__head">Current usage</div>
                <div
                  className="plat-derived__grid"
                  style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
                >
                  <div>
                    <span>{org.usage.agents.toLocaleString("en-IN")}</span>
                    <small>agents in use</small>
                  </div>
                  <div>
                    <span>{org.usage.seats.toLocaleString("en-IN")}</span>
                    <small>seats in use</small>
                  </div>
                  <div>
                    <span>{org.usage.monthMinutes.toLocaleString("en-IN")}</span>
                    <small>minutes this month</small>
                  </div>
                </div>
              </div>

              <label className="field">
                <span>Plan</span>
                <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
                  <option value="starter">Starter</option>
                  <option value="growth">Growth</option>
                  <option value="enterprise">Enterprise</option>
                  <option value="custom">Custom (budget-based)</option>
                </Select>
              </label>

              {plan === "custom" ? (
                <>
                  <label className="field">
                    <span>Monthly budget (₹)</span>
                    <Input
                      type="number"
                      min={0}
                      step={500}
                      value={monthlyBudget}
                      onChange={(e) => setMonthlyBudget(Math.max(0, parseInt(e.target.value) || 0))}
                    />
                  </label>
                  <div className="plat-derived">
                    <div className="plat-derived__head">
                      Auto-sized at ₹{CUSTOM_RATE} / call-minute
                    </div>
                    <div className="plat-derived__grid">
                      <div>
                        <span>{derived.minutes.toLocaleString("en-IN")}</span>
                        <small>minutes / month</small>
                      </div>
                      <div>
                        <span>{derived.agents.toLocaleString("en-IN")}</span>
                        <small>agents</small>
                      </div>
                      <div>
                        <span>{derived.seats.toLocaleString("en-IN")}</span>
                        <small>team seats</small>
                      </div>
                      <div>
                        <span>{derived.concurrent.toLocaleString("en-IN")}</span>
                        <small>concurrent calls</small>
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  {/* ── Section 1: General limits + two-way calling ────────── */}
                  <div className="org-drawer__section-label">General &amp; two-way calls</div>
                  <div className="form-grid form-grid--2">
                    <label className="field">
                      <span>Max agents</span>
                      <Input
                        type="number"
                        min={0}
                        value={maxAgents}
                        onChange={(e) => setMaxAgents(Math.max(0, parseInt(e.target.value) || 0))}
                      />
                    </label>
                    <label className="field">
                      <span>Max team seats</span>
                      <Input
                        type="number"
                        min={1}
                        value={maxSeats}
                        onChange={(e) => setMaxSeats(Math.max(1, parseInt(e.target.value) || 1))}
                      />
                    </label>
                    <label className="field">
                      <span>Monthly minute limit</span>
                      <Input
                        type="number"
                        min={0}
                        value={monthlyMinuteLimit}
                        onChange={(e) => setMonthlyMinuteLimit(Math.max(0, parseInt(e.target.value) || 0))}
                      />
                    </label>
                    <label className="field">
                      <span>Max concurrent calls (two-way)</span>
                      <Input
                        type="number"
                        min={1}
                        value={maxConcurrentCalls}
                        onChange={(e) => setMaxConcurrentCalls(Math.max(1, parseInt(e.target.value) || 1))}
                      />
                    </label>
                  </div>
                  <span className="field-hint" style={{ fontSize: 12, color: "var(--text-muted)", display: "block", marginTop: -4 }}>
                    Max concurrent calls governs <strong>two-way conversation</strong> calls.
                  </span>

                  {/* ── Section 2: Announcement (one-way) calls ────────────── */}
                  <div className="org-drawer__section-label" style={{ marginTop: 18 }}>
                    Announcement (one-way) calls
                  </div>
                  <div className="form-grid form-grid--2">
                    <label className="field">
                      <span>Max concurrent announcement calls</span>
                      <Input
                        type="number"
                        min={0}
                        max={100}
                        value={announcementMaxConcurrentCalls}
                        onChange={(e) => setAnnouncementMaxConcurrentCalls(Math.min(100, Math.max(0, parseInt(e.target.value) || 0)))}
                      />
                    </label>
                    <label className="field">
                      <span>Announcement call gap (seconds)</span>
                      <Input
                        type="number"
                        min={0}
                        max={300}
                        value={announcementCallGapSeconds}
                        onChange={(e) => setAnnouncementCallGapSeconds(Math.min(300, Math.max(0, parseInt(e.target.value) || 0)))}
                      />
                    </label>
                  </div>
                  <span className="field-hint" style={{ fontSize: 12, color: "var(--text-muted)", display: "block", marginTop: -4 }}>
                    Wave size = how many announcement calls are dialed per wave; the next wave starts
                    only after EVERY call in the current wave finishes (0 = continuous dialing, no waves).
                    Gap = seconds between dials inside a wave. Two-way conversation calls are never affected.
                  </span>

                  {/* Which announcement agents the pacing applies to. */}
                  <label className="field" style={{ marginTop: 12 }}>
                    <span>Apply pacing to agents</span>
                    <MultiSelect
                      values={announcementPacedAgentIds}
                      onChange={setAnnouncementPacedAgentIds}
                      options={announcementAgents.map((a) => ({ value: a.id, label: a.name }))}
                      placeholder="All announcement agents"
                      searchable
                      emptyText="No announcement agents in this org"
                    />
                    <span className="field-hint" style={{ fontSize: 12, color: "var(--text-muted)" }}>
                      Leave empty to pace <strong>all</strong> announcement agents. Pick specific agents to
                      pace only those — the rest dial with no gap.
                    </span>
                  </label>
                </>
              )}

              <label
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  fontSize: 13,
                  color: "var(--text-secondary)",
                  cursor: "pointer",
                  marginTop: 2
                }}
              >
                <input
                  type="checkbox"
                  checked={amountPaid}
                  onChange={(e) => setAmountPaid(e.target.checked)}
                />
                <span>Amount paid — count this organization's plan amount as received revenue.</span>
              </label>
            </>
          )}
        </div>

        <div className="confirm-dialog__actions org-drawer__actions">
          <Button onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button variant="primary" disabled={isSaving} onClick={handleSave}>
            {isSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ─── Add super-admin dialog (promote existing OR create new) ──────────

function AddSuperAdminModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const grantAdmin = useGrantPlatformAdmin();
  const createAdmin = useCreatePlatformAdmin();
  const { data: allUsers = [], isLoading: usersLoading } = usePlatformUsers(open);
  const [mode, setMode] = useState<"promote" | "create">("promote");
  const [email, setEmail] = useState("");
  const [userSearch, setUserSearch] = useState("");
  const [name, setName] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [password, setPassword] = useState("");

  const busy = grantAdmin.isPending || createAdmin.isPending;

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    if (!q) return allUsers;
    return allUsers.filter(
      (u) => u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q)
    );
  }, [allUsers, userSearch]);

  // Reset the form each time the modal opens, and lock background scroll.
  useEffect(() => {
    if (!open) return;
    setMode("promote");
    setEmail("");
    setUserSearch("");
    setName("");
    setCreateEmail("");
    setPassword("");
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;

  function errMessage(err: unknown, fallback: string) {
    return (
      (err as { response?: { data?: { message?: string } } })?.response?.data?.message ?? fallback
    );
  }

  function handlePromote() {
    if (!email.trim()) {
      toast.error("Enter the user's email address.");
      return;
    }
    grantAdmin.mutate(email.trim(), {
      onSuccess: () => {
        toast.success("Super-admin access granted.");
        onClose();
      },
      onError: (err) => toast.error(errMessage(err, "Failed to grant super-admin access."))
    });
  }

  function handleCreate() {
    if (!name.trim() || !createEmail.trim() || password.length < 8) {
      toast.error("Enter a name, a valid email, and a password of at least 8 characters.");
      return;
    }
    createAdmin.mutate(
      { name: name.trim(), email: createEmail.trim(), password },
      {
        onSuccess: () => {
          toast.success("Super-admin account created. They can sign in with that email and password.");
          onClose();
        },
        onError: (err) => toast.error(errMessage(err, "Failed to create super-admin account."))
      }
    );
  }

  return createPortal(
    <div className="confirm-dialog__backdrop" onClick={() => !busy && onClose()}>
      <div
        className="confirm-dialog batch-edit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-admin-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="confirm-dialog__close"
          aria-label="Close"
          onClick={onClose}
          disabled={busy}
        >
          <X size={16} />
        </button>

        <h3 id="add-admin-title" className="confirm-dialog__title batch-edit-dialog__title">
          Add a super-admin
        </h3>
        <p className="confirm-dialog__description batch-edit-dialog__sub">
          Promote an existing user, or create a brand-new super-admin account from scratch.
        </p>

        <div className="plat-modal-tabs">
          <button
            type="button"
            className={`plat-modal-tab ${mode === "promote" ? "is-active" : ""}`}
            onClick={() => setMode("promote")}
          >
            Promote existing user
          </button>
          <button
            type="button"
            className={`plat-modal-tab ${mode === "create" ? "is-active" : ""}`}
            onClick={() => setMode("create")}
          >
            Create new account
          </button>
        </div>

        <div className="batch-edit-dialog__form">
          {mode === "promote" ? (
            <div className="field">
              <span>Select a user to promote</span>
              <Input
                placeholder="Search by name or email…"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
              />
              <div className="promote-user-list">
                {usersLoading ? (
                  <div className="promote-user-empty">Loading users…</div>
                ) : filteredUsers.length === 0 ? (
                  <div className="promote-user-empty">
                    {allUsers.length === 0 ? "No users available." : "No users match your search."}
                  </div>
                ) : (
                  filteredUsers.map((u) => (
                    <button
                      type="button"
                      key={u.id}
                      className={`promote-user-option ${email === u.email ? "is-active" : ""}`}
                      onClick={() => setEmail(u.email)}
                    >
                      <span className="promote-user-option__email">{u.email}</span>
                      <span className="promote-user-option__meta">{u.name} · {u.organizationName}</span>
                    </button>
                  ))
                )}
              </div>
            </div>
          ) : (
            <>
              <label className="field">
                <span>Full name</span>
                <Input
                  placeholder="Jane Doe"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Email</span>
                <Input
                  type="email"
                  placeholder="email@company.com"
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                />
              </label>
              <label className="field">
                <span>Password</span>
                <Input
                  type="password"
                  placeholder="Minimum 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            </>
          )}
        </div>

        <div className="confirm-dialog__actions">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={mode === "promote" ? handlePromote : handleCreate}
          >
            {busy
              ? "Working…"
              : mode === "promote"
                ? "Add super-admin"
                : "Create account"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}

// ─── Create organization dialog (super-admin) ────────────────────────

function CreateOrgModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const createOrg = useCreateOrganization();
  const updateOrg = useUpdateOrganization();
  const [orgName, setOrgName] = useState("");
  const [plan, setPlan] = useState("starter");
  const [monthlyBudget, setMonthlyBudget] = useState(50000);
  const [adminName, setAdminName] = useState("");
  const [adminEmail, setAdminEmail] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [plivoNumber, setPlivoNumber] = useState("");
  const [amountPaid, setAmountPaid] = useState(false);

  const derived = deriveCustomQuota(monthlyBudget);
  const planAmount = plan === "custom" ? monthlyBudget : (PLAN_AMOUNTS[plan] ?? 0);

  useEffect(() => {
    if (!open) return;
    setOrgName("");
    setPlan("starter");
    setMonthlyBudget(50000);
    setAdminName("");
    setAdminEmail("");
    setAdminPassword("");
    setPlivoNumber("");
    setAmountPaid(false);
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  if (!open) return null;
  const busy = createOrg.isPending;

  function handleCreate() {
    if (!orgName.trim() || !adminName.trim() || !adminEmail.trim() || adminPassword.length < 8) {
      toast.error("Fill in the organization name, admin name, a valid email, and an 8+ character password.");
      return;
    }
    createOrg.mutate(
      {
        organizationName: orgName.trim(),
        plan,
        adminName: adminName.trim(),
        adminEmail: adminEmail.trim(),
        adminPassword,
        ...(plan === "custom" ? { monthlyBudget } : {}),
        ...(plivoNumber.trim() ? { plivoPhoneNumber: plivoNumber.trim() } : {})
      },
      {
        onSuccess: (data) => {
          // Persist the paid flag on the new org record so the Revenue &
          // Pricing page reflects it server-side (not just on this device).
          if (amountPaid && data?.id) {
            updateOrg.mutate({ orgId: data.id, payload: { revenuePaid: true } });
          }
          toast.success("Organization created.");
          onClose();
        },
        onError: (err) => {
          const msg =
            (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
            "Failed to create organization.";
          toast.error(msg);
        }
      }
    );
  }

  return createPortal(
    <div className="confirm-dialog__backdrop" onClick={() => !busy && onClose()}>
      <div
        className="confirm-dialog batch-edit-dialog create-org-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-org-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="confirm-dialog__close"
          aria-label="Close"
          onClick={onClose}
          disabled={busy}
        >
          <X size={16} />
        </button>

        <h3 id="create-org-title" className="confirm-dialog__title batch-edit-dialog__title">
          Create organization
        </h3>
        <p className="confirm-dialog__description batch-edit-dialog__sub">
          Creates a new workspace and its first admin account.
        </p>

        <div className="batch-edit-dialog__form">
          <label className="field">
            <span>Organization name</span>
            <Input value={orgName} onChange={(e) => setOrgName(e.target.value)} placeholder="Acme Inc." />
          </label>
          <div className="form-grid form-grid--2">
            <label className="field">
              <span>Plan</span>
              <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
                <option value="starter">Starter</option>
                <option value="growth">Growth</option>
                <option value="enterprise">Enterprise</option>
                <option value="custom">Custom (budget-based)</option>
              </Select>
            </label>
            {plan === "custom" ? (
              <label className="field">
                <span>Monthly budget (₹)</span>
                <Input
                  type="number"
                  min={0}
                  step={500}
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(Math.max(0, parseInt(e.target.value) || 0))}
                />
              </label>
            ) : (
              <label className="field">
                <span>Amount (₹ / month)</span>
                <Input readOnly value={`₹${planAmount.toLocaleString("en-IN")}`} />
              </label>
            )}
          </div>
          {plan === "custom" ? (
            <div className="plat-derived">
                <div className="plat-derived__head">
                  Auto-sized at ₹{CUSTOM_RATE} / call-minute
                </div>
                <div className="plat-derived__grid">
                  <div>
                    <span>{derived.minutes.toLocaleString("en-IN")}</span>
                    <small>minutes / month</small>
                  </div>
                  <div>
                    <span>{derived.agents.toLocaleString("en-IN")}</span>
                    <small>agents</small>
                  </div>
                  <div>
                    <span>{derived.seats.toLocaleString("en-IN")}</span>
                    <small>team seats</small>
                  </div>
                  <div>
                    <span>{derived.concurrent.toLocaleString("en-IN")}</span>
                    <small>concurrent calls</small>
                  </div>
                </div>
              </div>
          ) : null}
          <div className="form-grid form-grid--2">
            <label className="field">
              <span>Admin name</span>
              <Input value={adminName} onChange={(e) => setAdminName(e.target.value)} placeholder="Jane Doe" />
            </label>
            <label className="field">
              <span>Admin email</span>
              <Input
                type="email"
                value={adminEmail}
                onChange={(e) => setAdminEmail(e.target.value)}
                placeholder="admin@company.com"
              />
            </label>
          </div>
          <label className="field">
            <span>Admin password</span>
            <Input
              type="password"
              value={adminPassword}
              onChange={(e) => setAdminPassword(e.target.value)}
              placeholder="Minimum 8 characters"
            />
          </label>
          <label className="field">
            <span>Plivo phone number (optional)</span>
            <Input
              value={plivoNumber}
              onChange={(e) => setPlivoNumber(e.target.value)}
              placeholder="+918031149337"
            />
            <small style={{ color: "var(--text-muted)", fontSize: 11 }}>
              This organization's own outbound caller ID. Each org has a distinct number — it is never shared. The admin can also add or change it later on the Phone Numbers page.
            </small>
          </label>
          <label
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              color: "var(--text-secondary)",
              cursor: "pointer",
              marginTop: 2
            }}
          >
            <input
              type="checkbox"
              checked={amountPaid}
              onChange={(e) => setAmountPaid(e.target.checked)}
            />
            <span>Amount paid — count this organization's plan amount as received revenue.</span>
          </label>
        </div>

        <div className="confirm-dialog__actions">
          <Button onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" disabled={busy} onClick={handleCreate}>
            {busy ? "Creating…" : "Create organization"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
