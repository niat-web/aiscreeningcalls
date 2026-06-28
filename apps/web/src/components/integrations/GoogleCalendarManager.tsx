import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Trash2, Star, Save, X, Edit2, PlugZap, BookOpen } from "lucide-react";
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
  useTestIntegration,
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

// Showcase-only providers (UI placeholders, no backend yet). They communicate
// the integrations roadmap; each renders a disabled "Coming soon" card with the
// provider's REAL brand logo.
const COMING_SOON: { name: string; Logo: () => JSX.Element }[] = [
  { name: "Google Sheets", Logo: GoogleSheetsIcon },
  { name: "Slack", Logo: SlackIcon },
  { name: "Salesforce", Logo: SalesforceIcon },
  { name: "HubSpot", Logo: HubSpotIcon },
  { name: "Zapier", Logo: ZapierIcon },
  { name: "WhatsApp", Logo: WhatsAppIcon },
  { name: "Zoom", Logo: ZoomIcon },
  { name: "Microsoft Teams", Logo: TeamsIcon }
];

export function GoogleCalendarManager() {
  const { data: credentials = [], isLoading } = useIntegrations("google_calendar");
  const createMutation = useCreateIntegration();
  const deleteMutation = useDeleteIntegration();
  const setDefaultMutation = useSetDefaultIntegration();
  const testMutation = useTestIntegration();
  const navigate = useNavigate();
  const [testingId, setTestingId] = useState<string | null>(null);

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

  async function handleTest(credential: IntegrationCredential) {
    const hostEmail = window.prompt(
      "Test this account against which host email?\n(A user in your Workspace, e.g. recruiter@nxtwave.in)"
    );
    if (!hostEmail || !hostEmail.trim()) return;
    setTestingId(credential.id);
    try {
      const result = await testMutation.mutateAsync({ id: credential.id, hostEmail: hostEmail.trim() });
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    } catch (err) {
      const error = err as { response?: { data?: { message?: string } } };
      toast.error(error.response?.data?.message || "Connection test failed.");
    } finally {
      setTestingId(null);
    }
  }

  const count = credentials.length;

  return (
    <>
      {/* 3-column grid of compact provider cards. */}
      <div className="int-grid3">
        {/* Google Calendar (functional) */}
        <div className="int-tile">
          <span className="int-tile__logo">
            <GoogleCalendarIcon />
          </span>
          <span className="int-tile__name">Google Calendar</span>
          {count > 0 && <span className="int-tile__badge">{count} connected</span>}
          <button type="button" className="int-tile__add" onClick={startNew} title="Add account">
            <Plus size={15} />
            <span>Add</span>
          </button>
        </div>

        {/* Showcase-only providers (UI placeholders, no backend yet) — real logos. */}
        {COMING_SOON.map(({ name, Logo }) => (
          <div className="int-tile int-tile--soon" key={name}>
            <span className="int-tile__logo">
              <Logo />
            </span>
            <span className="int-tile__name">{name}</span>
            <span className="int-tile__soon">Soon</span>
            <button type="button" className="int-tile__add int-tile__add--disabled" disabled title="Coming soon">
              <Plus size={15} />
              <span>Connect</span>
            </button>
          </div>
        ))}
      </div>

      {/* Connected Google Calendar accounts (full-width list below the grid) */}
      {!isLoading && count > 0 && (
        <div className="int-accounts-block">
          <div className="int-accounts-block__title">Connected Google Calendar accounts</div>
          <div className="int-accounts">
            {credentials.map((cred) => (
              <div key={cred.id} className="int-account">
                <div className="int-account__info">
                  <span className="int-account__name">
                    {cred.name}
                    {cred.isDefault && <span className="int-account__default">Default</span>}
                    {typeof cred.agentsUsing === "number" && cred.agentsUsing > 0 && (
                      <span className="int-account__usage">· {cred.agentsUsing} agent{cred.agentsUsing === 1 ? "" : "s"}</span>
                    )}
                  </span>
                  <span className="int-account__email">{cred.serviceAccountEmail || "(service account)"}</span>
                </div>
                <div className="int-account__actions">
                  <button type="button" className="int-icon-btn" title="Test connection" disabled={testingId === cred.id} onClick={() => handleTest(cred)}>
                    <PlugZap size={14} />
                  </button>
                  {!cred.isDefault && (
                    <button type="button" className="int-icon-btn" title="Set as default" onClick={() => handleSetDefault(cred)}>
                      <Star size={14} />
                    </button>
                  )}
                  <button type="button" className="int-icon-btn" title="Edit" onClick={() => startEdit(cred)}>
                    <Edit2 size={14} />
                  </button>
                  <button type="button" className="int-icon-btn int-icon-btn--danger" title="Delete" onClick={() => handleDelete(cred)}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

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

            <button
              type="button"
              className="int-help-link"
              onClick={() => navigate("/documentation/integrations/google-calendar")}
            >
              <BookOpen size={14} />
              <span>See how to set up and get the credentials</span>
            </button>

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
    </>
  );
}

/* ── Real provider brand logos (inline SVG, brand-accurate, no asset deps) ── */

function GoogleSheetsIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#0F9D58" d="M29 4H13a3 3 0 0 0-3 3v34a3 3 0 0 0 3 3h22a3 3 0 0 0 3-3V13l-9-9z" />
      <path fill="#fff" fillOpacity="0.3" d="M29 4l9 9h-9V4z" />
      <path fill="#fff" d="M18 21h12v3h-12v-3zm0 5h12v3h-12v-3zm0 5h12v3h-12v-3z" />
      <path fill="#fff" d="M22 21h2v12h-2V21z" opacity="0" />
      <path fill="#F1F1F1" d="M17 20h14v14H17V20zm2 2v3h4v-3h-4zm6 0v3h4v-3h-4zm-6 5v3h4v-3h-4zm6 0v3h4v-3h-4zm-6 5v2h4v-2h-4zm6 0v2h4v-2h-4z" />
    </svg>
  );
}

function SlackIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#36C5F0" d="M5.04 15.17a2.52 2.52 0 1 1-2.52-2.52h2.52v2.52z" />
      <path fill="#36C5F0" d="M6.31 15.17a2.52 2.52 0 0 1 5.04 0v6.31a2.52 2.52 0 1 1-5.04 0v-6.31z" />
      <path fill="#2EB67D" d="M8.83 5.04a2.52 2.52 0 1 1 2.52-2.52v2.52H8.83z" />
      <path fill="#2EB67D" d="M8.83 6.31a2.52 2.52 0 0 1 0 5.04H2.52a2.52 2.52 0 1 1 0-5.04h6.31z" />
      <path fill="#ECB22E" d="M18.96 8.83a2.52 2.52 0 1 1 2.52 2.52h-2.52V8.83z" />
      <path fill="#ECB22E" d="M17.69 8.83a2.52 2.52 0 0 1-5.04 0V2.52a2.52 2.52 0 1 1 5.04 0v6.31z" />
      <path fill="#E01E5A" d="M15.17 18.96a2.52 2.52 0 1 1-2.52 2.52v-2.52h2.52z" />
      <path fill="#E01E5A" d="M15.17 17.69a2.52 2.52 0 0 1 0-5.04h6.31a2.52 2.52 0 1 1 0 5.04h-6.31z" />
    </svg>
  );
}

function SalesforceIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 48 32" aria-hidden="true">
      <path
        fill="#00A1E0"
        d="M20 6.3a7 7 0 0 1 11.7 1.4 8.6 8.6 0 0 1 3.5-.75 8.75 8.75 0 0 1 .3 17.5c-.3 0-.6 0-.9-.05a6.35 6.35 0 0 1-8.3 2.6 7.25 7.25 0 0 1-13.46-.32 6.6 6.6 0 0 1-1.37.14A6.75 6.75 0 0 1 8 14.1a7.77 7.77 0 0 1 12-7.8z"
      />
    </svg>
  );
}

function HubSpotIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#FF7A59"
        d="M17.5 8.2V5.7a1.9 1.9 0 1 0-1.6 0V8.2a5.6 5.6 0 0 0-2.6 1.15L6.6 4.6a2.1 2.1 0 1 0-1 1.3l6.6 4.7a5.5 5.5 0 0 0 .1 6.3l-2 2a1.8 1.8 0 1 0 1.2 1.2l2-2a5.5 5.5 0 1 0 4-9.1zm-1.1 8.3a2.8 2.8 0 1 1 0-5.6 2.8 2.8 0 0 1 0 5.6z"
      />
    </svg>
  );
}

function ZapierIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#FF4A00"
        d="M15 12a8.9 8.9 0 0 1-.6 3.2 8.9 8.9 0 0 1-3.2.6h-.4a8.9 8.9 0 0 1-3.2-.6A8.9 8.9 0 0 1 7 12.2v-.4a8.9 8.9 0 0 1 .6-3.2A8.9 8.9 0 0 1 10.8 8h.4a8.9 8.9 0 0 1 3.2.6A8.9 8.9 0 0 1 15 11.8v.2zM23 9.9h-6.3l4.5-4.5-1.6-1.6L15 8.3V2h-2.2v6.3L8.3 3.8 6.7 5.4l4.5 4.5H5v2.2h6.2l-4.5 4.5 1.6 1.6 4.5-4.5V20H15v-6.3l4.5 4.5 1.6-1.6-4.5-4.5H23V9.9z"
      />
    </svg>
  );
}

function WhatsAppIcon() {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#25D366"
        d="M12 2a10 10 0 0 0-8.6 15l-1.4 5 5.1-1.3A10 10 0 1 0 12 2z"
      />
      <path
        fill="#fff"
        d="M9.1 7.3c-.2-.5-.4-.5-.6-.5h-.5c-.2 0-.5.1-.7.3-.3.3-1 .9-1 2.3s1 2.7 1.2 2.9c.1.2 2 3.1 4.9 4.2 2.4 1 2.9.8 3.4.7.5 0 1.6-.6 1.8-1.3.2-.6.2-1.2.2-1.3-.1-.1-.2-.2-.5-.3l-1.8-.9c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.6-.2-1.6-.6-2.5-1.5-.7-.6-1.2-1.4-1.3-1.6-.1-.2 0-.4.1-.5l.4-.5c.1-.2.2-.3.2-.5.1-.2 0-.3 0-.5l-.7-1.7z"
      />
    </svg>
  );
}

function ZoomIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#2D8CFF" />
      <path fill="#fff" d="M7 9.4c0-.5.4-.9.9-.9h4.7c1 0 1.9.8 1.9 1.9v4.2c0 .5-.4.9-.9.9H8.9c-1 0-1.9-.8-1.9-1.9V9.4zm9 .8l2.3-1.6c.3-.2.7 0 .7.4v6c0 .4-.4.6-.7.4L16 13.8v-3.6z" />
    </svg>
  );
}

function TeamsIcon() {
  return (
    <svg width="23" height="23" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#5059C9" d="M16.5 9h4.2c.4 0 .8.4.8.8v4.6a3.3 3.3 0 0 1-6.6 0V9.8c0-.4.4-.8.8-.8z" />
      <circle cx="18.5" cy="5.3" r="2.1" fill="#5059C9" />
      <circle cx="11.5" cy="4.7" r="2.7" fill="#7B83EB" />
      <path fill="#7B83EB" d="M5.3 8h10c.6 0 1 .4 1 1v6.4a4.5 4.5 0 0 1-9 .1V9c0-.6.4-1 1-1z" opacity="0" />
      <path fill="#7B83EB" d="M14.7 9.2c.5 0 .8.4.8.8v5.5a4.5 4.5 0 1 1-9 0V10c0-.4.4-.8.8-.8h7.4z" />
      <path fill="#fff" d="M8.1 11.3h5.2v1.2H11.3v5h-1.4v-5H8.1v-1.2z" />
    </svg>
  );
}

/** Google Calendar wordmark/icon (inline SVG, no asset dependency). */
function GoogleCalendarIcon() {
  return (
    <svg width="26" height="26" viewBox="0 0 48 48" aria-hidden="true">
      <rect x="9" y="9" width="30" height="30" rx="3" fill="#fff" />
      <path fill="#4285F4" d="M33 9h3a3 3 0 0 1 3 3v3h-9V9h0z" />
      <path fill="#1967D2" d="M39 33v3a3 3 0 0 1-3 3h-3v-6h6z" />
      <path fill="#188038" d="M9 33h6v6h-3a3 3 0 0 1-3-3v-3z" />
      <path fill="#34A853" d="M39 15v18h-6V15h6z" />
      <path fill="#4285F4" d="M15 33h18v6H15v-6z" />
      <path fill="#FBBC04" d="M9 15h6v18H9V15z" />
      <path fill="#1A73E8" d="M15 9h18v6H15V9z" />
      <text x="24" y="30" fontSize="13" fontWeight="700" fill="#4285F4" textAnchor="middle" fontFamily="Arial, sans-serif">31</text>
    </svg>
  );
}
