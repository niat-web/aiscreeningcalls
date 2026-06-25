import { useState } from "react";
import { Plus, Trash2, Star, Save, X, Edit2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { Textarea } from "@/components/ui/Textarea";
import {
  useIntegrations,
  useCreateIntegration,
  useUpdateIntegration,
  useDeleteIntegration,
  useSetDefaultIntegration,
  type IntegrationCredential
} from "@/hooks/useIntegrations";
import { toast } from "@/components/ui/Toast";

interface FormData {
  name: string;
  serviceAccountJson: string;
  isDefault: boolean;
}

const EMPTY_FORM: FormData = {
  name: "",
  serviceAccountJson: "",
  isDefault: false
};

export function GoogleCalendarManager() {
  const { data: credentials = [], isLoading } = useIntegrations("google_calendar");
  const createMutation = useCreateIntegration();
  const deleteMutation = useDeleteIntegration();
  const setDefaultMutation = useSetDefaultIntegration();

  const [editingForm, setEditingForm] = useState<FormData | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);

  const updateMutation = useUpdateIntegration(editingId ?? "");

  function startNew() {
    setEditingForm({ ...EMPTY_FORM });
    setEditingId(null);
  }

  function startEdit(credential: IntegrationCredential) {
    // Never hydrate the secret JSON into the form — it's never returned by the
    // API. Leaving it blank means "keep existing" on save.
    setEditingForm({ name: credential.name, serviceAccountJson: "", isDefault: credential.isDefault });
    setEditingId(credential.id);
  }

  function cancelEdit() {
    setEditingForm(null);
    setEditingId(null);
  }

  async function handleSave() {
    if (!editingForm) return;
    if (!editingForm.name.trim()) {
      toast.error("Please enter a name.");
      return;
    }
    if (!editingId && !editingForm.serviceAccountJson.trim()) {
      toast.error("Paste the service account JSON.");
      return;
    }

    try {
      if (editingId) {
        const payload: Record<string, unknown> = {
          name: editingForm.name,
          isDefault: editingForm.isDefault
        };
        if (editingForm.serviceAccountJson.trim()) payload.serviceAccountJson = editingForm.serviceAccountJson;
        await updateMutation.mutateAsync(payload);
      } else {
        await createMutation.mutateAsync({
          provider: "google_calendar",
          name: editingForm.name,
          serviceAccountJson: editingForm.serviceAccountJson,
          isDefault: editingForm.isDefault
        });
      }
      cancelEdit();
    } catch (err) {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Failed to save credential.");
    }
  }

  async function handleDelete(credential: IntegrationCredential) {
    if (!window.confirm(`Delete Google Calendar account "${credential.name}"?`)) return;
    try {
      await deleteMutation.mutateAsync(credential.id);
    } catch (err) {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Failed to delete credential.");
    }
  }

  async function handleSetDefault(credential: IntegrationCredential) {
    try {
      await setDefaultMutation.mutateAsync(credential.id);
    } catch {
      toast.error("Failed to set as default.");
    }
  }

  if (isLoading) return <div>Loading integrations...</div>;

  return (
    <div className="tab-stack">
      <Card className="form-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
          <div>
            <div className="section-title" style={{ marginBottom: 2 }}>Google Calendar</div>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
              Add one or more Google service accounts. Each is used to auto-create interview events
              (with a Meet link) on a host's Workspace calendar (@nxtwave.in / @nxtwave.co.in).
            </div>
          </div>
          <Button variant="primary" onClick={startNew} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <Plus size={14} />
            <span>Add Account</span>
          </Button>
        </div>

        {credentials.length === 0 ? (
          <div style={{ padding: "20px", textAlign: "center", color: "var(--text-muted)", fontSize: 14 }}>
            No Google Calendar accounts added yet. Click "Add Account" to connect one.
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {credentials.map((cred) => (
              <div
                key={cred.id}
                style={{
                  padding: 12,
                  border: "1px solid #e2e8f0",
                  borderRadius: 8,
                  background: cred.isDefault ? "var(--blue-soft)" : "var(--slate-soft)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center"
                }}
              >
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <strong>{cred.name}</strong>
                    {cred.isDefault && (
                      <span style={{ fontSize: 11, background: "#0ea5e9", color: "white", padding: "2px 8px", borderRadius: 10 }}>
                        DEFAULT
                      </span>
                    )}
                  </div>
                  <div style={{ fontSize: 12, color: "var(--text-muted)", marginTop: 4 }}>
                    {cred.serviceAccountEmail || "(service account)"}
                    {cred.projectId && ` · Project: ${cred.projectId}`}
                  </div>
                </div>
                <div style={{ display: "flex", gap: 6 }}>
                  {!cred.isDefault && (
                    <Button onClick={() => handleSetDefault(cred)} style={{ padding: "4px 8px" }} title="Set as default">
                      <Star size={14} />
                    </Button>
                  )}
                  <Button onClick={() => startEdit(cred)} style={{ padding: "4px 8px" }} title="Edit">
                    <Edit2 size={14} />
                  </Button>
                  <Button onClick={() => handleDelete(cred)} style={{ padding: "4px 8px" }} title="Delete">
                    <Trash2 size={14} />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}

        <p className="helper-text" style={{ marginTop: 12 }}>
          One-time setup: in Google Cloud create a service account &amp; download its JSON key, then in
          the Google Workspace Admin console authorize that service account's Client ID for
          domain-wide delegation with scope <code>https://www.googleapis.com/auth/calendar.events</code>.
          The host email you set on an agent must be a user in that Workspace domain.
        </p>
      </Card>

      {/* Edit/Create modal */}
      {editingForm && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.5)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000
          }}
          onClick={cancelEdit}
        >
          <Card
            className="form-card"
            style={{ maxWidth: 640, width: "90%", maxHeight: "85vh", overflow: "auto" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div className="section-title" style={{ marginBottom: 0 }}>
                {editingId ? "Edit" : "Add"} Google Calendar Account
              </div>
              <Button onClick={cancelEdit} style={{ padding: "4px 8px" }}>
                <X size={14} />
              </Button>
            </div>

            <div className="form-grid">
              <label className="field">
                <span>Account Label *</span>
                <Input
                  value={editingForm.name}
                  onChange={(e) => setEditingForm({ ...editingForm, name: e.target.value })}
                  placeholder="e.g., NxtWave Workspace, nxtwave.co.in"
                />
              </label>

              <label className="field">
                <span>Service Account JSON {editingId ? "" : "*"}</span>
                <Textarea
                  value={editingForm.serviceAccountJson}
                  rows={10}
                  onChange={(e) => setEditingForm({ ...editingForm, serviceAccountJson: e.target.value })}
                  placeholder={
                    editingId
                      ? "Leave blank to keep existing key"
                      : '{ "type": "service_account", "project_id": "...", "client_email": "...", "private_key": "-----BEGIN PRIVATE KEY-----\\n..." }'
                  }
                />
              </label>

              <label className="field" style={{ display: "flex", flexDirection: "row", alignItems: "center", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={editingForm.isDefault}
                  onChange={(e) => setEditingForm({ ...editingForm, isDefault: e.target.checked })}
                />
                <span>Set as default Google Calendar account</span>
              </label>
            </div>

            <div style={{ display: "flex", gap: 8, marginTop: 20, justifyContent: "flex-end" }}>
              <Button onClick={cancelEdit}>Cancel</Button>
              <Button
                variant="primary"
                onClick={handleSave}
                disabled={createMutation.isPending || updateMutation.isPending}
                style={{ display: "flex", alignItems: "center", gap: 6 }}
              >
                <Save size={14} />
                <span>{createMutation.isPending || updateMutation.isPending ? "Saving..." : "Save"}</span>
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
