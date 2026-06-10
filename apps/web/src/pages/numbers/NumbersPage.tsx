import { useEffect, useMemo, useState } from "react";
import { Plus, Trash2, Phone, Wifi, X, Pencil } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { ListSearch } from "@/components/ui/ListSearch";
import { Select } from "@/components/ui/Select";
import { Toggle } from "@/components/ui/Toggle";
import { PageHeader } from "@/components/ui/PageHeader";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { useNumbers, useCreateNumber, useDeleteNumber, useUpdateNumber } from "@/hooks/useNumbers";
import { useAgents } from "@/hooks/useAgents";
import { toast } from "@/components/ui/Toast";
import type { NumberRecord } from "@/types";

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

export default function NumbersPage() {
  const { data: numbers = [], isLoading } = useNumbers();
  const { data: agents = [] } = useAgents();
  const createNumber = useCreateNumber();
  const updateNumber = useUpdateNumber();
  const deleteNumber = useDeleteNumber();

  const [showForm, setShowForm] = useState(false);
  const [phoneNumber, setPhoneNumber] = useState("");
  const [provider, setProvider] = useState("plivo");
  const [label, setLabel] = useState("");

  // Client-side search across phoneNumber + label + assignedAgentName.
  const [searchQuery, setSearchQuery] = useState("");
  const filteredNumbers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return numbers;
    return numbers.filter((n) => {
      const haystack = `${n.phoneNumber} ${n.label ?? ""} ${n.assignedAgentName ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [numbers, searchQuery]);

  // Delete-confirmation state (in-app ConfirmDialog instead of window.confirm).
  const [pendingDelete, setPendingDelete] = useState<NumberRecord | null>(null);

  // Edit-modal state
  const [editing, setEditing] = useState<NumberRecord | null>(null);
  const [eLabel, setELabel] = useState("");
  const [ePhone, setEPhone] = useState("");
  const [eAssignedAgentId, setEAssignedAgentId] = useState("");
  const [eIsActive, setEIsActive] = useState(true);
  const [eIsDefaultOutbound, setEIsDefaultOutbound] = useState(false);

  useEffect(() => {
    if (!editing) return;
    setELabel(editing.label ?? "");
    setEPhone(editing.phoneNumber);
    setEAssignedAgentId(editing.assignedAgentId ?? "");
    setEIsActive(editing.isActive);
    setEIsDefaultOutbound(editing.isDefaultOutbound);
  }, [editing]);

  const activeCount = numbers.filter((n) => n.isActive).length;

  function handleAdd() {
    if (!phoneNumber.trim()) { toast.error("Phone number is required."); return; }
    createNumber.mutate(
      { phoneNumber: phoneNumber.trim(), provider, label: label.trim() || undefined },
      {
        onSuccess: () => { setPhoneNumber(""); setProvider("plivo"); setLabel(""); setShowForm(false); },
        onError: (err) => { toast.error(getErrorMessage(err, "Failed to add phone number.")); }
      }
    );
  }

  function handleConfirmDelete() {
    if (!pendingDelete) return;
    deleteNumber.mutate(pendingDelete.id, {
      onSuccess: () => setPendingDelete(null),
      onError: (err) => {
        setPendingDelete(null);
        toast.error(getErrorMessage(err, "Failed to delete number."));
      }
    });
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

  return (
    <div className="page-stack page-compact">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title="Phone Numbers" subtitle="Manage your outbound caller IDs" />
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          {numbers.length > 0 ? (
            <ListSearch
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search by phone, label, or agent..."
              width={280}
            />
          ) : null}
          <Button variant="primary" onClick={() => setShowForm(!showForm)}>
            {showForm ? <><X size={14} /> Cancel</> : <><Plus size={14} /> Add Number</>}
          </Button>
        </div>
      </div>

      {/* Stats */}
      <div className="ch-stats" style={{ gridTemplateColumns: "repeat(3, 1fr)" }}>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Phone size={16} /></div>
          <div><div className="ch-stat__value">{numbers.length}</div><div className="ch-stat__label">Total Numbers</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><Wifi size={16} /></div>
          <div><div className="ch-stat__value">{activeCount}</div><div className="ch-stat__label">Active</div></div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><Phone size={16} /></div>
          <div><div className="ch-stat__value">{numbers.length - activeCount}</div><div className="ch-stat__label">Inactive</div></div>
        </div>
      </div>

      {/* Add form */}
      {showForm && (
        <Card className="form-card">
          <div className="form-grid form-grid--3" style={{ alignItems: "end" }}>
            <label className="field">
              <span>Phone Number</span>
              <Input placeholder="+918031149337" value={phoneNumber} onChange={(e) => setPhoneNumber(e.target.value)} />
            </label>
            <label className="field">
              <span>Provider</span>
              <Select value={provider} onChange={(e) => setProvider(e.target.value)}>
                <option value="plivo">Plivo</option>
              </Select>
            </label>
            <label className="field">
              <span>Label (optional)</span>
              <Input placeholder="e.g. Main Line" value={label} onChange={(e) => setLabel(e.target.value)} />
            </label>
          </div>
          <div className="actions-inline actions-inline--end" style={{ marginTop: 12 }}>
            <Button variant="primary" onClick={handleAdd} disabled={createNumber.isPending}>
              {createNumber.isPending ? "Adding..." : "Add Number"}
            </Button>
          </div>
        </Card>
      )}

      {isLoading ? <Card className="form-card">Loading...</Card> : null}

      {/* Numbers list as cards */}
      {!isLoading && numbers.length === 0 && !showForm ? (
        <Card className="form-card" style={{ textAlign: "center", padding: "48px 20px", color: "var(--text-muted)" }}>
          No phone numbers yet. Click "Add Number" to get started.
        </Card>
      ) : null}

      {!isLoading && numbers.length > 0 && filteredNumbers.length === 0 ? (
        <Card className="form-card" style={{ textAlign: "center", padding: "32px 20px", color: "var(--text-muted)" }}>
          No numbers match "{searchQuery}".
        </Card>
      ) : null}

      {!isLoading && filteredNumbers.length > 0 ? (
        <Card className="form-card table-card">
          <div className="data-table data-table--numbers">
            <div className="data-table__head">
              <span>Phone Number</span>
              <span>Label</span>
              <span>Provider</span>
              <span>Assigned Agent</span>
              <span>Status</span>
              <span className="plat-cell-actions plat-cell-actions--head">Actions</span>
            </div>
            {filteredNumbers.map((number) => (
              <div key={number.id} className="data-table__row">
                <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                  <strong>{number.phoneNumber}</strong>
                  {number.isDefaultOutbound ? (
                    <span style={{ color: "#6366f1", fontWeight: 600, fontSize: 12 }}>Default outbound</span>
                  ) : null}
                </div>
                <span style={{ color: number.label ? "var(--text-primary)" : "var(--text-muted)" }}>
                  {number.label || "—"}
                </span>
                <span style={{ textTransform: "capitalize" }}>{number.provider}</span>
                <span style={{ color: number.assignedAgentName ? "var(--text-primary)" : "var(--text-muted)" }}>
                  {number.assignedAgentName || "Not linked"}
                </span>
                <span>
                  <StatusBadge tone={number.isActive ? "success" : "neutral"}>
                    {number.isActive ? "Active" : "Inactive"}
                  </StatusBadge>
                </span>
                <div className="plat-cell-actions">
                  <button
                    type="button"
                    className="plat-row-btn"
                    onClick={() => setEditing(number)}
                    title="Edit number"
                  >
                    <Pencil size={13} />
                    <span>Edit</span>
                  </button>
                  <button
                    type="button"
                    className="plat-row-btn plat-row-btn--red"
                    onClick={() => setPendingDelete(number)}
                    disabled={deleteNumber.isPending}
                    title="Delete number"
                  >
                    <Trash2 size={13} />
                    <span>Delete</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        tone="danger"
        title={`Delete ${pendingDelete?.phoneNumber ?? "this number"}?`}
        description="This removes the number from your outbound caller IDs. This cannot be undone."
        confirmLabel="Delete number"
        cancelLabel="Cancel"
        isLoading={deleteNumber.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      {/* Edit modal */}
      {editing ? (
        <div style={modalOverlayStyle} onClick={() => setEditing(null)}>
          <div style={modalCardStyle} onClick={(e) => e.stopPropagation()}>
            <div style={modalHeaderStyle}>
              <h3 style={{ margin: 0, fontSize: 16 }}>Edit phone number</h3>
              <button type="button" onClick={() => setEditing(null)} style={closeBtnStyle}>
                <X size={16} />
              </button>
            </div>
            <div style={{ padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
              <label className="field">
                <span>Phone Number</span>
                <Input value={ePhone} onChange={(e) => setEPhone(e.target.value)} />
                <small style={{ color: "var(--text-muted)" }}>
                  This must already exist in your Plivo account. Changing it here is a metadata-only edit;
                  it does not register the new number with Plivo.
                </small>
              </label>
              <label className="field">
                <span>Label</span>
                <Input value={eLabel} placeholder="e.g. Main Line" onChange={(e) => setELabel(e.target.value)} />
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
                  {agents.map((a) => (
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
                <Toggle
                  checked={eIsDefaultOutbound}
                  onChange={setEIsDefaultOutbound}
                  ariaLabel="Default outbound"
                />
              </div>
            </div>
            <div style={modalFooterStyle}>
              <Button onClick={() => setEditing(null)}>Cancel</Button>
              <Button variant="primary" onClick={handleSaveEdit} disabled={updateNumber.isPending}>
                {updateNumber.isPending ? "Saving..." : "Save changes"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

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
  background: "var(--card-bg)",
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
  borderBottom: "1px solid var(--card-border)"
};

const modalFooterStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  padding: "12px 16px",
  borderTop: "1px solid var(--card-border)",
  background: "var(--slate-soft)"
};

const closeBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 28,
  height: 28,
  padding: 0,
  border: "1px solid var(--card-border)",
  borderRadius: 6,
  background: "var(--card-bg)",
  cursor: "pointer",
  color: "var(--text-secondary)"
};
