import { useEffect } from "react";
import { createPortal } from "react-dom";
import { Star, X } from "lucide-react";
import { useRatingDetail } from "@/hooks/useRatings";
import { useRatingTemplates } from "@/hooks/useRatingTemplates";
import type { RatingCellValue } from "@/types";

interface RatingDetailDrawerProps {
  /** Call id to show; when null the drawer is closed. */
  callId: string | null;
  onClose: () => void;
}

/**
 * The right-side rating detail panel (overall · template columns · summary ·
 * transcript). Shared by the standalone Ratings page and the embedded
 * batch/campaign ratings table so both render an identical drawer. Portals to
 * <body> so it overlays correctly regardless of the host's scroll container.
 */
export function RatingDetailDrawer({ callId, onClose }: RatingDetailDrawerProps) {
  const { data: detail, isLoading, isError } = useRatingDetail(callId ?? undefined);
  const { data: templates = [] } = useRatingTemplates();

  // ESC closes the drawer.
  useEffect(() => {
    if (!callId) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [callId, onClose]);

  if (!callId) return null;

  // Loading / not-found state (e.g. a deep link to a deleted rating).
  if (!detail) {
    return createPortal(
      <div style={drawerOverlayStyle} onClick={onClose}>
        <div style={drawerStyle} onClick={(e) => e.stopPropagation()}>
          <div style={drawerHeaderStyle}>
            <strong>Rating detail</strong>
            <button
              onClick={onClose}
              style={{ border: "none", background: "transparent", fontSize: 20, cursor: "pointer", lineHeight: 1 }}
              aria-label="Close"
            >
              ×
            </button>
          </div>
          <div style={{ padding: "16px 0", color: "var(--text-muted)" }}>
            {isLoading
              ? "Loading rating…"
              : isError
                ? "We couldn't load this rating. It may have been deleted."
                : "Rating not found."}
          </div>
        </div>
      </div>,
      document.body
    );
  }

  const headers =
    detail.columnHeaders && detail.columnHeaders.length > 0
      ? detail.columnHeaders
      : Object.keys(detail.cells ?? {});
  const tplName = templates.find((t) => t.slug === detail.ratingTemplate)?.name ?? "Call assessment";

  return createPortal(
    <div style={drawerOverlayStyle} onClick={onClose}>
      <div style={drawerStyle} onClick={(e) => e.stopPropagation()}>
        <div style={drawerHeaderStyle}>
          <div>
            <h3 style={{ margin: 0 }}>{detail.candidateName}</h3>
            <div style={{ color: "var(--text-muted)", fontSize: 12 }}>
              {detail.agentName} · {detail.duration} · {detail.startedAt}
            </div>
          </div>
          <button type="button" onClick={onClose} style={iconBtnStyle}>
            <X size={16} />
          </button>
        </div>

        <div style={{ padding: 16 }}>
          {detail.overallRating != null ? (
            <div style={{ marginBottom: 16 }}>
              <div style={drawerLabelStyle}>Overall</div>
              <StarRating value={detail.overallRating} />
            </div>
          ) : null}

          {headers.length > 0 ? (
            <div style={{ marginBottom: 16 }}>
              <div style={drawerLabelStyle}>{tplName}</div>
              {headers.map((header) => {
                const c = detail.cells?.[header];
                return (
                  <div
                    key={header}
                    style={{ marginTop: 10, paddingBottom: 10, borderBottom: "1px solid var(--card-border)" }}
                  >
                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                      <strong style={{ fontSize: 13 }}>{header}</strong>
                      <DynamicCell cell={c} />
                    </div>
                    {c?.reason ? <div style={drawerReasonStyle}>{c.reason}</div> : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {detail.remarks ? (
            <div style={{ marginBottom: 16 }}>
              <div style={drawerLabelStyle}>Remarks</div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{detail.remarks}</div>
            </div>
          ) : null}

          {detail.summary ? (
            <div style={{ marginBottom: 16 }}>
              <div style={drawerLabelStyle}>AI Summary</div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>{detail.summary}</div>
            </div>
          ) : null}

          {detail.transcript && detail.transcript.length > 0 ? (
            <div>
              <div style={drawerLabelStyle}>Transcript ({detail.transcript.length} turns)</div>
              <div style={{ maxHeight: 300, overflow: "auto", border: "1px solid var(--card-border)", borderRadius: 6, padding: 8 }}>
                {detail.transcript.map((t, i) => (
                  <div key={i} style={{ marginBottom: 8, fontSize: 12 }}>
                    <strong style={{ color: t.speaker === "Agent" ? "var(--blue)" : "var(--green)" }}>{t.speaker}:</strong>{" "}
                    <span>{t.text}</span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {detail.ratingError ? (
            <div style={{ marginTop: 16, padding: 8, background: "#fef2f2", color: "#991b1b", borderRadius: 6, fontSize: 12 }}>
              Rating error: {detail.ratingError}
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

function StarRating({ value }: { value: number }) {
  const rounded = Math.max(0, Math.min(5, Math.round(value)));
  return (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 2 }} title={`${value.toFixed(1)}/5`}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={14}
          fill={i <= rounded ? "#f59e0b" : "none"}
          color={i <= rounded ? "#f59e0b" : "#d1d5db"}
          strokeWidth={1.5}
        />
      ))}
      <span style={{ fontSize: 12, color: "var(--text-muted)", marginLeft: 4 }}>{value.toFixed(1)}/5</span>
    </span>
  );
}

function DynamicCell({ cell }: { cell?: RatingCellValue }) {
  const v = cell?.value ?? "";
  if (!cell || !v || v === "Unknown" || v === "N/A" || v === "Unclear") {
    return <span style={{ color: "var(--text-muted)", fontSize: 12 }}>{v || "—"}</span>;
  }
  if (cell.kind === "rating") {
    const n = Number(v);
    if (Number.isFinite(n)) {
      return (
        <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
          <Star size={12} fill="#f59e0b" color="#f59e0b" />
          <strong style={{ fontSize: 13 }}>{n}/5</strong>
        </span>
      );
    }
  }
  let bg = "#f3f4f6";
  let color = "#374151";
  if (cell.kind === "boolean") {
    if (v === "Yes") {
      bg = "#d1fae5";
      color = "#065f46";
    } else if (v === "No") {
      bg = "#fee2e2";
      color = "#991b1b";
    }
  }
  return (
    <span style={{ display: "inline-block", padding: "2px 8px", borderRadius: 10, fontSize: 11, fontWeight: 500, background: bg, color }}>
      {v}
    </span>
  );
}

const drawerOverlayStyle: React.CSSProperties = {
  position: "fixed",
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: "rgba(15, 23, 42, 0.35)",
  display: "flex",
  justifyContent: "flex-end",
  zIndex: 60
};

const drawerStyle: React.CSSProperties = {
  width: 480,
  maxWidth: "100%",
  height: "100%",
  background: "var(--card-bg)",
  overflow: "auto",
  boxShadow: "-4px 0 16px rgba(0,0,0,0.1)"
};

const drawerHeaderStyle: React.CSSProperties = {
  display: "flex",
  justifyContent: "space-between",
  alignItems: "flex-start",
  padding: 16,
  borderBottom: "1px solid var(--card-border)"
};

const drawerLabelStyle: React.CSSProperties = {
  fontSize: 11,
  fontWeight: 600,
  textTransform: "uppercase",
  color: "var(--text-muted)",
  marginBottom: 6,
  letterSpacing: 0.3
};

const drawerReasonStyle: React.CSSProperties = {
  fontSize: 12,
  color: "var(--text-muted)",
  marginTop: 4
};

const iconBtnStyle: React.CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  width: 26,
  height: 26,
  padding: 0,
  border: "1px solid var(--card-border)",
  borderRadius: 6,
  background: "var(--card-bg)",
  cursor: "pointer",
  color: "var(--text-secondary)"
};
