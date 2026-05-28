import { Link } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";
import { SectionCard } from "@/components/agent-builder/SectionCard";
import { useNumbers, useUpdateNumber } from "@/hooks/useNumbers";
import type { AgentRecord } from "@/types";

interface InboundTabViewProps {
  agent: AgentRecord;
}

export default function InboundTabView({ agent }: InboundTabViewProps) {
  // Server filters out outbound-only numbers and numbers assigned to OTHER
  // agents. We pass the current agent id so this agent's own assignment
  // still appears (with an Unassign button).
  const { data: numbers = [] } = useNumbers({ for: "inbound", agentId: agent.id });
  const updateNumber = useUpdateNumber();

  function handleAssign(numberId: string, assignedAgentId?: string) {
    updateNumber.mutate({
      numberId,
      payload: {
        assignedAgentId: assignedAgentId === agent.id ? "" : agent.id
      }
    });
  }

  return (
    <div className="tab-stack">
      <SectionCard
        title="Assign a phone number for inbound calling"
        description={`An inbound number can ring exactly one agent. Outbound-only numbers and numbers already claimed by other agents are hidden.`}
      >
        {numbers.length ? (
          <div className="list-stack">
            {numbers.map((number) => {
              const isMine = number.assignedAgentId === agent.id;
              return (
                <div key={number.id} className="number-row">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <strong>{number.phoneNumber}</strong>
                      <span
                        style={{
                          fontSize: 10,
                          fontWeight: 700,
                          letterSpacing: 0.06,
                          textTransform: "uppercase",
                          padding: "2px 7px",
                          borderRadius: 999,
                          background: "#dcfce7",
                          color: "#166534"
                        }}
                      >
                        Inbound
                      </span>
                      {isMine ? (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            letterSpacing: 0.06,
                            textTransform: "uppercase",
                            padding: "2px 7px",
                            borderRadius: 999,
                            background: "#dbeafe",
                            color: "#1d4ed8"
                          }}
                        >
                          Assigned to this agent
                        </span>
                      ) : (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            letterSpacing: 0.06,
                            textTransform: "uppercase",
                            padding: "2px 7px",
                            borderRadius: 999,
                            background: "#f1f5f9",
                            color: "#475569"
                          }}
                        >
                          Available
                        </span>
                      )}
                    </div>
                    <p>{number.label}</p>
                  </div>
                  <Button
                    onClick={() => handleAssign(number.id, number.assignedAgentId)}
                    disabled={updateNumber.isPending}
                  >
                    {isMine ? "Unassign" : "Assign"}
                  </Button>
                </div>
              );
            })}
          </div>
        ) : (
          <EmptyState
            compact
            title="No inbound numbers available"
            description="Either you have no inbound-capable numbers in this workspace, or all of them are already assigned to other agents. Add one in My Numbers, or free up an existing assignment first."
          />
        )}
        <Link to="/numbers" className="inline-link">
          Go to Numbers
        </Link>
      </SectionCard>
    </div>
  );
}
