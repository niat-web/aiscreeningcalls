import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AgentActionsRail } from "@/components/agent-builder/AgentActionsRail";
import { AgentChatPanel } from "@/components/agent-builder/AgentChatPanel";
import { AgentListPanel } from "@/components/agent-builder/AgentListPanel";
import { AgentSummaryCard } from "@/components/agent-builder/AgentSummaryCard";
import { AgentBuilderTabs } from "@/components/agent-builder/AgentBuilderTabs";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { PageHeader } from "@/components/ui/PageHeader";
import { useAgent, useAgentTestCall, useActivateAgent, useCreateAgent, useDeleteAgent, useUpdateAgent } from "@/hooks/useAgents";
import { useAgentEditorStore } from "@/stores/agentEditorStore";
import type { AgentRecord } from "@/types";
import AgentTabView from "./agent-tabs/AgentTabView";
import { AiPromptModal } from "@/components/agent-builder/AiPromptModal";
import LLMTabView from "./agent-tabs/LLMTabView";
import AudioTabView from "./agent-tabs/AudioTabView";
import EngineTabView from "./agent-tabs/EngineTabView";
import CallTabView from "./agent-tabs/CallTabView";
import AnalyticsTabView from "./agent-tabs/AnalyticsTabView";
import InboundTabView from "./agent-tabs/InboundTabView";
import ToolsTabView from "./agent-tabs/ToolsTabView";
import type { AgentTabKey } from "@screening/shared";
import { toast } from "@/components/ui/Toast";

interface AgentBuilderPageProps {
  tab: AgentTabKey;
}

function createDraftAgent(): AgentRecord {
  return {
    id: "",
    name: "My New Agent",
    createdAt: "",
    updatedAt: "",
    conversationEngine: "pipeline",
    geminiModel: "gemini-2.0-flash-live-001",
    geminiVoice: "Kore",
    telephonyProvider: "plivo",
    telephonyCredentialId: "",
    welcomeMessage: "",
    prompt: "",
    llmProvider: "Gemini",
    llmModel: "gemini-2.5-flash",
    llmTokens: 450,
    llmTemperature: 0.2,
    llmCredentialId: "",
    language: "English",
    sttProvider: "sarvam",
    sttModel: "saaras:v3",
    sttCredentialId: "",
    keywords: "",
    ttsProvider: "cartesia",
    ttsModel: "sonic-3",
    ttsVoiceName: "",
    ttsCredentialId: "",
    geminiCredentialId: "",
    ttsBufferSize: 200,
    ttsSpeedRate: 0.85,
    ttsSampleRate: 8000,
    ttsSimilarityBoost: 0.75,
    ttsStability: 0.5,
    ttsStyleExaggeration: 0,
    preciseTranscript: false,
    interruptAfterWords: 2,
    responseRate: "Balanced",
    endpointingMs: 100,
    linearDelayMs: 200,
    userOnlineDetection: false,
    userOnlinePrompt: "",
    invokeAfterSeconds: 9,
    ambientNoise: "None",
    noiseCancellation: false,
    recordingEnabled: false,
    voicemailDetection: false,
    dtmfEnabled: false,
    autoReschedule: false,
    autoCallbackEnabled: false,
    finalCallMessage: "",
    hangupOnSilence: true,
    hangupOnSilenceSeconds: 30,
    callTimeoutSeconds: 900,
    analyticsWebhookUrl: "",
    summarizationEnabled: false,
    extractionEnabled: false,
    extractionPrompt: "",
    ratingTemplate: "",
    calendarEnabled: false,
    calendarCredentialId: "",
    calendarHostEmail: "",
    calendarEventName: "",
    calendarEventDurationMinutes: 30
  };
}

function getErrorMessage(error: unknown, fallback: string) {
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

export default function AgentBuilderPage({ tab }: AgentBuilderPageProps) {
  const navigate = useNavigate();
  const { agentId } = useParams();
  const isDraftRoute = !agentId;
  const { data: fetchedAgent, isLoading } = useAgent(agentId);
  const createAgent = useCreateAgent();
  const updateAgent = useUpdateAgent(agentId ?? "");
  const deleteAgent = useDeleteAgent();
  const activateAgent = useActivateAgent();
  const requestTestCall = useAgentTestCall(agentId);
  const creationStartedRef = useRef(false);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [isActivateOpen, setIsActivateOpen] = useState(false);
  const [aiEditOpen, setAiEditOpen] = useState(false);
  const { drafts, hydrateDraft, replaceDraft, updateDraft, clearDraft } = useAgentEditorStore();

  useEffect(() => {
    if (!agentId || !fetchedAgent) {
      return;
    }

    hydrateDraft(agentId, fetchedAgent);
  }, [agentId, fetchedAgent, hydrateDraft]);

  useEffect(() => {
    if (!isDraftRoute || creationStartedRef.current) {
      return;
    }

    creationStartedRef.current = true;
    createAgent.mutate(createDraftAgent(), {
      onSuccess: (agent) => {
        replaceDraft(agent.id, agent, false);
        navigate(`/agents/${agent.id}/${tab}`, { replace: true });
      },
      onError: (error) => {
        // Do NOT reset creationStartedRef here. This effect depends on
        // `createAgent`, whose identity changes when the mutation settles —
        // resetting the guard would re-fire the request in a loop (and spam
        // the same error toast). One attempt per draft route is correct.
        toast.error(getErrorMessage(error, "Unable to create a new agent draft right now."));
        // Don't strand the user on a blank "Creating a new draft agent…" page
        // (e.g. when /agents/new is opened directly while at the plan limit).
        navigate("/agents", { replace: true });
      }
    });
  }, [createAgent, isDraftRoute, navigate, replaceDraft, tab]);

  const draftEntry = agentId ? drafts[agentId] : undefined;
  const agent = useMemo(() => {
    if (isDraftRoute) {
      return null;
    }

    return draftEntry?.draft ?? fetchedAgent ?? null;
  }, [draftEntry?.draft, fetchedAgent, isDraftRoute]);
  const isDirty = draftEntry?.dirty ?? false;

  function handleAgentChange(changes: Partial<AgentRecord>) {
    if (!agentId) {
      return;
    }

    updateDraft(agentId, changes);
  }

  // Which personalization field the caret was last in — drives where the rail's
  // Variables palette inserts a {token}. Defaults to the welcome message.
  const [lastFocusedField, setLastFocusedField] = useState<"welcome" | "prompt">("welcome");

  // Insert a {variable} token at the caret in the last-focused field (welcome or
  // prompt). Falls back to appending if the textarea isn't currently mounted.
  function handleInsertVariable(name: string) {
    if (!agent) return;
    const isPrompt = lastFocusedField === "prompt";
    const fieldId = isPrompt ? "agent-prompt-field" : "agent-welcome-message";
    const key = isPrompt ? "prompt" : "welcomeMessage";
    const current = (isPrompt ? agent.prompt : agent.welcomeMessage) ?? "";
    const token = `{${name}}`;
    const el = document.getElementById(fieldId) as HTMLTextAreaElement | null;
    if (el && typeof el.selectionStart === "number") {
      const start = el.selectionStart;
      const end = el.selectionEnd ?? start;
      const next = current.slice(0, start) + token + current.slice(end);
      handleAgentChange({ [key]: next } as Partial<AgentRecord>);
      requestAnimationFrame(() => {
        el.focus();
        const pos = start + token.length;
        el.setSelectionRange(pos, pos);
      });
    } else {
      handleAgentChange({ [key]: current + token } as Partial<AgentRecord>);
    }
  }

  // Add a custom personalization variable (deduped, case-insensitive). name /
  // phone / email are always-available built-ins, never stored.
  function handleAddVariable(rawName: string) {
    if (!agent) return;
    const name = rawName.trim();
    if (!name) return;
    const lower = name.toLowerCase();
    if (["name", "phone", "email"].includes(lower)) return;
    const existing = agent.variables ?? [];
    if (existing.some((v) => v.toLowerCase() === lower)) return;
    handleAgentChange({ variables: [...existing, name] });
  }

  function handleRemoveVariable(name: string) {
    if (!agent) return;
    handleAgentChange({ variables: (agent.variables ?? []).filter((v) => v !== name) });
  }

  function handleSave() {
    if (!agentId || !agent) {
      return;
    }

    updateAgent.mutate(agent, {
      onSuccess: (savedAgent) => {
        replaceDraft(savedAgent.id, savedAgent, false);
      },
      onError: (error) => {
        toast.error(getErrorMessage(error, "Unable to save this agent right now."));
      }
    });
  }

  function handleDelete() {
    if (!agentId || !agent) {
      return;
    }
    setIsDeleteOpen(true);
  }

  function handleConfirmDelete() {
    if (!agentId) {
      return;
    }

    deleteAgent.mutate(agentId, {
      onSuccess: () => {
        clearDraft(agentId);
        setIsDeleteOpen(false);
        navigate("/agents", { replace: true });
      },
      onError: (error) => {
        setIsDeleteOpen(false);
        toast.error(getErrorMessage(error, "Unable to delete this agent."));
      }
    });
  }

  async function handleCopyId() {
    if (!agent?.id) return;
    await navigator.clipboard.writeText(agent.id);
    toast("Agent ID copied");
  }

  async function handleShare() {
    if (!agent?.id) return;
    await navigator.clipboard.writeText(`${window.location.origin}/agents/${agent.id}/${tab}`);
    toast("Agent link copied");
  }

  function handlePromptAssist() {
    if (!agent) {
      return;
    }
    setAiEditOpen(true);
  }

  function handleSetInbound() {
    if (!agent?.id) {
      return;
    }

    navigate(`/agents/${agent.id}/inbound`);
  }

  function handleRequestTest(
    mode: "call" | "browser",
    phoneNumber: string,
    variables?: Record<string, string>
  ) {
    if (!agent?.id || !phoneNumber.trim()) {
      return;
    }

    requestTestCall.mutate(
      {
        phoneNumber: phoneNumber.trim(),
        mode,
        ...(variables && Object.keys(variables).length > 0 ? { variables } : {})
      },
      {
        onSuccess: (response) => {
          toast.success(response.message);
        },
        onError: (error) => {
          toast.error(getErrorMessage(error, "Unable to start a test call right now."));
        }
      }
    );
  }

  if (isDraftRoute) {
    return (
      <div className="agent-workspace">
        <div className="agent-workspace__body">
          <AgentListPanel />
          <Card className="agent-workspace__placeholder">Creating a new draft agent...</Card>
          <AgentActionsRail />
        </div>
      </div>
    );
  }

  if (!isDraftRoute && isLoading && !draftEntry) {
    return (
      <div className="agent-workspace">
        <div className="agent-workspace__body">
          <AgentListPanel />
          <Card className="agent-workspace__placeholder">Loading agent...</Card>
          <AgentActionsRail />
        </div>
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="agent-workspace">
        <div className="agent-workspace__body">
          <AgentListPanel />
          <EmptyState
            title="Agent not found"
            description="This agent record is not available in the database. Select another agent or create a new one."
          />
          <AgentActionsRail />
        </div>
      </div>
    );
  }

  const tabContent = {
    agent: <AgentTabView agent={agent} onAgentChange={handleAgentChange} onAiEdit={handlePromptAssist} onFieldFocus={setLastFocusedField} />,
    llm: <LLMTabView agent={agent} onAgentChange={handleAgentChange} />,
    audio: <AudioTabView agent={agent} onAgentChange={handleAgentChange} />,
    engine: <EngineTabView agent={agent} onAgentChange={handleAgentChange} />,
    call: <CallTabView agent={agent} onAgentChange={handleAgentChange} />,
    analytics: <AnalyticsTabView agent={agent} onAgentChange={handleAgentChange} />,
    inbound: <InboundTabView agent={agent} />,
    tools: <ToolsTabView agent={agent} onAgentChange={handleAgentChange} />
  }[tab];

  // Inactive state comes from the SERVER copy (fetchedAgent), not the local
  // draft — activity flags are server-derived and must not be maskable by
  // unsaved edits. While inactive, the whole setup area (center + right rail)
  // is blurred and non-interactive behind an overlay with an Activate action.
  const isInactive = Boolean(fetchedAgent?.inactive);
  const inactiveDays = fetchedAgent?.inactiveDays ?? 0;

  function handleConfirmActivate() {
    if (!agentId) return;
    activateAgent.mutate(agentId, {
      onSuccess: () => {
        setIsActivateOpen(false);
        toast.success("Agent activated — welcome audio is warming up.");
      },
      onError: (error) => {
        setIsActivateOpen(false);
        toast.error(getErrorMessage(error, "Unable to activate this agent."));
      }
    });
  }

  return (
    <div className="agent-workspace">
      <div className={`agent-workspace__body${isInactive ? " agent-workspace__body--inactive" : ""}`}>
        <AgentListPanel />
        <div className="agent-workspace__center">
          <AgentSummaryCard
            agent={agent}
            onAgentChange={handleAgentChange}
            onCopyId={handleCopyId}
            onShare={handleShare}
          />
          <AgentBuilderTabs agentId={agent.id} />
          <div className="agent-workspace__tab-scroll">
            {tabContent}
          </div>
        </div>
        {isChatOpen && agent && !isInactive ? (
          <AgentChatPanel agent={agent} onClose={() => setIsChatOpen(false)} />
        ) : (
          <AgentActionsRail
            agent={agent}
            isDirty={isDirty}
            isSaving={updateAgent.isPending}
            isDeleting={deleteAgent.isPending}
            isChatOpen={isChatOpen}
            onSave={handleSave}
            onDelete={handleDelete}
            onSetInbound={handleSetInbound}
            onRequestTest={handleRequestTest}
            onInsertVariable={handleInsertVariable}
            onAddVariable={handleAddVariable}
            onRemoveVariable={handleRemoveVariable}
            onToggleChat={() => setIsChatOpen(!isChatOpen)}
          />
        )}
        {isInactive ? (
          <div className="agent-inactive-overlay" role="alert">
            <div className="agent-inactive-overlay__card">
              <h3 className="agent-inactive-overlay__title">This agent is inactive</h3>
              <p className="agent-inactive-overlay__text">
                {inactiveDays > 365
                  ? "It was marked inactive, so its welcome audio isn't kept warm on the server and it's skipped by the boot prewarm."
                  : `No activity for ${Math.max(inactiveDays, 30)}+ days, so its welcome audio isn't kept warm on the server and it's skipped by the boot prewarm.`}
              </p>
              <Button variant="primary" onClick={() => setIsActivateOpen(true)}>
                Activate agent
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      <ConfirmDialog
        open={isActivateOpen}
        title={`Activate ${agent?.name || "this agent"}?`}
        description="Are you sure you want to activate this agent? Its welcome audio will be re-warmed on the server and it will show and dial normally again."
        confirmLabel="Activate"
        cancelLabel="Cancel"
        isLoading={activateAgent.isPending}
        onConfirm={handleConfirmActivate}
        onCancel={() => setIsActivateOpen(false)}
      />
      <ConfirmDialog
        open={isDeleteOpen}
        tone="danger"
        title={`Delete ${agent?.name || "this agent"}?`}
        description="This action cannot be undone. The agent and its configuration will be permanently removed."
        confirmLabel="Delete agent"
        cancelLabel="Cancel"
        isLoading={deleteAgent.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setIsDeleteOpen(false)}
      />
      <AiPromptModal
        open={aiEditOpen}
        currentPrompt={agent?.prompt ?? ""}
        onClose={() => setAiEditOpen(false)}
        onApply={(prompt) => handleAgentChange({ prompt })}
      />
    </div>
  );
}
