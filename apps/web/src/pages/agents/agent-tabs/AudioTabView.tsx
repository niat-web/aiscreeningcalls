import { Input } from "@/components/ui/Input";
import { Select } from "@/components/ui/Select";
import { Slider } from "@/components/ui/Slider";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import { useVoices, type VoiceRecord } from "@/hooks/useVoices";
import { useAiCredentials, type AiProvider } from "@/hooks/useAiCredentials";
import { defaultTtsSpeedRate } from "@/lib/ttsDefaults";
import { isSarvamV4Model, isSarvamV4Voice, pickVoiceForSarvamModel } from "@/lib/sarvamVoices";
import type { AgentRecord } from "@/types";
import { useState, useEffect, useMemo } from "react";

interface AudioTabViewProps {
  agent: AgentRecord;
  onAgentChange: (changes: Partial<AgentRecord>) => void;
}

const languages = [
  "English", "Hindi", "Bengali", "Tamil", "Telugu", "Kannada",
  "Malayalam", "Marathi", "Gujarati", "Punjabi", "Odia"
];

const languageCodeMap: Record<string, string> = {
  english: "en",
  hindi: "hi",
  telugu: "te",
  tamil: "ta",
  kannada: "kn",
  malayalam: "ml",
  bengali: "bn",
  marathi: "mr",
  gujarati: "gu",
  punjabi: "pa",
  odia: "od"
};

/** Reverse of languageCodeMap: "en" → "English". Falls back to the raw code so
 *  a voice tagged with a language we do not name still reads sensibly. */
const languageNames: Record<string, string> = Object.fromEntries(
  Object.entries(languageCodeMap).map(([name, code]) => [
    code,
    name.charAt(0).toUpperCase() + name.slice(1)
  ])
);

function languageLabel(code: string): string {
  return languageNames[code] ?? code.toUpperCase();
}

const sttProviders = ["sarvam", "cartesia"];
const sttProviderLabels: Record<string, string> = {
  sarvam: "Sarvam",
  cartesia: "Cartesia"
};
const baseSttModels: Record<string, string[]> = {
  sarvam: ["saaras:v3", "saarika:v2.5"],
  cartesia: ["ink-whisper"]
};

const ttsProviders = ["sarvam", "cartesia"];
const ttsProviderLabels: Record<string, string> = { sarvam: "Sarvam", cartesia: "Cartesia" };
const baseTtsModels: Record<string, string[]> = {
  // bulbul:v3 first — it is the default a new agent starts on, and
  // defaultTtsModel() below picks index 0 when the user switches the TTS
  // provider to Sarvam. bulbul:v4-flash costs less per character but has its
  // own voices (name_language_style), so choosing it swaps the voice too.
  sarvam: ["bulbul:v3", "bulbul:v4-flash", "bulbul:v2"],
  // sonic-3 = current Cartesia model: 42-language support (incl. Telugu) and
  // better naturalness. sonic-2 / sonic-turbo are deprecated (June 1, 2026).
  cartesia: ["sonic-3", "sonic-2", "sonic-turbo"]
};

/** Merge hardcoded defaults with models configured on credentials.
 *  Credentials saved in Settings → AI Services can specify a ttsModel / sttModel.
 *  This function collects those and deduplicates so the dropdown always shows
 *  models the user has configured, even if they're not in the hardcoded list. */
function mergeModelsFromCredentials(
  baseModels: string[],
  credentials: Array<{ ttsModel?: string; sttModel?: string; defaultModel?: string }>,
  field: "ttsModel" | "sttModel"
): string[] {
  const set = new Set(baseModels);
  for (const cred of credentials) {
    const model = cred[field];
    if (model && model.trim()) set.add(model.trim());
    // Deepgram/OpenAI/Groq store their model in defaultModel, not sttModel
    if (field === "sttModel" && cred.defaultModel?.trim()) set.add(cred.defaultModel.trim());
  }
  return Array.from(set);
}

function defaultSttModel(provider: string) {
  return baseSttModels[provider]?.[0] ?? "";
}

function defaultTtsModel(provider: string) {
  return baseTtsModels[provider]?.[0] ?? "";
}

export default function AudioTabView({ agent, onAgentChange }: AudioTabViewProps) {
  const { data: voices = [] } = useVoices();
  const normalizedStt = agent.sttProvider.toLowerCase();
  const normalizedTts = agent.ttsProvider.toLowerCase();

  const { data: sttCredentials = [] } = useAiCredentials(normalizedStt as AiProvider);
  const { data: ttsCredentials = [] } = useAiCredentials(normalizedTts as AiProvider);

  const sttModels = mergeModelsFromCredentials(
    baseSttModels[normalizedStt] ?? baseSttModels["cartesia"],
    sttCredentials,
    "sttModel"
  );
  const ttsModels = mergeModelsFromCredentials(
    baseTtsModels[normalizedTts] ?? baseTtsModels["cartesia"],
    ttsCredentials,
    "ttsModel"
  );

  const isCartesiaTts = normalizedTts === "cartesia";

  const knownVoiceIds = voices.map((v) => v.voiceId);
  // Custom mode: either __custom placeholder is selected, or the saved ID isn't in the known list
  const [isCustomVoice, setIsCustomVoice] = useState(false);
  useEffect(() => {
    if (
      agent.ttsVoiceName &&
      agent.ttsVoiceName !== "__custom" &&
      voices.length > 0 &&
      !knownVoiceIds.includes(agent.ttsVoiceName)
    ) {
      setIsCustomVoice(true);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [voices.length]);

  // Credentials come only from the database (no env fallback). Lock in the
  // org's default credential once the provider's credentials load — and
  // re-select whenever the saved one belongs to a different provider.
  useEffect(() => {
    if (sttCredentials.length === 0) return;
    const valid = agent.sttCredentialId && sttCredentials.some((c) => c.id === agent.sttCredentialId);
    if (valid) return;
    const preferred = sttCredentials.find((c) => c.isDefault) ?? sttCredentials[0];
    onAgentChange({ sttCredentialId: preferred.id });
  }, [sttCredentials, agent.sttCredentialId, onAgentChange]);

  useEffect(() => {
    if (ttsCredentials.length === 0) return;
    const valid = agent.ttsCredentialId && ttsCredentials.some((c) => c.id === agent.ttsCredentialId);
    if (valid) return;
    const preferred = ttsCredentials.find((c) => c.isDefault) ?? ttsCredentials[0];
    onAgentChange({ ttsCredentialId: preferred.id });
  }, [ttsCredentials, agent.ttsCredentialId, onAgentChange]);

  // The voices this agent can use: its TTS provider's, and for Sarvam only the
  // family that fits its model (bulbul:v4-flash voices are name_language_style
  // and work only with v4; the plain names work only with v2/v3).
  const isSarvamTts = normalizedTts === "sarvam";
  const wantsV4Voices = isSarvamTts && isSarvamV4Model(agent.ttsModel);
  const providerVoices = useMemo(
    () =>
      voices.filter(
        (v: VoiceRecord) =>
          v.provider === normalizedTts && (!isSarvamTts || isSarvamV4Voice(v.voiceId) === wantsV4Voices)
      ),
    [voices, normalizedTts, isSarvamTts, wantsV4Voices]
  );

  // New-agent default: when the voice is unset, pre-pick the platform-marked
  // default voice for the current TTS provider (and model family) from the
  // Voice Library. The draft becomes dirty so the next "Save agent" click
  // persists the voiceId.
  useEffect(() => {
    if (providerVoices.length === 0) return;
    if (agent.ttsVoiceName) return;
    const defaultVoice = providerVoices.find((v) => v.isDefault) ?? providerVoices[0];
    if (defaultVoice) {
      onAgentChange({ ttsVoiceName: defaultVoice.voiceId });
    }
  }, [providerVoices, agent.ttsVoiceName, onAgentChange]);

  /* ── Voice selection: language / gender / name ────────────────────────
     The three dropdowns narrow each other, and the two filters are DERIVED
     from the currently-selected voice rather than stored on the agent. That
     keeps the persisted shape unchanged (still just `ttsVoiceName`) and means
     an agent opens with its filters already matching whatever voice it holds.

     Local state only kicks in once the user changes a filter by hand; until
     then the selected voice is the source of truth. */
  const [voiceFilter, setVoiceFilter] = useState<{ language?: string; gender?: string }>({});

  // The agent's configured call language, as a BCP-47 short code. Used only to
  // pick a sensible default language filter for a voice that has none.
  const agentLangCode = languageCodeMap[agent.language?.toLowerCase() ?? ""] ?? "en";

  const selectedVoice = useMemo(
    () =>
      providerVoices.find(
        (v: VoiceRecord) => v.voiceId === agent.ttsVoiceName && v.language === agentLangCode
      ) ?? providerVoices.find((v: VoiceRecord) => v.voiceId === agent.ttsVoiceName) ?? null,
    [providerVoices, agent.ttsVoiceName, agentLangCode]
  );

  // Languages actually present for this provider — never a hardcoded list, so
  // the dropdown can only offer combinations that resolve to a real voice.
  const voiceLanguages = useMemo(() => {
    const set = new Set(providerVoices.map((v: VoiceRecord) => v.language).filter(Boolean));
    return Array.from(set).sort();
  }, [providerVoices]);

  const voiceLanguage =
    voiceFilter.language ??
    (voiceLanguages.includes(agentLangCode) ? agentLangCode : selectedVoice?.language) ??
    voiceLanguages[0] ?? "";

  const voiceGenders = useMemo(() => {
    const set = new Set(
      providerVoices
        .filter((v: VoiceRecord) => !voiceLanguage || v.language === voiceLanguage)
        .map((v: VoiceRecord) => v.gender)
        .filter((g): g is string => Boolean(g))
    );
    return Array.from(set).sort();
  }, [providerVoices, voiceLanguage]);

  const voiceGender = voiceFilter.gender ?? selectedVoice?.gender ?? "";

  const matchingVoices = useMemo(() => {
    const list = providerVoices.filter(
      (v: VoiceRecord) =>
        (!voiceLanguage || v.language === voiceLanguage) &&
        (!voiceGender || v.gender === voiceGender)
    );
    // The v4 list is long (75 English voices), so it is shown A–Z; the
    // shorter v2/v3 list keeps its existing order.
    return wantsV4Voices ? [...list].sort((a, b) => a.name.localeCompare(b.name)) : list;
  }, [providerVoices, voiceLanguage, voiceGender, wantsV4Voices]);

  /* Changing a filter re-points the agent at the first voice that matches, so
     the selection can never be left on a voice the filters exclude. */
  function handleVoiceFilterChange(key: "language" | "gender", value: string) {
    const next = { ...voiceFilter, [key]: value };
    // Switching language can strip a gender that does not exist there.
    if (key === "language") delete next.gender;
    setVoiceFilter(next);

    const lang = next.language ?? voiceLanguage;
    const gender = key === "language" ? "" : (next.gender ?? "");
    const candidates = providerVoices.filter(
      (v: VoiceRecord) => (!lang || v.language === lang) && (!gender || v.gender === gender)
    );
    const pick = candidates.find((v: VoiceRecord) => v.isDefault) ?? candidates[0];
    const languageChange = key === "language"
      ? { language: languageLabel(value) }
      : {};
    if (pick) {
      setIsCustomVoice(false);
      onAgentChange({ ...languageChange, ttsVoiceName: pick.voiceId });
    } else if (key === "language") {
      onAgentChange(languageChange);
    }
  }

  function handleAgentLanguageChange(language: string) {
    const code = languageCodeMap[language.toLowerCase()] ?? "en";
    setVoiceFilter((current) => ({ ...current, language: code, gender: undefined }));
    const candidates = providerVoices.filter((voice) => voice.language === code);
    const currentSpeaker = candidates.find((voice) => voice.voiceId === agent.ttsVoiceName);
    const pick = currentSpeaker ?? candidates.find((voice) => voice.isDefault) ?? candidates[0];
    onAgentChange({
      language,
      ...(pick ? { ttsVoiceName: pick.voiceId } : {})
    });
  }

  /* Moving a Sarvam agent between bulbul:v4-flash and the older models also
     moves it to the other voice family, since neither family's voices work on
     the other model. The new voice is the same person where possible (Simran
     → Simran), otherwise someone of the same gender, in the same language. */
  function handleTtsModelChange(model: string) {
    const toV4 = isSarvamV4Model(model);
    if (!isSarvamTts || toV4 === isSarvamV4Model(agent.ttsModel)) {
      onAgentChange({ ttsModel: model });
      return;
    }
    const family = voices.filter(
      (v: VoiceRecord) => v.provider === "sarvam" && isSarvamV4Voice(v.voiceId) === toV4
    );
    const pick = pickVoiceForSarvamModel(
      family,
      agent.ttsVoiceName ?? "",
      voiceLanguage,
      selectedVoice?.gender,
      toV4
    );
    setIsCustomVoice(false);
    // Show the language the new voice is in, and drop a gender filter the
    // other family may not have.
    setVoiceFilter(pick ? { language: pick.language } : {});
    onAgentChange({ ttsModel: model, ...(pick ? { ttsVoiceName: pick.voiceId } : {}) });
  }

  function handleSttProviderChange(provider: string) {
    onAgentChange({ sttProvider: provider, sttModel: defaultSttModel(provider), sttCredentialId: "" });
  }

  function handleTtsProviderChange(provider: string) {
    setIsCustomVoice(false);
    // Clear the voice filters too: a language/gender picked for Sarvam may not
    // exist for Cartesia, and a stale filter would narrow the new provider's
    // voice list to nothing (or silently to the wrong voice).
    setVoiceFilter({});
    onAgentChange({
      ttsProvider: provider,
      ttsModel: defaultTtsModel(provider),
      ttsVoiceName: "",
      ttsCredentialId: "",
      // The two engines read speed on different scales, so a value tuned for
      // one is wrong on the other — carrying it across would silently leave a
      // switched agent at the previous provider's pace.
      ttsSpeedRate: defaultTtsSpeedRate(provider)
    });
  }

  return (
    <div className="tab-stack">
      <SectionCard title="Configure Language">
        <label className="field">
          <span>Language</span>
          <Select value={agent.language} onChange={(event) => handleAgentLanguageChange(event.target.value)}>
            {languages.map((language) => (
              <option key={language} value={language}>
                {language}
              </option>
            ))}
          </Select>
        </label>
      </SectionCard>

      <SectionCard title="Speech-to-Text">
        <div className="form-grid form-grid--2">
          <label className="field">
            <span>Provider</span>
            <Select value={normalizedStt} onChange={(event) => handleSttProviderChange(event.target.value)}>
              {sttProviders.map((provider) => (
                <option key={provider} value={provider}>
                  {sttProviderLabels[provider] ?? provider}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Model</span>
            <Select value={agent.sttModel} onChange={(event) => onAgentChange({ sttModel: event.target.value })}>
              {sttModels.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <label className="field">
          <span>Keywords</span>
          <Input value={agent.keywords} onChange={(event) => onAgentChange({ keywords: event.target.value })} />
        </label>
        <label className="field" style={{ marginTop: 12 }}>
          <span>API Credential</span>
          <Select
            value={agent.sttCredentialId || ""}
            onChange={(event) => onAgentChange({ sttCredentialId: event.target.value })}
          >
            {sttCredentials.length === 0 ? <option value="">No credentials</option> : null}
            {sttCredentials.map((cred) => (
              <option key={cred.id} value={cred.id}>
                {cred.name} {cred.isDefault ? "(default)" : ""}
              </option>
            ))}
          </Select>
          {sttCredentials.length === 0 && (
            <small style={{ color: "#94a3b8" }}>
              No {normalizedStt} credentials added yet. Add them in Settings → AI Services.
            </small>
          )}
        </label>
      </SectionCard>

      <SectionCard title="Text-to-Speech">
        <div className="form-grid form-grid--3">
          <label className="field">
            <span>Provider</span>
            <Select value={normalizedTts} onChange={(event) => handleTtsProviderChange(event.target.value)}>
              {ttsProviders.map((provider) => (
                <option key={provider} value={provider}>
                  {ttsProviderLabels[provider] ?? provider}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Model</span>
            <Select value={agent.ttsModel} onChange={(event) => handleTtsModelChange(event.target.value)}>
              {ttsModels.map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </Select>
          </label>
        </div>

        {/* ── Voice selection ──────────────────────────────────────────────
            Split out of the provider/model row into its own card. The Voice
            Library stores language and gender as their own fields, so instead
            of one merged "Shreya (English) (female)" line these are three
            dropdowns that narrow each other: pick a language, pick a gender,
            pick from the voices that match.

            Language and gender are DERIVED from the selected voice rather than
            stored on the agent — the agent still persists only `ttsVoiceName`,
            so nothing new is written and an existing agent opens with its
            filters already reflecting whatever voice it has. */}
      </SectionCard>

      <SectionCard title="Voice">
        <div className="form-grid form-grid--3">
          <label className="field">
            <span>Language</span>
            <Select
              value={voiceLanguage}
              onChange={(event) => handleVoiceFilterChange("language", event.target.value)}
              disabled={providerVoices.length === 0}
            >
              {voiceLanguages.map((code) => (
                <option key={code} value={code}>
                  {languageLabel(code)}
                </option>
              ))}
            </Select>
          </label>

          <label className="field">
            <span>Gender</span>
            <Select
              value={voiceGender}
              onChange={(event) => handleVoiceFilterChange("gender", event.target.value)}
              disabled={providerVoices.length === 0}
            >
              <option value="">All</option>
              {voiceGenders.map((g) => (
                <option key={g} value={g}>
                  {g.charAt(0).toUpperCase() + g.slice(1)}
                </option>
              ))}
            </Select>
          </label>

          <label className="field">
            <span>Voice name</span>
            {providerVoices.length > 0 ? (
              <Select
                value={isCustomVoice ? "__custom" : agent.ttsVoiceName}
                onChange={(event) => {
                  if (event.target.value === "__custom") {
                    setIsCustomVoice(true);
                  } else {
                    setIsCustomVoice(false);
                    onAgentChange({ ttsVoiceName: event.target.value });
                  }
                }}
              >
                <option value="">Select a voice...</option>
                {matchingVoices.map((v) => (
                  <option key={v.id} value={v.voiceId}>
                    {v.name}{v.isDefault ? " [Default]" : ""}
                  </option>
                ))}
                <option value="__custom">Custom Voice ID...</option>
              </Select>
            ) : (
              <Input
                value={agent.ttsVoiceName}
                placeholder={
                  isCartesiaTts
                    ? "Cartesia voice UUID"
                    : wantsV4Voices
                      ? "Sarvam v4 voice (e.g. simran_en_conversation)"
                      : "Sarvam speaker (e.g. anushka, meera, abhilash)"
                }
                onChange={(event) => onAgentChange({ ttsVoiceName: event.target.value })}
              />
            )}
            {matchingVoices.length === 0 && providerVoices.length > 0 && (
              <span className="field__hint">
                No voices for this combination — try a different language or gender.
              </span>
            )}
            {isCustomVoice && (
              <Input
                style={{ marginTop: 6 }}
                value={agent.ttsVoiceName === "__custom" ? "" : agent.ttsVoiceName}
                placeholder="Paste voice UUID here"
                onChange={(event) => onAgentChange({ ttsVoiceName: event.target.value })}
              />
            )}
          </label>
        </div>
      </SectionCard>

      {/* Delivery tuning stays with the TTS engine rather than the voice: these
          affect how audio is streamed, not which voice speaks. */}
      <SectionCard title="Audio delivery">
        <div className="form-grid form-grid--2">
          <div className="field">
            <span>Buffer Size</span>
            <div className="slider-row">
              <Slider
                value={agent.ttsBufferSize}
                min={0}
                max={300}
                step={1}
                onChange={(value) => onAgentChange({ ttsBufferSize: value })}
                ariaLabel="TTS buffer size"
              />
              <Input value={agent.ttsBufferSize} onChange={(event) => onAgentChange({ ttsBufferSize: Number(event.target.value) || 0 })} />
            </div>
          </div>
          <div className="field">
            <span>Speed rate</span>
            <div className="slider-row">
              <Slider
                value={agent.ttsSpeedRate}
                min={0.5}
                max={1.5}
                step={0.05}
                onChange={(value) => onAgentChange({ ttsSpeedRate: Number(value.toFixed(2)) })}
                ariaLabel="TTS speed rate"
              />
              <Input
                value={agent.ttsSpeedRate}
                onChange={(event) =>
                  onAgentChange({
                    ttsSpeedRate: Number.parseFloat(event.target.value || "0")
                  })
                }
              />
            </div>
          </div>

          {normalizedTts === "sarvam" && (
            <label className="field" style={{ gridColumn: "span 2" }}>
              <span>Audio Quality</span>
              <Select
                value={String(agent.ttsSampleRate || 8000)}
                onChange={(event) =>
                  onAgentChange({ ttsSampleRate: Number(event.target.value) || 8000 })
                }
              >
                <option value="8000">Telephony (8 kHz) — optimized for phone calls</option>
                <option value="22050">Standard (22.05 kHz) — balanced quality</option>
                <option value="48000">High Quality (48 kHz) — bulbul:v3 / v4-flash only</option>
              </Select>
              <small style={{ color: "#94a3b8", fontSize: 11 }}>
                Plivo delivers at 8 kHz regardless; higher rates use Sarvam's premium model and are downsampled for delivery.
              </small>
            </label>
          )}

          <label className="field" style={{ gridColumn: "span 2" }}>
            <span>API Credential</span>
            <Select
              value={agent.ttsCredentialId || ""}
              onChange={(event) => onAgentChange({ ttsCredentialId: event.target.value })}
            >
              {ttsCredentials.length === 0 ? <option value="">No credentials</option> : null}
              {ttsCredentials.map((cred) => (
                <option key={cred.id} value={cred.id}>
                  {cred.name} {cred.isDefault ? "(default)" : ""}
                </option>
              ))}
            </Select>
            {ttsCredentials.length === 0 && (
              <small style={{ color: "#94a3b8" }}>
                No {normalizedTts} credentials added yet. Add them in Settings → AI Services.
              </small>
            )}
          </label>

        </div>
      </SectionCard>
    </div>
  );
}
