import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Navigate } from "react-router-dom";
import { Building2, PauseCircle, PlayCircle, Pencil, Plus, ShieldCheck, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  useGrantPlatformAdmin,
  usePlatformAdmins,
  usePlatformOrganizations,
  useRevokePlatformAdmin,
  useUpdateOrganization,
  type OrgUpdatePayload,
  type PlatformAdmin,
  type PlatformOrg
} from "@/hooks/usePlatform";

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise"
};

function UsageLine({ label, used, limit, unit }: { label: string; used: number; limit: number; unit?: string }) {
  const pct = limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const state = pct >= 100 ? "full" : pct >= 80 ? "near" : "ok";
  return (
    <div className="plat-usage">
      <div className="plat-usage__head">
        <span>{label}</span>
        <span className="plat-usage__count" data-state={state}>
          {used.toLocaleString("en-IN")} / {limit.toLocaleString("en-IN")}{unit ? ` ${unit}` : ""}
        </span>
      </div>
      <div className="plat-usage__track">
        <div className="plat-usage__fill" data-state={state} style={{ width: `${Math.max(pct, used > 0 ? 3 : 0)}%` }} />
      </div>
    </div>
  );
}

export default function PlatformPage() {
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const { data: orgs = [], isLoading } = usePlatformOrganizations();
  const { data: admins = [] } = usePlatformAdmins();
  const updateOrg = useUpdateOrganization();
  const grantAdmin = useGrantPlatformAdmin();
  const revokeAdmin = useRevokePlatformAdmin();
  const [editing, setEditing] = useState<PlatformOrg | null>(null);
  const [newAdminEmail, setNewAdminEmail] = useState("");
  const [adminToRevoke, setAdminToRevoke] = useState<PlatformAdmin | null>(null);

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
      { onError: () => window.alert("Failed to update organization status.") }
    );
  }

  function handleGrantAdmin() {
    if (!newAdminEmail.trim()) {
      window.alert("Enter the user's email address.");
      return;
    }
    grantAdmin.mutate(newAdminEmail.trim(), {
      onSuccess: () => setNewAdminEmail(""),
      onError: (err) => {
        const msg =
          (err as { response?: { data?: { message?: string } } })?.response?.data?.message ??
          "Failed to grant super-admin access.";
        window.alert(msg);
      }
    });
  }

  function handleConfirmRevoke() {
    if (!adminToRevoke) return;
    revokeAdmin.mutate(adminToRevoke.id, {
      onSuccess: () => setAdminToRevoke(null),
      onError: () => {
        setAdminToRevoke(null);
        window.alert("Failed to revoke super-admin access.");
      }
    });
  }

  return (
    <div className="page-stack">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title="Platform Administration" subtitle="Manage every organization on the platform" />
        <span className="plat-superadmin-tag">
          <ShieldCheck size={13} />
          <span>Super-admin</span>
        </span>
      </div>

      <div className="ch-stats">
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

      {/* ─── Platform administrators (super-admins) ──────────────────── */}
      <Card className="form-card">
        <div className="dev-section__head">
          <ShieldCheck size={16} />
          <div>
            <h3 className="dev-section__title">Super-admins</h3>
            <p className="dev-section__sub">
              Super-admins have cross-org access to this entire platform. Organization
              admins only manage their own workspace. Promote a user by their email.
            </p>
          </div>
        </div>

        <div className="dev-create-row">
          <Input
            placeholder="user@company.com"
            value={newAdminEmail}
            onChange={(e) => setNewAdminEmail(e.target.value)}
          />
          <Button variant="primary" onClick={handleGrantAdmin} disabled={grantAdmin.isPending}>
            <Plus size={14} />
            <span>{grantAdmin.isPending ? "Granting..." : "Add super-admin"}</span>
          </Button>
        </div>

        {admins.length > 0 ? (
          <div className="dev-list">
            {admins.map((admin) => {
              const isSelf = admin.id === currentUser?.id;
              return (
                <div key={admin.id} className="dev-list__row">
                  <div className="dev-list__main">
                    <strong>
                      {admin.name}
                      {isSelf ? <span className="plat-self-tag">You</span> : null}
                    </strong>
                    <span className="dev-list__prefix">{admin.email}</span>
                  </div>
                  <div className="dev-list__meta">
                    <StatusBadge tone="info">Super-admin</StatusBadge>
                    <span>{admin.organizationName}</span>
                  </div>
                  {isSelf ? (
                    <span style={{ width: 32 }} />
                  ) : (
                    <button
                      type="button"
                      className="dev-icon-btn dev-icon-btn--danger"
                      aria-label="Revoke super-admin"
                      title="Revoke super-admin"
                      onClick={() => setAdminToRevoke(admin)}
                    >
                      <Trash2 size={14} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            compact
            title="No super-admins"
            description="Promote a user above to grant platform-wide access."
          />
        )}
      </Card>

      {isLoading ? <Card className="form-card">Loading organizations...</Card> : null}
      {!isLoading && orgs.length === 0 ? (
        <EmptyState title="No organizations" description="Organizations will appear here as workspaces are created." />
      ) : null}

      <div className="plat-list">
        {orgs.map((org) => {
          const suspended = org.status === "suspended";
          return (
            <Card key={org.id} className={`plat-card ${suspended ? "plat-card--suspended" : ""}`}>
              <div className="plat-card__head">
                <div className="plat-card__icon">
                  <Building2 size={18} />
                </div>
                <div className="plat-card__title">
                  <div className="plat-card__name">{org.name}</div>
                  <div className="plat-card__slug">{org.slug}</div>
                </div>
                <div className="plat-card__badges">
                  <span className="plan-badge">{PLAN_LABELS[org.plan] ?? org.plan}</span>
                  <StatusBadge tone={suspended ? "danger" : "success"}>
                    {suspended ? "Suspended" : "Active"}
                  </StatusBadge>
                </div>
              </div>

              <div className="plat-card__usage">
                <UsageLine label="Agents" used={org.usage.agents} limit={org.limits.maxAgents} />
                <UsageLine label="Seats" used={org.usage.seats} limit={org.limits.maxSeats} />
                <UsageLine
                  label="Minutes this month"
                  used={org.usage.monthMinutes}
                  limit={org.limits.monthlyMinuteLimit}
                  unit="min"
                />
              </div>

              <div className="plat-card__foot">
                <span className="plat-card__concurrency">
                  Concurrent calls: <strong>{org.limits.maxConcurrentCalls}</strong>
                </span>
                <div className="plat-card__actions">
                  <Button onClick={() => setEditing(org)} title="Edit plan & quotas">
                    <Pencil size={13} />
                    <span>Edit</span>
                  </Button>
                  <Button
                    className={suspended ? undefined : "batch-detail__delete-btn"}
                    variant={suspended ? "primary" : undefined}
                    onClick={() => handleToggleStatus(org)}
                    disabled={updateOrg.isPending}
                  >
                    {suspended ? <PlayCircle size={13} /> : <PauseCircle size={13} />}
                    <span>{suspended ? "Reactivate" : "Suspend"}</span>
                  </Button>
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <EditOrgModal
        org={editing}
        isSaving={updateOrg.isPending}
        onCancel={() => setEditing(null)}
        onSave={(payload) => {
          if (!editing) return;
          updateOrg.mutate(
            { orgId: editing.id, payload },
            {
              onSuccess: () => setEditing(null),
              onError: () => window.alert("Failed to update organization.")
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
    </div>
  );
}

// ─── Edit plan & quotas dialog ────────────────────────────────────────

interface EditOrgModalProps {
  org: PlatformOrg | null;
  isSaving: boolean;
  onCancel: () => void;
  onSave: (payload: OrgUpdatePayload) => void;
}

function EditOrgModal({ org, isSaving, onCancel, onSave }: EditOrgModalProps) {
  const [plan, setPlan] = useState("starter");
  const [maxAgents, setMaxAgents] = useState(3);
  const [maxSeats, setMaxSeats] = useState(5);
  const [monthlyMinuteLimit, setMonthlyMinuteLimit] = useState(500);
  const [maxConcurrentCalls, setMaxConcurrentCalls] = useState(1);

  useEffect(() => {
    if (org) {
      setPlan(org.plan);
      setMaxAgents(org.limits.maxAgents);
      setMaxSeats(org.limits.maxSeats);
      setMonthlyMinuteLimit(org.limits.monthlyMinuteLimit);
      setMaxConcurrentCalls(org.limits.maxConcurrentCalls);
    }
  }, [org]);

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

  return createPortal(
    <div className="confirm-dialog__backdrop" onClick={() => !isSaving && onCancel()}>
      <div
        className="confirm-dialog batch-edit-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="org-edit-title"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          className="confirm-dialog__close"
          aria-label="Close"
          onClick={onCancel}
          disabled={isSaving}
        >
          <X size={16} />
        </button>

        <h3 id="org-edit-title" className="confirm-dialog__title batch-edit-dialog__title">
          {org.name}
        </h3>
        <p className="confirm-dialog__description batch-edit-dialog__sub">
          Set the plan and quota limits for this organization.
        </p>

        <div className="batch-edit-dialog__form">
          <label className="field">
            <span>Plan</span>
            <Select value={plan} onChange={(e) => setPlan(e.target.value)}>
              <option value="starter">Starter</option>
              <option value="growth">Growth</option>
              <option value="enterprise">Enterprise</option>
            </Select>
          </label>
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
              <span>Max concurrent calls</span>
              <Input
                type="number"
                min={1}
                value={maxConcurrentCalls}
                onChange={(e) => setMaxConcurrentCalls(Math.max(1, parseInt(e.target.value) || 1))}
              />
            </label>
          </div>
        </div>

        <div className="confirm-dialog__actions">
          <Button onClick={onCancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button
            variant="primary"
            disabled={isSaving}
            onClick={() =>
              onSave({ plan, maxAgents, maxSeats, monthlyMinuteLimit, maxConcurrentCalls })
            }
          >
            {isSaving ? "Saving…" : "Save changes"}
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
