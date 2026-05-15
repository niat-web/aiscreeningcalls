import { useMemo, useState } from "react";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Skeleton } from "@/components/ui/Skeleton";
import { useAuditLog } from "@/hooks/useAudit";

function methodTone(method: string): string {
  switch (method) {
    case "POST": return "audit-method--post";
    case "PATCH":
    case "PUT": return "audit-method--patch";
    case "DELETE": return "audit-method--delete";
    default: return "audit-method--other";
  }
}

function formatWhen(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

export function AuditLogPanel() {
  const { data: events = [], isLoading } = useAuditLog();
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return events;
    return events.filter(
      (e) =>
        e.action.toLowerCase().includes(q) ||
        e.userEmail.toLowerCase().includes(q) ||
        e.path.toLowerCase().includes(q)
    );
  }, [events, query]);

  return (
    <div className="tab-stack">
      <Card className="form-card">
        <div className="audit-head">
          <div>
            <h3 className="audit-head__title">Audit log</h3>
            <p className="audit-head__sub">
              Every create, update, and delete action across the workspace. Showing the 200 most recent events.
            </p>
          </div>
          <Input
            placeholder="Search action, user, or path…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ maxWidth: 280 }}
          />
        </div>

        {isLoading ? (
          <div className="skeleton-stack" style={{ marginTop: 14 }}>
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="skeleton-row" style={{ paddingBlock: 6 }}>
                <Skeleton width={150} height={12} />
                <Skeleton width={120} height={12} />
                <Skeleton width={60} height={16} radius={999} />
                <Skeleton width={110} height={12} />
              </div>
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            compact
            title={query ? "No matching events" : "No audit events yet"}
            description={
              query
                ? "Try a different search term."
                : "Actions taken in the workspace will appear here as they happen."
            }
          />
        ) : (
          <div className="audit-table">
            <div className="audit-table__head">
              <span>Action</span>
              <span>User</span>
              <span>Method</span>
              <span>Status</span>
              <span>When</span>
            </div>
            {filtered.map((e) => (
              <div key={e.id} className="audit-table__row">
                <span className="audit-table__action">
                  {e.action}
                  <small>{e.path}</small>
                </span>
                <span className="audit-table__user">
                  {e.userEmail}
                  <small>{e.userRole}</small>
                </span>
                <span>
                  <span className={`audit-method ${methodTone(e.method)}`}>{e.method}</span>
                </span>
                <span className="audit-table__status" data-ok={e.statusCode < 300}>
                  {e.statusCode}
                </span>
                <span className="audit-table__when">{formatWhen(e.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
