import { Plus, Trash2 } from "lucide-react";
import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Textarea } from "@/components/ui/Textarea";
import type { KeypadAction, KeypadConfig, KeypadOption } from "@/types";

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "#"];
const ACTIONS: Array<{ value: KeypadAction; label: string }> = [
  { value: "snooze", label: "Snooze — pause calls to this number" },
  { value: "transfer", label: "Transfer — connect to a person" },
  { value: "optout", label: "Opt out — never call this number again" },
  { value: "record", label: "Record response (confirm / rating / RSVP)" },
  { value: "repeat", label: "Repeat the menu" },
  { value: "hangup", label: "Hang up" }
];

export const DEFAULT_KEYPAD_CONFIG: KeypadConfig = {
  menuPrompt: "Press 0 to snooze for 30 minutes, 1 for 1 hour, 2 for 2 hours, or 9 to speak with a person.",
  timeoutSeconds: 7,
  maxRetries: 2,
  options: {
    "0": { action: "snooze", minutes: 30, say: "Okay, snoozing for 30 minutes." },
    "1": { action: "snooze", minutes: 60, say: "Okay, snoozing for 1 hour." },
    "2": { action: "snooze", minutes: 120, say: "Okay, snoozing for 2 hours." },
    "9": { action: "transfer", say: "Connecting you now." }
  }
};

interface KeypadMenuEditorProps {
  config: KeypadConfig | null | undefined;
  onChange: (config: KeypadConfig) => void;
}

export function KeypadMenuEditor({ config, onChange }: KeypadMenuEditorProps) {
  const current = config ?? DEFAULT_KEYPAD_CONFIG;
  const rows = Object.entries(current.options);
  const usedDigits = new Set(rows.map(([digit]) => digit));
  const labelStyle: React.CSSProperties = { fontSize: 11, color: "var(--text-muted)", marginBottom: 4 };

  const update = (changes: Partial<KeypadConfig>) => onChange({ ...current, ...changes });
  const setOption = (digit: string, option: KeypadOption) =>
    update({ options: { ...current.options, [digit]: option } });

  function removeOption(digit: string) {
    const options = { ...current.options };
    delete options[digit];
    update({ options });
  }

  function changeDigit(oldDigit: string, newDigit: string) {
    if (newDigit === oldDigit || usedDigits.has(newDigit)) return;
    const options = { ...current.options, [newDigit]: current.options[oldDigit] };
    delete options[oldDigit];
    update({ options });
  }

  function addOption() {
    const digit = DIGITS.find((candidate) => !usedDigits.has(candidate));
    if (digit) setOption(digit, { action: "record", label: "response" });
  }

  return (
    <div style={{ display: "grid", gap: 16 }}>
      <label className="field">
        <span>Menu prompt — spoken after the welcome message</span>
        <Textarea
          rows={2}
          value={current.menuPrompt}
          onChange={(event) => update({ menuPrompt: event.target.value })}
          placeholder="Press 1 to confirm, 2 to reschedule, or 9 to speak with a person."
        />
        <small style={{ color: "var(--text-muted)", fontSize: 11 }}>
          Keep the spoken options synchronized with the digit mappings below.
        </small>
      </label>

      <div className="form-grid form-grid--2">
        <label className="field">
          <span>Wait for a key (seconds)</span>
          <Input
            type="number"
            min={3}
            max={30}
            value={current.timeoutSeconds ?? 7}
            onChange={(event) => update({ timeoutSeconds: Math.max(3, Math.min(30, Number(event.target.value) || 7)) })}
          />
        </label>
        <label className="field">
          <span>Re-prompts on no/invalid key</span>
          <Input
            type="number"
            min={0}
            max={5}
            value={current.maxRetries ?? 2}
            onChange={(event) => update({ maxRetries: Math.max(0, Math.min(5, Number(event.target.value) || 0)) })}
          />
        </label>
      </div>

      <div>
        <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 8, color: "var(--text-secondary)" }}>
          Keypad options
        </div>
        <div style={{ display: "grid", gap: 10 }}>
          {rows.map(([digit, option]) => (
            <div
              key={digit}
              style={{
                display: "grid",
                gridTemplateColumns: "72px minmax(0, 1fr) auto",
                gap: 10,
                alignItems: "start",
                padding: 12,
                border: "1px solid var(--card-border)",
                borderRadius: 10,
                background: "var(--slate-soft)"
              }}
            >
              <div>
                <div style={labelStyle}>Key</div>
                <Select value={digit} onChange={(event) => changeDigit(digit, event.target.value)}>
                  {DIGITS.filter((candidate) => candidate === digit || !usedDigits.has(candidate)).map((candidate) => (
                    <option key={candidate} value={candidate}>{candidate}</option>
                  ))}
                </Select>
              </div>

              <div style={{ display: "grid", gap: 8 }}>
                <div>
                  <div style={labelStyle}>Action</div>
                  <Select
                    value={option.action}
                    onChange={(event) => setOption(digit, { action: event.target.value as KeypadAction })}
                  >
                    {ACTIONS.map((action) => <option key={action.value} value={action.value}>{action.label}</option>)}
                  </Select>
                </div>

                {option.action === "snooze" ? (
                  <div>
                    <div style={labelStyle}>Pause calls for (minutes)</div>
                    <Input
                      type="number"
                      min={1}
                      value={option.minutes ?? 30}
                      onChange={(event) => setOption(digit, { ...option, minutes: Math.max(1, Number(event.target.value) || 30) })}
                    />
                  </div>
                ) : null}

                {option.action === "transfer" ? (
                  <div>
                    <div style={labelStyle}>Transfer number (E.164)</div>
                    <Input
                      value={option.number ?? ""}
                      placeholder="+919876543210"
                      onChange={(event) => setOption(digit, { ...option, number: event.target.value })}
                    />
                  </div>
                ) : null}

                {option.action === "record" ? (
                  <div>
                    <div style={labelStyle}>Response label</div>
                    <Input
                      value={option.label ?? ""}
                      placeholder="confirmed"
                      onChange={(event) => setOption(digit, { ...option, label: event.target.value })}
                    />
                  </div>
                ) : null}

                {option.action !== "repeat" ? (
                  <div>
                    <div style={labelStyle}>Say before acting (optional)</div>
                    <Input
                      value={option.say ?? ""}
                      placeholder="Thank you. Goodbye."
                      onChange={(event) => setOption(digit, { ...option, say: event.target.value })}
                    />
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                aria-label={`Remove key ${digit}`}
                onClick={() => removeOption(digit)}
                style={{ border: 0, background: "transparent", color: "var(--text-muted)", cursor: "pointer", padding: 6, marginTop: 18 }}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>

        {rows.length < DIGITS.length ? (
          <button
            type="button"
            onClick={addOption}
            className="btn btn--ghost"
            style={{ marginTop: 10, display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <Plus size={14} /> Add a key
          </button>
        ) : null}
      </div>
    </div>
  );
}
