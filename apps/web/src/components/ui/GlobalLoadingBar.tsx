import { useEffect, useRef, useState } from "react";
import { useIsFetching, useIsMutating } from "@tanstack/react-query";

// A thin animated progress bar pinned to the top of the viewport that shows
// whenever ANY React Query request (fetch or mutation) is in flight. Because
// every page loads its data through React Query, this lights up automatically
// on every navigation — no per-page wiring needed.
//
// Two timers keep it from feeling janky:
//   • SHOW_DELAY_MS  — wait a beat before showing, so cached / sub-100ms loads
//                      never flash the bar.
//   • MIN_VISIBLE_MS — once shown, keep it up briefly so the animation always
//                      completes smoothly instead of blinking out instantly.
const SHOW_DELAY_MS = 120;
const MIN_VISIBLE_MS = 450;

export function GlobalLoadingBar() {
  const fetching = useIsFetching();
  const mutating = useIsMutating();
  const active = fetching + mutating > 0;

  const [visible, setVisible] = useState(false);
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shownAt = useRef(0);

  useEffect(() => {
    if (active) {
      // A request started — cancel any pending hide and schedule a show.
      if (hideTimer.current) {
        clearTimeout(hideTimer.current);
        hideTimer.current = null;
      }
      if (!visible && !showTimer.current) {
        showTimer.current = setTimeout(() => {
          showTimer.current = null;
          shownAt.current = Date.now();
          setVisible(true);
        }, SHOW_DELAY_MS);
      }
    } else {
      // Everything finished — cancel a pending show, or hide after the minimum
      // visible window so the bar doesn't blink out mid-animation.
      if (showTimer.current) {
        clearTimeout(showTimer.current);
        showTimer.current = null;
      }
      if (visible && !hideTimer.current) {
        const elapsed = Date.now() - shownAt.current;
        const wait = Math.max(0, MIN_VISIBLE_MS - elapsed);
        hideTimer.current = setTimeout(() => {
          hideTimer.current = null;
          setVisible(false);
        }, wait);
      }
    }
  }, [active, visible]);

  // Clear timers on unmount.
  useEffect(
    () => () => {
      if (showTimer.current) clearTimeout(showTimer.current);
      if (hideTimer.current) clearTimeout(hideTimer.current);
    },
    []
  );

  if (!visible) return null;

  return (
    <div className="global-loader" role="status" aria-live="polite" aria-label="Loading">
      <div className="global-loader__bar" />
    </div>
  );
}
