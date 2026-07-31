import { useEffect, useRef, useState } from "react";
import { Search, Plus, Bot, ChevronDown, Copy, FilePlus, Trash2, MoreVertical, PauseCircle, PlayCircle } from "lucide-react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/Button";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { Pagination } from "@/components/ui/Pagination";
import { useAgents, useDeleteAgent, useActivateAgent, useDeactivateAgent } from "@/hooks/useAgents";
import { useOrganization } from "@/hooks/useOrganization";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { toast } from "@/components/ui/Toast";
import { CloneAgentModal } from "./CloneAgentModal";

export function AgentListPanel() {
  const location = useLocation();
  const navigate = useNavigate();
  const { data: rawAgents = [], isLoading } = useAgents();
  // Show newest agents first, by creation date (the date shown on each row).
  // The API returns them ordered by updatedAt, which doesn't match the
  // displayed created date — sort a copy so the list reads recent → oldest.
  const agents = [...rawAgents].sort((a, b) => {
    const ta = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const tb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return tb - ta;
  });
  const { data: org } = useOrganization();
  const { data: currentUser } = useCurrentUser();
  const deleteAgent = useDeleteAgent();
  const activateAgent = useActivateAgent();
  const deactivateAgent = useDeactivateAgent();
  const [agentToActivate, setAgentToActivate] = useState<{ id: string; name: string; days: number } | null>(null);
  const [searchValue, setSearchValue] = useState("");
  // "all" = every agent in the workspace · "mine" = only those this user created.
  const [ownerFilter, setOwnerFilter] = useState<"all" | "mine">("all");
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [cloneOpen, setCloneOpen] = useState(false);
  const [agentToDelete, setAgentToDelete] = useState<{ id: string; name: string } | null>(null);
  // Which agent row's ⋮ menu is open (null = none). Closes on outside click.
  const [rowMenuFor, setRowMenuFor] = useState<string | null>(null);
  const newMenuRef = useRef<HTMLDivElement | null>(null);
  const rowMenuRef = useRef<HTMLDivElement | null>(null);

  // Apply the owner filter first, then the search box.
  const ownedAgents =
    ownerFilter === "mine" && currentUser
      ? agents.filter((agent) => agent.createdById && agent.createdById === currentUser.id)
      : agents;
  const mineCount = currentUser
    ? agents.filter((agent) => agent.createdById && agent.createdById === currentUser.id).length
    : 0;
  const filteredAgents = ownedAgents.filter((agent) =>
    agent.name.toLowerCase().includes(searchValue.trim().toLowerCase())
  );

  // Client-side pagination: 20 agents per page (same Pagination strip as the
  // other list pages). Filters/search reset back to page 1.
  const [listPage, setListPage] = useState(1);
  const [listPageSize, setListPageSize] = useState(20);
  const totalPages = Math.max(1, Math.ceil(filteredAgents.length / listPageSize));
  const safePage = Math.min(listPage, totalPages);
  const pagedAgents = filteredAgents.slice((safePage - 1) * listPageSize, safePage * listPageSize);

  useEffect(() => {
    setListPage(1);
  }, [searchValue, ownerFilter]);

  // Close the New dropdown when clicking outside.
  useEffect(() => {
    if (!newMenuOpen) return;
    function onClick(e: MouseEvent) {
      if (newMenuRef.current && !newMenuRef.current.contains(e.target as Node)) {
        setNewMenuOpen(false);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [newMenuOpen]);

  // Close a row's ⋮ menu when clicking outside it.
  useEffect(() => {
    if (!rowMenuFor) return;
    function onClick(e: MouseEvent) {
      if (rowMenuRef.current && !rowMenuRef.current.contains(e.target as Node)) {
        setRowMenuFor(null);
      }
    }
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [rowMenuFor]);

  function handleMarkInactive(agent: { id: string; name: string }) {
    setRowMenuFor(null);
    deactivateAgent.mutate(agent.id, {
      onSuccess: () => {
        toast.success(`${agent.name} marked inactive — its welcome is no longer kept warm.`);
      },
      onError: () => toast.error("Failed to mark agent inactive.")
    });
  }

  // Verify the agent quota BEFORE navigating. Hitting the limit shows a
  // notification and stays put — instead of dumping the user on a blank
  // /agents/new page that only fails after it mounts.
  function handleNewAgent() {
    setNewMenuOpen(false);
    const maxAgents = org?.limits.maxAgents;
    if (typeof maxAgents === "number" && agents.length >= maxAgents) {
      toast.error(
        `Agent limit reached (${maxAgents} on the ${org?.plan ?? "current"} plan). Upgrade to add more.`
      );
      return;
    }
    navigate("/agents/new");
  }

  function handleConfirmActivate() {
    if (!agentToActivate) return;
    const { id } = agentToActivate;
    activateAgent.mutate(id, {
      onSuccess: () => {
        setAgentToActivate(null);
        toast.success("Agent reactivated — welcome is warming up.");
      },
      onError: () => {
        setAgentToActivate(null);
        toast.error("Failed to reactivate agent.");
      }
    });
  }

  function handleConfirmDelete() {
    if (!agentToDelete) return;
    const { id } = agentToDelete;
    deleteAgent.mutate(id, {
      onSuccess: () => {
        setAgentToDelete(null);
        toast.success("Agent deleted.");
        // If the deleted agent was the one open in the builder, step away.
        if (location.pathname.includes(id)) {
          navigate("/agents");
        }
      },
      onError: () => {
        setAgentToDelete(null);
        toast.error("Failed to delete agent.");
      }
    });
  }

  return (
    <div className="ab-list">
      <div className="ab-list__header">
        <h2 className="ab-list__title">Agents</h2>
        <span className="ab-list__count">{agents.length}</span>
      </div>

      <div className="ab-list__actions">
        <div style={{ position: "relative" }} ref={newMenuRef}>
          <Button
            variant="primary"
            onClick={() => setNewMenuOpen((prev) => !prev)}
            aria-haspopup="menu"
            aria-expanded={newMenuOpen}
          >
            <Plus size={14} />
            <span>New</span>
            <ChevronDown size={12} style={{ marginLeft: 2 }} />
          </Button>
          {newMenuOpen ? (
            <div
              role="menu"
              style={{
                position: "absolute",
                top: "calc(100% + 4px)",
                left: 0,
                minWidth: 180,
                background: "var(--surface, #fff)",
                border: "1px solid var(--border, rgba(0,0,0,0.08))",
                borderRadius: 10,
                boxShadow: "0 8px 24px rgba(0,0,0,0.08)",
                padding: 4,
                zIndex: 30
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={handleNewAgent}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: 6,
                  background: "transparent",
                  border: "none",
                  fontSize: 13,
                  color: "var(--text)",
                  cursor: "pointer",
                  textAlign: "left"
                }}
              >
                <FilePlus size={14} /> New Agent
              </button>
              <button
                type="button"
                role="menuitem"
                disabled={agents.length === 0}
                onClick={() => {
                  setNewMenuOpen(false);
                  setCloneOpen(true);
                }}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  width: "100%",
                  padding: "9px 12px",
                  borderRadius: 6,
                  background: "transparent",
                  border: "none",
                  fontSize: 13,
                  color: agents.length === 0 ? "var(--text-muted)" : "var(--text)",
                  cursor: agents.length === 0 ? "not-allowed" : "pointer",
                  textAlign: "left",
                  opacity: agents.length === 0 ? 0.6 : 1
                }}
                title={agents.length === 0 ? "Create an agent first" : "Clone an existing agent"}
              >
                <Copy size={14} /> Clone Agent
              </button>
            </div>
          ) : null}
        </div>

        {/* All / My agents filter — agents are org-shared; this narrows the list
            to the ones the current user created. */}
        <div className="ab-owner-toggle" role="tablist" aria-label="Filter agents by owner">
          <button
            type="button"
            role="tab"
            aria-selected={ownerFilter === "all"}
            className={`ab-owner-toggle__btn${ownerFilter === "all" ? " ab-owner-toggle__btn--active" : ""}`}
            onClick={() => setOwnerFilter("all")}
          >
            All agents
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={ownerFilter === "mine"}
            className={`ab-owner-toggle__btn${ownerFilter === "mine" ? " ab-owner-toggle__btn--active" : ""}`}
            onClick={() => setOwnerFilter("mine")}
          >
            My agents{mineCount > 0 ? ` (${mineCount})` : ""}
          </button>
        </div>
      </div>

      <CloneAgentModal open={cloneOpen} onClose={() => setCloneOpen(false)} />

      <div className="ab-list__search">
        <Search size={14} className="ab-list__search-icon" />
        <Input
          placeholder="Search agents..."
          value={searchValue}
          onChange={(event) => setSearchValue(event.target.value)}
        />
      </div>

      <div className="ab-list__items">
        {isLoading ? <div className="helper-text">Loading...</div> : null}
        {!isLoading && agents.length === 0 ? (
          <EmptyState compact title="No agents yet" description="Create your first agent to start.">
            <Link to="/agents/new"><Button variant="primary">Create Agent</Button></Link>
          </EmptyState>
        ) : null}
        {!isLoading && agents.length > 0 && filteredAgents.length === 0 ? (
          <div className="helper-text">
            {ownerFilter === "mine" && !searchValue.trim()
              ? "You haven't created any agents yet."
              : "No match found."}
          </div>
        ) : null}
        {pagedAgents.map((agent) => {
          const active = location.pathname.includes(agent.id) || (location.pathname === "/agents" && agent.id === agents[0]?.id);
          const createdLabel = agent.createdAt
            ? new Date(agent.createdAt).toLocaleDateString("en-IN", {
                day: "2-digit",
                month: "short",
                year: "numeric"
              })
            : "";
          return (
            <Link
              key={agent.id}
              to={`/agents/${agent.id}/agent`}
              className={`ab-list__item ${active ? "ab-list__item--active" : ""}${agent.inactive ? " ab-list__item--inactive" : ""}`}
            >
              <div className="ab-list__item-icon">
                <Bot size={16} />
              </div>
              <div className="ab-list__item-info">
                <div className="ab-list__item-name">{agent.name}</div>
                <div className="ab-list__item-provider">
                  <span className="ab-list__item-provider-name">{agent.telephonyProvider}</span>
                  {createdLabel ? (
                    <span className="ab-list__item-date">{createdLabel}</span>
                  ) : null}
                </div>
              </div>
              {agent.inactive ? (
                <button
                  type="button"
                  className="ab-list__item-inactive"
                  title="Inactive — click to reactivate"
                  aria-label={`${agent.name} is inactive — reactivate`}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setAgentToActivate({ id: agent.id, name: agent.name, days: agent.inactiveDays ?? 0 });
                  }}
                >
                  Inactive
                </button>
              ) : null}
              <div
                className="ab-list__item-menu-wrap"
                ref={rowMenuFor === agent.id ? rowMenuRef : undefined}
              >
                <button
                  type="button"
                  className="ab-list__item-menu-btn"
                  title="Agent actions"
                  aria-label={`Actions for ${agent.name}`}
                  aria-haspopup="menu"
                  aria-expanded={rowMenuFor === agent.id}
                  data-open={rowMenuFor === agent.id}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setRowMenuFor((prev) => (prev === agent.id ? null : agent.id));
                  }}
                >
                  <MoreVertical size={14} />
                </button>
                {rowMenuFor === agent.id ? (
                  <div className="ab-list__item-menu" role="menu">
                    {agent.inactive ? (
                      <button
                        type="button"
                        role="menuitem"
                        className="ab-list__item-menu-option"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setRowMenuFor(null);
                          setAgentToActivate({ id: agent.id, name: agent.name, days: agent.inactiveDays ?? 0 });
                        }}
                      >
                        <PlayCircle size={14} /> Activate
                      </button>
                    ) : (
                      <button
                        type="button"
                        role="menuitem"
                        className="ab-list__item-menu-option"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          handleMarkInactive({ id: agent.id, name: agent.name });
                        }}
                      >
                        <PauseCircle size={14} /> Mark inactive
                      </button>
                    )}
                    <button
                      type="button"
                      role="menuitem"
                      className="ab-list__item-menu-option ab-list__item-menu-option--danger"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setRowMenuFor(null);
                        setAgentToDelete({ id: agent.id, name: agent.name });
                      }}
                    >
                      <Trash2 size={14} /> Delete
                    </button>
                  </div>
                ) : null}
              </div>
            </Link>
          );
        })}
      </div>

      {filteredAgents.length > listPageSize || safePage > 1 ? (
        <div className="ab-list__pagination">
          <Pagination
            page={safePage}
            pageSize={listPageSize}
            total={filteredAgents.length}
            visibleCount={pagedAgents.length}
            pageSizeOptions={[20, 50, 100]}
            // The agents list is a narrow sidebar column, so the default control
            // sizes overflow and wrap "Previous / Page N of M / Next" onto its
            // own line. Dense keeps it on the same row as the Rows selector.
            dense
            onPageChange={setListPage}
            onPageSizeChange={(next) => {
              setListPageSize(next);
              setListPage(1);
            }}
          />
        </div>
      ) : null}

      <ConfirmDialog
        open={Boolean(agentToActivate)}
        title={`Activate ${agentToActivate?.name}?`}
        description={
          (agentToActivate?.days ?? 0) > 365
            ? "This agent was marked inactive, so its welcome audio isn't kept warm on the server. Are you sure you want to activate it? Its welcome will be re-warmed and it will dial normally again."
            : `This agent hasn't been used in ${agentToActivate?.days ?? 30}+ days, so its welcome audio isn't kept warm on the server. Are you sure you want to activate it? Its welcome will be re-warmed and it will dial normally again.`
        }
        confirmLabel="Activate"
        cancelLabel="Cancel"
        isLoading={activateAgent.isPending}
        onConfirm={handleConfirmActivate}
        onCancel={() => setAgentToActivate(null)}
      />

      <ConfirmDialog
        open={Boolean(agentToDelete)}
        tone="danger"
        title={`Delete ${agentToDelete?.name}?`}
        description="This permanently deletes the agent and its configuration. This cannot be undone."
        confirmLabel="Delete agent"
        cancelLabel="Cancel"
        isLoading={deleteAgent.isPending}
        onConfirm={handleConfirmDelete}
        onCancel={() => setAgentToDelete(null)}
      />
    </div>
  );
}
