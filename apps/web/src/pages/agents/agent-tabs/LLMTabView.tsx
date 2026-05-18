import { useEffect } from "react";
import { Input } from "@/components/ui/Input";
import { Combobox } from "@/components/ui/Combobox";
import { Slider } from "@/components/ui/Slider";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import { useAiCredentials, type AiProvider } from "@/hooks/useAiCredentials";
import { useKnowledgeBases } from "@/hooks/useKnowledgeBases";
import type { AgentRecord } from "@/types";

interface LLMTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
}

// Option values match backend titleCase output (readProvider lowercases on save,
// mapAgent→titleCase returns "Openai"/"Groq"/"Gemini" on load).
const LLM_PROVIDERS: { value: string; label: string }[] = [
  { value: "Openai", label: "OpenAI" },
  { value: "Groq", label: "Groq" },
  { value: "Cerebras", label: "Cerebras (fastest)" },
  { value: "Gemini", label: "Google Gemini" }
];

const MODELS_BY_PROVIDER: Record<string, string[]> = {
  openai: ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini", "gpt-4.1", "gpt-4.1-nano", "o4-mini"],
  groq: [
    "llama-3.1-8b-instant",
    "llama-3.3-70b-versatile",
    "llama-3.1-70b-versatile",
    "openai/gpt-oss-20b",
    "mixtral-8x7b-32768",
    "gemma2-9b-it"
  ],
  cerebras: [
    // Free-tier IDs as of May 2026 — see Limits page in Cerebras console.
    // llama3.1-8b is being deprecated 2026-05-27; verify the current list
    // at GET https://api.cerebras.ai/v1/models when adding new entries.
    "llama3.1-8b",
    "qwen-3-235b-a22b-instruct-2507",
    "gpt-oss-120b",
    "zai-glm-4.7"
  ],
  gemini: [
    // Only REAL Gemini models verified to exist in Google's catalogue.
    // Non-existent IDs return HTTP 400 and break every agent call.
    "gemini-2.5-flash-lite",
    "gemini-2.5-flash",
    "gemini-2.5-pro",
    "gemini-2.0-flash-lite",
    "gemini-2.0-flash",
    "gemini-1.5-flash",
    "gemini-1.5-pro"
  ]
};

function providerKey(llmProvider: string): AiProvider {
  const lower = llmProvider.toLowerCase();
  if (lower === "groq") return "groq";
  if (lower === "cerebras") return "cerebras";
  if (lower === "gemini") return "gemini";
  return "openai";
}

export default function LLMTabView({ agent, onAgentChange }: LLMTabViewProps) {
  const provider = providerKey(agent.llmProvider);
  const { data: credentials = [] } = useAiCredentials(provider);
  const { data: knowledgeBases = [] } = useKnowledgeBases();
  const modelOptions = MODELS_BY_PROVIDER[provider] ?? MODELS_BY_PROVIDER.openai;
  const selectedKbIds = agent.knowledgeBaseIds ?? [];

  function toggleKnowledgeBase(id: string) {
    const next = selectedKbIds.includes(id)
      ? selectedKbIds.filter((kbId) => kbId !== id)
      : [...selectedKbIds, id];
    onAgentChange({ knowledgeBaseIds: next });
  }

  // If the currently selected model isn't valid for the selected provider,
  // snap it to the first valid model for that provider.
  useEffect(() => {
    if (!modelOptions.includes(agent.llmModel)) {
      onAgentChange({ llmModel: modelOptions[0], llmCredentialId: "" });
    }
  }, [provider, agent.llmModel, modelOptions, onAgentChange]);

  // Credentials come only from the database (no env fallback). Once this
  // provider's credentials load, lock in the org's default credential — or
  // re-select if the saved one belongs to a different provider.
  useEffect(() => {
    if (credentials.length === 0) return;
    const valid = agent.llmCredentialId && credentials.some((c) => c.id === agent.llmCredentialId);
    if (valid) return;
    const preferred = credentials.find((c) => c.isDefault) ?? credentials[0];
    onAgentChange({ llmCredentialId: preferred.id });
  }, [credentials, agent.llmCredentialId, onAgentChange]);

  return (
    <div className="tab-stack">
      <SectionCard title="Choose LLM model">
        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Provider</span>
            <Combobox
              value={agent.llmProvider}
              ariaLabel="LLM provider"
              options={LLM_PROVIDERS.map((p) => ({ value: p.value, label: p.label }))}
              onChange={(newProvider) => {
                const newKey = providerKey(newProvider);
                const newModels = MODELS_BY_PROVIDER[newKey] ?? MODELS_BY_PROVIDER.openai;
                onAgentChange({
                  llmProvider: newProvider,
                  llmModel: newModels[0],
                  llmCredentialId: ""
                });
              }}
            />
          </label>
          <label className="field">
            <span>Model</span>
            <Combobox
              value={agent.llmModel}
              ariaLabel="LLM model"
              searchable={modelOptions.length > 5}
              options={modelOptions.map((m) => ({ value: m, label: m }))}
              onChange={(newModel) => onAgentChange({ llmModel: newModel })}
            />
          </label>
        </div>
        <label className="field" style={{ marginTop: 12 }}>
          <span>API Credential</span>
          <Combobox
            value={agent.llmCredentialId || ""}
            ariaLabel="API credential"
            placeholder="Select a credential"
            options={credentials.map((cred) => ({
              value: cred.id,
              label: cred.name,
              hint: cred.isDefault ? "default" : undefined
            }))}
            onChange={(newCredId) => onAgentChange({ llmCredentialId: newCredId })}
          />
          {credentials.length === 0 && (
            <small style={{ color: "#94a3b8" }}>
              No {provider === "groq" ? "Groq" : provider === "cerebras" ? "Cerebras" : provider === "gemini" ? "Gemini" : "OpenAI"} credentials added yet. Add them in Settings → AI Services.
            </small>
          )}
        </label>
      </SectionCard>

      <SectionCard title="Model Parameters">
        <div className="form-grid form-grid--2">
          <div className="field">
            <span>Tokens generated on each LLM output</span>
            <div className="slider-row">
              <Slider
                value={agent.llmTokens}
                min={64}
                max={2000}
                step={1}
                onChange={(value) => onAgentChange({ llmTokens: value })}
                ariaLabel="LLM max tokens"
              />
              <Input value={agent.llmTokens} onChange={(event) => onAgentChange({ llmTokens: Number(event.target.value) || 0 })} />
            </div>
          </div>
          <div className="field">
            <span>Temperature</span>
            <div className="slider-row">
              <Slider
                value={agent.llmTemperature}
                min={0}
                max={1}
                step={0.05}
                onChange={(value) => onAgentChange({ llmTemperature: Number(value.toFixed(2)) })}
                ariaLabel="LLM temperature"
              />
              <Input
                value={agent.llmTemperature}
                onChange={(event) =>
                  onAgentChange({
                    llmTemperature: Number.parseFloat(event.target.value || "0")
                  })
                }
              />
            </div>
          </div>
        </div>
        <div className="field">
          <span>Add knowledge base (Multi-select)</span>
          {knowledgeBases.length === 0 ? (
            <small style={{ color: "#94a3b8" }}>
              No knowledge bases yet. Create one in the Knowledge Base section, then link it here.
            </small>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 4 }}>
              {knowledgeBases.map((kb) => (
                <label
                  key={kb.id}
                  style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, cursor: "pointer" }}
                >
                  <input
                    type="checkbox"
                    checked={selectedKbIds.includes(kb.id)}
                    onChange={() => toggleKnowledgeBase(kb.id)}
                  />
                  <span>{kb.name}</span>
                  <span style={{ color: "#94a3b8" }}>· {kb.contentChars.toLocaleString()} chars</span>
                </label>
              ))}
            </div>
          )}
          {selectedKbIds.length > 0 ? (
            <small style={{ color: "#94a3b8", marginTop: 4 }}>
              {selectedKbIds.length} knowledge base{selectedKbIds.length === 1 ? "" : "s"} linked — their
              content is given to this agent on every call.
            </small>
          ) : null}
        </div>
      </SectionCard>
    </div>
  );
}
