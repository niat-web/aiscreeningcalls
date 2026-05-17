import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";

interface InfoTooltipProps {
  /** Text shown in the popover when the icon is clicked. */
  text: string;
  /** Optional fixed width of the popover (px). Defaults to 260. */
  width?: number;
}

interface Coords {
  left: number;
  top?: number;
  bottom?: number;
  below: boolean;
}

const GAP = 9;

/**
 * A small "info" icon that reveals a description popover when clicked.
 *
 * The popover is rendered into a portal on `document.body` with
 * `position: fixed`, so it is never clipped by a scrolling tab container or
 * an `overflow: hidden` ancestor — it always floats above every section.
 * It prefers to sit ABOVE the icon, and flips below only when there is not
 * enough room above. Closes on click-outside or Escape.
 */
export function InfoTooltip({ text, width = 260 }: InfoTooltipProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<Coords | null>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLSpanElement>(null);

  const reposition = () => {
    const el = btnRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // Flip below the icon when there isn't enough headroom above it.
    const placeBelow = r.top < 140;
    setCoords({
      left: r.left + r.width / 2,
      top: placeBelow ? r.bottom + GAP : undefined,
      bottom: placeBelow ? undefined : window.innerHeight - r.top + GAP,
      below: placeBelow
    });
  };

  useLayoutEffect(() => {
    if (open) reposition();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (btnRef.current?.contains(target)) return;
      if (popRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    // `true` (capture) so scrolling inside an inner scroll container also
    // keeps the popover glued to the icon.
    const onMove = () => reposition();
    document.addEventListener("mousedown", onDocClick);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open]);

  const arrowStyle: React.CSSProperties = coords?.below
    ? {
        position: "absolute",
        bottom: "100%",
        left: "50%",
        transform: "translateX(-50%)",
        width: 0,
        height: 0,
        borderLeft: "6px solid transparent",
        borderRight: "6px solid transparent",
        borderBottom: "6px solid #0f172a"
      }
    : {
        position: "absolute",
        top: "100%",
        left: "50%",
        transform: "translateX(-50%)",
        width: 0,
        height: 0,
        borderLeft: "6px solid transparent",
        borderRight: "6px solid transparent",
        borderTop: "6px solid #0f172a"
      };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        aria-label="More information"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        style={{
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 0,
          border: "none",
          background: "transparent",
          color: open ? "#2563eb" : "#94a3b8",
          cursor: "pointer",
          lineHeight: 0,
          verticalAlign: "middle"
        }}
      >
        <Info size={15} strokeWidth={2.25} />
      </button>

      {open && coords
        ? createPortal(
            <span
              ref={popRef}
              role="tooltip"
              style={{
                position: "fixed",
                left: coords.left,
                top: coords.top,
                bottom: coords.bottom,
                transform: "translateX(-50%)",
                width,
                maxWidth: "70vw",
                background: "#0f172a",
                color: "#f1f5f9",
                fontSize: 12,
                fontWeight: 400,
                lineHeight: 1.55,
                textAlign: "left",
                whiteSpace: "normal",
                padding: "9px 11px",
                borderRadius: 8,
                boxShadow: "0 10px 28px rgba(15, 23, 42, 0.35)",
                zIndex: 9999,
                pointerEvents: "auto"
              }}
            >
              {text}
              <span aria-hidden="true" style={arrowStyle} />
            </span>,
            document.body
          )
        : null}
    </>
  );
}
