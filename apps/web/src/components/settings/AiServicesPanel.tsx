import { useState } from "react";
import { ChevronLeft, ChevronRight, Plus, X, Edit2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { toast } from "@/components/ui/Toast";
import { AiCredentialsManager } from "@/components/settings/AiCredentialsManager";
import { useVoices, useCreateVoice, useUpdateVoice, useDeleteVoice, type VoiceRecord } from "@/hooks/useVoices";

// Voice language code → display label, for the Voice Library filter chips.
const VOICE_LANG_LABELS: Record<string, string> = {
  en: "English", hi: "Hindi", te: "Telugu", ta: "Tamil",
  kn: "Kannada", ml: "Malayalam", bn: "Bengali", mr: "Marathi",
  gu: "Gujarati", pa: "Punjabi", od: "Odia"
};
function voiceLangLabel(code: string): string {
  return VOICE_LANG_LABELS[code] ?? (code ? code.toUpperCase() : "Other");
}

/**
 * AI Services management — LLM / STT / TTS provider credentials plus the Voice
 * Library. Shared by the org Settings page (when infra is exposed to orgs) and
 * the super-admin console (where platform infrastructure is managed centrally).
 */
export function AiServicesPanel() {
  const { data: voices = [] } = useVoices();
  const createVoice = useCreateVoice();
  const updateVoice = useUpdateVoice();
  const deleteVoice = useDeleteVoice();

  // Voice form state
  const [showVoiceForm, setShowVoiceForm] = useState(false);
  const [vName, setVName] = useState("");
  const [vId, setVId] = useState("");
  const [vProvider, setVProvider] = useState("cartesia");
  const [vLang, setVLang] = useState("en");
  const [vGender, setVGender] = useState("");
  const [vDesc, setVDesc] = useState("");
  const [vDefault, setVDefault] = useState(false);
  // When set, the form is in EDIT mode for this voice id; otherwise CREATE mode.
  const [editingVoiceId, setEditingVoiceId] = useState<string | null>(null);
  // Delete-confirmation state (in-app ConfirmDialog instead of window.confirm).
  const [pendingVoiceDelete, setPendingVoiceDelete] = useState<VoiceRecord | null>(null);

  // Voice Library filter tabs
  const [voiceTab, setVoiceTab] = useState<"sarvam" | "cartesia">("sarvam");
  const [voiceLangFilter, setVoiceLangFilter] = useState<string>("all");
  // "all", or a model read from the voices' descriptions ("bulbul:v3", "bulbul:v4-flash"…).
  const [voiceModelFilter, setVoiceModelFilter] = useState<string>("all");
  const [voiceSearch, setVoiceSearch] = useState("");
  const [voicePage, setVoicePage] = useState(1);

  function handleConfirmVoiceDelete() {
    if (!pendingVoiceDelete) return;
    deleteVoice.mutate(pendingVoiceDelete.id, {
      onSuccess: () => setPendingVoiceDelete(null),
      onError: () => {
        setPendingVoiceDelete(null);
        toast.error("Failed to delete voice.");
      }
    });
  }

  function resetVoiceForm() {
    setVName("");
    setVId("");
    setVProvider("cartesia");
    setVLang("en");
    setVGender("");
    setVDesc("");
    setVDefault(false);
    setEditingVoiceId(null);
    setShowVoiceForm(false);
  }

  function startEditVoice(v: VoiceRecord) {
    setEditingVoiceId(v.id);
    setVName(v.name);
    setVId(v.voiceId);
    setVProvider(v.provider);
    setVLang(v.language);
    setVGender(v.gender ?? "");
    setVDesc(v.description ?? "");
    setVDefault(v.isDefault);
    setShowVoiceForm(true);
  }

  function handleSaveVoice() {
    if (!vName.trim() || !vId.trim()) { toast.error("Name and Voice ID required."); return; }

    if (editingVoiceId) {
      updateVoice.mutate(
        {
          id: editingVoiceId,
          payload: {
            name: vName.trim(),
            voiceId: vId.trim(),
            language: vLang,
            gender: vGender || null,
            description: vDesc || null,
            isDefault: vDefault
          }
        },
        { onSuccess: resetVoiceForm }
      );
    } else {
      createVoice.mutate(
        { name: vName.trim(), voiceId: vId.trim(), provider: vProvider, language: vLang, gender: vGender || undefined, description: vDesc || undefined, isDefault: vDefault },
        { onSuccess: resetVoiceForm }
      );
    }
  }

  return (
    <div className="tab-stack">
      <AiCredentialsManager />

      {/* Voice Library */}
      <Card className="form-card">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div className="section-title" style={{ marginBottom: 0 }}>Voice Library</div>
          <Button variant="primary" onClick={() => (showVoiceForm ? resetVoiceForm() : setShowVoiceForm(true))}>
            {showVoiceForm ? <><X size={14} /> Cancel</> : <><Plus size={14} /> Add Voice</>}
          </Button>
        </div>

        {showVoiceForm && (
          <div style={{ padding: 16, borderRadius: 12, background: "var(--slate-soft)", marginBottom: 16 }}>
            {editingVoiceId && (
              <div style={{ marginBottom: 12, fontSize: 13, fontWeight: 600, color: "var(--blue)" }}>
                Editing voice
              </div>
            )}
            <div className="form-grid form-grid--2">
              <label className="field"><span>Voice Name *</span><Input placeholder="e.g. Sarah English" value={vName} onChange={(e) => setVName(e.target.value)} /></label>
              <label className="field">
                <span>
                  {vProvider === "sarvam" ? "Speaker Name *" : "Voice ID (UUID) *"}
                </span>
                <Input
                  placeholder={
                    vProvider === "sarvam"
                      ? "e.g. ritu, anushka, meera (lowercase)"
                      : "e.g. faf0731e-dfb9-4cfc-8119-..."
                  }
                  value={vId}
                  onChange={(e) => setVId(e.target.value)}
                />
              </label>
              <label className="field"><span>Provider</span>
                <Select value={vProvider} onChange={(e) => setVProvider(e.target.value)} disabled={!!editingVoiceId}>
                  <option value="cartesia">Cartesia</option>
                  <option value="sarvam">Sarvam</option>
                </Select>
                {editingVoiceId && <small style={{ color: "var(--text-muted)", fontSize: 11 }}>Provider can't be changed when editing.</small>}
              </label>
              <label className="field"><span>Language</span>
                <Select value={vLang} onChange={(e) => setVLang(e.target.value)}>
                  {Object.entries(VOICE_LANG_LABELS).map(([code, label]) => (
                    <option key={code} value={code}>{label}</option>
                  ))}
                </Select>
              </label>
              <label className="field"><span>Gender</span>
                <Select value={vGender} onChange={(e) => setVGender(e.target.value)}>
                  <option value="">Not specified</option><option value="female">Female</option><option value="male">Male</option>
                </Select>
              </label>
              <label className="field"><span>Description</span><Input placeholder="e.g. Warm, professional" value={vDesc} onChange={(e) => setVDesc(e.target.value)} /></label>
            </div>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginTop: 12 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}>
                <input type="checkbox" checked={vDefault} onChange={(e) => setVDefault(e.target.checked)} /> Set as default
              </label>
              <div style={{ display: "flex", gap: 8 }}>
                {editingVoiceId && (
                  <Button onClick={resetVoiceForm} disabled={updateVoice.isPending}>
                    Cancel
                  </Button>
                )}
                <Button
                  variant="primary"
                  onClick={handleSaveVoice}
                  disabled={createVoice.isPending || updateVoice.isPending}
                >
                  {editingVoiceId
                    ? (updateVoice.isPending ? "Saving..." : "Save Changes")
                    : (createVoice.isPending ? "Adding..." : "Add Voice")}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Provider tabs */}
        {(() => {
          const providerTabs: Array<{ id: "sarvam" | "cartesia"; label: string }> = [
            { id: "sarvam", label: "Sarvam" },
            { id: "cartesia", label: "Cartesia" }
          ];
          const providerCounts: Record<string, number> = voices.reduce((acc, v) => {
            acc[v.provider] = (acc[v.provider] ?? 0) + 1;
            return acc;
          }, {} as Record<string, number>);

          // Extract model (bulbul:v2 / bulbul:v3 / bulbul:v4-flash) from a Sarvam
          // voice description. The seeder embeds "(bulbul:…)" in the description.
          const extractSarvamModel = (desc: string | null | undefined): string | null => {
            if (!desc) return null;
            const m = desc.match(/bulbul:v\d+(?:-[a-z]+)?/i);
            return m ? m[0].toLowerCase() : null;
          };

          // Languages available for the currently selected provider
          const langsForProvider = Array.from(
            new Set(voices.filter((v) => v.provider === voiceTab).map((v) => v.language))
          ).sort();
          const showLangFilter = voiceTab === "sarvam" && langsForProvider.length > 1;

          // Models available for the currently selected provider (Sarvam only)
          const modelsForProvider = Array.from(
            new Set(
              voices
                .filter((v) => v.provider === voiceTab)
                .map((v) => extractSarvamModel(v.description))
                .filter((m): m is string => m !== null)
            )
          ).sort();
          const showModelFilter = voiceTab === "sarvam" && modelsForProvider.length > 1;

          const filteredVoices = voices.filter((v) => {
            if (v.provider !== voiceTab) return false;
            if (showLangFilter && voiceLangFilter !== "all" && v.language !== voiceLangFilter) return false;
            if (showModelFilter && voiceModelFilter !== "all") {
              const m = extractSarvamModel(v.description);
              if (m !== voiceModelFilter) return false;
            }
            const query = voiceSearch.trim().toLowerCase();
            if (query && ![v.name, v.voiceId, v.language, v.gender ?? "", v.description ?? ""]
              .some((value) => value.toLowerCase().includes(query))) return false;
            return true;
          }).sort((a, b) =>
            voiceLangLabel(a.language).localeCompare(voiceLangLabel(b.language)) ||
            a.name.localeCompare(b.name)
          );
          const pageSize = 25;
          const pageCount = Math.max(1, Math.ceil(filteredVoices.length / pageSize));
          const safePage = Math.min(voicePage, pageCount);
          const visibleVoices = filteredVoices.slice((safePage - 1) * pageSize, safePage * pageSize);

          return (
            <>
              <div style={{ display: "flex", gap: 4, borderBottom: "1px solid var(--card-border)", marginBottom: 14 }}>
                {providerTabs.map((t) => (
                  <button
                    key={t.id}
                    onClick={() => {
                      setVoiceTab(t.id);
                      setVoiceLangFilter("all");
                      setVoiceModelFilter("all");
                      setVoiceSearch("");
                      setVoicePage(1);
                    }}
                    style={{
                      padding: "8px 16px",
                      background: "transparent",
                      border: "none",
                      borderBottom: voiceTab === t.id ? "2px solid var(--blue)" : "2px solid transparent",
                      color: voiceTab === t.id ? "var(--blue)" : "var(--text-muted)",
                      fontWeight: voiceTab === t.id ? 700 : 500,
                      fontSize: 13,
                      cursor: "pointer",
                      marginBottom: -1
                    }}
                  >
                    {t.label}
                    <span style={{ marginLeft: 6, fontSize: 11, color: "var(--text-muted)", fontWeight: 500 }}>
                      ({providerCounts[t.id] ?? 0})
                    </span>
                  </button>
                ))}
              </div>

              <div className="voice-library__toolbar">
                <Input
                  value={voiceSearch}
                  placeholder="Search voice name or speaker ID..."
                  aria-label="Search voices"
                  onChange={(event) => { setVoiceSearch(event.target.value); setVoicePage(1); }}
                />
                {showLangFilter && (
                  <Select
                    value={voiceLangFilter}
                    aria-label="Filter voices by language"
                    onChange={(event) => { setVoiceLangFilter(event.target.value); setVoicePage(1); }}
                  >
                    <option value="all">All languages</option>
                    {langsForProvider.map((lang) => (
                      <option key={lang} value={lang}>{voiceLangLabel(lang)}</option>
                    ))}
                  </Select>
                )}
                {showModelFilter && (
                  <Select
                    value={voiceModelFilter}
                    aria-label="Filter voices by model"
                    onChange={(event) => {
                      setVoiceModelFilter(event.target.value);
                      setVoicePage(1);
                    }}
                  >
                    <option value="all">All models</option>
                    {modelsForProvider.map((model) => <option key={model} value={model}>{model}</option>)}
                  </Select>
                )}
              </div>

              {filteredVoices.length === 0 ? (
                <div style={{ textAlign: "center", padding: "24px 0", color: "var(--text-muted)", fontSize: 13 }}>
                  No {voiceTab} voices{showLangFilter && voiceLangFilter !== "all" ? ` in ${voiceLangLabel(voiceLangFilter)}` : ""}. Click "Add Voice" to create one.
                </div>
              ) : (
                <div className="voice-library__table-wrap">
                  <table className="voice-library__table">
                    <thead>
                      <tr>
                        <th>Voice</th>
                        <th>Speaker ID</th>
                        <th>Language</th>
                        <th>Gender</th>
                        <th>Model</th>
                        <th>Default</th>
                        <th className="voice-library__actions-heading">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleVoices.map((v) => (
                        <tr key={v.id} className={v.isDefault ? "voice-library__row--default" : undefined}>
                          <td>
                            <strong>{v.name}</strong>
                            {v.description && <small title={v.description}>{v.description}</small>}
                          </td>
                          <td><code>{v.voiceId}</code></td>
                          <td>{voiceLangLabel(v.language)} <small>{v.language}</small></td>
                          <td className="voice-library__capitalize">{v.gender ?? "—"}</td>
                          <td>{extractSarvamModel(v.description) ?? "—"}</td>
                          <td>{v.isDefault ? <StatusBadge tone="info">Default</StatusBadge> : "—"}</td>
                          <td>
                            <div className="voice-library__actions">
                              <button type="button" onClick={() => startEditVoice(v)} title="Edit voice" aria-label={`Edit ${v.name}`}>
                                <Edit2 size={13} />
                              </button>
                              <button
                                type="button"
                                onClick={() => setPendingVoiceDelete(v)}
                                disabled={deleteVoice.isPending}
                                title="Delete voice"
                                aria-label={`Delete ${v.name}`}
                              >
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="voice-library__pagination">
                    <span>
                      Showing {(safePage - 1) * pageSize + 1}–{Math.min(safePage * pageSize, filteredVoices.length)} of {filteredVoices.length}
                    </span>
                    <div>
                      <button type="button" aria-label="Previous voice page" disabled={safePage <= 1} onClick={() => setVoicePage(safePage - 1)}>
                        <ChevronLeft size={14} />
                      </button>
                      <span>Page {safePage} of {pageCount}</span>
                      <button type="button" aria-label="Next voice page" disabled={safePage >= pageCount} onClick={() => setVoicePage(safePage + 1)}>
                        <ChevronRight size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          );
        })()}
      </Card>

      <ConfirmDialog
        open={Boolean(pendingVoiceDelete)}
        tone="danger"
        title={`Delete "${pendingVoiceDelete?.name ?? "this voice"}"?`}
        description="This removes the voice from your Voice Library. This cannot be undone."
        confirmLabel="Delete voice"
        cancelLabel="Cancel"
        isLoading={deleteVoice.isPending}
        onConfirm={handleConfirmVoiceDelete}
        onCancel={() => setPendingVoiceDelete(null)}
      />
    </div>
  );
}
