import { Link, Navigate, NavLink, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Bot,
  Boxes,
  KeyRound,
  LayoutDashboard,
  PhoneCall,
  PhoneForwarded,
  Star,
  Users
} from "lucide-react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useOrgDetail, type OrgDetail } from "@/hooks/usePlatform";

export type OrgDetailSection =
  | "overview"
  | "agents"
  | "team"
  | "campaigns"
  | "batches"
  | "calls"
  | "ratings"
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
    <div className="page-stack">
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
