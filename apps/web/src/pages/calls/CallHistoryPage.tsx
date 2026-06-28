import { useEffect, useMemo, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Phone, Clock, Download, RefreshCw, Search, ChevronRight, Bot, User, FileText, CalendarCheck, CalendarX } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { EmptyState } from "@/components/ui/EmptyState";
import { Input } from "@/components/ui/Input";
import { PageHeader } from "@/components/ui/PageHeader";
import { Pagination } from "@/components/ui/Pagination";
import { QueryState } from "@/components/ui/QueryState";
import { Select } from "@/components/ui/Select";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { RecordingPlayer } from "@/components/ui/RecordingPlayer";
import { useCall, useCalls } from "@/hooks/useCalls";
import type { CallRecord } from "@/types";

function statusTone(status: string): "success" | "danger" | "warning" | "info" | "neutral" {
  switch (status) {
    case "Completed": return "success";
    case "Failed": return "danger";
    case "Running": return "info";
    case "No Answer": return "warning";
    default: return "neutral";
  }
}

export default function CallHistoryPage() {
  const { callId } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  // URL-synced filter + pagination state. Refresh keeps the user on the same
  // view; the URL is shareable.
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, parseInt(searchParams.get("page") ?? "1", 10));
  const pageSize = Math.min(200, Math.max(1, parseInt(searchParams.get("limit") ?? "50", 10)));
  const searchQuery = searchParams.get("search") ?? "";
  const statusFilter = searchParams.get("status") ?? "";
  const providerFilter = searchParams.get("provider") ?? "";

  function updateParams(next: Record<string, string | number | null>): void {
    const sp = new URLSearchParams(searchParams);
    for (const [k, v] of Object.entries(next)) {
      if (v == null || v === "" || v === 0) sp.delete(k);
      else sp.set(k, String(v));
    }
    setSearchParams(sp, { replace: true });
  }

  // Debounce the search input so typing doesn't fire a new request per
  // keystroke. 300ms is the sweet spot — feels instant but coalesces fast
  // typing.
  const [searchInput, setSearchInput] = useState(searchQuery);
  useEffect(() => {
    setSearchInput(searchQuery);
  }, [searchQuery]);
  useEffect(() => {
    const id = setTimeout(() => {
      if (searchInput !== searchQuery) updateParams({ search: searchInput, page: 1 });
    }, 300);
    return () => clearTimeout(id);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const { data, isLoading, isError, refetch } = useCalls({
    page,
    limit: pageSize,
    search: searchQuery || undefined,
    status: statusFilter || undefined,
    provider: providerFilter || undefined
  });

  const calls = data?.rows ?? [];
  const total = data?.total ?? 0;
  const stats = data?.stats;

  // Drawer/detail panel: when the URL has a specific callId, use the
  // dedicated single-call fetch so detail still works for calls that aren't
  // on the current page. Otherwise default to the first row of the page.
  const { data: detailCall } = useCall(callId);
  const selectedCall: CallRecord | null = useMemo(() => {
    if (callId) {
      if (detailCall) return detailCall;
      return calls.find((c) => c.id === callId) ?? null;
    }
    return calls[0] ?? null;
  }, [callId, calls, detailCall]);

  const avgDurationSeconds = stats?.avgDurationSeconds ?? 0;
  const avgDuration =
    avgDurationSeconds > 0
      ? `${Math.floor(avgDurationSeconds / 60)}m ${avgDurationSeconds % 60}s`
      : "0s";

  function handleSelectCall(call: CallRecord) {
    navigate(`/calls/${call.id}`, { replace: true });
  }

  function handleRefresh() {
    queryClient.invalidateQueries({ queryKey: ["calls"] });
  }

  function handleDownload() {
    if (!calls.length) return;
    // Export only the CURRENT PAGE — users who want a full export should
    // increase the page size first (caps at 200) or filter then export.
    // Avoids accidentally pulling 50k rows on a "download" click.
    const headers = [
      "Call ID",
      "Phone",
      "Candidate Name",
      "Agent",
      "Campaign",
      "Provider",
      "Status",
      "Duration",
      "Started At",
      "Summary"
    ];
    const fields: (keyof CallRecord)[] = [
      "id",
      "phone",
      "studentName",
      "agentName",
      "campaignName",
      "provider",
      "status",
      "duration",
      "startedAt",
      "summary"
    ];
    const rows = calls.map((call) =>
      fields
        .map((f) => `"${String(call[f] ?? "").replace(/"/g, '""')}"`)
        .join(",")
    );
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `call-history-page-${page}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="ch-page page-compact">
      {/* Header */}
      <div className="ch-header">
        <PageHeader title="Call History" subtitle="View all conversations, transcripts, and analytics" />
        <div className="ch-header__actions">
          <Button onClick={handleRefresh}>
            <RefreshCw size={14} />
            <span>Refresh</span>
          </Button>
          <Button onClick={handleDownload}>
            <Download size={14} />
            <span>Export CSV</span>
          </Button>
        </div>
      </div>

      {/* Stats — these reflect the FULL filtered set, not just the current
          page, because the server returns aggregate counts alongside rows. */}
      <div className="ch-stats">
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--blue"><Phone size={16} /></div>
          <div>
            <div className="ch-stat__value">{(stats?.total ?? total).toLocaleString()}</div>
            <div className="ch-stat__label">Total Calls</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--green"><Phone size={16} /></div>
          <div>
            <div className="ch-stat__value">{(stats?.completedCount ?? 0).toLocaleString()}</div>
            <div className="ch-stat__label">Completed</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--red"><Phone size={16} /></div>
          <div>
            <div className="ch-stat__value">{(stats?.failedCount ?? 0).toLocaleString()}</div>
            <div className="ch-stat__label">Failed</div>
          </div>
        </div>
        <div className="ch-stat">
          <div className="ch-stat__icon ch-stat__icon--amber"><Clock size={16} /></div>
          <div>
            <div className="ch-stat__value">{avgDuration}</div>
            <div className="ch-stat__label">Avg Duration</div>
          </div>
        </div>
      </div>

      {/* Filters — synced to URL so refresh + sharing both work. Status
          values map directly to raw DB statuses (the server's enum). */}
      <div className="ch-filters">
        <div className="ch-search">
          <Search size={15} className="ch-search__icon" />
          <Input
            placeholder="Search by call ID, phone, or candidate name..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
        </div>
        <Select
          value={providerFilter}
          onChange={(e) => updateParams({ provider: e.target.value, page: 1 })}
        >
          <option value="">All Providers</option>
          <option value="plivo">Plivo</option>
        </Select>
        <Select
          value={statusFilter}
          onChange={(e) => updateParams({ status: e.target.value, page: 1 })}
        >
          <option value="">All Status</option>
          <option value="completed">Completed</option>
          <option value="failed">Failed</option>
          <option value="no-answer">No Answer</option>
          <option value="silence-timeout">Candidate Went Silent</option>
          <option value="timeout">Time Limit Reached</option>
          <option value="busy">Busy</option>
          <option value="in-progress">Running</option>
          <option value="ringing">Ringing</option>
        </Select>
      </div>

      {/* Main content: call list + transcript. While loading, show skeleton
          cards + the transcript placeholder; on error, a retry card. */}
      <QueryState
        isLoading={isLoading}
        isError={isError && !data}
        onRetry={() => refetch()}
        loading={
          <div className="ch-body">
            <div className="ch-list">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="ch-call-card ch-call-card--skeleton" aria-hidden="true">
                  <div className="ch-call-card__top">
                    <Skeleton width={70} height={11} />
                    <Skeleton width={64} height={16} radius={999} />
                  </div>
                  <div className="ch-call-card__details">
                    <Skeleton width={110} height={11} />
                    <Skeleton width={50} height={11} />
                    <Skeleton width={40} height={11} />
                  </div>
                  <div className="ch-call-card__meta">
                    <Skeleton width={80} height={10} />
                    <Skeleton width={90} height={10} />
                  </div>
                </div>
              ))}
            </div>
            <div className="ch-transcript">
              <div className="ch-transcript__placeholder">
                <Phone size={32} />
                <p>Select a call to view its transcript and details</p>
              </div>
            </div>
          </div>
        }
      >
      <div className="ch-body">
        {/* Call list */}
        <div className="ch-list">
          {calls.length === 0 ? (
            <Card className="ch-list__empty">
              <EmptyState
                compact
                title="No calls found"
                description={
                  searchQuery || statusFilter || providerFilter
                    ? "Try a different search query or filter."
                    : "Calls will appear here after you make them."
                }
              />
            </Card>
          ) : (
            calls.map((call) => (
              <div
                key={call.id}
                className={`ch-call-card ${selectedCall?.id === call.id ? "ch-call-card--active" : ""}`}
                onClick={() => handleSelectCall(call)}
              >
                <div className="ch-call-card__top">
                  <div className="ch-call-card__id">{call.id.slice(0, 8)}</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    {call.recordingUrl ? (
                      <span onClick={(e) => e.stopPropagation()}>
                        <RecordingPlayer url={call.recordingUrl} callId={call.id} label={`${call.studentName || "Candidate"} · ${call.phone || ""}`} compact />
                      </span>
                    ) : null}
                    <StatusBadge tone={statusTone(call.status)}>{call.status}</StatusBadge>
                  </div>
                </div>
                <div className="ch-call-card__details">
                  <span className="ch-call-card__phone">{call.phone || "Unknown"}</span>
                  <span className="ch-call-card__dot" />
                  <span>{call.provider}</span>
                  <span className="ch-call-card__dot" />
                  <span>{call.duration}</span>
                </div>
                <div className="ch-call-card__meta">
                  <span>{call.agentName || "—"}</span>
                  <span>{call.startedAt}</span>
                </div>
                <ChevronRight size={14} className="ch-call-card__chevron" />
              </div>
            ))
          )}
          {total > 0 ? (
            <Pagination
              page={page}
              pageSize={pageSize}
              total={total}
              visibleCount={calls.length}
              onPageChange={(next) => updateParams({ page: next })}
              onPageSizeChange={(next) => updateParams({ limit: next, page: 1 })}
            />
          ) : null}
        </div>

        {/* Transcript panel */}
        <div className="ch-transcript">
          {selectedCall ? (
            <>
              {/* Call info header */}
              <div className="ch-transcript__header">
                <h3>Call Details</h3>
                <StatusBadge tone={statusTone(selectedCall.status)}>{selectedCall.status}</StatusBadge>
              </div>

              <div className="ch-transcript__info">
                <div className="ch-transcript__info-row">
                  <span className="ch-transcript__info-label">Call ID</span>
                  <span className="ch-transcript__info-value">{selectedCall.id.slice(0, 16)}...</span>
                </div>
                <div className="ch-transcript__info-row">
                  <span className="ch-transcript__info-label">Phone</span>
                  <span className="ch-transcript__info-value">{selectedCall.phone || "—"}</span>
                </div>
                <div className="ch-transcript__info-row">
                  <span className="ch-transcript__info-label">Agent</span>
                  <span className="ch-transcript__info-value">{selectedCall.agentName || "—"}</span>
                </div>
                <div className="ch-transcript__info-row">
                  <span className="ch-transcript__info-label">Duration</span>
                  <span className="ch-transcript__info-value">{selectedCall.duration}</span>
                </div>
                <div className="ch-transcript__info-row">
                  <span className="ch-transcript__info-label">Provider</span>
                  <span className="ch-transcript__info-value">{selectedCall.provider}</span>
                </div>
                <div className="ch-transcript__info-row">
                  <span className="ch-transcript__info-label">Time</span>
                  <span className="ch-transcript__info-value">{selectedCall.startedAt}</span>
                </div>
                {selectedCall.recordingUrl ? (
                  <div className="ch-transcript__info-row">
                    <span className="ch-transcript__info-label">Recording</span>
                    <span className="ch-transcript__info-value">
                      <RecordingPlayer url={selectedCall.recordingUrl} callId={selectedCall.id} label={`${selectedCall.studentName || "Candidate"} · ${selectedCall.phone || ""}`} />
                    </span>
                  </div>
                ) : null}

                {/* Google Calendar auto-scheduling result (only when the agent
                    had the calendar tool on, i.e. calendarStatus is set). */}
                {selectedCall.calendarStatus ? (
                  <div className="ch-transcript__info-row">
                    <span className="ch-transcript__info-label">Calendar event</span>
                    <span className="ch-transcript__info-value">
                      {selectedCall.calendarStatus === "created" ? (
                        <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#15803d" }}>
                          <CalendarCheck size={14} /> Created
                          {selectedCall.calendarEventUrl ? (
                            <a
                              href={selectedCall.calendarEventUrl}
                              target="_blank"
                              rel="noreferrer"
                              style={{ marginLeft: 6, color: "var(--blue)", fontWeight: 600 }}
                            >
                              Open event / Meet ↗
                            </a>
                          ) : null}
                        </span>
                      ) : (
                        <span
                          style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "#b45309" }}
                          title={selectedCall.calendarError ?? undefined}
                        >
                          <CalendarX size={14} />
                          {selectedCall.calendarStatus === "failed" ? "Failed" : "Skipped"}
                          {selectedCall.calendarError ? (
                            <span style={{ color: "var(--text-muted)", fontWeight: 400 }}>
                              {" "}— {selectedCall.calendarError}
                            </span>
                          ) : null}
                        </span>
                      )}
                    </span>
                  </div>
                ) : null}
              </div>

              {/* Summary */}
              {selectedCall.summary ? (
                <div className="ch-transcript__section">
                  <div className="ch-transcript__section-title">
                    <FileText size={14} />
                    <span>AI Summary</span>
                  </div>
                  <div className="ch-transcript__summary">{selectedCall.summary}</div>
                </div>
              ) : null}

              {/* Transcript */}
              <div className="ch-transcript__section">
                <div className="ch-transcript__section-title">
                  <FileText size={14} />
                  <span>Conversation ({selectedCall.transcript.length} turns)</span>
                </div>
                {selectedCall.transcript.length ? (
                  <div className="ch-transcript__messages">
                    {selectedCall.transcript.map((line, index) => (
                      <div key={index} className={`ch-msg ${line.speaker === "Bot" ? "ch-msg--bot" : "ch-msg--user"}`}>
                        <div className={`ch-msg__avatar ${line.speaker === "Bot" ? "ch-msg__avatar--bot" : "ch-msg__avatar--user"}`}>
                          {line.speaker === "Bot" ? <Bot size={14} /> : <User size={14} />}
                        </div>
                        <div className="ch-msg__content">
                          <div className="ch-msg__speaker">{line.speaker === "Bot" ? "Agent" : "Candidate"}</div>
                          <div className="ch-msg__text">{line.text}</div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="ch-transcript__empty">No transcript available for this call.</div>
                )}
              </div>
            </>
          ) : (
            <div className="ch-transcript__placeholder">
              <Phone size={32} />
              <p>Select a call to view its transcript and details</p>
            </div>
          )}
        </div>
      </div>
      </QueryState>
    </div>
  );
}
