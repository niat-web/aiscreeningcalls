import { useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, KeyRound, Webhook, ShieldCheck, Search, Trash2, Building2 } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { BrandLoader } from "@/components/ui/BrandLoader";
import { EmptyState } from "@/components/ui/EmptyState";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import {
  usePlatformApiKeys,
  usePlatformWebhooks,
  usePlatformDeleteApiKey,
  usePlatformToggleWebhook,
  usePlatformDeleteWebhook,
  type PlatformApiKeyRow,
  type PlatformWebhookRow
} from "@/hooks/usePlatform";
import { toast } from "@/components/ui/Toast";

function fmtDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

export default function PlatformApiTrackingPage() {
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  // Tab lives in the URL (/platform/api-tracking/keys|webhooks) so it can be
  // linked and survives a refresh.
  const { tab: tabParam } = useParams();
  const navigate = useNavigate();
  const tab: "keys" | "webhooks" = tabParam === "webhooks" ? "webhooks" : "keys";
  const setTab = (t: "keys" | "webhooks") => navigate(`/platform/api-tracking/${t}`);
  const [search, setSearch] = useState("");

  const keysQuery = usePlatformApiKeys();
  const hooksQuery = usePlatformWebhooks();
  const deleteKey = usePlatformDeleteApiKey();
  const toggleHook = usePlatformToggleWebhook();
  const deleteHook = usePlatformDeleteWebhook();

  const [keyToDelete, setKeyToDelete] = useState<PlatformApiKeyRow | null>(null);
  const [hookToDelete, setHookToDelete] = useState<PlatformWebhookRow | null>(null);

  // Super-admins only.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const keys = keysQuery.data?.keys ?? [];
  const hooks = hooksQuery.data?.webhooks ?? [];
  const keySummary = keysQuery.data?.summary;
  const hookSummary = hooksQuery.data?.summary;

  const filteredKeys = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return keys;
    return keys.filter(
      (k) =>
        k.name.toLowerCase().includes(q) ||
        k.organizationName.toLowerCase().includes(q) ||
        k.keyPrefix.toLowerCase().includes(q)
    );
  }, [keys, search]);

  const filteredHooks = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return hooks;
    return hooks.filter(
      (h) =>
        h.url.toLowerCase().includes(q) ||
        h.organizationName.toLowerCase().includes(q) ||
        h.events.some((e) => e.toLowerCase().includes(q))
    );
  }, [hooks, search]);

  function confirmDeleteKey() {
    if (!keyToDelete) return;
    deleteKey.mutate(keyToDelete.id, {
      onSuccess: () => {
        setKeyToDelete(null);
        toast.success("API key deleted.");
      },
      onError: () => {
        setKeyToDelete(null);
        toast.error("Failed to delete key.");
      }
    });
  }

  function confirmDeleteHook() {
    if (!hookToDelete) return;
    deleteHook.mutate(hookToDelete.id, {
      onSuccess: () => {
        setHookToDelete(null);
        toast.success("Webhook deleted.");
      },
      onError: () => {
        setHookToDelete(null);
        toast.error("Failed to delete webhook.");
      }
    });
  }

  const loading = tab === "keys" ? keysQuery.isLoading : hooksQuery.isLoading;

  return (
    <div className="page-stack page-compact apitrack-page">
      <Link to="/platform" className="back-link">
        <ArrowLeft size={15} />
        <span>Back to Platform</span>
      </Link>

      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="API Tracking"
          subtitle="Every API key and webhook across all organizations on the platform"
        />
        <span className="plat-superadmin-tag">
          <ShieldCheck size={13} />
          <span>Super-admin</span>
        </span>
      </div>

      {/* Summary stat cards */}
      <div className="ch-stats apitrack-stats">
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><KeyRound size={16} /></div>
          <div>
            <div className="ch-stat__value">{keySummary?.totalKeys ?? "—"}</div>
            <div className="ch-stat__label">Total API keys</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><KeyRound size={16} /></div>
          <div>
            <div className="ch-stat__value">{keySummary?.activeKeys ?? "—"}</div>
            <div className="ch-stat__label">Active keys</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Webhook size={16} /></div>
          <div>
            <div className="ch-stat__value">{hookSummary?.totalWebhooks ?? "—"}</div>
            <div className="ch-stat__label">Total webhooks</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><Webhook size={16} /></div>
          <div>
            <div className="ch-stat__value">{hookSummary?.activeWebhooks ?? "—"}</div>
            <div className="ch-stat__label">Live webhooks</div>
          </div>
        </div>
      </div>

      {/* Tabs + search */}
      <div className="apitrack-bar">
        <div className="apitrack-tabs" role="tablist" aria-label="API Tracking sections">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "keys"}
            className={`apitrack-tab${tab === "keys" ? " apitrack-tab--active" : ""}`}
            onClick={() => setTab("keys")}
          >
            <KeyRound size={15} /> API keys
            {keySummary ? <span className="apitrack-tab__count">{keySummary.totalKeys}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "webhooks"}
            className={`apitrack-tab${tab === "webhooks" ? " apitrack-tab--active" : ""}`}
            onClick={() => setTab("webhooks")}
          >
            <Webhook size={15} /> Webhooks
            {hookSummary ? <span className="apitrack-tab__count">{hookSummary.totalWebhooks}</span> : null}
          </button>
        </div>
        <div className="apitrack-search">
          <Search size={14} />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={tab === "keys" ? "Search key, org or prefix…" : "Search URL, org or event…"}
          />
        </div>
      </div>

      {loading ? <BrandLoader variant="inline" label="Loading" /> : null}

      {/* ── API keys table ── */}
      {!loading && tab === "keys" ? (
        filteredKeys.length === 0 ? (
          <EmptyState compact title="No API keys" description="No organization has created an API key yet." />
        ) : (
          <Card className="form-card plat-table-card">
            <div className="apitrack-table-wrap">
              <table className="apitrack-table">
                <thead>
                  <tr>
                    <th>Organization</th>
                    <th>Key name</th>
                    <th>Key</th>
                    <th>Status</th>
                    <th>Org keys</th>
                    <th>Last used</th>
                    <th>Created</th>
                    <th className="apitrack-col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredKeys.map((k) => (
                    <tr key={k.id}>
                      <td>
                        <div className="apitrack-org">
                          <span className="apitrack-org__ico"><Building2 size={13} /></span>
                          <span className="apitrack-org__name">{k.organizationName}</span>
                        </div>
                      </td>
                      <td><strong>{k.name}</strong></td>
                      <td><code className="apitrack-prefix">{k.keyPrefix}…</code></td>
                      <td>
                        <StatusBadge tone={k.active ? "success" : "danger"}>
                          {k.active ? "Active" : "Revoked"}
                        </StatusBadge>
                      </td>
                      <td className="apitrack-muted">
                        {k.orgActiveKeys} / {k.orgTotalKeys}
                      </td>
                      <td className="apitrack-muted">{fmtDate(k.lastUsedAt)}</td>
                      <td className="apitrack-muted">{fmtDate(k.createdAt)}</td>
                      <td className="apitrack-col-actions">
                        <button
                          type="button"
                          className="plat-row-btn plat-row-btn--red"
                          onClick={() => setKeyToDelete(k)}
                          title="Delete this API key"
                        >
                          <Trash2 size={13} />
                          <span>Delete</span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : null}

      {/* ── Webhooks table ── */}
      {!loading && tab === "webhooks" ? (
        filteredHooks.length === 0 ? (
          <EmptyState compact title="No webhooks" description="No organization has registered a webhook yet." />
        ) : (
          <Card className="form-card plat-table-card">
            <div className="apitrack-table-wrap">
              <table className="apitrack-table">
                <thead>
                  <tr>
                    <th>Organization</th>
                    <th>Endpoint URL</th>
                    <th>Events</th>
                    <th>Status</th>
                    <th>Org hooks</th>
                    <th>Created</th>
                    <th className="apitrack-col-actions">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHooks.map((h) => (
                    <tr key={h.id}>
                      <td>
                        <div className="apitrack-org">
                          <span className="apitrack-org__ico"><Building2 size={13} /></span>
                          <span className="apitrack-org__name">{h.organizationName}</span>
                        </div>
                      </td>
                      <td><span className="apitrack-url">{h.url}</span></td>
                      <td>
                        <div className="apitrack-events">
                          {h.events.map((e) => (
                            <span key={e} className="apitrack-event">{e}</span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <StatusBadge tone={h.isActive ? "success" : "neutral"}>
                          {h.isActive ? "Active" : "Paused"}
                        </StatusBadge>
                      </td>
                      <td className="apitrack-muted">
                        {h.orgActiveHooks} / {h.orgTotalHooks}
                      </td>
                      <td className="apitrack-muted">{fmtDate(h.createdAt)}</td>
                      <td className="apitrack-col-actions">
                        <div className="apitrack-actions">
                          <button
                            type="button"
                            className={`plat-row-btn ${h.isActive ? "" : "plat-row-btn--green"}`}
                            onClick={() =>
                              toggleHook.mutate({ hookId: h.id, isActive: !h.isActive })
                            }
                            title={h.isActive ? "Pause webhook" : "Activate webhook"}
                          >
                            <span>{h.isActive ? "Pause" : "Resume"}</span>
                          </button>
                          <button
                            type="button"
                            className="plat-row-btn plat-row-btn--red"
                            onClick={() => setHookToDelete(h)}
                            title="Delete this webhook"
                          >
                            <Trash2 size={13} />
                            <span>Delete</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        )
      ) : null}

      <ConfirmDialog
        open={Boolean(keyToDelete)}
        tone="danger"
        title={`Delete "${keyToDelete?.name}"?`}
        description={`This immediately revokes the key for ${keyToDelete?.organizationName}. Any integration using it stops working. This cannot be undone.`}
        confirmLabel="Delete key"
        cancelLabel="Cancel"
        isLoading={deleteKey.isPending}
        onConfirm={confirmDeleteKey}
        onCancel={() => setKeyToDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(hookToDelete)}
        tone="danger"
        title="Delete this webhook?"
        description={`The endpoint for ${hookToDelete?.organizationName} will no longer receive events. This cannot be undone.`}
        confirmLabel="Delete webhook"
        cancelLabel="Cancel"
        isLoading={deleteHook.isPending}
        onConfirm={confirmDeleteHook}
        onCancel={() => setHookToDelete(null)}
      />
    </div>
  );
}
