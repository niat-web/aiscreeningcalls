import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Bot,
  Boxes,
  FileText,
  Hash,
  KeyRound,
  LayoutDashboard,
  Pencil,
  PhoneCall,
  PhoneForwarded,
  Plus,
  Star,
  Trash2,
  Users,
  X
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Textarea } from "@/components/ui/Textarea";
import { Toggle } from "@/components/ui/Toggle";
import { toast } from "@/components/ui/Toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  useOrgDetail,
  type OrgDetail,
  useOrgNumbers,
  useCreateOrgNumber,
  useUpdateOrgNumber,
  useDeleteOrgNumber,
  useOrgRatingTemplates,
  useCreateOrgRatingTemplate,
  useUpdateOrgRatingTemplate,
  useDeleteOrgRatingTemplate,
  type OrgNumberRecord,
  type OrgRatingTemplate
} from "@/hooks/usePlatform";

export type OrgDetailSection =
  | "overview"
  | "agents"
  | "team"
  | "campaigns"
  | "batches"
  | "calls"
  | "ratings"
  | "numbers"
  | "templates"
  | "workspace";

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom"
};

const SECTIONS: { key: OrgDetailSection; label: string; icon: typeof LayoutDashboard }[] = [
  { key: "overview", label: "Overview", icon: LayoutDashboard },
  { key: "agents", label: "Agents", icon: Bot },
  { key: "team", label: "Team & roles", icon: Users },
  { key: "campaigns", label: "Campaigns", icon: PhoneForwarded },
  { key: "batches", label: "Batches", icon: Boxes },
  { key: "calls", label: "Calls", icon: PhoneCall },
  { key: "ratings", label: "Ratings", icon: Star },
  { key: "numbers", label: "Phone numbers", icon: Hash },
  { key: "templates", label: "Templates", icon: FileText },
  { key: "workspace", label: "Workspace", icon: KeyRound }
];

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric"
  });
}

function fmtDuration(seconds: number | null) {
  if (!seconds) return "—";
  const m = Math.floor(seconds / 60);
  const r = seconds % 60;
  return `${m}:${String(r).padStart(2, "0")}`;
}

function tone(status: string): "success" | "danger" | "warning" | "info" | "neutral" {
  const s = status.toLowerCase();
  if (["active", "completed", "rated", "live", "running", "configured"].includes(s)) return "success";
  if (["failed", "suspended", "error", "cancelled"].includes(s)) return "danger";
  if (["draft", "paused", "pending", "queued"].includes(s)) return "warning";
  return "neutral";
}

export default function OrgDetailPage({ section }: { section: OrgDetailSection }) {
  const { orgId } = useParams<{ orgId: string }>();
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const { data: org, isLoading, isError } = useOrgDetail(orgId);

  // Super-admins only — mirrors the guard on the main Platform page.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  return (
    <div className="page-stack page-compact">
      <Link to="/platform" className="orgd-back">
        <ArrowLeft size={15} />
        <span>All organizations</span>
      </Link>

      {isLoading ? <Card className="form-card">Loading organization…</Card> : null}
      {isError ? (
        <EmptyState
          title="Organization not found"
          description="It may have been deleted, or you don't have access to it."
        />
      ) : null}

      {org ? (
        <>
          <div className="orgd-head">
            <div className="orgd-head__icon">{org.name.charAt(0).toUpperCase()}</div>
            <div className="orgd-head__text">
              <h1>{org.name}</h1>
              <span className="orgd-head__slug">{org.slug}</span>
            </div>
            <div className="orgd-head__badges">
              <span className="plan-badge">{PLAN_LABELS[org.plan] ?? org.plan}</span>
              <StatusBadge tone={org.status === "suspended" ? "danger" : "success"}>
                {org.status === "suspended" ? "Suspended" : "Active"}
              </StatusBadge>
            </div>
          </div>

          <div className="orgd-layout">
            <nav className="orgd-nav">
              {SECTIONS.map(({ key, label, icon: Icon }) => (
                <NavLink
                  key={key}
                  to={`/platform/organizations/${org.id}/${key}`}
                  className={() =>
                    `orgd-nav__item ${key === section ? "orgd-nav__item--active" : ""}`
                  }
                >
                  <Icon size={16} />
                  <span>{label}</span>
                </NavLink>
              ))}
            </nav>

            <div className="orgd-content">
              <OrgSection section={section} org={org} />
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}

function OrgSection({ section, org }: { section: OrgDetailSection; org: OrgDetail }) {
  switch (section) {
    case "agents":
      return <AgentsSection org={org} />;
    case "team":
      return <TeamSection org={org} />;
    case "campaigns":
      return <CampaignsSection org={org} />;
    case "batches":
      return <BatchesSection org={org} />;
    case "calls":
      return <CallsSection org={org} />;
    case "ratings":
      return <RatingsSection org={org} />;
    case "numbers":
      return <NumbersSection org={org} />;
    case "templates":
      return <TemplatesSection org={org} />;
    case "workspace":
      return <WorkspaceSection org={org} />;
    default:
      return <OverviewSection org={org} />;
  }
}

// ─── Overview ────────────────────────────────────────────────────────────

function OverviewSection({ org }: { org: OrgDetail }) {
  const stats = [
    { label: "Voice agents", value: org.usage.agents, sub: `of ${org.limits.maxAgents} allowed` },
    { label: "Team members", value: org.usage.seats, sub: `of ${org.limits.maxSeats} seats` },
    { label: "Campaigns", value: org.usage.campaigns, sub: "total" },
    { label: "Batches", value: org.usage.batches, sub: "total" },
    { label: "Calls", value: org.usage.calls, sub: "all time" },
    { label: "Ratings", value: org.usage.ratings, sub: "generated" },
    {
      label: "Minutes this month",
      value: org.usage.monthMinutes,
      sub: `of ${org.limits.monthlyMinuteLimit.toLocaleString("en-IN")} min`
    },
    { label: "Concurrent calls", value: org.limits.maxConcurrentCalls, sub: "plan limit" }
  ];

  return (
    <div className="orgd-stack">
      <div className="orgd-stats">
        {stats.map((s) => (
          <div key={s.label} className="orgd-stat">
            <div className="orgd-stat__value">{s.value.toLocaleString("en-IN")}</div>
            <div className="orgd-stat__label">{s.label}</div>
            <div className="orgd-stat__sub">{s.sub}</div>
          </div>
        ))}
      </div>

      <Card className="form-card">
        <div className="section-title">Plan &amp; quotas</div>
        <div className="orgd-kv">
          <div><span>Plan</span><strong>{PLAN_LABELS[org.plan] ?? org.plan}</strong></div>
          <div><span>Status</span><strong>{org.status}</strong></div>
          <div><span>Created</span><strong>{fmtDate(org.createdAt)}</strong></div>
          <div><span>Max agents</span><strong>{org.limits.maxAgents}</strong></div>
          <div><span>Max seats</span><strong>{org.limits.maxSeats}</strong></div>
          <div>
            <span>Monthly minutes</span>
            <strong>{org.limits.monthlyMinuteLimit.toLocaleString("en-IN")}</strong>
          </div>
          <div><span>Max concurrent calls</span><strong>{org.limits.maxConcurrentCalls}</strong></div>
        </div>
      </Card>
    </div>
  );
}

// ─── Agents ──────────────────────────────────────────────────────────────

function AgentsSection({ org }: { org: OrgDetail }) {
  return (
    <Card className="form-card">
      <div className="section-title">Agents · {org.agents.length}</div>
      {org.agents.length === 0 ? (
        <EmptyState compact title="No agents" description="This organization hasn't built any voice agents yet." />
      ) : (
        <div className="orgd-table-wrap">
          <table className="orgd-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Status</th>
                <th>Engine</th>
                <th>LLM</th>
                <th>Speech-to-Text</th>
                <th>Text-to-Speech</th>
                <th>Telephony</th>
                <th>Language</th>
                <th>Rating template</th>
              </tr>
            </thead>
            <tbody>
              {org.agents.map((a) => (
                <tr key={a.id}>
                  <td><strong>{a.name}</strong></td>
                  <td><StatusBadge tone={tone(a.status)}>{a.status}</StatusBadge></td>
                  <td>{a.conversationEngine}</td>
                  <td>{a.llmProvider} · {a.llmModel}</td>
                  <td>{a.sttProvider} · {a.sttModel}</td>
                  <td>{a.ttsProvider} · {a.ttsModel}</td>
                  <td>{a.telephonyProvider}</td>
                  <td>{a.language}</td>
                  <td>{a.ratingTemplate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ─── Team ────────────────────────────────────────────────────────────────

function TeamSection({ org }: { org: OrgDetail }) {
  return (
    <Card className="form-card">
      <div className="section-title">Team &amp; roles · {org.users.length}</div>
      {org.users.length === 0 ? (
        <EmptyState compact title="No members" description="No users belong to this organization." />
      ) : (
        <div className="orgd-table-wrap">
          <table className="orgd-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Access</th>
                <th>Status</th>
                <th>Joined</th>
              </tr>
            </thead>
            <tbody>
              {org.users.map((u) => (
                <tr key={u.id}>
                  <td><strong>{u.name}</strong></td>
                  <td>{u.email}</td>
                  <td><span className="orgd-role">{u.role}</span></td>
                  <td>
                    {u.isPlatformAdmin ? (
                      <StatusBadge tone="info">Super-admin</StatusBadge>
                    ) : (
                      <span className="orgd-muted">Organization</span>
                    )}
                  </td>
                  <td>
                    <StatusBadge tone={u.isActive ? "success" : "danger"}>
                      {u.isActive ? "Active" : "Disabled"}
                    </StatusBadge>
                  </td>
                  <td>{fmtDate(u.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ─── Campaigns ───────────────────────────────────────────────────────────

function CampaignsSection({ org }: { org: OrgDetail }) {
  return (
    <Card className="form-card">
      <div className="section-title">Campaigns · {org.campaigns.length}</div>
      {org.campaigns.length === 0 ? (
        <EmptyState compact title="No campaigns" description="No campaigns have been created in this organization." />
      ) : (
        <div className="orgd-table-wrap">
          <table className="orgd-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Agent</th>
                <th>Status</th>
                <th>Students</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {org.campaigns.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong></td>
                  <td>{c.agentName}</td>
                  <td><StatusBadge tone={tone(c.status)}>{c.status}</StatusBadge></td>
                  <td>{c.totalStudents.toLocaleString("en-IN")}</td>
                  <td>{fmtDate(c.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ─── Batches ─────────────────────────────────────────────────────────────

function BatchesSection({ org }: { org: OrgDetail }) {
  return (
    <Card className="form-card">
      <div className="section-title">Batches · {org.batches.length}</div>
      {org.batches.length === 0 ? (
        <EmptyState compact title="No batches" description="No batches have been created in this organization." />
      ) : (
        <div className="orgd-table-wrap">
          <table className="orgd-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Agent</th>
                <th>Status</th>
                <th>Progress</th>
                <th>Success</th>
                <th>Failed</th>
                <th>Created</th>
              </tr>
            </thead>
            <tbody>
              {org.batches.map((b) => (
                <tr key={b.id}>
                  <td><strong>{b.name}</strong></td>
                  <td>{b.agentName}</td>
                  <td><StatusBadge tone={tone(b.status)}>{b.status}</StatusBadge></td>
                  <td>{b.processedItems} / {b.totalItems}</td>
                  <td>{b.successCount}</td>
                  <td>{b.failedCount}</td>
                  <td>{fmtDate(b.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ─── Calls ───────────────────────────────────────────────────────────────

function CallsSection({ org }: { org: OrgDetail }) {
  return (
    <Card className="form-card">
      <div className="section-title">
        Recent calls · showing {org.recentCalls.length} of {org.usage.calls.toLocaleString("en-IN")}
      </div>
      {org.recentCalls.length === 0 ? (
        <EmptyState compact title="No calls" description="No calls have been placed in this organization." />
      ) : (
        <div className="orgd-table-wrap">
          <table className="orgd-table">
            <thead>
              <tr>
                <th>Target</th>
                <th>Phone</th>
                <th>Agent</th>
                <th>Status</th>
                <th>Duration</th>
                <th>Started</th>
              </tr>
            </thead>
            <tbody>
              {org.recentCalls.map((c) => (
                <tr key={c.id}>
                  <td><strong>{c.targetName ?? "—"}</strong></td>
                  <td>{c.targetPhone ?? "—"}</td>
                  <td>{c.agentName}</td>
                  <td><StatusBadge tone={tone(c.status)}>{c.status}</StatusBadge></td>
                  <td>{fmtDuration(c.durationSeconds)}</td>
                  <td>{fmtDate(c.startedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ─── Ratings ─────────────────────────────────────────────────────────────

function RatingsSection({ org }: { org: OrgDetail }) {
  return (
    <Card className="form-card">
      <div className="section-title">
        Ratings · showing {org.ratings.length} of {org.usage.ratings.toLocaleString("en-IN")}
      </div>
      {org.ratings.length === 0 ? (
        <EmptyState compact title="No ratings" description="No call ratings have been generated yet." />
      ) : (
        <div className="orgd-table-wrap">
          <table className="orgd-table">
            <thead>
              <tr>
                <th>Candidate</th>
                <th>Phone</th>
                <th>Agent</th>
                <th>Template</th>
                <th>Overall</th>
                <th>Generated</th>
              </tr>
            </thead>
            <tbody>
              {org.ratings.map((r) => (
                <tr key={r.id}>
                  <td><strong>{r.candidateName ?? "—"}</strong></td>
                  <td>{r.candidatePhone ?? "—"}</td>
                  <td>{r.agentName}</td>
                  <td>{r.template ?? "screening"}</td>
                  <td>{r.overallRating != null ? r.overallRating.toFixed(1) : "—"}</td>
                  <td>{fmtDate(r.generatedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

// ─── Workspace (credentials & configuration) ─────────────────────────────

function WorkspaceSection({ org }: { org: OrgDetail }) {
  const { aiCredentials, telephony, numbers, voices } = org.workspace;
  return (
    <div className="orgd-stack">
      <Card className="form-card">
        <div className="section-title">AI provider credentials · {aiCredentials.length}</div>
        {aiCredentials.length === 0 ? (
          <EmptyState compact title="No AI credentials" description="No LLM / STT / TTS keys configured." />
        ) : (
          <div className="orgd-table-wrap">
            <table className="orgd-table">
              <thead>
                <tr><th>Provider</th><th>Label</th><th>Default</th></tr>
              </thead>
              <tbody>
                {aiCredentials.map((c) => (
                  <tr key={c.id}>
                    <td><strong>{c.provider}</strong></td>
                    <td>{c.name}</td>
                    <td>{c.isDefault ? <StatusBadge tone="success">Default</StatusBadge> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="form-card">
        <div className="section-title">Telephony · {telephony.length}</div>
        {telephony.length === 0 ? (
          <EmptyState compact title="No telephony" description="No telephony providers configured." />
        ) : (
          <div className="orgd-table-wrap">
            <table className="orgd-table">
              <thead>
                <tr><th>Provider</th><th>Label</th><th>Status</th><th>Default</th></tr>
              </thead>
              <tbody>
                {telephony.map((t) => (
                  <tr key={t.id}>
                    <td><strong>{t.provider}</strong></td>
                    <td>{t.displayName}</td>
                    <td><StatusBadge tone={tone(t.status)}>{t.status}</StatusBadge></td>
                    <td>{t.isDefault ? <StatusBadge tone="success">Default</StatusBadge> : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="form-card">
        <div className="section-title">Phone numbers · {numbers.length}</div>
        {numbers.length === 0 ? (
          <EmptyState compact title="No numbers" description="No phone numbers have been added." />
        ) : (
          <div className="orgd-table-wrap">
            <table className="orgd-table">
              <thead>
                <tr><th>Number</th><th>Label</th><th>Status</th></tr>
              </thead>
              <tbody>
                {numbers.map((n) => (
                  <tr key={n.id}>
                    <td><strong>{n.phoneNumber}</strong></td>
                    <td>{n.label}</td>
                    <td>
                      <StatusBadge tone={n.isActive ? "success" : "danger"}>
                        {n.isActive ? "Active" : "Inactive"}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="form-card">
        <div className="section-title">Voices · {voices.length}</div>
        {voices.length === 0 ? (
          <EmptyState compact title="No voices" description="No custom voices have been saved." />
        ) : (
          <div className="orgd-table-wrap">
            <table className="orgd-table">
              <thead>
                <tr><th>Name</th><th>Provider</th><th>Voice ID</th><th>Language</th></tr>
              </thead>
              <tbody>
                {voices.map((v) => (
                  <tr key={v.id}>
                    <td><strong>{v.name}</strong></td>
                    <td>{v.provider}</td>
                    <td>{v.voiceId}</td>
                    <td>{v.language}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ─── Stage 4: Phone Numbers (super-admin cross-org) ─────────────────────

function getErrorMessage(error: unknown, fallback: string): string {
  if (
    error &&
    typeof error === "object" &&
    "response" in error &&
    error.response &&
    typeof error.response === "object" &&
    "data" in error.response &&
    error.response.data &&
    typeof error.response.data === "object" &&
    "message" in error.response.data &&
    typeof error.response.data.message === "string"
  ) {
    return error.response.data.message;
  }
  return fallback;
}

function NumbersSection({ org }: { org: OrgDetail }) {
  const { data: numbers = [], isLoading } = useOrgNumbers(org.id);
  const createNumber = useCreateOrgNumber(org.id);
  const updateNumber = useUpdateOrgNumber(org.id);
  const deleteNumber = useDeleteOrgNumber(org.id);

  const [showAdd, setShowAdd] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [label, setLabel] = useState("");

  const [editing, setEditing] = useState<OrgNumberRecord | null>(null);
  const [ePhone, setEPhone] = useState("");
  const [eLabel, setELabel] = useState("");
  const [eAssignedAgentId, setEAssignedAgentId] = useState("");
  const [eIsActive, setEIsActive] = useState(true);
  const [eIsDefaultOutbound, setEIsDefaultOutbound] = useState(false);

  useEffect(() => {
    if (!editing) return;
    setEPhone(editing.phoneNumber);
    setELabel(editing.label ?? "");
    setEAssignedAgentId(editing.assignedAgentId ?? "");
    setEIsActive(editing.isActive);
    setEIsDefaultOutbound(editing.isDefaultOutbound);
  }, [editing]);

  function handleAdd() {
    if (!phoneNumber.trim()) {
      toast.error("Phone number is required.");
      return;
    }
    createNumber.mutate(
      { phoneNumber: phoneNumber.trim(), label: label.trim() || undefined, provider: "plivo" },
      {
        onSuccess: () => {
          setPhoneNumber("");
          setLabel("");
          setShowAdd(false);
          toast.success("Number added.");
        },
        onError: (err) => toast.error(getErrorMessage(err, "Failed to add number."))
      }
    );
  }

  function handleSaveEdit() {
    if (!editing) return;
    if (!ePhone.trim()) {
      toast.error("Phone number cannot be empty.");
      return;
    }
    updateNumber.mutate(
      {
        numberId: editing.id,
        payload: {
          phoneNumber: ePhone.trim(),
          label: eLabel.trim(),
          assignedAgentId: eAssignedAgentId || undefined,
          isActive: eIsActive,
          isDefaultOutbound: eIsDefaultOutbound
        }
      },
      {
        onSuccess: () => {
          toast.success("Number updated.");
          setEditing(null);
        },
        onError: (err) => toast.error(getErrorMessage(err, "Failed to update number."))
      }
    );
  }

  function handleDelete(n: OrgNumberRecord) {
    if (!window.confirm(`Delete ${n.phoneNumber} from ${org.name}?`)) return;
    deleteNumber.mutate(n.id, {
      onError: (err) => toast.error(getErrorMessage(err, "Failed to delete number."))
    });
  }

  return (
    <div className="orgd-stack">
      <Card className="form-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="section-title">Phone numbers · {numbers.length}</div>
          <Button variant="primary" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? <><X size={14} /> Cancel</> : <><Plus size={14} /> Add number</>}
          </Button>
        </div>

        {showAdd ? (
          <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="form-grid form-grid--2" style={{ alignItems: "end" }}>
              <label className="field">
                <span>Phone number</span>
                <Input placeholder="+91…" value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} />
              </label>
              <label className="field">
                <span>Label (optional)</span>
                <Input placeholder="e.g. Main Line" value={label} onChange={(e) => setLabel(e.target.value)} />
              </label>
            </div>
            <div className="actions-inline actions-inline--end">
              <Button variant="primary" onClick={handleAdd} disabled={createNumber.isPending}>
                {createNumber.isPending ? "Adding…" : "Add number"}
              </Button>
            </div>
          </div>
        ) : null}

        {isLoading ? (
          <div style={{ marginTop: 12, color: "var(--text-muted)" }}>Loading…</div>
        ) : numbers.length === 0 ? (
          <EmptyState compact title="No phone numbers" description="This organization has no phone numbers yet." />
        ) : (
          <div className="orgd-table-wrap" style={{ marginTop: 12 }}>
            <table className="orgd-table">
              <thead>
                <tr>
                  <th>Number</th>
                  <th>Label</th>
                  <th>Provider</th>
                  <th>Agent</th>
                  <th>Active</th>
                  <th>Default outbound</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {numbers.map((n) => (
                  <tr key={n.id}>
                    <td><strong>{n.phoneNumber}</strong></td>
                    <td>{n.label || "—"}</td>
                    <td>{n.provider}</td>
                    <td>{n.assignedAgentName || "—"}</td>
                    <td>{n.isActive ? "Yes" : "No"}</td>
                    <td>{n.isDefaultOutbound ? "Yes" : "No"}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <Button onClick={() => setEditing(n)}><Pencil size={13} /> Edit</Button>
                      <Button onClick={() => handleDelete(n)} disabled={deleteNumber.isPending}>
                        <Trash2 size={13} /> Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editing ? (
        <div style={modalOverlayStyle} onClick={() => setEditing(null)}>
          <div style={modalCardStyle} onClick={(e) => e.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Edit number — {org.name}</h3>
              <button type="button" onClick={() => setEditing(null)} style={closeBtnStyle}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
              <label className="field">
                <span>Phone Number</span>
                <Input value={ePhone} onChange={(e) => setEPhone(e.target.value)} />
                <small style={{ color: "var(--text-muted)" }}>
                  Must already exist in the org's Plivo account. Metadata-only edit.
                </small>
              </label>
              <label className="field">
                <span>Label</span>
                <Input value={eLabel} onChange={(e) => setELabel(e.target.value)} />
              </label>
              <label className="field">
                <span>Provider</span>
                <Select value={editing.provider} disabled>
                  <option value="plivo">Plivo</option>
                </Select>
              </label>
              <label className="field">
                <span>Assigned Agent (inbound)</span>
                <Select value={eAssignedAgentId} onChange={(e) => setEAssignedAgentId(e.target.value)}>
                  <option value="">Not linked</option>
                  {org.agents.map((a) => (
                    <option key={a.id} value={a.id}>{a.name}</option>
                  ))}
                </Select>
              </label>
              <div className="inline-control">
                <span>Active</span>
                <Toggle checked={eIsActive} onChange={setEIsActive} ariaLabel="Active" />
              </div>
              <div className="inline-control">
                <span>Default outbound</span>
                <Toggle checked={eIsDefaultOutbound} onChange={setEIsDefaultOutbound} ariaLabel="Default outbound" />
              </div>
            </div>
            <div style={modalFooterStyle}>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button variant="primary" onClick={handleSaveEdit} disabled={updateNumber.isPending}>
                {updateNumber.isPending ? "Saving…" : "Save changes"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

// ─── Stage 4: Rating Templates (super-admin cross-org) ──────────────────

function TemplatesSection({ org }: { org: OrgDetail }) {
  const { data: templates = [], isLoading } = useOrgRatingTemplates(org.id);
  const createTpl = useCreateOrgRatingTemplate(org.id);
  const updateTpl = useUpdateOrgRatingTemplate(org.id);
  const deleteTpl = useDeleteOrgRatingTemplate(org.id);

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prompt, setPrompt] = useState("");
  const [headersText, setHeadersText] = useState("");

  function resetForm() {
    setShowForm(false);
    setEditingId(null);
    setName("");
    setDescription("");
    setPrompt("");
    setHeadersText("");
  }

  function openEdit(t: OrgRatingTemplate) {
    setEditingId(t.id);
    setName(t.name);
    setDescription(t.description);
    setPrompt(t.prompt);
    setHeadersText(t.columnHeaders.join("\n"));
    setShowForm(true);
  }

  function handleSave() {
    if (!name.trim()) {
      toast.error("Name is required.");
      return;
    }
    if (!prompt.trim()) {
      toast.error("Prompt is required.");
      return;
    }
    const headers = headersText
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (headers.length === 0) {
      toast.error("At least one column header is required.");
      return;
    }
    const payload = {
      name: name.trim(),
      description: description.trim(),
      prompt: prompt.trim(),
      columnHeaders: headers
    };
    if (editingId) {
      updateTpl.mutate(
        { id: editingId, ...payload },
        {
          onSuccess: () => {
            toast.success("Template updated.");
            resetForm();
          },
          onError: (err) => toast.error(getErrorMessage(err, "Failed to update template."))
        }
      );
    } else {
      createTpl.mutate(payload, {
        onSuccess: () => {
          toast.success("Template created.");
          resetForm();
        },
        onError: (err) => toast.error(getErrorMessage(err, "Failed to create template."))
      });
    }
  }

  function handleDelete(t: OrgRatingTemplate) {
    if (!window.confirm(`Delete template "${t.name}" from ${org.name}?`)) return;
    deleteTpl.mutate(t.id, {
      onError: (err) => toast.error(getErrorMessage(err, "Failed to delete template."))
    });
  }

  return (
    <div className="orgd-stack">
      <Card className="form-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div className="section-title">Rating templates · {templates.length}</div>
          <Button variant="primary" onClick={() => (showForm ? resetForm() : setShowForm(true))}>
            {showForm ? <><X size={14} /> Cancel</> : <><Plus size={14} /> New template</>}
          </Button>
        </div>

        {showForm ? (
          <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
            <div className="form-grid form-grid--2">
              <label className="field">
                <span>Template name</span>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <label className="field">
                <span>Description (optional)</span>
                <Input value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
            </div>
            <label className="field">
              <span>Prompt</span>
              <Textarea rows={6} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            </label>
            <label className="field">
              <span>Column headers — one per line</span>
              <Textarea rows={5} value={headersText} onChange={(e) => setHeadersText(e.target.value)} />
            </label>
            <div className="actions-inline actions-inline--end">
              <Button variant="primary" onClick={handleSave} disabled={createTpl.isPending || updateTpl.isPending}>
                {(createTpl.isPending || updateTpl.isPending) ? "Saving…" : editingId ? "Update template" : "Create template"}
              </Button>
            </div>
          </div>
        ) : null}

        {isLoading ? (
          <div style={{ marginTop: 12, color: "var(--text-muted)" }}>Loading…</div>
        ) : templates.length === 0 ? (
          <EmptyState compact title="No templates" description="This organization has no rating templates yet." />
        ) : (
          <div className="orgd-table-wrap" style={{ marginTop: 12 }}>
            <table className="orgd-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Slug</th>
                  <th>Columns</th>
                  <th>System</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {templates.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <strong>{t.name}</strong>
                      {t.description ? (
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{t.description}</div>
                      ) : null}
                    </td>
                    <td style={{ fontFamily: "monospace", fontSize: 11 }}>{t.slug}</td>
                    <td style={{ fontSize: 12 }}>{t.columnHeaders.join(", ")}</td>
                    <td>{t.isSystem ? "Yes" : "No"}</td>
                    <td style={{ whiteSpace: "nowrap" }}>
                      <Button onClick={() => openEdit(t)}><Pencil size={13} /> Edit</Button>
                      <Button onClick={() => handleDelete(t)} disabled={deleteTpl.isPending}>
                        <Trash2 size={13} /> Delete
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}

// ─── Shared modal styles for the Numbers edit dialog ────────────────────

const modalOverlayStyle: React.CSSProperties = {
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: "rgba(15, 23, 42, 0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 60,
  padding: 16
};

const modalCardStyle: React.CSSProperties = {
  width: 480,
  maxWidth: "100%",
  background: "#fff",
  borderRadius: 10,
  boxShadow: "0 12px 40px rgba(0,0,0,0.18)",
  overflow: "hidden",
  display: "flex",
  flexDirection: "column"
};

const modalHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "14px 16px",
  borderBottom: "1px solid #e5e7eb"
};

const modalFooterStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  padding: "12px 16px",
  borderTop: "1px solid #e5e7eb",
  background: "#fafafa"
};

const closeBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 28,
  height: 28,
  padding: 0,
  border: "1px solid #e5e7eb",
  borderRadius: 6,
  background: "#fff",
  cursor: "pointer",
  color: "#4b5563"
};
