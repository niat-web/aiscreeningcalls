import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { ArrowLeft, ShieldCheck, UserPlus, Server, Code2, Wrench, Star, Gauge, Clock } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Toggle } from "@/components/ui/Toggle";
import { toast } from "@/components/ui/Toast";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformConfig, useUpdatePlatformConfig, type PlatformConfig } from "@/hooks/usePlatform";

type BooleanConfigKey = {
  [K in keyof PlatformConfig]-?: PlatformConfig[K] extends boolean ? K : never;
}[keyof PlatformConfig];

interface ConfigItem {
  key: BooleanConfigKey;
  icon: typeof UserPlus;
  title: string;
  description: string;
}

const CONFIG_ITEMS: ConfigItem[] = [
  {
    key: "registrationEnabled",
    icon: UserPlus,
    title: "Public registration",
    description:
      "When on, anyone can create a workspace from the public /register page. When off, that page is disabled and only super-admins create organizations."
  },
  {
    key: "showInfraToOrgs",
    icon: Server,
    title: "Show infrastructure to organizations",
    description:
      "When off, Providers, AI Services and Provider Balances in Settings are visible only to super-admins — organization admins and managers won't see them."
  },
  {
    key: "showDeveloperApiToOrgs",
    icon: Code2,
    title: "Show Developer API to organizations",
    description:
      "When off, the API keys & webhooks (Developer) panel in Settings is visible only to super-admins."
  },
  {
    key: "maintenanceMode",
    icon: Wrench,
    title: "Maintenance mode",
    description:
      "When on, a maintenance banner is shown across the platform to every user."
  },
  {
    key: "ratingsAutoRefreshEnabled",
    icon: Star,
    title: "Auto-rate completed calls",
    description:
      "When on, the post-call rating worker polls every N minutes for finished calls with no rating yet and grades them via the LLM. Turning this off pauses ALL automatic rating across every organization (manual regenerate from the Ratings page still works)."
  }
];

const INTERVAL_MIN = 1;
const INTERVAL_MAX = 60;

// ── Maintenance end-time helpers ──────────────────────────────────────────
// datetime-local inputs use the browser's local time in "YYYY-MM-DDTHH:mm".
// Convert an ISO string (UTC) to that local format and back.
function isoToLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function localInputToIso(local: string): string | null {
  if (!local) return null;
  const d = new Date(local); // interpreted as local time
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString();
}
// Human label like "01/11/2026, 9:15 AM" shown in the banner + card note.
function formatMaintenanceUntil(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
}
const INACTIVITY_MIN = 1;
const INACTIVITY_MAX = 365;

export default function PlatformConfigPage() {
  const { data: currentUser, isLoading: userLoading } = useCurrentUser();
  const { data: config, isLoading } = usePlatformConfig();
  const updateConfig = useUpdatePlatformConfig();

  // Local input for the rating interval — kept separate from the config so
  // the user can type freely without firing a save per keystroke.
  const [intervalInput, setIntervalInput] = useState<string>("");
  useEffect(() => {
    if (config?.ratingsAutoRefreshIntervalMinutes != null) {
      setIntervalInput(String(config.ratingsAutoRefreshIntervalMinutes));
    }
  }, [config?.ratingsAutoRefreshIntervalMinutes]);

  // Default API-key rate limits (applied to every org's keys unless a key
  // overrides). Kept as local inputs so typing doesn't fire a save per keystroke.
  const [dailyLimitInput, setDailyLimitInput] = useState<string>("");
  const [monthlyLimitInput, setMonthlyLimitInput] = useState<string>("");
  useEffect(() => {
    if (config?.apiKeyDailyLimitDefault != null) setDailyLimitInput(String(config.apiKeyDailyLimitDefault));
  }, [config?.apiKeyDailyLimitDefault]);
  useEffect(() => {
    if (config?.apiKeyMonthlyLimitDefault != null) setMonthlyLimitInput(String(config.apiKeyMonthlyLimitDefault));
  }, [config?.apiKeyMonthlyLimitDefault]);

  // Agent inactivity window (days) — an agent idle this long is flagged
  // Inactive in Agent Setup and skipped by the boot welcome prewarm.
  const [inactivityInput, setInactivityInput] = useState<string>("");
  useEffect(() => {
    if (config?.agentInactivityDays != null) setInactivityInput(String(config.agentInactivityDays));
  }, [config?.agentInactivityDays]);

  // Maintenance end time — a local <input type="datetime-local"> value
  // ("YYYY-MM-DDTHH:mm"). Empty string = no end time. Kept local so typing
  // doesn't fire a save per keystroke; a Set button commits it.
  const [maintUntilInput, setMaintUntilInput] = useState<string>("");
  useEffect(() => {
    setMaintUntilInput(isoToLocalInput(config?.maintenanceUntil ?? null));
  }, [config?.maintenanceUntil]);

  // Guard: super-admins only.
  if (!userLoading && currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  function handleToggle(key: BooleanConfigKey, value: boolean) {
    updateConfig.mutate(
      { [key]: value } as Partial<PlatformConfig>,
      {
        onSuccess: () => toast.success("Platform config updated."),
        onError: () => toast.error("Failed to update platform config.")
      }
    );
  }

  function handleIntervalSave() {
    const parsed = Number(intervalInput);
    if (!Number.isFinite(parsed) || parsed < INTERVAL_MIN || parsed > INTERVAL_MAX) {
      toast.error(`Interval must be between ${INTERVAL_MIN} and ${INTERVAL_MAX} minutes.`);
      return;
    }
    const next = Math.round(parsed);
    if (next === config?.ratingsAutoRefreshIntervalMinutes) {
      toast(`Interval is already ${next} min.`);
      return;
    }
    updateConfig.mutate(
      { ratingsAutoRefreshIntervalMinutes: next },
      {
        onSuccess: () => toast.success(`Rating auto-refresh interval set to ${next} min.`),
        onError: () => toast.error("Failed to update interval.")
      }
    );
  }

  function handleRatingModelChange(next: string) {
    if (!next || next === config?.ratingModel) return;
    const label = config?.ratingModelOptions?.find((m) => m.id === next)?.label ?? next;
    updateConfig.mutate(
      { ratingModel: next },
      {
        onSuccess: () => toast.success("Ratings will now be written by " + label + "."),
        onError: () => toast.error("Failed to update the rating model.")
      }
    );
  }

  function handleLimitsSave() {
    const daily = Number(dailyLimitInput);
    const monthly = Number(monthlyLimitInput);
    if (!Number.isFinite(daily) || !Number.isInteger(daily) || daily < 1) {
      toast.error("Daily limit must be a whole number of at least 1.");
      return;
    }
    if (!Number.isFinite(monthly) || !Number.isInteger(monthly) || monthly < 1) {
      toast.error("Monthly limit must be a whole number of at least 1.");
      return;
    }
    if (monthly < daily) {
      toast.error("Monthly limit should be greater than or equal to the daily limit.");
      return;
    }
    updateConfig.mutate(
      { apiKeyDailyLimitDefault: daily, apiKeyMonthlyLimitDefault: monthly },
      {
        onSuccess: () => toast.success("Default API rate limits updated for all organizations."),
        onError: () => toast.error("Failed to update API rate limits.")
      }
    );
  }

  function handleInactivitySave() {
    const parsed = Number(inactivityInput);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < INACTIVITY_MIN || parsed > INACTIVITY_MAX) {
      toast.error(`Inactivity window must be a whole number between ${INACTIVITY_MIN} and ${INACTIVITY_MAX} days.`);
      return;
    }
    if (parsed === config?.agentInactivityDays) {
      toast(`Inactivity window is already ${parsed} days.`);
      return;
    }
    updateConfig.mutate(
      { agentInactivityDays: parsed },
      {
        onSuccess: () => toast.success(`Agent inactivity window set to ${parsed} days.`),
        onError: () => toast.error("Failed to update inactivity window.")
      }
    );
  }

  function handleMaintUntilSave() {
    const iso = localInputToIso(maintUntilInput);
    if (maintUntilInput && !iso) {
      toast.error("Enter a valid date and time.");
      return;
    }
    updateConfig.mutate(
      { maintenanceUntil: iso },
      {
        onSuccess: () =>
          toast.success(iso ? "Maintenance end time set." : "Maintenance end time cleared."),
        onError: () => toast.error("Failed to update maintenance end time.")
      }
    );
  }

  function handleMaintUntilClear() {
    setMaintUntilInput("");
    updateConfig.mutate(
      { maintenanceUntil: null },
      {
        onSuccess: () => toast.success("Maintenance end time cleared."),
        onError: () => toast.error("Failed to clear maintenance end time.")
      }
    );
  }

  const ratingsEnabled = Boolean(config?.ratingsAutoRefreshEnabled);
  const maintUntilDirty = maintUntilInput !== isoToLocalInput(config?.maintenanceUntil ?? null);
  const intervalDirty =
    config?.ratingsAutoRefreshIntervalMinutes != null &&
    intervalInput !== String(config.ratingsAutoRefreshIntervalMinutes);
  const inactivityDirty =
    config?.agentInactivityDays != null &&
    inactivityInput !== String(config.agentInactivityDays);
  const limitsDirty =
    config != null &&
    (dailyLimitInput !== String(config.apiKeyDailyLimitDefault ?? "") ||
      monthlyLimitInput !== String(config.apiKeyMonthlyLimitDefault ?? ""));

  return (
    <div className="page-stack page-compact plat-config-page">
      <Link to="/platform" className="back-link">
        <ArrowLeft size={15} />
        <span>Back to Platform</span>
      </Link>
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader title="Platform Config" subtitle="Platform-wide governance controls" />
        <span className="plat-superadmin-tag">
          <ShieldCheck size={13} />
          <span>Super-admin</span>
        </span>
      </div>

      {isLoading || !config ? (
        <Card className="form-card">Loading config…</Card>
      ) : (
        <div className="plat-config-list">
          {CONFIG_ITEMS.map((item) => {
            const Icon = item.icon;
            const value = Boolean(config[item.key]);
            const isMaintenance = item.key === "maintenanceMode";
            const untilLabel = formatMaintenanceUntil(config.maintenanceUntil ?? null);
            return (
              <Card key={item.key} className="form-card plat-config-row">
                <div className="plat-config-row__icon">
                  <Icon size={18} />
                </div>
                <div className="plat-config-row__text">
                  <h3>{item.title}</h3>
                  <p>
                    {item.description}
                    {isMaintenance && untilLabel ? (
                      <> Currently showing <strong>until {untilLabel}</strong>.</>
                    ) : null}
                  </p>
                </div>
                {isMaintenance ? (
                  <div className="plat-maint-controls">
                    <label className="plat-maint-field">
                      <span>Until (optional)</span>
                      <input
                        type="datetime-local"
                        className="app-input plat-maint-input"
                        value={maintUntilInput}
                        onChange={(e) => setMaintUntilInput(e.target.value)}
                        aria-label="Maintenance end date and time"
                      />
                    </label>
                    <Button
                      onClick={handleMaintUntilSave}
                      disabled={!maintUntilDirty || updateConfig.isPending}
                    >
                      Set
                    </Button>
                    <button
                      type="button"
                      className="plat-maint-clear"
                      onClick={handleMaintUntilClear}
                      disabled={!config.maintenanceUntil || updateConfig.isPending}
                    >
                      Clear
                    </button>
                  </div>
                ) : null}
                <Toggle
                  checked={value}
                  onChange={(checked) => handleToggle(item.key, checked)}
                  ariaLabel={item.title}
                />
              </Card>
            );
          })}

          {/* Interval picker — only meaningful when ratingsAutoRefreshEnabled
              is on. We still render it (disabled) when off so super-admins
              know the field exists and what it'd do. */}
          <Card className="form-card plat-config-row">
            <div className="plat-config-row__icon">
              <Star size={18} />
            </div>
            <div className="plat-config-row__text">
              <h3>Rating auto-refresh interval</h3>
              <p>
                How often (in minutes) the rating worker polls for ungraded calls. Lower values rate calls faster but burn more LLM calls; higher values save quota. Range: {INTERVAL_MIN}–{INTERVAL_MAX} min. Currently: <strong>{config.ratingsAutoRefreshIntervalMinutes} min</strong>.
                {!ratingsEnabled ? (
                  <> <em>(Auto-rate is currently OFF — turning it on uses this interval.)</em></>
                ) : null}
              </p>
            </div>
            <div className="plat-config-control">
              <Input
                value={intervalInput}
                onChange={(e) => setIntervalInput(e.target.value)}
                style={{ width: 64, textAlign: "right" }}
                aria-label="Rating auto-refresh interval in minutes"
              />
              <span style={{ color: "var(--text-muted)", fontSize: 12 }}>min</span>
              <Button
                variant="primary"
                onClick={handleIntervalSave}
                disabled={!intervalDirty || updateConfig.isPending}
              >
                {updateConfig.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </Card>

          {/* Rating model — which LLM writes post-call ratings. Gemini models
              use each org's Gemini key; Claude needs ANTHROPIC_API_KEY on the
              server (Fly secrets). */}
          {config.ratingModelOptions && config.ratingModelOptions.length > 0 ? (() => {
            const options = config.ratingModelOptions;
            const selected = options.find((m) => m.id === config.ratingModel);
            const claudeMissingKey = selected?.provider === "anthropic" && !config.anthropicKeyConfigured;
            return (
              <Card className="form-card plat-config-row">
                <div className="plat-config-row__icon">
                  <Star size={18} />
                </div>
                <div className="plat-config-row__text">
                  <h3>Rating model</h3>
                  <p>
                    The AI model that writes the rating for each finished call, for every organization. Gemini
                    models use the organization&rsquo;s Gemini key; Claude models use the{" "}
                    <strong>ANTHROPIC_API_KEY</strong> set in the server&rsquo;s Fly secrets. Currently:{" "}
                    <strong>{selected?.label ?? config.ratingModel}</strong>.
                    {claudeMissingKey ? (
                      <>
                        {" "}
                        <em style={{ color: "var(--danger, #c0392b)" }}>
                          ANTHROPIC_API_KEY is not set on the server, so ratings will fail until it is added.
                        </em>
                      </>
                    ) : null}
                  </p>
                </div>
                <div className="plat-config-control">
                  <select
                    className="app-input"
                    value={config.ratingModel ?? ""}
                    onChange={(e) => handleRatingModelChange(e.target.value)}
                    disabled={updateConfig.isPending}
                    aria-label="Rating model"
                  >
                    {options.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
              </Card>
            );
          })() : null}

          {/* Default API-key rate limits — apply to EVERY organization unless a
              specific key sets its own override (Settings → API Usage). */}
          <Card className="form-card plat-config-row">
            <div className="plat-config-row__icon">
              <Gauge size={18} />
            </div>
            <div className="plat-config-row__text">
              <h3>Default API rate limits</h3>
              <p>
                The daily and monthly request caps every organization&rsquo;s API keys inherit. A
                specific key can still be given its own override in <strong>Settings → API Usage</strong>;
                this is the default applied to all keys that don&rsquo;t. Currently{" "}
                <strong>{(config.apiKeyDailyLimitDefault ?? 0).toLocaleString("en-IN")}/day</strong> ·{" "}
                <strong>{(config.apiKeyMonthlyLimitDefault ?? 0).toLocaleString("en-IN")}/month</strong>.
              </p>
            </div>
            <div className="plat-config-control plat-config-control--stack">
              <label className="plat-limit-field">
                <span>Daily</span>
                <Input
                  value={dailyLimitInput}
                  onChange={(e) => setDailyLimitInput(e.target.value)}
                  style={{ width: 110, textAlign: "right" }}
                  aria-label="Default daily API-key limit"
                />
              </label>
              <label className="plat-limit-field">
                <span>Monthly</span>
                <Input
                  value={monthlyLimitInput}
                  onChange={(e) => setMonthlyLimitInput(e.target.value)}
                  style={{ width: 110, textAlign: "right" }}
                  aria-label="Default monthly API-key limit"
                />
              </label>
              <Button
                variant="primary"
                onClick={handleLimitsSave}
                disabled={!limitsDirty || updateConfig.isPending}
              >
                {updateConfig.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </Card>

          {/* Agent inactivity window — agents idle past this many days are shown
              "Inactive" in Agent Setup and skipped by the boot welcome prewarm,
              so dormant agents stop consuming Cartesia renders and Fly cache. */}
          <Card className="form-card plat-config-row">
            <div className="plat-config-row__icon">
              <Clock size={18} />
            </div>
            <div className="plat-config-row__text">
              <h3>Agent inactivity window</h3>
              <p>
                An agent with no activity (save/edit, test call, or batch/campaign dial) for this
                many days is flagged <strong>Inactive</strong> in Agent Setup and skipped by the boot
                welcome prewarm — so dormant agents stop consuming TTS renders and server cache.
                Using or reactivating an agent clears the flag. Range: {INACTIVITY_MIN}–{INACTIVITY_MAX} days.
                Currently: <strong>{config.agentInactivityDays ?? 30} days</strong>.
              </p>
            </div>
            <div className="plat-config-control">
              <label className="plat-limit-field">
                <span>Days</span>
                <Input
                  value={inactivityInput}
                  onChange={(e) => setInactivityInput(e.target.value)}
                  style={{ width: 90, textAlign: "right" }}
                  aria-label="Agent inactivity window in days"
                />
              </label>
              <Button
                variant="primary"
                onClick={handleInactivitySave}
                disabled={!inactivityDirty || updateConfig.isPending}
              >
                {updateConfig.isPending ? "Saving…" : "Save"}
              </Button>
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
