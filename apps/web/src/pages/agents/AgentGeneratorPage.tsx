import { useState, type CSSProperties } from "react";
import { useNavigate } from "react-router-dom";
import { Sparkles, ArrowLeft, RefreshCw, Save, Wand2, X, Lightbulb, ChevronRight } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import { Modal } from "@/components/ui/Modal";
import { toast } from "@/components/ui/Toast";
import { useGenerateAgent, useCreateAgent } from "@/hooks/useAgents";
import { useCreateRatingTemplate } from "@/hooks/useRatingTemplates";

// Ready-made use-case descriptions shown in the "Examples" modal. New users
// often don't know what to type — clicking one drops a solid starting point into
// the "Describe the screening call" box, which they can then tweak and Generate.
interface UseCaseExample {
  title: string;
  category: string;
  text: string;
}

const USE_CASE_EXAMPLES: UseCaseExample[] = [
  {
    title: "Technical screening (MERN)",
    category: "Technical screening",
    text:
      "A technical screening call for Full Stack (MERN) developers — ReactJS, NodeJS, Express, and MongoDB. " +
      "Ask 5 questions covering core concepts and one practical scenario, then rate each answer plus overall communication."
  },
  {
    title: "Technical screening (Java + Spring Boot)",
    category: "Technical screening",
    text:
      "A short technical screening call for Java + Spring Boot backend developers at Effigent Software Solutions. " +
      "Ask 8 questions on Java fundamentals, OOP, Spring Boot, and REST APIs, and rate technical depth and clarity."
  },
  {
    title: "Communication-only screening",
    category: "Communication screening",
    text:
      "A communication screening call for the Implementation Engineer role at MoEngage. " +
      "Ask 5 situational and communication questions to assess spoken English, fluency, and clarity of thought — no coding."
  },
  {
    title: "Drive / availability confirmation",
    category: "Logistics",
    text:
      "A short call to confirm whether the candidate can attend the offline drive on 24th July. " +
      "Capture their availability (yes/no), preferred date and time if not, and any blockers."
  },
  {
    title: "Interview scheduling / callback",
    category: "Scheduling",
    text:
      "A scheduling call to book a technical interview. Ask the candidate for a preferred day and time, " +
      "confirm their email, and capture the agreed slot so we can send a calendar invite."
  },
  {
    title: "Internship interest check",
    category: "Lead qualification",
    text:
      "A quick interest-check call for a 6-month software internship. Confirm the candidate is still interested, " +
      "ask about their current status and notice period, and capture how soon they can start."
  },
  {
    title: "Offer / joining confirmation",
    category: "Follow-up",
    text:
      "A follow-up call to confirm the candidate has received the offer letter, whether they intend to accept, " +
      "and their expected joining date. Capture any concerns blocking them from accepting."
  }
];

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
  // Optional structured details — all blank-able. "Calling from" defaults to
  // NxtWave and is spoken in the opener ("...calling from NxtWave...").
  const [callingFromCompany, setCallingFromCompany] = useState("NxtWave");
  const [roleTitle, setRoleTitle] = useState("");
  const [clientCompany, setClientCompany] = useState("");
  const [questionCount, setQuestionCount] = useState("");
  const [focusAreas, setFocusAreas] = useState("");
  const [ready, setReady] = useState(false);
  const [saving, setSaving] = useState(false);
  const [examplesOpen, setExamplesOpen] = useState(false);
  // ── Guided wizard: questions are asked ONE step at a time. `step` is the
  // current wizard position; `editMode` re-opens the wizard over an existing
  // result (via the summary bar's Edit button) without losing anything.
  const [step, setStep] = useState(1);
  const [editMode, setEditMode] = useState(false);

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
      const bp = await generate.mutateAsync({
        useCase: uc,
        personaName,
        callingFromCompany: callingFromCompany.trim() || undefined,
        roleTitle: roleTitle.trim() || undefined,
        clientCompany: clientCompany.trim() || undefined,
        questionCount: questionCount.trim() || undefined,
        focusAreas: focusAreas.trim() || undefined
      });
      // Keep a name the user already typed; otherwise use the generated suggestion.
      setAgentName((prev) => (prev.trim() ? prev : bp.agentName || ""));
      setWelcome(bp.welcomeMessage || "");
      setPrompt(bp.systemPrompt || "");
      setRtName(bp.ratingTemplate?.name || "");
      setRtDesc(bp.ratingTemplate?.description || "");
      setRtPrompt(bp.ratingTemplate?.prompt || "");
      setRtColumns((bp.ratingTemplate?.columnHeaders || []).join("\n"));
      setReady(true);
      setEditMode(false);
    } catch (e) {
      toast.error(errMsg(e, "Generation failed. Please try again."));
    }
  }

  // ── Wizard steps: each asks ONE thing, with Cancel / Back / Next under it.
  const WIZARD_STEPS = [
    "Agent title",
    "Spoken name",
    "Describe the call",
    "Company & role",
    "Final details"
  ];
  const totalSteps = WIZARD_STEPS.length;
  const showWizard = !ready || editMode;

  function handleNext() {
    // The description is the only required input — checked when leaving step 3.
    if (step === 3 && useCase.trim().length < 3) {
      toast.error("Describe your screening call first — it drives everything the AI generates.");
      return;
    }
    setStep((s) => Math.min(totalSteps, s + 1));
  }

  function handleBack() {
    setStep((s) => Math.max(1, s - 1));
  }

  function handleCancel() {
    if (editMode) {
      // Editing an existing result — just return to it, nothing lost.
      setEditMode(false);
      return;
    }
    navigate("/agents");
  }

  function openEdit() {
    setEditMode(true);
    setStep(1);
  }

  async function handleSubmit() {
    if (useCase.trim().length < 3) {
      toast.error("Describe your screening call first.");
      setStep(3);
      return;
    }
    await runGenerate();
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

  function applyExample(text: string) {
    setUseCase(text);
    setExamplesOpen(false);
    // Jump the wizard to the description step with the example dropped in. If a
    // result already exists, re-open the wizard in edit mode over it.
    if (ready) setEditMode(true);
    setStep(3);
    toast("Example applied — tweak it, then continue.");
  }

  return (
    <div className="ch-page page-compact an-page">
      {/* Header row — back link (left) · Examples button (right) */}
      <div style={headerRow}>
        <button type="button" onClick={() => navigate("/agents")} style={backLinkStyle}>
          <ArrowLeft size={15} />
          <span>Back to agents</span>
        </button>
        <Button onClick={() => setExamplesOpen(true)} disabled={generating}>
          <Lightbulb size={15} />
          <span>Examples</span>
        </Button>
      </div>


      {/* ── GUIDED WIZARD: one question per step ─────────────────────────── */}
      {showWizard ? (
        <div style={wizardWrap}>
          {/* Step progress: 1 ─ 2 ─ 3 ─ 4 ─ 5 with labels */}
          <div style={progressRow}>
            {WIZARD_STEPS.map((label, i) => {
              const n = i + 1;
              const state = n < step ? "done" : n === step ? "current" : "todo";
              return (
                <div key={label} style={progressItem}>
                  <span
                    style={{
                      ...progressDot,
                      ...(state === "done" ? progressDotDone : {}),
                      ...(state === "current" ? progressDotCurrent : {})
                    }}
                  >
                    {n}
                  </span>
                  <span style={{ ...progressLabel, ...(state === "current" ? { color: "var(--text-primary)", fontWeight: 700 } : {}) }}>
                    {label}
                  </span>
                  {n < totalSteps ? <span style={progressLine} /> : null}
                </div>
              );
            })}
          </div>

          <Card style={wizardCard}>
            <div style={wizardStepCount}>Step {step} of {totalSteps}</div>

            {step === 1 ? (
              <>
                <h2 style={wizardQuestion}>What should this agent be called?</h2>
                <p style={wizardHint}>Internal label shown in your agents list — candidates never hear this. Leave blank and the AI will suggest one.</p>
                <Input
                  autoFocus
                  value={agentName}
                  onChange={(e) => setAgentName(e.target.value)}
                  placeholder="e.g. Java Screening — Effigent"
                  disabled={generating}
                />
              </>
            ) : null}

            {step === 2 ? (
              <>
                <h2 style={wizardQuestion}>What name should the agent speak with?</h2>
                <p style={wizardHint}>The voice persona — the welcome opens with &ldquo;Hi, I&rsquo;m {personaName}&hellip;&rdquo;.</p>
                <Select value={personaName} onChange={(e) => setPersonaName(e.target.value)} disabled={generating}>
                  {PERSONA_NAMES.map((name) => (
                    <option key={name} value={name}>{name}</option>
                  ))}
                </Select>
              </>
            ) : null}

            {step === 3 ? (
              <>
                <h2 style={wizardQuestion}>Describe the screening call</h2>
                <p style={wizardHint}>
                  Mention the role, company, how many questions, and what to evaluate — the more specific, the better the result.{" "}
                  <button type="button" style={inlineLinkBtn} onClick={() => setExamplesOpen(true)}>
                    Browse examples
                  </button>
                </p>
                <Textarea
                  autoFocus
                  value={useCase}
                  onChange={(e) => setUseCase(e.target.value)}
                  placeholder={EXAMPLE}
                  rows={6}
                  style={{ width: "100%", resize: "vertical" }}
                  disabled={generating}
                />
              </>
            ) : null}

            {step === 4 ? (
              <>
                <h2 style={wizardQuestion}>Who is calling, and for which role?</h2>
                <p style={wizardHint}>Both optional. &ldquo;Calling from&rdquo; is spoken in the opener — &ldquo;Hi, I&rsquo;m {personaName}, calling from {callingFromCompany || "…"}&hellip;&rdquo;.</p>
                <label style={optField}>
                  <span style={optLabel}>Calling from (company)</span>
                  <Input
                    autoFocus
                    value={callingFromCompany}
                    onChange={(e) => setCallingFromCompany(e.target.value)}
                    placeholder="NxtWave"
                    disabled={generating}
                  />
                </label>
                <label style={{ ...optField, marginTop: 12 }}>
                  <span style={optLabel}>Role / position</span>
                  <Input
                    value={roleTitle}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    placeholder="e.g. Full Stack Developer"
                    disabled={generating}
                  />
                </label>
              </>
            ) : null}

            {step === 5 ? (
              <>
                <h2 style={wizardQuestion}>Any final details?</h2>
                <p style={wizardHint}>All optional — they sharpen the generated questions and rating rubric.</p>
                <div style={optionalGrid}>
                  <label style={optField}>
                    <span style={optLabel}>Client / hiring company</span>
                    <Input
                      autoFocus
                      value={clientCompany}
                      onChange={(e) => setClientCompany(e.target.value)}
                      placeholder="e.g. MoEngage"
                      disabled={generating}
                    />
                  </label>
                  <label style={optField}>
                    <span style={optLabel}>Number of questions</span>
                    <Input
                      value={questionCount}
                      onChange={(e) => setQuestionCount(e.target.value)}
                      placeholder="e.g. 5"
                      disabled={generating}
                    />
                  </label>
                </div>
                <label style={{ ...optField, marginTop: 12 }}>
                  <span style={optLabel}>Focus areas / skills to evaluate</span>
                  <Input
                    value={focusAreas}
                    onChange={(e) => setFocusAreas(e.target.value)}
                    placeholder="e.g. ReactJS, NodeJS, MongoDB, communication"
                    disabled={generating}
                  />
                </label>
              </>
            ) : null}

            {/* Step nav: Cancel · Back · Next / Submit */}
            <div style={wizardNav}>
              <Button onClick={handleCancel} disabled={generating}>
                <X size={14} />
                <span>Cancel</span>
              </Button>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                {generating ? (
                  <span style={{ fontSize: 13, color: "var(--text-muted)" }}>
                    Thinking through the call flow, questions, and rubric&hellip;
                  </span>
                ) : null}
                {step > 1 ? (
                  <Button onClick={handleBack} disabled={generating}>
                    <span>Back</span>
                  </Button>
                ) : null}
                {step < totalSteps ? (
                  <Button variant="primary" onClick={handleNext} disabled={generating}>
                    <span>Next</span>
                    <ChevronRight size={15} />
                  </Button>
                ) : (
                  <Button variant="primary" onClick={handleSubmit} disabled={generating}>
                    <Wand2 size={15} />
                    <span>{generating ? "Generating…" : "Submit"}</span>
                  </Button>
                )}
              </div>
            </div>
          </Card>
        </div>
      ) : null}

      {/* ── RESULT: inputs summary (with Edit) + agent LEFT · template RIGHT ── */}
      {ready && !editMode ? (
        <>
          {/* Everything the user answered, at the top, editable via Edit. */}
          <Card style={{ ...cardStyle, marginBottom: 14 }}>
            <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div style={panelTitle}>
                <Sparkles size={14} /> Your inputs
              </div>
              <Button onClick={openEdit} disabled={saving || generating}>
                <span>Edit</span>
              </Button>
            </div>
            <div style={summaryGrid}>
              <div style={summaryItem}><span style={optLabel}>Agent title</span><span style={summaryValue}>{agentName.trim() || "Auto-suggested"}</span></div>
              <div style={summaryItem}><span style={optLabel}>Spoken name</span><span style={summaryValue}>{personaName}</span></div>
              <div style={summaryItem}><span style={optLabel}>Calling from</span><span style={summaryValue}>{callingFromCompany.trim() || "—"}</span></div>
              <div style={summaryItem}><span style={optLabel}>Role / position</span><span style={summaryValue}>{roleTitle.trim() || "—"}</span></div>
              <div style={summaryItem}><span style={optLabel}>Client company</span><span style={summaryValue}>{clientCompany.trim() || "—"}</span></div>
              <div style={summaryItem}><span style={optLabel}>Questions</span><span style={summaryValue}>{questionCount.trim() || "—"}</span></div>
              <div style={summaryItem}><span style={optLabel}>Focus areas</span><span style={summaryValue}>{focusAreas.trim() || "—"}</span></div>
            </div>
            <div style={{ ...summaryItem, marginTop: 10 }}>
              <span style={optLabel}>Screening call description</span>
              <span style={{ ...summaryValue, fontWeight: 500, color: "var(--text-secondary)" }}>{useCase}</span>
            </div>
          </Card>
          <div style={{ ...stepHeader, marginTop: 8 }}>
            Review &amp; edit, then save
          </div>

          <div className="an-grid2" style={{ marginTop: 10 }}>
            {/* LEFT: agent welcome + prompt */}
            <Card style={cardStyle}>
              <div style={panelTitle}>
                <Sparkles size={14} /> Conversation
              </div>

              <label style={fieldLabel}>Welcome message</label>
              <Textarea
                value={welcome}
                onChange={(e) => setWelcome(e.target.value)}
                rows={4}
                style={{ width: "100%", resize: "vertical" }}
              />

              <label style={fieldLabel}>Call prompt</label>
              <Textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={22}
                style={{ width: "100%", resize: "vertical", fontFamily: "var(--font-mono, ui-monospace, monospace)", fontSize: 13 }}
              />
            </Card>

            {/* RIGHT: rating template */}
            <Card style={cardStyle}>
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

          {/* ── Save bar ─────────────────────────────────────────────────── */}
          <Card style={{ padding: 16, marginTop: 14, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13, color: "var(--text-muted)", maxWidth: 520 }}>
              Saving creates a real screening agent (Gemini 2.5 Flash · Sarvam · Cartesia · Plivo) plus this rating template.
              You&rsquo;ll finish setup by attaching a phone number and a voice.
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

      {/* ── Examples modal: pick a ready-made use case ───────────────────── */}
      <Modal
        open={examplesOpen}
        onClose={() => setExamplesOpen(false)}
        title="Example use cases"
        subtitle="Pick one to drop a starting description into the box, then tweak it before generating."
        width={620}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          {USE_CASE_EXAMPLES.map((ex) => (
            <button
              key={ex.title}
              type="button"
              onClick={() => applyExample(ex.text)}
              style={exampleCardStyle}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = "var(--blue)")}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = "var(--card-border)")}
            >
              <div style={{ flex: 1 }}>
                <div style={exampleTitleStyle}>
                  <span style={exampleTagStyle}>{ex.category}</span>
                  {ex.title}
                </div>
                <div style={exampleTextStyle}>{ex.text}</div>
              </div>
              <ChevronRight size={18} style={{ color: "var(--text-muted)", flex: "none", marginTop: 2 }} />
            </button>
          ))}
        </div>
      </Modal>
    </div>
  );
}

const headerRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 12,
  marginBottom: 16
};

// ── Wizard styles ───────────────────────────────────────────────────────────
const wizardWrap: CSSProperties = {
  maxWidth: 680,
  margin: "0 auto",
  display: "flex",
  flexDirection: "column",
  gap: 18
};
const progressRow: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  gap: 0,
  flexWrap: "wrap"
};
const progressItem: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8
};
const progressDot: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 26,
  height: 26,
  borderRadius: "50%",
  border: "2px solid var(--card-border, #e5e7eb)",
  background: "var(--card-bg, #fff)",
  color: "var(--text-muted)",
  fontSize: 12,
  fontWeight: 700,
  flex: "none"
};
const progressDotDone: CSSProperties = {
  background: "var(--blue-soft, rgba(59,130,246,0.14))",
  borderColor: "var(--blue)",
  color: "var(--blue)"
};
const progressDotCurrent: CSSProperties = {
  background: "var(--blue)",
  borderColor: "var(--blue)",
  color: "#fff"
};
const progressLabel: CSSProperties = {
  fontSize: 12,
  color: "var(--text-muted)",
  whiteSpace: "nowrap"
};
const progressLine: CSSProperties = {
  display: "inline-block",
  width: 26,
  height: 2,
  margin: "0 10px",
  background: "var(--card-border, #e5e7eb)",
  borderRadius: 2
};
const wizardCard: CSSProperties = {
  padding: "26px 30px 22px"
};
const wizardStepCount: CSSProperties = {
  fontSize: 12,
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: 0.5,
  color: "var(--blue)",
  marginBottom: 8
};
const wizardQuestion: CSSProperties = {
  margin: "0 0 6px",
  fontSize: 19,
  fontWeight: 700,
  color: "var(--text-primary)"
};
const wizardHint: CSSProperties = {
  margin: "0 0 16px",
  fontSize: 13,
  lineHeight: 1.55,
  color: "var(--text-muted)"
};
const wizardNav: CSSProperties = {
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: 10,
  marginTop: 24,
  paddingTop: 16,
  borderTop: "1px solid var(--card-border, #eef0f3)",
  flexWrap: "wrap"
};
const inlineLinkBtn: CSSProperties = {
  border: "none",
  background: "transparent",
  color: "var(--blue)",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  padding: 0,
  textDecoration: "underline"
};
const summaryGrid: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
  gap: 12,
  marginTop: 8
};
const summaryItem: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 3
};
const summaryValue: CSSProperties = {
  fontSize: 13.5,
  fontWeight: 600,
  color: "var(--text-primary)",
  lineHeight: 1.5,
  overflowWrap: "anywhere"
};
const optionalHeader: CSSProperties = {
  marginTop: 16,
  marginBottom: 8,
  fontSize: 12,
  fontWeight: 700,
  textTransform: "uppercase",
  letterSpacing: 0.4,
  color: "var(--text-muted)"
};
const optionalGrid: CSSProperties = {
  display: "grid",
  gridTemplateColumns: "repeat(2, minmax(0, 1fr))",
  gap: 10
};
const optField: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 5
};
const optLabel: CSSProperties = {
  fontSize: 12,
  fontWeight: 600,
  color: "var(--text-secondary)"
};
const exampleCardStyle: CSSProperties = {
  display: "flex",
  alignItems: "flex-start",
  gap: 12,
  width: "100%",
  textAlign: "left",
  padding: "12px 14px",
  border: "1px solid var(--card-border)",
  borderRadius: 10,
  background: "var(--card-bg, transparent)",
  cursor: "pointer",
  transition: "border-color 140ms ease"
};
const exampleTitleStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  flexWrap: "wrap",
  fontSize: 14,
  fontWeight: 600,
  color: "var(--text-primary)"
};
const exampleTagStyle: CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  color: "var(--blue)",
  background: "var(--blue-soft, rgba(59,130,246,0.12))",
  padding: "2px 8px",
  borderRadius: 999
};
const exampleTextStyle: CSSProperties = {
  marginTop: 6,
  fontSize: 12.5,
  lineHeight: 1.5,
  color: "var(--text-muted)"
};
const backLinkStyle: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "6px 10px 6px 6px",
  fontSize: 13,
  fontWeight: 600,
  color: "var(--text-secondary)",
  background: "transparent",
  border: "none",
  borderRadius: 8,
  cursor: "pointer"
};
const titleStyle: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  fontSize: 24,
  fontWeight: 700,
  margin: 0,
  color: "var(--text-primary)"
};
const subtitleStyle: CSSProperties = {
  margin: "8px 0 0",
  fontSize: 14,
  lineHeight: 1.5,
  color: "var(--text-muted)",
  maxWidth: 680
};
const iconBadge: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 34,
  height: 34,
  borderRadius: 10,
  background: "var(--blue-soft, rgba(59,130,246,0.12))",
  color: "var(--blue)"
};
const cardStyle: CSSProperties = {
  padding: 18
};
const stepHeader: CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 10,
  fontSize: 15,
  fontWeight: 700,
  color: "var(--text-primary)",
  marginBottom: 14
};
const stepBadge: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 24,
  height: 24,
  borderRadius: "50%",
  background: "var(--blue)",
  color: "#fff",
  fontSize: 13,
  fontWeight: 700,
  flex: "none"
};
const helperText: CSSProperties = {
  display: "block",
  marginTop: 6,
  fontSize: 12,
  color: "var(--text-muted)"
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
