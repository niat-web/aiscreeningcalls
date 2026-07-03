import { useState } from "react";
import { Check, Copy, KeyRound, Pencil, Plus, Trash2, Webhook, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/StatusBadge";
import {
  WEBHOOK_EVENT_OPTIONS,
  useApiKeys,
  useCreateApiKey,
  useCreateWebhook,
  useDeleteApiKey,
  useDeleteWebhook,
  useRenameApiKey,
  useToggleWebhook,
  useUpdateWebhook,
  useWebhooks,
  type ApiKeyRecord,
  type WebhookRecord
} from "@/hooks/useDeveloper";
import { toast } from "@/components/ui/Toast";

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

export function DeveloperPanel() {
  const apiKeys = useApiKeys();
  const webhooks = useWebhooks();
  const createApiKey = useCreateApiKey();
  const renameApiKey = useRenameApiKey();
  const deleteApiKey = useDeleteApiKey();
  const createWebhook = useCreateWebhook();
  const updateWebhook = useUpdateWebhook();
  const toggleWebhook = useToggleWebhook();
  const deleteWebhook = useDeleteWebhook();

  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState("");
  const [freshKey, setFreshKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [keyToDelete, setKeyToDelete] = useState<ApiKeyRecord | null>(null);
  const [editingKeyId, setEditingKeyId] = useState<string | null>(null);
  const [editingKeyName, setEditingKeyName] = useState("");

  const [hookModalOpen, setHookModalOpen] = useState(false);
  const [hookUrl, setHookUrl] = useState("");
  const [hookEvents, setHookEvents] = useState<string[]>([]);
  const [editingHookId, setEditingHookId] = useState<string | null>(null);
  const [hookToDelete, setHookToDelete] = useState<WebhookRecord | null>(null);

  function handleCreateKey() {
    if (!newKeyName.trim()) {
      toast.error("Give the key a name first.");
      return;
    }
    createApiKey.mutate(newKeyName.trim(), {
      onSuccess: (data) => {
        setCreateKeyOpen(false);
        setFreshKey(data.key);
        setNewKeyName("");
        setCopied(false);
      },
      onError: () => toast.error("Failed to create API key.")
    });
  }

  function handleCopyKey() {
    if (!freshKey) return;
    void navigator.clipboard.writeText(freshKey);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function startRename(key: ApiKeyRecord) {
    setEditingKeyId(key.id);
    setEditingKeyName(key.name);
  }

  function saveRename() {
    if (!editingKeyId) return;
    if (!editingKeyName.trim()) {
      toast.error("A key name is required.");
      return;
    }
    renameApiKey.mutate(
      { keyId: editingKeyId, name: editingKeyName.trim() },
      {
        onSuccess: () => setEditingKeyId(null),
        onError: () => toast.error("Failed to rename key.")
      }
    );
  }

  function handleConfirmDeleteKey() {
    if (!keyToDelete) return;
    deleteApiKey.mutate(keyToDelete.id, {
      onSuccess: () => setKeyToDelete(null),
      onError: () => {
        setKeyToDelete(null);
        toast.error("Failed to delete key.");
      }
    });
  }

  function toggleEvent(value: string) {
    setHookEvents((prev) =>
      prev.includes(value) ? prev.filter((e) => e !== value) : [...prev, value]
    );
  }

  function resetHookForm() {
    setEditingHookId(null);
    setHookUrl("");
    setHookEvents([]);
  }

  function openAddHook() {
    resetHookForm();
    setHookModalOpen(true);
  }

  function closeHookModal() {
    resetHookForm();
    setHookModalOpen(false);
  }

  function startEditHook(hook: WebhookRecord) {
    setEditingHookId(hook.id);
    setHookUrl(hook.url);
    setHookEvents([...hook.events]);
    setHookModalOpen(true);
  }

  function handleSaveWebhook() {
    if (!/^https?:\/\//.test(hookUrl)) {
      toast.error("Enter a valid http(s) URL.");
      return;
    }
    if (hookEvents.length === 0) {
      toast.error("Select at least one event.");
      return;
    }
    if (editingHookId) {
      updateWebhook.mutate(
        { hookId: editingHookId, url: hookUrl.trim(), events: hookEvents },
        {
          onSuccess: () => closeHookModal(),
          onError: () => toast.error("Failed to update webhook.")
        }
      );
    } else {
      createWebhook.mutate(
        { url: hookUrl.trim(), events: hookEvents },
        {
          onSuccess: () => closeHookModal(),
          onError: () => toast.error("Failed to create webhook.")
        }
      );
    }
  }

  const savingHook = createWebhook.isPending || updateWebhook.isPending;

  return (
    <div className="tab-stack">
      {/* ─── API keys ──────────────────────────────────────────────── */}
      <Card className="form-card dev-card">
        <div className="dev-section__head">
          <span className="dev-section__badge"><KeyRound size={17} /></span>
          <div className="dev-section__heading">
            <h3 className="dev-section__title">API keys</h3>
            <p className="dev-section__sub">
              Programmatic access to your workspace. A key is shown once at creation — store it securely.
            </p>
          </div>
          <Button
            variant="primary"
            className="dev-section__head-action"
            onClick={() => {
              setNewKeyName("");
              setCreateKeyOpen(true);
            }}
          >
            <Plus size={14} />
            <span>Create key</span>
          </Button>
        </div>

        {apiKeys.isLoading ? (
          <p className="dev-muted">Loading keys…</p>
        ) : apiKeys.data && apiKeys.data.length > 0 ? (
          <div className="dev-list">
            {apiKeys.data.map((key) => (
              <div key={key.id} className="dev-list__row">
                {editingKeyId === key.id ? (
                  <>
                    <span className="dev-list__avatar"><KeyRound size={15} /></span>
                    <div className="dev-list__main">
                      <Input
                        value={editingKeyName}
                        autoFocus
                        onChange={(e) => setEditingKeyName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") saveRename();
                          if (e.key === "Escape") setEditingKeyId(null);
                        }}
                      />
                    </div>
                    <div className="dev-list__actions">
                      <button
                        type="button"
                        className="dev-icon-btn"
                        aria-label="Save name"
                        title="Save"
                        onClick={saveRename}
                        disabled={renameApiKey.isPending}
                      >
                        <Check size={14} />
                      </button>
                      <button
                        type="button"
                        className="dev-icon-btn"
                        aria-label="Cancel"
                        title="Cancel"
                        onClick={() => setEditingKeyId(null)}
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <span className="dev-list__avatar"><KeyRound size={15} /></span>
                    <div className="dev-list__main">
                      <strong>{key.name}</strong>
                      <code className="dev-list__prefix">{key.keyPrefix}…</code>
                    </div>
                    <div className="dev-list__meta">
                      {key.revokedAt ? (
                        <StatusBadge tone="danger">Revoked</StatusBadge>
                      ) : (
                        <StatusBadge tone="success">Active</StatusBadge>
                      )}
                      <span>Created {formatDate(key.createdAt)}</span>
                    </div>
                    <div className="dev-list__actions">
                      <button
                        type="button"
                        className="dev-icon-btn"
                        aria-label="Rename key"
                        title="Rename"
                        onClick={() => startRename(key)}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        className="dev-icon-btn dev-icon-btn--danger"
                        aria-label="Delete key"
                        title="Delete"
                        onClick={() => setKeyToDelete(key)}
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))}
          </div>
        ) : (
          <EmptyState compact title="No API keys" description="Create a key to start using the API." />
        )}
      </Card>

      {/* ─── Webhooks ──────────────────────────────────────────────── */}
      <Card className="form-card dev-card">
        <div className="dev-section__head">
          <span className="dev-section__badge"><Webhook size={17} /></span>
          <div className="dev-section__heading">
            <h3 className="dev-section__title">Webhooks</h3>
            <p className="dev-section__sub">
              Register endpoints to receive event notifications. Each request is signed with the webhook secret.
            </p>
          </div>
          <Button variant="primary" className="dev-section__head-action" onClick={openAddHook}>
            <Plus size={14} />
            <span>Add webhook</span>
          </Button>
        </div>

        {webhooks.isLoading ? (
          <p className="dev-muted">Loading webhooks…</p>
        ) : webhooks.data && webhooks.data.length > 0 ? (
          <div className="dev-list">
            {webhooks.data.map((hook) => (
              <div
                key={hook.id}
                className={`dev-list__row dev-list__row--webhook${
                  editingHookId === hook.id ? " dev-list__row--editing" : ""
                }`}
              >
                <span className="dev-list__avatar"><Webhook size={15} /></span>
                <div className="dev-list__main">
                  <strong className="dev-webhook-url">{hook.url}</strong>
                  <div className="dev-webhook-events">
                    {hook.events.map((e) => (
                      <span key={e} className="dev-webhook-event">{e}</span>
                    ))}
                  </div>
                </div>
                <div className="dev-list__meta">
                  <StatusBadge tone={hook.isActive ? "success" : "neutral"}>
                    {hook.isActive ? "Active" : "Paused"}
                  </StatusBadge>
                </div>
                <div className="dev-list__actions">
                  <button
                    type="button"
                    className="dev-icon-btn"
                    title={hook.isActive ? "Pause webhook" : "Activate webhook"}
                    onClick={() =>
                      toggleWebhook.mutate({ hookId: hook.id, isActive: !hook.isActive })
                    }
                  >
                    {hook.isActive ? "Pause" : "Resume"}
                  </button>
                  <button
                    type="button"
                    className="dev-icon-btn"
                    aria-label="Edit webhook"
                    title="Edit"
                    onClick={() => startEditHook(hook)}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    className="dev-icon-btn dev-icon-btn--danger"
                    aria-label="Delete webhook"
                    title="Delete"
                    onClick={() => setHookToDelete(hook)}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <EmptyState compact title="No webhooks" description="Add an endpoint to receive event callbacks." />
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(keyToDelete)}
        tone="danger"
        title={`Delete "${keyToDelete?.name}"?`}
        description="Any integration using this key will stop working immediately. This cannot be undone."
        confirmLabel="Delete key"
        cancelLabel="Cancel"
        isLoading={deleteApiKey.isPending}
        onConfirm={handleConfirmDeleteKey}
        onCancel={() => setKeyToDelete(null)}
      />

      <ConfirmDialog
        open={Boolean(hookToDelete)}
        tone="danger"
        title="Delete this webhook?"
        description="The endpoint will no longer receive event notifications. This cannot be undone."
        confirmLabel="Delete webhook"
        cancelLabel="Cancel"
        isLoading={deleteWebhook.isPending}
        onConfirm={() => {
          if (!hookToDelete) return;
          deleteWebhook.mutate(hookToDelete.id, {
            onSuccess: () => setHookToDelete(null),
            onError: () => {
              setHookToDelete(null);
              toast.error("Failed to delete webhook.");
            }
          });
        }}
        onCancel={() => setHookToDelete(null)}
      />

      {/* ─── Create API key modal ──────────────────────────────────── */}
      <Modal
        open={createKeyOpen}
        onClose={() => setCreateKeyOpen(false)}
        title="Create API key"
        subtitle="Give this key a name so you can recognize it later."
        width={460}
        footer={
          <>
            <Button onClick={() => setCreateKeyOpen(false)}>Cancel</Button>
            <Button variant="primary" onClick={handleCreateKey} disabled={createApiKey.isPending}>
              <Plus size={14} />
              <span>{createApiKey.isPending ? "Creating…" : "Create key"}</span>
            </Button>
          </>
        }
      >
        <label className="field">
          <span>Key name</span>
          <Input
            autoFocus
            placeholder="e.g. ATS integration"
            value={newKeyName}
            onChange={(e) => setNewKeyName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") handleCreateKey();
            }}
          />
        </label>
      </Modal>

      {/* ─── Fresh-key reveal modal (shown once) ───────────────────── */}
      <Modal
        open={Boolean(freshKey)}
        onClose={() => setFreshKey(null)}
        title="API key created"
        subtitle="Copy it now — for security it will never be shown again."
        width={560}
        footer={<Button variant="primary" onClick={() => setFreshKey(null)}>Done</Button>}
      >
        <div className="dev-fresh-key">
          <div className="dev-fresh-key__label">Your new API key</div>
          <div className="dev-fresh-key__row">
            <code>{freshKey}</code>
            <button type="button" className="dev-fresh-key__copy" onClick={handleCopyKey}>
              {copied ? <Check size={14} /> : <Copy size={14} />}
              <span>{copied ? "Copied" : "Copy"}</span>
            </button>
          </div>
        </div>
        <p className="dev-muted" style={{ marginTop: 10 }}>
          Store it in a secret manager or environment variable. If you lose it, delete this key and
          create a new one.
        </p>
      </Modal>

      {/* ─── Add / edit webhook modal ──────────────────────────────── */}
      <Modal
        open={hookModalOpen}
        onClose={closeHookModal}
        title={editingHookId ? "Edit webhook" : "Add webhook"}
        subtitle="We'll POST a signed JSON payload to this URL when the selected events happen."
        width={520}
        footer={
          <>
            <Button onClick={closeHookModal}>Cancel</Button>
            <Button variant="primary" onClick={handleSaveWebhook} disabled={savingHook}>
              <Plus size={14} />
              <span>{savingHook ? "Saving…" : editingHookId ? "Update webhook" : "Add webhook"}</span>
            </Button>
          </>
        }
      >
        <label className="field">
          <span>Endpoint URL</span>
          <Input
            placeholder="https://your-app.com/webhooks/ai-callagent"
            value={hookUrl}
            onChange={(e) => setHookUrl(e.target.value)}
          />
        </label>
        <div className="field">
          <span>Events</span>
          <div className="dev-event-picker">
            {WEBHOOK_EVENT_OPTIONS.map((opt) => (
              <button
                type="button"
                key={opt.value}
                className="dev-event-chip"
                data-on={hookEvents.includes(opt.value)}
                onClick={() => toggleEvent(opt.value)}
              >
                {hookEvents.includes(opt.value) ? <Check size={12} /> : null}
                <span>{opt.label}</span>
              </button>
            ))}
          </div>
        </div>
      </Modal>
    </div>
  );
}
