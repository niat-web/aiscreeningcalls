import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, BookText, Pencil, X, Upload, Download } from "lucide-react";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { ListSearch } from "@/components/ui/ListSearch";
import { Textarea } from "@/components/ui/Textarea";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toast";
import {
  useKnowledgeBases,
  useKnowledgeBase,
  useCreateKnowledgeBase,
  useUpdateKnowledgeBase,
  useDeleteKnowledgeBase
} from "@/hooks/useKnowledgeBases";

// Mirrors MAX_CONTENT_CHARS on the server.
const MAX_CONTENT_CHARS = 60_000;

export default function KnowledgeBasePage() {
  const { data: items = [], isLoading } = useKnowledgeBases();
  const createKb = useCreateKnowledgeBase();
  const updateKb = useUpdateKnowledgeBase();
  const deleteKb = useDeleteKnowledgeBase();

  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [content, setContent] = useState("");
  const [sourceFileName, setSourceFileName] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Delete-confirmation state (in-app ConfirmDialog instead of window.confirm).
  const [pendingDelete, setPendingDelete] = useState<{ id: string; name: string } | null>(null);
  // Which row is currently fetching its content for download (disables that button).
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Download a knowledge base's content as a .txt file named after the KB. The
  // list omits content, so fetch the full record first, then save the text.
  async function handleDownload(id: string, kbName: string) {
    setDownloadingId(id);
    try {
      const res = await api.get<{ name: string; content: string }>(`/knowledge-base/${id}`);
      const blob = new Blob([res.data.content ?? ""], { type: "text/plain;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const safeName =
        (kbName || "knowledge-base").trim().replace(/[^a-z0-9._-]+/gi, "_").replace(/^_+|_+$/g, "") ||
        "knowledge-base";
      a.href = url;
      a.download = `${safeName}.txt`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Couldn't download this knowledge base.");
    } finally {
      setDownloadingId(null);
    }
  }

  // Client-side search across name + description. Knowledge bases stay small
  // (typically <30 per org) so in-memory filter is the right tool.
  const [searchQuery, setSearchQuery] = useState("");
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const matched = !q
      ? items
      : items.filter((kb) => {
          const haystack = `${kb.name} ${kb.description ?? ""} ${kb.sourceFileName ?? ""}`.toLowerCase();
          return haystack.includes(q);
        });
    // Newest first (recently created at the top).
    return [...matched].sort((a, b) =>
      a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0
    );
  }, [items, searchQuery]);

  // When editing, pull the full record (the list view omits content).
  const { data: editingDetail } = useKnowledgeBase(editingId ?? undefined);
  useEffect(() => {
    if (editingDetail && editingDetail.id === editingId) {
      setName(editingDetail.name);
      setDescription(editingDetail.description);
      setContent(editingDetail.content);
      setSourceFileName(editingDetail.sourceFileName);
    }
  }, [editingDetail, editingId]);

  // ESC closes the drawer + lock body scroll while it's open.
  useEffect(() => {
    if (!showForm) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") resetForm();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showForm]);

  function resetForm() {
    setShowForm(false);
    setEditingId(null);
    setName("");
    setDescription("");
    setContent("");
    setSourceFileName("");
  }

  function openCreate() {
    resetForm();
    setShowForm(true);
  }

  function openEdit(id: string) {
    setEditingId(id);
    setShowForm(true);
    // Form fields populate once useKnowledgeBase resolves (effect above).
  }

  function handleFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      if (text.length > MAX_CONTENT_CHARS) {
        toast.error(`File is too large (${text.length} chars). Limit is ${MAX_CONTENT_CHARS}.`);
        return;
      }
      setContent(text);
      setSourceFileName(file.name);
      if (!name.trim()) setName(file.name.replace(/\.[^.]+$/, ""));
    };
    reader.onerror = () => toast.error("Could not read that file.");
    reader.readAsText(file);
    event.target.value = "";
  }

  function handleSave() {
    if (!name.trim()) { toast.error("Name is required."); return; }
    if (!content.trim()) { toast.error("Content is required."); return; }
    if (content.length > MAX_CONTENT_CHARS) {
      toast.error(`Content is too large (${content.length} chars). Limit is ${MAX_CONTENT_CHARS}.`);
      return;
    }
    const payload = {
      name: name.trim(),
      description: description.trim(),
      content,
      sourceFileName: sourceFileName.trim() || undefined
    };
    if (editingId) {
      updateKb.mutate(
        { id: editingId, ...payload },
        {
          onSuccess: () => { toast.success("Knowledge base updated."); resetForm(); },
          onError: () => toast.error("Failed to update knowledge base.")
        }
      );
    } else {
      createKb.mutate(payload, {
        onSuccess: () => { toast.success("Knowledge base created."); resetForm(); },
        onError: () => toast.error("Failed to create knowledge base.")
      });
    }
  }

  function handleConfirmDelete() {
    if (!pendingDelete) return;
    deleteKb.mutate(pendingDelete.id, {
      onSuccess: () => {
        setPendingDelete(null);
        toast.success("Knowledge base deleted.");
      },
      onError: () => {
        setPendingDelete(null);
        toast.error("Failed to delete knowledge base.");
      }
    });
  }

  const saving = createKb.isPending || updateKb.isPending;

  return (
    <div className="page-stack page-compact">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Knowledge Base"
          subtitle="Reference documents your agents use to answer callers"
        />
        <Button variant="primary" onClick={openCreate}>
          <Plus size={14} /> New Knowledge Base
        </Button>
      </div>

      {isLoading ? <Card className="form-card">Loading...</Card> : null}

      {!isLoading && items.length === 0 ? (
        <Card
          className="form-card"
          style={{ textAlign: "center", padding: "48px 20px", color: "var(--text-muted)" }}
        >
          No knowledge bases yet. Click "New Knowledge Base" to add reference content for your agents.
        </Card>
      ) : null}

      {!isLoading && items.length > 0 ? (
        <div style={{ display: "flex", gap: 12 }}>
          <ListSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search knowledge bases by name or description..."
          />
        </div>
      ) : null}

      {!isLoading && items.length > 0 && filteredItems.length === 0 ? (
        <Card
          className="form-card"
          style={{ textAlign: "center", padding: "32px 20px", color: "var(--text-muted)" }}
        >
          No knowledge bases match "{searchQuery}".
        </Card>
      ) : null}

      {!isLoading && filteredItems.length > 0 ? (
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ overflow: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr style={{ background: "var(--slate-soft)", textAlign: "left" }}>
                  <th style={thStyle}>Name</th>
                  <th style={thStyle}>Description</th>
                  <th style={thStyle}>Size</th>
                  <th style={thStyle}>Source</th>
                  <th style={thStyle}>Created</th>
                  <th style={{ ...thStyle, width: 130, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.map((kb) => (
                  <tr
                    key={kb.id}
                    onClick={() => openEdit(kb.id)}
                    style={rowStyle}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "var(--slate-soft)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <td style={tdStyle}>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontWeight: 600 }}>
                        <BookText size={15} /> {kb.name}
                      </span>
                    </td>
                    <td
                      style={{ ...tdStyle, maxWidth: 420, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text-secondary)" }}
                      title={kb.description || ""}
                    >
                      {kb.description || "—"}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap", color: "var(--text-muted)", fontSize: 12 }}>
                      {kb.contentChars.toLocaleString()} chars
                    </td>
                    <td
                      style={{ ...tdStyle, maxWidth: 200, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--text-muted)", fontSize: 12 }}
                      title={kb.sourceFileName || "Pasted text"}
                    >
                      {kb.sourceFileName || "Pasted text"}
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: "nowrap", color: "var(--text-muted)", fontSize: 12 }}>
                      {new Date(kb.createdAt).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}
                    </td>
                    <td
                      style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        title="Download as .txt"
                        onClick={() => handleDownload(kb.id, kb.name)}
                        disabled={downloadingId === kb.id}
                        style={{ ...iconBtnStyle, marginRight: 6 }}
                      >
                        <Download size={14} />
                      </button>
                      <button type="button" title="Edit knowledge base" onClick={() => openEdit(kb.id)} style={iconBtnStyle}>
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        title="Delete knowledge base"
                        onClick={() => setPendingDelete({ id: kb.id, name: kb.name })}
                        disabled={deleteKb.isPending}
                        style={{ ...iconBtnStyle, marginLeft: 6, color: "#b91c1c" }}
                      >
                        <Trash2 size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      ) : null}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        tone="danger"
        title={`Delete "${pendingDelete?.name ?? "this knowledge base"}"?`}
        description="It will be unlinked from any agents using it. This cannot be undone."
        confirmLabel="Delete knowledge base"
        cancelLabel="Cancel"
        isLoading={deleteKb.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setPendingDelete(null)}
      />

      {/* Right-side drawer for create / edit (opens when a row is clicked) */}
      {showForm
        ? createPortal(
            <div style={drawerOverlayStyle} onClick={resetForm}>
              <div style={drawerPanelStyle} onClick={(e) => e.stopPropagation()}>
                <div style={drawerHeaderStyle}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 17 }}>
                      {editingId ? "Edit knowledge base" : "New knowledge base"}
                    </h3>
                    <div style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 2 }}>
                      Reference content your agents use to answer callers.
                    </div>
                  </div>
                  <button type="button" onClick={resetForm} style={closeBtnStyle} aria-label="Close">
                    <X size={16} />
                  </button>
                </div>

                <div style={drawerBodyStyle}>
                  <label className="field">
                    <span>Name</span>
                    <Input
                      placeholder="e.g. NxtWave Login FAQ"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>

                  <label className="field" style={{ marginTop: 12 }}>
                    <span>Description (optional)</span>
                    <Input
                      placeholder="Short note about this document"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>

                  <label className="field" style={{ marginTop: 12 }}>
                    <span>
                      Content — {content.length.toLocaleString()} / {MAX_CONTENT_CHARS.toLocaleString()} characters
                    </span>
                    <Textarea
                      rows={14}
                      placeholder="Paste your FAQ / policy / reference text here. The agent answers callers from this content."
                      value={content}
                      onChange={(e) => setContent(e.target.value)}
                    />
                  </label>

                  <div className="actions-inline" style={{ marginTop: 12 }}>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".txt,.md,.markdown,.text"
                      style={{ display: "none" }}
                      onChange={handleFile}
                    />
                    <Button onClick={() => fileInputRef.current?.click()}>
                      <Upload size={13} /> Import .txt / .md file
                    </Button>
                    {sourceFileName ? (
                      <span style={{ fontSize: 12, color: "var(--text-muted)" }}>From: {sourceFileName}</span>
                    ) : null}
                  </div>
                </div>

                <div style={drawerFooterStyle}>
                  <Button onClick={resetForm} disabled={saving}>
                    Cancel
                  </Button>
                  <Button variant="primary" onClick={handleSave} disabled={saving}>
                    {saving ? "Saving..." : editingId ? "Update Knowledge Base" : "Create Knowledge Base"}
                  </Button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

const drawerOverlayStyle: React.CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(15, 23, 42, 0.45)",
  display: "flex",
  justifyContent: "flex-end",
  zIndex: 70
};

const drawerPanelStyle: React.CSSProperties = {
  width: 560,
  maxWidth: "100%",
  height: "100%",
  background: "var(--card-bg)",
  boxShadow: "-8px 0 32px rgba(0, 0, 0, 0.16)",
  display: "flex",
  flexDirection: "column"
};

const drawerHeaderStyle: React.CSSProperties = {
  padding: "16px 20px",
  borderBottom: "1px solid var(--card-border)",
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  gap: 12
};

const drawerBodyStyle: React.CSSProperties = {
  flex: 1,
  overflowY: "auto",
  padding: 20
};

const drawerFooterStyle: React.CSSProperties = {
  padding: "14px 20px",
  borderTop: "1px solid var(--card-border)",
  display: "flex",
  justifyContent: "flex-end",
  gap: 8,
  background: "#fafafa"
};

const closeBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 32,
  height: 32,
  padding: 0,
  border: "1px solid var(--card-border)",
  borderRadius: 8,
  background: "var(--card-bg)",
  cursor: "pointer",
  color: "var(--text-secondary)"
};

const tableStyle: React.CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  fontSize: 14
};

const thStyle: React.CSSProperties = {
  padding: "12px 16px",
  fontWeight: 600,
  fontSize: 12,
  color: "var(--text-secondary)",
  borderBottom: "1px solid var(--card-border)",
  whiteSpace: "nowrap"
};

const tdStyle: React.CSSProperties = {
  padding: "14px 16px",
  borderBottom: "1px solid var(--card-border)",
  verticalAlign: "middle"
};

const rowStyle: React.CSSProperties = {
  cursor: "pointer",
  transition: "background 0.12s ease"
};

const iconBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 30,
  height: 30,
  padding: 0,
  border: "1px solid var(--card-border)",
  borderRadius: 6,
  background: "var(--card-bg)",
  cursor: "pointer",
  color: "var(--text-secondary)"
};
