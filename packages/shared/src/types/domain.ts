export type TelephonyProvider = "plivo";

export type AgentTabKey =
  | "agent"
  | "llm"
  | "audio"
  | "engine"
  | "call"
  | "analytics"
  | "inbound"
  | "tools";

export interface AgentSummary {
  id: string;
  name: string;
  telephonyProvider: TelephonyProvider;
  updatedAt: string;
}
