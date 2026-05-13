import { RefreshCcw, CheckCircle, AlertTriangle, Phone, Mic, Speaker, Brain } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useBalances, type ProviderBalance } from "@/hooks/useBalances";

const PROVIDER_META: Record<
  ProviderBalance["provider"],
  { label: string; icon: typeof Phone; description: string }
> = {
  plivo: {
    label: "Plivo",
    icon: Phone,
    description: "Outbound telephony — call minutes"
  },
  deepgram: {
    label: "Deepgram",
    icon: Mic,
    description: "Speech-to-Text transcription"
  },
  cartesia: {
    label: "Cartesia",
    icon: Speaker,
    description: "Text-to-Speech voice synthesis"
  },
  gemini: {
    label: "Google Gemini",
    icon: Brain,
    description: "LLM (gemini-2.5-flash)"
  }
};

function formatBalance(balance?: number, currency?: string) {
  if (balance === undefined || balance === null) return "—";
  if (currency === "USD") return `$${balance.toFixed(2)}`;
  if (currency === "credits") return `${balance.toLocaleString()} credits`;
  if (currency === "credits_used") return `${balance.toLocaleString()} credits`;
  return `${balance}`;
}

function balanceLabel(currency?: string) {
  if (currency === "credits_used") return "used this month";
  return "remaining";
}

function formatTime(iso: string) {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  } catch {
    return "";
  }
}

export function BalancesPanel() {
  const { data: balances = [], isLoading, isFetching, refetch, dataUpdatedAt } = useBalances();
  const queryClient = useQueryClient();

  function handleRefresh() {
    queryClient.invalidateQueries({ queryKey: ["balances"] });
    refetch();
  }

  const lastUpdated = dataUpdatedAt ? formatTime(new Date(dataUpdatedAt).toISOString()) : "—";

  return (
    <div className="tab-stack">
      <Card className="form-card">
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 12,
            marginBottom: 12
          }}
        >
          <div>
            <div className="section-title" style={{ marginBottom: 4 }}>
              Provider Balances
            </div>
            <div className="helper-text" style={{ fontSize: 13 }}>
              Live balances pulled from your saved API keys. Last updated: <strong>{lastUpdated}</strong>
            </div>
          </div>
          <Button onClick={handleRefresh} disabled={isFetching} style={{ display: "flex", alignItems: "center", gap: 6 }}>
            <RefreshCcw size={14} className={isFetching ? "spin" : undefined} />
            <span>{isFetching ? "Refreshing…" : "Refresh"}</span>
          </Button>
        </div>

        {isLoading ? (
          <div className="helper-text" style={{ padding: 12 }}>
            Fetching balances from providers…
          </div>
        ) : (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))",
              gap: 12
            }}
          >
            {balances.map((b) => {
              const meta = PROVIDER_META[b.provider];
              const Icon = meta.icon;
              const statusColor = !b.configured
                ? "var(--text-muted)"
                : !b.available
                ? "var(--amber, #d97706)"
                : "var(--green, #16a34a)";
              const statusLabel = !b.configured ? "Not configured" : !b.available ? "Unavailable" : "Active";

              return (
                <div
                  key={b.provider}
                  style={{
                    border: "1px solid var(--border, rgba(0,0,0,0.08))",
                    borderRadius: 12,
                    padding: 16,
                    background: "var(--surface, #fff)"
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 10 }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background: "var(--slate-soft, #f1f5f9)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center"
                      }}
                    >
                      <Icon size={18} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 700 }}>{meta.label}</div>
                      <div style={{ fontSize: 12, color: "var(--text-muted)" }}>{meta.description}</div>
                    </div>
                  </div>

                  <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 10 }}>
                    <div style={{ fontSize: 24, fontWeight: 700 }}>
                      {b.available && b.balance !== undefined ? formatBalance(b.balance, b.currency) : b.available ? "Active" : "—"}
                    </div>
                    {b.available && b.balance !== undefined && b.currency ? (
                      <div style={{ fontSize: 11, color: "var(--text-muted)" }}>{balanceLabel(b.currency)}</div>
                    ) : null}
                  </div>

                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 6,
                      marginTop: 12,
                      fontSize: 12,
                      color: statusColor,
                      fontWeight: 600
                    }}
                  >
                    {b.available ? <CheckCircle size={13} /> : <AlertTriangle size={13} />}
                    <span>{statusLabel}</span>
                  </div>

                  {b.error ? (
                    <div
                      style={{
                        marginTop: 8,
                        padding: "6px 10px",
                        borderRadius: 6,
                        background: "var(--red-soft, #fef2f2)",
                        color: "var(--red, #dc2626)",
                        fontSize: 11
                      }}
                    >
                      {b.error}
                    </div>
                  ) : null}

                  {b.provider === "gemini" && b.available ? (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 11,
                        color: "var(--text-muted)"
                      }}
                    >
                      Google does not expose remaining quota via API key. Visit Google AI Studio for billing details.
                    </div>
                  ) : null}

                  {b.provider === "cartesia" && b.available ? (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 11,
                        color: "var(--text-muted)"
                      }}
                    >
                      {b.balance !== undefined
                        ? "Monthly credits consumed. Cartesia does not expose remaining balance via API."
                        : "Synthesis key valid. For monthly usage data, generate an admin key at play.cartesia.ai/keys/admin."}
                    </div>
                  ) : null}

                  {b.provider === "plivo" && b.raw?.auto_recharge ? (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 11,
                        color: "var(--green, #16a34a)"
                      }}
                    >
                      ✓ Auto-recharge enabled
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
