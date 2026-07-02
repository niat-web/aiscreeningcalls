import { Navigate } from "react-router-dom";
import { useAgents } from "@/hooks/useAgents";

export default function AgentsIndexPage() {
  const { data: agents, isLoading } = useAgents();

  if (isLoading) {
    return null;
  }

  if (!agents?.length) {
    return <Navigate to="/agents/new" replace />;
  }

  // Open the LATEST agent — newest createdAt first, exactly matching the top
  // row of the sidebar list (which sorts by creation date, not the API's
  // updatedAt order). Keeps "Back to agents" landing on the agent the user
  // sees first.
  const latest = [...agents].sort((a, b) => {
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  })[0];

  return <Navigate to={`/agents/${latest.id}/agent`} replace />;
}
