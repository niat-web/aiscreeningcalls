import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Plus, Trash2, Pencil, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { ListSearch } from "@/components/ui/ListSearch";
import { Textarea } from "@/components/ui/Textarea";
import { PageHeader } from "@/components/ui/PageHeader";
import { toast } from "@/components/ui/Toast";
import {
  useRatingTemplates,
  useRatingTemplate,
  useCreateRatingTemplate,
  useUpdateRatingTemplate,
  useDeleteRatingTemplate
} from "@/hooks/useRatingTemplates";
import type { RatingTemplateRecord } from "@/types";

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

export default function TemplatesPage() {
  const { data: items = [], isLoading } = useRatingTemplates();
  const createTpl = useCreateRatingTemplate();
  const updateTpl = useUpdateRatingTemplate();
  const deleteTpl = useDeleteRatingTemplate();

  // Client-side search across name / description / slug. Templates are small
  // (typically <20 per org) so in-memory filtering is fine — no debounce, no
  // backend round-trip.
  const [searchQuery, setSearchQuery] = useState("");
  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return items;
    return items.filter((t) => {
      const haystack = `${t.name} ${t.description} ${t.slug}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [items, searchQuery]);

  // Drawer-open state. editingId === null + drawerOpen → create mode.
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prompt, setPrompt] = useState("");
  const [headersText, setHeadersText] = useState("");

  // Pending-delete target for the confirmation modal.
  const [deletingTarget, setDeletingTarget] = useState<RatingTemplateRecord | null>(null);

  const { data: editingDetail } = useRatingTemplate(editingId ?? undefined);
  useEffect(() => {
    if (editingDetail && editingDetail.id === editingId) {
      setName(editingDetail.name);
      setDescription(editingDetail.description);
      setPrompt(editingDetail.prompt);
      setHeadersText(editingDetail.columnHeaders.join("\n"));
    }
  }, [editingDetail, editingId]);

  // ESC closes the drawer + lock body scroll while it's open.
  useEffect(() => {
    if (!drawerOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") closeDrawer();
    }
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawerOpen]);

  function resetForm() {
    setEditingId(null);
    setName("");
    setDescription("");
    setPrompt("");
    setHeadersText("");
  }

  function closeDrawer() {
    setDrawerOpen(false);
    resetForm();
  }

  function openCreate() {
    resetForm();
    setDrawerOpen(true);
  }

  function openEdit(tpl: RatingTemplateRecord) {
    setEditingId(tpl.id);
    // Pre-fill from the list payload so the form isn't empty during the detail
    // fetch. The detail effect (above) will refresh if fetched values differ.
    setName(tpl.name);
    setDescription(tpl.description);
    setPrompt(tpl.prompt);
    setHeadersText(tpl.columnHeaders.join("\n"));
    setDrawerOpen(true);
  }

  function handleSave() {
    if (!name.trim()) {
      toast.error("Name is required.");
      return;
    }
    if (!prompt.trim()) {
      toast.error("Prompt is required.");
      return;
    }
    const headers = headersText
      .split("\n")
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    if (headers.length === 0) {
      toast.error("At least one column header is required.");
      return;
    }

    const payload = {
      name: name.trim(),
      description: description.trim(),
      prompt: prompt.trim(),
      columnHeaders: headers
    };

    if (editingId) {
      updateTpl.mutate(
        { id: editingId, ...payload },
        {
          onSuccess: () => {
            toast.success("Template updated.");
            closeDrawer();
          },
          onError: (err) => toast.error(getErrorMessage(err, "Failed to update template."))
        }
      );
    } else {
      createTpl.mutate(payload, {
        onSuccess: () => {
          toast.success("Template created.");
          closeDrawer();
        },
        onError: (err) => toast.error(getErrorMessage(err, "Failed to create template."))
      });
    }
  }

  function confirmDelete() {
    if (!deletingTarget) return;
    deleteTpl.mutate(deletingTarget.id, {
      onSuccess: () => {
        toast.success("Template deleted.");
        setDeletingTarget(null);
      },
      onError: (err) => {
        toast.error(getErrorMessage(err, "Failed to delete template."));
        setDeletingTarget(null);
      }
    });
  }

  const saving = createTpl.isPending || updateTpl.isPending;

  return (
    <div className="page-stack page-compact">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Rating Templates"
          subtitle="Define the rubric and columns the post-call rating uses for each agent"
        />
        <Button variant="primary" onClick={openCreate}>
          <Plus size={14} /> New Template
        </Button>
      </div>

      {isLoading ? <Card className="form-card">Loading...</Card> : null}

      {!isLoading && items.length === 0 ? (
        <Card
          className="form-card"
          style={{ textAlign: "center", padding: "48px 20px", color: "var(--text-muted)" }}
        >
          No templates yet. Click "New Template" to create one.
        </Card>
      ) : null}

      {!isLoading && items.length > 0 ? (
        <div style={{ display: "flex", gap: 12 }}>
          <ListSearch
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search templates by name, description, or slug..."
          />
        </div>
      ) : null}

      {!isLoading && items.length > 0 ? (
        <Card style={{ padding: 0, overflow: "hidden" }}>
          <div style={{ overflow: "auto" }}>
            <table style={tableStyle}>
              <thead>
                <tr style={{ background: "var(--slate-soft)", textAlign: "left" }}>
                  <th style={thStyle}>Created</th>
                  <th style={thStyle}>Name</th>
                  <th style={thStyle}>Description</th>
                  <th style={thStyle}>Columns</th>
                  <th style={thStyle}>Slug</th>
                  <th style={{ ...thStyle, width: 110, textAlign: "right" }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={6} style={{ ...tdStyle, textAlign: "center", color: "var(--text-muted)" }}>
                      No templates match "{searchQuery}".
                    </td>
                  </tr>
                ) : null}
                {filteredItems.map((tpl) => (
                  <tr
                    key={tpl.id}
                    onClick={() => openEdit(tpl)}
                    style={rowStyle}
                    onMouseEnter={(e) => (e.currentTarget.style.background = "var(--slate-soft)")}
                    onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                  >
                    <td style={{ ...tdStyle, color: "var(--text-muted)", fontSize: 12, whiteSpace: "nowrap" }}>
                      {new Date(tpl.createdAt).toLocaleDateString("en-IN", {
                        day: "2-digit",
                        month: "short",
                        year: "numeric"
                      })}
                    </td>
                    <td style={tdStyle}>
                      <strong>{tpl.name}</strong>
                    </td>
                    <td style={{ ...tdStyle, color: "var(--text-secondary)" }}>
                      {tpl.description || "—"}
                    </td>
                    <td style={{ ...tdStyle, color: "var(--text-muted)", fontSize: 12 }}>
                      {tpl.columnHeaders.join(", ")}
                    </td>
                    <td style={{ ...tdStyle, fontFamily: "monospace", fontSize: 11, color: "var(--text-muted)" }}>
                      {tpl.slug}
                    </td>
                    <td
                      style={{ ...tdStyle, textAlign: "right", whiteSpace: "nowrap" }}
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        title="Edit template"
                        onClick={() => openEdit(tpl)}
                        style={iconBtnStyle}
                      >
                        <Pencil size={14} />
                      </button>
                      <button
                        type="button"
                        title="Delete template"
                        onClick={() => setDeletingTarget(tpl)}
                        style={{ ...iconBtnStyle, marginLeft: 6, color: "#b91c1c" }}
                        disabled={deleteTpl.isPending}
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

      {/* Right-side drawer modal for create / edit */}
      {drawerOpen
        ? createPortal(
            <div style={drawerOverlayStyle} onClick={closeDrawer}>
              <div style={drawerPanelStyle} onClick={(e) => e.stopPropagation()}>
                <div style={drawerHeaderStyle}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 17 }}>
                      {editingId ? "Edit template" : "New template"}
                    </h3>
                    <div style={{ color: "var(--text-muted)", fontSize: 12, marginTop: 2 }}>
                      Define the rubric and column headers the rating LLM uses for this template.
                    </div>
                  </div>
                  <button type="button" onClick={closeDrawer} style={closeBtnStyle} aria-label="Close">
                    <X size={16} />
                  </button>
                </div>

                <div style={drawerBodyStyle}>
                  <label className="field">
                    <span>Template name</span>
                    <Input
                      placeholder="e.g. Internship Screening"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                    />
                  </label>

                  <label className="field" style={{ marginTop: 12 }}>
                    <span>Description (optional)</span>
                    <Input
                      placeholder="Short note describing what this rates"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  </label>

                  <label className="field" style={{ marginTop: 12 }}>
                    <span>Prompt — free-text instructions for the rating LLM</span>
                    <Textarea
                      rows={10}
                      placeholder={
                        "e.g. You are evaluating a screening call. Score each column on a 1-5 scale based on the candidate's technical intent. Keep reasons under 25 words."
                      }
                      value={prompt}
                      onChange={(e) => setPrompt(e.target.value)}
                    />
                  </label>

                  <label className="field" style={{ marginTop: 12 }}>
                    <span>Column headers — one per line</span>
                    <Textarea
                      rows={8}
                      placeholder={"Self Intro\nCommunication\nReactJS\nNodeJS\nOverall Fit"}
                      value={headersText}
                      onChange={(e) => setHeadersText(e.target.value)}
                    />
                    <small style={{ color: "var(--text-muted)" }}>
                      Each line becomes one column on the Ratings page. The LLM picks the most
                      appropriate value type for each column (rating / Yes-No / label / short text).
                    </small>
                  </label>
                </div>

                <div style={drawerFooterStyle}>
                  <Button onClick={closeDrawer} disabled={saving}>
                    Cancel
                  </Button>
                  <Button variant="primary" onClick={handleSave} disabled={saving}>
                    {saving ? "Saving..." : editingId ? "Update template" : "Create template"}
                  </Button>
                </div>
              </div>
            </div>,
            document.body
          )
        : null}

      <ConfirmDialog
        open={!!deletingTarget}
        tone="danger"
        title={`Delete ${deletingTarget?.name ?? "template"}?`}
        description="This action cannot be undone. If any agents are using this template the delete will be rejected."
        confirmLabel="Delete template"
        cancelLabel="Cancel"
        isLoading={deleteTpl.isPending}
        onConfirm={confirmDelete}
        onCancel={() => setDeletingTarget(null)}
      />
    </div>
  );
}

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
