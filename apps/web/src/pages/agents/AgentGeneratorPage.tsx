import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { Sparkles, ArrowLeft, RefreshCw, Save, Wand2, X } from "lucide-react";
import { PageHeader } from "@/components/ui/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { toast } from "@/components/ui/Toast";
import { useGenerateAgent, useCreateAgent } from "@/hooks/useAgents";
import { useCreateRatingTemplate } from "@/hooks/useRatingTemplates";

function errMsg(e: unknown, fallback: string): string {
  if (typeof e === "object" && e && "response" in e) {
    const r = (e as { response?: { data?: { message?: string } } }).response;
    if (r?.data?.message) return r.data.message;
  }
  if (e instanceof Error && e.message) return e.message;
  return fallback;
}

const EXAMPLE =
  "e.g. A short technical screening call for Java + Spring Boot developers for Effigent Software Solutions — ask 10 questions and rate their answers.";

// The names the agent can introduce itself as on the call. Default = Isha.
const PERSONA_NAMES = ["Isha", "Arun"];

export default function AgentGeneratorPage() {
  const navigate = useNavigate();
  const generate = useGenerateAgent();
  const createTemplate = useCreateRatingTemplate();
  const createAgent = useCreateAgent();

  const [useCase, setUseCase] = useState("");
  // The name the agent SAYS on the call (woven into the welcome + prompt).
  const [personaName, setPersonaName] = useState(PERSONA_NAMES[0]);
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);

  // Editable generated fields.
  const [agentName, setAgentName] = useState("");
  const [welcome, setWelcome] = useState("");
  const [prompt, setPrompt] = useState("");
  const [rtName, setRtName] = useState("");
  const [rtDesc, setRtDesc] = useState("");
  const [rtPrompt, setRtPrompt] = useState("");
  const [rtColumns, setRtColumns] = useState(""); // one header per line

  const generating = generate.isPending;

  async function runGenerate() {
    const uc = useCase.trim();
    if (uc.length < 3) {
      toast.error("Describe your use case first.");
      return;
    }
    try {
      const bp = await generate.mutateAsync({ useCase: uc, personaName });
      // Keep a name the user already typed; otherwise use the generated suggestion.
      setAgentName((prev) => (prev.trim() ? prev : bp.agentName || ""));
      setWelcome(bp.welcomeMessage || "");
      setPrompt(bp.systemPrompt || "");
      setRtName(bp.ratingTemplate?.name || "");
      setRtDesc(bp.ratingTemplate?.description || "");
      setRtPrompt(bp.ratingTemplate?.prompt || "");
      setRtColumns((bp.ratingTemplate?.columnHeaders || []).join("\n"));
      setReady(true);
    } catch (e) {
      toast.error(errMsg(e, "Generation failed. Please try again."));
    }
  }

  function cancel() {
    // Keep the use case so the user can tweak it; just drop the results.
    setReady(false);
  }

  async function save() {
    if (!agentName.trim() || !welcome.trim() || !prompt.trim()) {
      toast.error("Agent name, welcome message and prompt are required.");
      return;
    }
    const columns = rtColumns.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    setSaving(true);
    try {
      // 1) Create the rating template (only if it's complete) and capture its slug.
      let ratingTemplateSlug = "";
      if (rtName.trim() && rtPrompt.trim() && columns.length > 0) {
        const tpl = await createTemplate.mutateAsync({
          name: rtName.trim(),
          description: rtDesc.trim(),
          prompt: rtPrompt.trim(),
          columnHeaders: columns
        });
        ratingTemplateSlug = tpl.slug;
      }
      // 2) Create the new draft agent (inherits the org's standard provider
      //    defaults: Gemini 2.5 Flash + Sarvam + Cartesia + Plivo) and bind it
      //    to the generated rating template.
      const agent = await createAgent.mutateAsync({
        name: agentName.trim(),
        welcomeMessage: welcome,
        prompt,
        ...(ratingTemplateSlug ? { ratingTemplate: ratingTemplateSlug } : {})
      });
      toast.success("Agent created — finish setup by attaching a number and a voice.");
      navigate(`/agents/${agent.id}/agent`);
    } catch (e) {
      toast.error(errMsg(e, "Couldn't save the agent. Please try again."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="ch-page page-compact an-page">
      <div className="ch-header">
        <PageHeader
          title="AI Agent Builder"
          subtitle="Describe your use case — Gemini writes the welcome message, the call prompt, and a rating template."
        />
        <div className="ch-header__actions">
          <Button onClick={() => navigate("/agents")}>
            <ArrowLeft size={14} />
            <span>Back to agents</span>
          </Button>
        </div>
      </div>

      {/* ── Top: Agent name (left) · use-case + Generate (right) ─────────── */}
      <div className="an-grid2">
        {/* LEFT: agent title (input) + the name the agent says on the call (dropdown) */}
        <Card style={{ padding: 16 }}>
          <label style={labelStyle}>
            <Sparkles size={14} style={{ color: "var(--blue)" }} /> Agent name
          </label>
          <Input
            value={agentName}
            onChange={(e) => setAgentName(e.target.value)}
            placeholder="e.g. Java Screening — Effigent"
            style={{ marginTop: 8 }}
            disabled={generating}
          />
          <small style={{ display: "block", marginTop: 6, fontSize: 12, color: "var(--text-muted)" }}>
            The title for this agent, shown in your agents list.
          </small>

          <label style={{ ...labelStyle, marginTop: 16 }}>Agent name</label>
          <Select
            value={personaName}
            onChange={(e) => setPersonaName(e.target.value)}
            disabled={generating}
            style={{ marginTop: 8 }}
          >
            {PERSONA_NAMES.map((name) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </Select>
          <small style={{ display: "block", marginTop: 6, fontSize: 12, color: "var(--text-muted)" }}>
            The name the agent says on the call — the welcome opens with “Hi, I'm {personaName}…”.
          </small>
        </Card>

        {/* RIGHT: use-case + Generate button (bottom-right) */}
        <Card style={{ padding: 16, display: "flex", flexDirection: "column" }}>
          <label style={labelStyle}>What kind of agent do you need?</label>
          <Textarea
            value={useCase}
            onChange={(e) => setUseCase(e.target.value)}
            placeholder={EXAMPLE}
            rows={3}
            style={{ marginTop: 8, width: "100%", resize: "vertical" }}
            disabled={generating}
          />
          <div style={{ display: "flex", gap: 10, marginTop: 12, alignItems: "center", justifyContent: "flex-end", flexWrap: "wrap" }}>
            {generating ? (
              <span style={{ fontSize: 13, color: "var(--text-muted)", marginRight: "auto" }}>
                Thinking through the call flow, questions, and rubric…
              </span>
            ) : null}
            {ready ? (
              <Button onClick={cancel} disabled={generating || saving}>
                <X size={14} />
                <span>Cancel</span>
              </Button>
            ) : null}
            <Button variant="primary" onClick={runGenerate} disabled={generating}>
              <Wand2 size={15} />
              <span>{generating ? "Generating…" : ready ? "Regenerate" : "Generate"}</span>
            </Button>
          </div>
        </Card>
      </div>

      {/* ── Generated, editable result ─────────────────────────────────── */}
      {ready ? (
        <>
          <div className="an-grid2" style={{ marginTop: 14 }}>
            {/* LEFT: agent welcome + prompt */}
            <Card style={{ padding: 16 }}>
              <div style={panelTitle}>
                <Sparkles size={14} /> Agent
              </div>

              <label style={fieldLabel}>Welcome message</label>
              <Textarea
                value={welcome}
                onChange={(e) => setWelcome(e.target.value)}
                rows={4}
                style={{ width: "100%", resize: "vertical" }}
              />

              <label style={fieldLabel}>Agent prompt</label>
              <Textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={22}
                style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-mono, ui-monospace, monospace)", fontSize: 13 }}
              />
            </Card>

            {/* RIGHT: rating template */}
            <Card style={{ padding: 16 }}>
              <div style={panelTitle}>
                <Save size={14} /> Rating template
              </div>

              <label style={fieldLabel}>Template name</label>
              <Input value={rtName} onChange={(e) => setRtName(e.target.value)} placeholder="Template name" />

              <label style={fieldLabel}>Description</label>
              <Input value={rtDesc} onChange={(e) => setRtDesc(e.target.value)} placeholder="What this template evaluates" />

              <label style={fieldLabel}>Rating prompt (instructions for the rating AI)</label>
              <Textarea
                value={rtPrompt}
                onChange={(e) => setRtPrompt(e.target.value)}
                rows={12}
                style={{ width: "100%", resize: "vertical", fontSize: 13 }}
              />

              <label style={fieldLabel}>Column headers — one per line</label>
              <Textarea
                value={rtColumns}
                onChange={(e) => setRtColumns(e.target.value)}
                rows={8}
                style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-mono, ui-monospace, monospace)", fontSize: 13 }}
                placeholder={"Java Fundamentals\nOOP Concepts\nSpring Boot\nREST APIs\nCommunication\nOverall Rating"}
              />
            </Card>
          </div>

          {/* ── Save ─────────────────────────────────────────────────────── */}
          <Card style={{ padding: 16, marginTop: 14, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13, color: "var(--text-muted)" }}>
              Saving creates a new draft agent (Gemini 2.5 Flash · Sarvam · Cartesia · Plivo) plus this rating template. You'll finish by attaching a phone number.
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <Button onClick={runGenerate} disabled={generating || saving}>
                <RefreshCw size={14} />
                <span>Regenerate</span>
              </Button>
              <Button variant="primary" onClick={save} disabled={saving || generating}>
                <Save size={15} />
                <span>{saving ? "Saving…" : "Save this agent"}</span>
              </Button>
            </div>
          </Card>
        </>
      ) : null}
    </div>
  );
}

const labelStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  fontSize: 14,
  fontWeight: 600,
  color: "var(--text-secondary)"
};
const panelTitle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 6,
  fontSize: 13,
  fontWeight: 700,
  color: "var(--text-secondary)",
  marginBottom: 6
};
const fieldLabel: CSSProperties = {
  display: "block",
  fontSize: 12,
  fontWeight: 600,
  color: "var(--text-muted)",
  margin: "12px 0 4px"
};
