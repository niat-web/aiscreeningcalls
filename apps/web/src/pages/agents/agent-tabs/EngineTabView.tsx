import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { Toggle } from "@/components/ui/Toggle";
import { Textarea } from "@/components/ui/Textarea";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import type { AgentRecord } from "@/types";

interface EngineTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
}

const responseRates = ["Rapid", "Balanced", "Smooth"];

export default function EngineTabView({ agent, onAgentChange }: EngineTabViewProps) {
  if (agent.conversationEngine === "announcement") {
    return (
      <div className="tab-stack">
        <SectionCard title="Conversation Engine" description="Not used for announcement agents.">
          <div
            style={{
              padding: "10px 14px",
              borderRadius: 8,
              background: "var(--blue-soft)",
              fontSize: 13,
              color: "var(--text-secondary)",
              lineHeight: 1.5
            }}
          >
            This is an <strong>Announcement</strong> agent — it plays the Welcome Message once
            and then ends the call. There is no live conversation, so the conversation engine,
            STT and LLM are not used. Switch the agent type to &quot;Real conversation&quot; on
            the Agent tab to use a conversation engine.
          </div>
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="tab-stack">
      <SectionCard
        title="Conversation Engine"
        description="The pipeline runs separate STT + LLM + TTS for each turn."
      >
        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Engine</span>
            <Select value="pipeline" onChange={() => onAgentChange({ conversationEngine: "pipeline" })}>
              <option value="pipeline">Pipeline (STT + LLM + TTS)</option>
            </Select>
          </label>
        </div>
      </SectionCard>

      <SectionCard title="Transcription & Interruptions">
        <div className="inline-control">
          <span>Generate precise transcript</span>
          <Toggle
            checked={agent.preciseTranscript}
            onChange={(checked) => onAgentChange({ preciseTranscript: checked })}
            ariaLabel="Generate precise transcript"
          />
        </div>
        <div className="field">
          <span>Number of words to wait for before interrupting</span>
          <div className="slider-row">
            <Slider
              value={agent.interruptAfterWords}
              min={0}
              max={10}
              step={1}
              onChange={(value) => onAgentChange({ interruptAfterWords: value })}
              ariaLabel="Interrupt after words"
            />
            <Input
              value={agent.interruptAfterWords}
              onChange={(event) => onAgentChange({ interruptAfterWords: Number(event.target.value) || 0 })}
            />
          </div>
        </div>
      </SectionCard>

      <SectionCard title="Response Latency">
        <div className="form-grid form-grid--3">
          <label className="field">
            <span>Response Rate</span>
            <Select value={agent.responseRate} onChange={(event) => onAgentChange({ responseRate: event.target.value })}>
              {responseRates.map((responseRate) => (
                <option key={responseRate} value={responseRate}>
                  {responseRate}
                </option>
              ))}
            </Select>
          </label>
          <div className="field">
            <span>Endpointing (in ms)</span>
            <div className="slider-row">
              <Slider
                value={agent.endpointingMs}
                min={0}
                max={1000}
                step={10}
                onChange={(value) => onAgentChange({ endpointingMs: value })}
                ariaLabel="Endpointing milliseconds"
              />
              <Input value={agent.endpointingMs} onChange={(event) => onAgentChange({ endpointingMs: Number(event.target.value) || 0 })} />
            </div>
          </div>
          <div className="field">
            <span>Linear delay (in ms)</span>
            <div className="slider-row">
              <Slider
                value={agent.linearDelayMs}
                min={0}
                max={1000}
                step={10}
                onChange={(value) => onAgentChange({ linearDelayMs: value })}
                ariaLabel="Linear delay milliseconds"
              />
              <Input value={agent.linearDelayMs} onChange={(event) => onAgentChange({ linearDelayMs: Number(event.target.value) || 0 })} />
            </div>
          </div>
        </div>
      </SectionCard>

      <SectionCard title="User Online Detection">
        <div className="inline-control">
          <span>Enabled</span>
          <Toggle
            checked={agent.userOnlineDetection}
            onChange={(checked) => onAgentChange({ userOnlineDetection: checked })}
            ariaLabel="User online detection"
          />
        </div>
        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Follow-up prompt</span>
            <Textarea
              value={agent.userOnlinePrompt}
              rows={3}
              onChange={(event) => onAgentChange({ userOnlinePrompt: event.target.value })}
            />
          </label>
          <div className="field">
            <span>Invoke after (seconds)</span>
            <div className="slider-row">
              <Slider
                value={agent.invokeAfterSeconds}
                min={0}
                max={30}
                step={1}
                onChange={(value) => onAgentChange({ invokeAfterSeconds: value })}
                ariaLabel="Invoke follow-up after seconds"
              />
              <Input
                value={agent.invokeAfterSeconds}
                onChange={(event) => onAgentChange({ invokeAfterSeconds: Number(event.target.value) || 0 })}
              />
            </div>
          </div>
        </div>
      </SectionCard>
    </div>
  );
}
