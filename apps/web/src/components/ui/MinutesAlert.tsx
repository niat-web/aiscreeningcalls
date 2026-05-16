import { AlertTriangle, Gauge, Timer } from "lucide-react";

interface MinutesAlertProps {
  monthMinutes: number;
  monthlyMinuteLimit: number;
  plan: string;
}

const PLAN_LABELS: Record<string, string> = {
  starter: "Starter",
  growth: "Growth",
  enterprise: "Enterprise",
  custom: "Custom"
};

// Plan call-minute usage banner. Shown to every role on the Dashboard so the
// whole team sees how close the organization is to its monthly limit — and a
// clear "upgrade / add credits" prompt once the allowance is used up.
export function MinutesAlert({ monthMinutes, monthlyMinuteLimit, plan }: MinutesAlertProps) {
  // No limit configured — nothing meaningful to show.
  if (!monthlyMinuteLimit || monthlyMinuteLimit <= 0) return null;

  const pct = Math.round((monthMinutes / monthlyMinuteLimit) * 100);
  const state = pct >= 100 ? "full" : pct >= 80 ? "near" : "ok";
  const planLabel = PLAN_LABELS[plan] ?? plan;
  const remaining = Math.max(0, monthlyMinuteLimit - monthMinutes);

  const Icon = state === "full" ? AlertTriangle : state === "near" ? Timer : Gauge;

  const title =
    state === "full"
      ? "Monthly call minutes used up"
      : state === "near"
        ? "Running low on call minutes"
        : "Monthly call minutes";

  const message =
    state === "full"
      ? "New calls are paused — campaigns, batches and test calls won't dial. Upgrade your plan or add more credits to continue."
      : state === "near"
        ? `Only ${remaining.toLocaleString("en-IN")} minutes left on the ${planLabel} plan this month. Consider upgrading or adding credits soon.`
        : null;

  return (
    <div className={`minutes-alert minutes-alert--${state}`}>
      <div className="minutes-alert__icon">
        <Icon size={18} />
      </div>
      <div className="minutes-alert__body">
        <div className="minutes-alert__head">
          <strong>{title}</strong>
          <span className="minutes-alert__count">
            {monthMinutes.toLocaleString("en-IN")} / {monthlyMinuteLimit.toLocaleString("en-IN")} min
            <span className="minutes-alert__pct"> · {pct}%</span>
          </span>
        </div>
        <div className="minutes-alert__track">
          <div
            className="minutes-alert__fill"
            style={{ width: `${Math.min(100, Math.max(pct, monthMinutes > 0 ? 3 : 0))}%` }}
          />
        </div>
        {message ? <p className="minutes-alert__msg">{message}</p> : null}
      </div>
    </div>
  );
}
