import { useState } from "react";
import { Grid3x3, Trash2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toast";
import { useClearKeypadSuppression, useKeypadResponses, useKeypadSuppressions } from "@/hooks/useKeypad";

const ACTION_LABELS: Record<string, string> = {
  snooze: "Snooze",
  transfer: "Transfer",
  optout: "Opt-out",
  record: "Response",
  repeat: "Repeat",
  hangup: "Hang up"
};

const th: React.CSSProperties = {
  textAlign: "left",
  fontSize: 11,
  textTransform: "uppercase",
  letterSpacing: "0.06em",
  color: "var(--text-muted)",
  padding: "10px 14px",
  borderBottom: "1px solid var(--card-border)",
  whiteSpace: "nowrap"
};
const td: React.CSSProperties = {
  padding: "12px 14px",
  fontSize: 13.5,
  color: "var(--text-primary)",
  borderBottom: "1px solid var(--card-border)"
};

function dateLabel(iso: string) {
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}

function expiryLabel(iso: string | null) {
  if (!iso) return "Permanent";
  const minutes = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 60_000));
  if (minutes < 60) return `${minutes} min left`;
  return `${Math.floor(minutes / 60)} hr ${minutes % 60} min left`;
}

function ActionPill({ action }: { action: string }) {
  return (
    <span className="status-badge status-badge--neutral">
      {ACTION_LABELS[action] ?? action}
    </span>
  );
}

export default function KeypadActivityPage() {
  const [tab, setTab] = useState<"responses" | "suppressions">("responses");
  const responses = useKeypadResponses();
  const suppressions = useKeypadSuppressions();
  const clearSuppression = useClearKeypadSuppression();

  function clear(id: string, phone: string) {
    clearSuppression.mutate(id, {
      onSuccess: () => toast.success(`Calls to ${phone} can resume.`),
      onError: () => toast.error("Unable to clear that suppression.")
    });
  }

  return (
    <div className="page-stack page-compact">
      <PageHeader
        title="Keypad activity"
        subtitle="Review DTMF responses and numbers that are currently snoozed or opted out."
      />

      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" className={`btn ${tab === "responses" ? "btn--primary" : "btn--ghost"}`} onClick={() => setTab("responses")}>
          Responses{responses.data ? ` (${responses.data.total})` : ""}
        </button>
        <button type="button" className={`btn ${tab === "suppressions" ? "btn--primary" : "btn--ghost"}`} onClick={() => setTab("suppressions")}>
          Snoozed / opted-out{suppressions.data ? ` (${suppressions.data.length})` : ""}
        </button>
      </div>

      {tab === "responses" && responses.data && Object.keys(responses.data.summary).length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {Object.entries(responses.data.summary).map(([action, count]) => (
            <span key={action} style={{ padding: "7px 11px", border: "1px solid var(--card-border)", borderRadius: 9 }}>
              {ACTION_LABELS[action] ?? action}: <strong>{count}</strong>
            </span>
          ))}
        </div>
      ) : null}

      <Card className="form-card" style={{ padding: 0, overflow: "hidden" }}>
        <div style={{ overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 620 }}>
            <thead>
              {tab === "responses" ? (
                <tr><th style={th}>Phone</th><th style={th}>Key</th><th style={th}>Action</th><th style={th}>Detail</th><th style={th}>When</th></tr>
              ) : (
                <tr><th style={th}>Phone</th><th style={th}>Type</th><th style={th}>Status</th><th style={th}>Since</th><th style={th}>Action</th></tr>
              )}
            </thead>
            <tbody>
              {tab === "responses" ? (
                responses.isLoading ? <tr><td style={td} colSpan={5}>Loading…</td></tr> :
                !responses.data?.rows.length ? <tr><td style={td} colSpan={5}>No keypad responses yet.</td></tr> :
                responses.data.rows.map((row) => (
                  <tr key={row.id}>
                    <td style={td}>{row.phone || "—"}</td><td style={td}><strong>{row.digit}</strong></td>
                    <td style={td}><ActionPill action={row.action} /></td><td style={td}>{row.label || "—"}</td>
                    <td style={td}>{dateLabel(row.createdAt)}</td>
                  </tr>
                ))
              ) : (
                suppressions.isLoading ? <tr><td style={td} colSpan={5}>Loading…</td></tr> :
                !suppressions.data?.length ? <tr><td style={td} colSpan={5}>No active snoozes or opt-outs.</td></tr> :
                suppressions.data.map((row) => (
                  <tr key={row.id}>
                    <td style={td}>{row.phone}</td><td style={td}><ActionPill action={row.reason} /></td>
                    <td style={td}>{expiryLabel(row.expiresAt)}</td><td style={td}>{dateLabel(row.createdAt)}</td>
                    <td style={td}>
                      <button type="button" className="btn btn--ghost" disabled={clearSuppression.isPending} onClick={() => clear(row.id, row.phone)}>
                        <Trash2 size={14} /> Clear
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <p style={{ display: "flex", alignItems: "center", gap: 8, color: "var(--text-muted)", fontSize: 12 }}>
        <Grid3x3 size={14} /> Clearing a suppression permits future calls to that number immediately.
      </p>
    </div>
  );
}
