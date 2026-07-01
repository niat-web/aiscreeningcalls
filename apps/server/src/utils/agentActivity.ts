// Agent inactivity helpers.
//
// An agent is "inactive" when it has done no real work — a save/edit, a test
// call, or a batch/campaign dial — for longer than the platform-configured
// window (PlatformConfig.agentInactivityDays, default 30). Inactive agents are
// shown with an "Inactive" badge in Agent Setup and are SKIPPED by the boot
// welcome prewarm, so dormant agents stop consuming Cartesia renders and Fly
// cache slots until someone reactivates them (or simply uses them again — any
// activity bumps lastActiveAt).
//
// lastActiveAt is optional in the schema so agents predating the field read
// cleanly; when it is null we fall back to updatedAt (the agent was at least
// last saved then), and finally createdAt.

const MS_PER_DAY = 24 * 60 * 60 * 1000;

export const AGENT_INACTIVITY_MIN_DAYS = 1;
export const AGENT_INACTIVITY_MAX_DAYS = 365;
export const AGENT_INACTIVITY_DEFAULT_DAYS = 30;

// Clamp a raw config value into the allowed range, defaulting on NaN.
export function clampInactivityDays(raw: unknown): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return AGENT_INACTIVITY_DEFAULT_DAYS;
  return Math.min(AGENT_INACTIVITY_MAX_DAYS, Math.max(AGENT_INACTIVITY_MIN_DAYS, n));
}

// The effective "last active" moment for an agent, with fallbacks for rows
// that predate lastActiveAt.
export function effectiveLastActiveAt(agent: {
  lastActiveAt?: Date | null;
  updatedAt?: Date | null;
  createdAt?: Date | null;
}): Date {
  return agent.lastActiveAt ?? agent.updatedAt ?? agent.createdAt ?? new Date(0);
}

// True when the agent has been idle longer than `thresholdDays`. `now` is
// injectable for deterministic tests / batch computation.
export function isAgentInactive(
  agent: { lastActiveAt?: Date | null; updatedAt?: Date | null; createdAt?: Date | null },
  thresholdDays: number,
  now: number = Date.now()
): boolean {
  const last = effectiveLastActiveAt(agent).getTime();
  return now - last > thresholdDays * MS_PER_DAY;
}

// Whole days since the agent was last active (for the UI popup copy).
export function daysSinceActive(
  agent: { lastActiveAt?: Date | null; updatedAt?: Date | null; createdAt?: Date | null },
  now: number = Date.now()
): number {
  const last = effectiveLastActiveAt(agent).getTime();
  return Math.max(0, Math.floor((now - last) / MS_PER_DAY));
}
