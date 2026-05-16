import { Navigate } from "react-router-dom";
import { ShieldCheck, CheckCircle2, Clock } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toast } from "@/components/ui/Toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformLeads, useUpdateLeadStatus } from "@/hooks/usePlatform";

const SOURCE_LABELS: Record<string, string> = {
  get_started: "Get started",
  start_campaign: "Start campaign",
  create_workspace: "Create workspace",
  talk_to_sales: "Talk to sales"
};

export default function PlatformResponsesPage() {
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const { data: leads = [], isLoading } = usePlatformLeads();
  const updateStatus = useUpdateLeadStatus();

  // Guard: super-admins only.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const pendingCount = leads.filter((l) => l.status !== "verified").length;

  function toggle(id: string, current: string) {
    const next = current === "verified" ? "pending" : "verified";
    updateStatus.mutate(
      { id, status: next },
      {
        onSuccess: () =>
          toast.success(next === "verified" ? "Marked as verified." : "Marked as pending."),
        onError: () => toast.error("Failed to update response.")
      }
    );
  }

  return (
    <div className="page-stack">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Responses"
          subtitle={`Landing-page interest submissions · ${pendingCount} pending`}
        />
        <span className="plat-superadmin-tag">
          <ShieldCheck size={13} />
          <span>Super-admin</span>
        </span>
      </div>

      {isLoading ? <Card className="form-card">Loading responses…</Card> : null}
      {!isLoading && leads.length === 0 ? (
        <EmptyState
          title="No responses yet"
          description="Submissions from the landing-page CTA forms will appear here."
        />
      ) : null}

      {!isLoading && leads.length > 0 ? (
        <Card className="form-card plat-table-card">
          <div className="data-table data-table--responses">
            <div className="data-table__head">
              <span>Name</span>
              <span>Email</span>
              <span>Company</span>
              <span>Source</span>
              <span>Message</span>
              <span>Submitted</span>
              <span>Status</span>
              <span className="plat-cell-actions plat-cell-actions--head">Action</span>
            </div>
            {leads.map((lead) => {
              const verified = lead.status === "verified";
              return (
                <div key={lead.id} className="data-table__row">
                  <strong>{lead.name}</strong>
                  <span className="plat-admin-email">{lead.email}</span>
                  <span>{lead.company || "—"}</span>
                  <span>{SOURCE_LABELS[lead.source] ?? lead.source}</span>
                  <span className="plat-resp-msg" title={lead.message || ""}>
                    {lead.message || "—"}
                  </span>
                  <span>{new Date(lead.createdAt).toLocaleDateString("en-IN")}</span>
                  <span>
                    <StatusBadge tone={verified ? "success" : "warning"}>
                      {verified ? "Verified" : "Pending"}
                    </StatusBadge>
                  </span>
                  <div className="plat-cell-actions">
                    <button
                      type="button"
                      className={`plat-row-btn ${verified ? "" : "plat-row-btn--green"}`}
                      onClick={() => toggle(lead.id, lead.status)}
                      disabled={updateStatus.isPending}
                      title={verified ? "Move back to pending" : "Mark as verified"}
                    >
                      {verified ? <Clock size={13} /> : <CheckCircle2 size={13} />}
                      <span>{verified ? "Mark pending" : "Verify"}</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : null}
    </div>
  );
}
