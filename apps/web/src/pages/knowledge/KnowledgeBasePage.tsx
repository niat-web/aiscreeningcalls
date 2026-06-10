import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Trash2, BookText, Pencil, X, Upload } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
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

  // Client-side search across name + description. Knowledge bases stay small
  // (typically <30 per org) so in-memory filter is the right tool.
  const [searchQuery, setSearchQuery] = useState("");
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((kb) => {
      const haystack = `${kb.name} ${kb.description ?? ""} ${kb.sourceFileName ?? ""}`.toLowerCase();
      return haystack.includes(q);
    });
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

  function handleDelete(id: string, kbName: string) {
    if (!window.confirm(`Delete "${kbName}"? It will be unlinked from any agents using it.`)) return;
    deleteKb.mutate(id, {
      onSuccess: () => toast.success("Knowledge base deleted."),
      onError: () => toast.error("Failed to delete knowledge base.")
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
        <Button variant="primary" onClick={() => (showForm ? resetForm() : openCreate())}>
          {showForm ? <><X size={14} /> Cancel</> : <><Plus size={14} /> New Knowledge Base</>}
        </Button>
      </div>

      {showForm && (
        <Card className="form-card">
          <div className="form-grid form-grid--2">
            <label className="field">
              <span>Name</span>
              <Input
                placeholder="e.g. NxtWave Login FAQ"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </label>
            <label className="field">
              <span>Description (optional)</span>
              <Input
                placeholder="Short note about this document"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </label>
          </div>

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

          <div className="actions-inline" style={{ marginTop: 12, justifyContent: "space-between" }}>
            <div className="actions-inline">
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
            <Button variant="primary" onClick={handleSave} disabled={saving}>
              {saving ? "Saving..." : editingId ? "Update Knowledge Base" : "Create Knowledge Base"}
            </Button>
          </div>
        </Card>
      )}

      {isLoading ? <Card className="form-card">Loading...</Card> : null}

      {!isLoading && items.length === 0 && !showForm ? (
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

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 12 }}>
        {filteredItems.map((kb) => (
          <Card key={kb.id} className="form-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
              <span style={{ fontSize: 16, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
                <BookText size={16} /> {kb.name}
              </span>
            </div>
            {kb.description ? (
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{kb.description}</div>
            ) : null}
            <div style={{ display: "flex", gap: 16, fontSize: 12, color: "var(--text-muted)" }}>
              <span>{kb.contentChars.toLocaleString()} characters</span>
              {kb.sourceFileName ? <span>File: {kb.sourceFileName}</span> : <span>Pasted text</span>}
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button onClick={() => openEdit(kb.id)}>
                <Pencil size={13} /> Edit
              </Button>
              <Button onClick={() => handleDelete(kb.id, kb.name)} disabled={deleteKb.isPending}>
                <Trash2 size={13} /> Delete
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
