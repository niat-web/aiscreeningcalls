import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, ShieldCheck, CheckCircle2, Clock, Wallet } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { Input } from "@/components/ui/Input";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { toast } from "@/components/ui/Toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformLeads, useUpdateLeadStatus, useUpdateOrganization } from "@/hooks/usePlatform";

const SOURCE_LABELS: Record<string, string> = {
  get_started: "Get started",
  start_campaign: "Start campaign",
  create_workspace: "Create workspace",
  talk_to_sales: "Talk to sales",
  add_more_funds: "Add more funds"
};

const inr = (n: number) =>
  new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(n);

export default function PlatformResponsesPage() {
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const { data: leads = [], isLoading } = usePlatformLeads();
  const updateStatus = useUpdateLeadStatus();
  const updateOrg = useUpdateOrganization();

  // "Add funds" opens an in-page modal (not a browser prompt).
  const [fundsModal, setFundsModal] = useState<{ orgId: string; orgLabel: string } | null>(null);
  const [fundsAmount, setFundsAmount] = useState("");

  // Guard: super-admins only.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const pendingCount = leads.filter((l) => l.status !== "verified").length;
  const fundCount = leads.filter((l) => l.requestType === "fund_request").length;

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

  function openFundsModal(orgId: string, orgLabel: string, suggested: number | null) {
    setFundsModal({ orgId, orgLabel });
    setFundsAmount(suggested != null ? String(suggested) : "");
  }

  function confirmFunds() {
    if (!fundsModal) return;
    const amount = Number(fundsAmount);
    if (!fundsAmount.trim() || !Number.isFinite(amount) || amount < 0) {
      toast.error("Enter a valid amount.");
      return;
    }
    const { orgId, orgLabel } = fundsModal;
    // Additive top-up — the server increments the existing balance and records
    // a wallet-transaction ledger row (no lost concurrent updates).
    updateOrg.mutate(
      { orgId, payload: { addWalletCredits: amount } },
      {
        onSuccess: () => {
          toast.success(`Added ${inr(amount)} to ${orgLabel}'s wallet.`);
          setFundsModal(null);
        },
        onError: () => toast.error("Failed to update the wallet.")
      }
    );
  }

  return (
    <div className="page-stack page-compact">
      <Link to="/platform" className="back-link">
        <ArrowLeft size={15} />
        <span>Back to Platform</span>
      </Link>
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Responses"
          subtitle={`Landing-page leads & fund requests · ${pendingCount} pending · ${fundCount} fund request${fundCount === 1 ? "" : "s"}`}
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
          description="Landing-page leads and 'Add more funds' requests will appear here."
        />
      ) : null}

      {!isLoading && leads.length > 0 ? (
        <Card className="form-card plat-table-card">
          <div className="data-table data-table--responses">
            <div className="data-table__head">
              <span>Name</span>
              <span>Email</span>
              <span>Company</span>
              <span>Type</span>
              <span>Details</span>
              <span>Submitted</span>
              <span>Status</span>
              <span className="plat-cell-actions plat-cell-actions--head">Action</span>
            </div>
            {leads.map((lead) => {
              const verified = lead.status === "verified";
              const isFund = lead.requestType === "fund_request";
              // Fund requests pack the requested amount + phone into Details.
              const detailParts: string[] = [];
              if (isFund && lead.requestedAmount != null) {
                detailParts.push(`Wants ${inr(lead.requestedAmount)}`);
              }
              if (lead.phone) detailParts.push(`☎ ${lead.phone}`);
              if (lead.message) detailParts.push(lead.message);
              const details = detailParts.join("  ·  ") || "—";
              return (
                <div key={lead.id} className="data-table__row">
                  <strong title={lead.name}>{lead.name}</strong>
                  <span className="plat-admin-email" title={lead.email}>{lead.email}</span>
                  <span title={lead.organizationName || lead.company || "—"}>
                    {lead.organizationName || lead.company || "—"}
                  </span>
                  <span>
                    <StatusBadge tone={isFund ? "info" : "neutral"}>
                      {isFund ? "Fund request" : SOURCE_LABELS[lead.source] ?? "New lead"}
                    </StatusBadge>
                  </span>
                  <span className="plat-resp-msg" title={details}>
                    {details}
                  </span>
                  <span>{new Date(lead.createdAt).toLocaleDateString("en-IN")}</span>
                  <span>
                    <StatusBadge tone={verified ? "success" : "warning"}>
                      {verified ? "Verified" : "Pending"}
                    </StatusBadge>
                  </span>
                  <div className="plat-cell-actions">
                    {isFund && lead.organizationId ? (
                      <button
                        type="button"
                        className="plat-row-btn plat-row-btn--green"
                        onClick={() =>
                          openFundsModal(
                            lead.organizationId!,
                            lead.organizationName || lead.company || lead.name,
                            lead.requestedAmount
                          )
                        }
                        disabled={updateOrg.isPending}
                        title="Set this organization's wallet balance"
                      >
                        <Wallet size={13} />
                        <span>Add funds</span>
                      </button>
                    ) : null}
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

      <ConfirmDialog
        open={fundsModal !== null}
        title="Add funds to wallet"
        description={
          fundsModal
            ? `Top up the wallet for "${fundsModal.orgLabel}". This amount is ADDED to the organization's current balance.`
            : undefined
        }
        confirmLabel="Add funds"
        isLoading={updateOrg.isPending}
        onConfirm={confirmFunds}
        onCancel={() => setFundsModal(null)}
      >
        <label className="field" style={{ marginTop: 4 }}>
          {/* The org's current balance isn't available on the lead row, so the
              field is labelled as an additive top-up to avoid ambiguity with
              the old "set absolute balance" behaviour. */}
          <span>Amount to ADD (₹)</span>
          <Input
            type="number"
            min={0}
            autoFocus
            value={fundsAmount}
            onChange={(e) => setFundsAmount(e.target.value)}
            placeholder="e.g. 10000"
          />
        </label>
      </ConfirmDialog>
    </div>
  );
}
