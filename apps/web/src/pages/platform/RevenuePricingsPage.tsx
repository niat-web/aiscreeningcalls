import { useEffect, useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { ArrowLeft, RotateCcw, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { PageHeader } from "@/components/ui/PageHeader";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { usePlatformOrganizations, useUpdateOrganization } from "@/hooks/usePlatform";

// ─────────────────────────────────────────────────────────────────────────────
// Revenue & Pricing — super-admin cost/profit console.
//
// LEFT card  = what it costs ME to run a call (real provider rates).
// RIGHT card = what we SELL a minute for to enterprise orgs (₹6 basis).
// Below      = per-organization revenue vs. cost vs. profit.
//
// The provider rates are EDITABLE estimates — saved to localStorage so the
// super-admin can plug in their real negotiated invoices. They are deliberately
// not hard-coded, because real costs vary by provider plan and negotiation.
// ─────────────────────────────────────────────────────────────────────────────

const STORAGE_KEY = "revenue-pricing-config-v2";

interface CostConfig {
  plivoCallPerMin: number;   // Plivo outbound call, ₹ / min
  plivoNumberMonthly: number; // Plivo number rental, ₹ / month (flat)
  deepgramPerMin: number;    // Deepgram STT, ₹ / min
  cartesiaPerMin: number;    // Cartesia TTS, ₹ / min
  geminiPerMin: number;      // Gemini LLM, ₹ / min
  sellRatePerMin: number;    // Enterprise selling rate, ₹ / min
}

// Default estimates (₹). Plivo call ≈ $0.0075/min from observed BillRate.
const DEFAULT_CONFIG: CostConfig = {
  plivoCallPerMin: 0.7,
  plivoNumberMonthly: 250,
  deepgramPerMin: 0.7,
  cartesiaPerMin: 1.6,
  geminiPerMin: 0.3,
  sellRatePerMin: 6
};

function loadConfig(): CostConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_CONFIG, ...(JSON.parse(raw) as Partial<CostConfig>) };
  } catch {
    /* ignore corrupt storage */
  }
  return DEFAULT_CONFIG;
}

function inr(n: number): string {
  return `₹${Math.round(n).toLocaleString("en-IN")}`;
}

function inr2(n: number): string {
  return `₹${n.toFixed(2)}`;
}

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom"
};

export default function RevenuePricingsPage() {
  const navigate = useNavigate();
  const { data: currentUser } = useCurrentUser();
  const { data: orgs = [], isLoading } = usePlatformOrganizations();
  const updateOrg = useUpdateOrganization();
  const [config, setConfig] = useState<CostConfig>(loadConfig);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
    } catch {
      /* ignore */
    }
  }, [config]);

  // Super-admin only.
  if (currentUser && !currentUser.isPlatformAdmin) {
    return <Navigate to="/dashboard" replace />;
  }

  const update = (key: keyof CostConfig, value: number) =>
    setConfig((c) => ({ ...c, [key]: Math.max(0, Number.isFinite(value) ? value : 0) }));

  // ─── Cost model ───────────────────────────────────────────────────────────
  const costPerMin =
    config.plivoCallPerMin + config.deepgramPerMin + config.cartesiaPerMin + config.geminiPerMin;
  const marginPerMin = config.sellRatePerMin - costPerMin;
  const marginPct = config.sellRatePerMin > 0 ? (marginPerMin / config.sellRatePerMin) * 100 : 0;
  const monthlyCost = (minutes: number) => minutes * costPerMin + config.plivoNumberMonthly;

  // ─── Per-organization revenue / cost / profit ─────────────────────────────
  // An org's plan amount counts as revenue only once it is marked "Paid".
  const rows = orgs.map((o) => {
    const planAmount = o.limits.monthlyMinuteLimit * config.sellRatePerMin;
    const paid = o.revenuePaid ?? false;
    const revenue = paid ? planAmount : 0;
    const minutesUsed = o.usage.monthMinutes;
    const cost = minutesUsed * costPerMin + config.plivoNumberMonthly; // what I actually spend
    return { org: o, planAmount, paid, revenue, minutesUsed, cost, profit: revenue - cost };
  });
  const totalRevenue = rows.reduce((s, r) => s + r.revenue, 0);
  const totalCost = rows.reduce((s, r) => s + r.cost, 0);
  const totalProfit = totalRevenue - totalCost;

  function togglePaid(orgId: string, paid: boolean) {
    // Persisted on the org record — the change refetches the org list so the
    // table, the Platform page, and every other admin stay in sync.
    updateOrg.mutate(
      { orgId, payload: { revenuePaid: paid } },
      { onError: () => alert("Failed to update paid status. Please try again.") }
    );
  }

  // A single editable provider-rate row.
  const RateRow = ({
    label,
    hint,
    field,
    suffix
  }: {
    label: string;
    hint: string;
    field: keyof CostConfig;
    suffix: string;
  }) => (
    <div style={rateRowStyle}>
      <div>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{label}</div>
        <div style={{ fontSize: 11, color: "#6b7280" }}>{hint}</div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
        <span style={{ color: "#6b7280", fontSize: 13 }}>₹</span>
        <input
          type="number"
          min={0}
          step={0.05}
          value={config[field]}
          onChange={(e) => update(field, Number(e.target.value))}
          style={numInputStyle}
        />
        <span style={{ fontSize: 11, color: "#9ca3af", minWidth: 56 }}>{suffix}</span>
      </div>
    </div>
  );

  return (
    <div className="ch-page">
      <div className="page-header-row page-header-row--toolbar-safe">
        <PageHeader
          title="Revenue & Pricing"
          subtitle="Provider costs, enterprise selling rate and per-organization profit"
        />
        <Button onClick={() => navigate("/platform")}>
          <ArrowLeft size={14} />
          <span>Back to Platform</span>
        </Button>
      </div>

      {/* ─── Cost (left) vs. Selling rate (right) ─────────────────────────── */}
      <div style={twoColStyle}>
        {/* LEFT — real provider cost */}
        <Card className="form-card">
          <div style={cardHeadStyle}>
            <div>
              <h3 style={cardTitleStyle}>Your cost to run a call</h3>
              <p style={cardSubStyle}>
                Editable estimates — replace with your real provider invoices.
              </p>
            </div>
            <button type="button" style={resetBtnStyle} onClick={() => setConfig(DEFAULT_CONFIG)}>
              <RotateCcw size={12} /> Reset
            </button>
          </div>

          <RateRow label="Plivo — outbound call" hint="Telephony per call-minute" field="plivoCallPerMin" suffix="/ min" />
          <RateRow label="Deepgram — STT" hint="Speech-to-text per minute" field="deepgramPerMin" suffix="/ min" />
          <RateRow label="Cartesia — TTS" hint="Text-to-speech per minute" field="cartesiaPerMin" suffix="/ min" />
          <RateRow label="Gemini — LLM" hint="Language model per minute" field="geminiPerMin" suffix="/ min" />
          <RateRow label="Plivo — number rental" hint="Flat monthly cost per number" field="plivoNumberMonthly" suffix="/ month" />

          <div style={totalRowStyle}>
            <span>Total provider cost</span>
            <strong style={{ fontSize: 16 }}>{inr2(costPerMin)} / min</strong>
          </div>

          <div style={miniGridStyle}>
            <div style={miniCellStyle}>
              <span style={miniLabelStyle}>500 minutes / month</span>
              <strong>{inr(monthlyCost(500))}</strong>
            </div>
            <div style={miniCellStyle}>
              <span style={miniLabelStyle}>1,000 minutes / month</span>
              <strong>{inr(monthlyCost(1000))}</strong>
            </div>
          </div>
          <p style={{ fontSize: 11, color: "#9ca3af", marginTop: 8 }}>
            Includes the {inr(config.plivoNumberMonthly)} flat number rental.
          </p>
        </Card>

        {/* RIGHT — enterprise selling rate */}
        <Card className="form-card">
          <div style={cardHeadStyle}>
            <div>
              <h3 style={cardTitleStyle}>Enterprise selling rate</h3>
              <p style={cardSubStyle}>What organizations pay you per call-minute.</p>
            </div>
          </div>

          <div style={rateRowStyle}>
            <div>
              <div style={{ fontWeight: 600, fontSize: 13 }}>Selling rate</div>
              <div style={{ fontSize: 11, color: "#6b7280" }}>Charged to every org per minute</div>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ color: "#6b7280", fontSize: 13 }}>₹</span>
              <input
                type="number"
                min={0}
                step={0.5}
                value={config.sellRatePerMin}
                onChange={(e) => update("sellRatePerMin", Number(e.target.value))}
                style={numInputStyle}
              />
              <span style={{ fontSize: 11, color: "#9ca3af", minWidth: 56 }}>/ min</span>
            </div>
          </div>

          <div style={totalRowStyle}>
            <span>Margin per minute</span>
            <strong style={{ fontSize: 16, color: marginPerMin >= 0 ? "#047857" : "#dc2626" }}>
              {inr2(marginPerMin)} ({marginPct.toFixed(0)}%)
            </strong>
          </div>

          <div style={miniGridStyle}>
            <div style={miniCellStyle}>
              <span style={miniLabelStyle}>Profit at 500 min</span>
              <strong style={{ color: "#047857" }}>{inr(500 * config.sellRatePerMin - monthlyCost(500))}</strong>
            </div>
            <div style={miniCellStyle}>
              <span style={miniLabelStyle}>Profit at 1,000 min</span>
              <strong style={{ color: "#047857" }}>{inr(1000 * config.sellRatePerMin - monthlyCost(1000))}</strong>
            </div>
          </div>
          <p style={{ fontSize: 11, color: "#9ca3af", marginTop: 8 }}>
            Selling {inr2(config.sellRatePerMin)} vs. cost {inr2(costPerMin)} per minute.
          </p>
        </Card>
      </div>

      {/* ─── Per-organization revenue / cost / profit ─────────────────────── */}
      {/* flexShrink:0 — without it the parent .ch-page flex column squashes
          this card and `overflow:hidden` clips the table rows out of view. */}
      <Card className="form-card" style={{ padding: 0, overflow: "hidden", flexShrink: 0 }}>
        <div style={{ padding: "14px 16px", borderBottom: "1px solid #e5e7eb" }}>
          <h3 style={cardTitleStyle}>Revenue by organization</h3>
          <p style={cardSubStyle}>
            What each organization pays vs. what their actual usage costs you this month.
          </p>
        </div>

        {isLoading ? (
          <div style={{ padding: 20, color: "#6b7280", fontSize: 13 }}>Loading organizations…</div>
        ) : rows.length === 0 ? (
          <div style={{ padding: 20, color: "#6b7280", fontSize: 13 }}>No organizations yet.</div>
        ) : (
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "#f9fafb", textAlign: "left" }}>
                <th style={thStyle}>Organization</th>
                <th style={thStyle}>Plan</th>
                <th style={{ ...thStyle, textAlign: "center" }}>Paid</th>
                <th style={thRightStyle}>Amount paid</th>
                <th style={thRightStyle}>Minutes used</th>
                <th style={thRightStyle}>Your cost</th>
                <th style={thRightStyle}>Profit</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.org.id} style={{ borderTop: "1px solid #e5e7eb" }}>
                  <td style={tdStyle}><strong>{r.org.name}</strong></td>
                  <td style={tdStyle}>
                    <span className="plan-badge">{PLAN_LABELS[r.org.plan] ?? r.org.plan}</span>
                  </td>
                  <td style={{ ...tdStyle, textAlign: "center" }}>
                    <input
                      type="checkbox"
                      checked={r.paid}
                      disabled={updateOrg.isPending}
                      onChange={(e) => togglePaid(r.org.id, e.target.checked)}
                      aria-label={`Mark ${r.org.name} as paid`}
                    />
                  </td>
                  <td style={tdRightStyle}>
                    {r.paid ? inr(r.planAmount) : <span style={{ color: "#9ca3af" }}>₹0</span>}
                  </td>
                  <td style={tdRightStyle}>{r.minutesUsed.toLocaleString("en-IN")} min</td>
                  <td style={tdRightStyle}>{inr(r.cost)}</td>
                  <td style={{ ...tdRightStyle, color: r.profit >= 0 ? "#047857" : "#dc2626", fontWeight: 700 }}>
                    {inr(r.profit)}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr style={{ borderTop: "2px solid #e5e7eb", background: "#f9fafb" }}>
                <td style={{ ...tdStyle, fontWeight: 700 }} colSpan={2}>
                  <TrendingUp size={13} style={{ verticalAlign: "-2px", marginRight: 6 }} />
                  Total ({rows.length} org{rows.length === 1 ? "" : "s"})
                </td>
                <td />
                <td style={{ ...tdRightStyle, fontWeight: 700 }}>{inr(totalRevenue)}</td>
                <td style={tdRightStyle}>—</td>
                <td style={{ ...tdRightStyle, fontWeight: 700 }}>{inr(totalCost)}</td>
                <td style={{ ...tdRightStyle, fontWeight: 800, color: totalProfit >= 0 ? "#047857" : "#dc2626" }}>
                  {inr(totalProfit)}
                </td>
              </tr>
            </tfoot>
          </table>
        )}
      </Card>

      <p style={{ fontSize: 11, color: "#9ca3af" }}>
        Tick "Paid" once an organization has settled its bill — only then does its plan amount
        (monthly minutes × selling rate) count toward revenue and profit. "Your cost" is this
        month's actual usage × provider cost + number rental. Paid status is saved on the
        organization record; provider rates are saved on this device.
      </p>
    </div>
  );
}

const twoColStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: 16
};

const cardHeadStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  marginBottom: 8
};

const cardTitleStyle: React.CSSProperties = { margin: 0, fontSize: 15, fontWeight: 700 };
const cardSubStyle: React.CSSProperties = { margin: "4px 0 0", fontSize: 12, color: "#6b7280" };

const rateRowStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "10px 0",
  borderBottom: "1px solid #f1f5f9"
};

const numInputStyle: React.CSSProperties = {
  width: 84,
  padding: "6px 8px",
  border: "1px solid #d1d5db",
  borderRadius: 8,
  fontSize: 13,
  textAlign: "right"
};

const totalRowStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "center",
  padding: "12px 0 6px",
  fontSize: 13,
  fontWeight: 600
};

const miniGridStyle: React.CSSProperties = {
  display: "grid",
  gridTemplateColumns: "1fr 1fr",
  gap: 10,
  marginTop: 8
};

const miniCellStyle: React.CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: 2,
  padding: "10px 12px",
  background: "#f8fafc",
  border: "1px solid #e5e7eb",
  borderRadius: 10,
  fontSize: 15
};

const miniLabelStyle: React.CSSProperties = { fontSize: 11, color: "#6b7280", fontWeight: 500 };

const resetBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: "4px 10px",
  fontSize: 11,
  border: "1px solid #e5e7eb",
  borderRadius: 8,
  background: "#fff",
  color: "#4b5563",
  cursor: "pointer"
};

const thStyle: React.CSSProperties = {
  padding: "10px 16px",
  fontWeight: 600,
  fontSize: 12,
  color: "#374151",
  whiteSpace: "nowrap"
};

const thRightStyle: React.CSSProperties = { ...thStyle, textAlign: "right" };

const tdStyle: React.CSSProperties = {
  padding: "10px 16px",
  verticalAlign: "middle",
  whiteSpace: "nowrap"
};

const tdRightStyle: React.CSSProperties = { ...tdStyle, textAlign: "right" };
