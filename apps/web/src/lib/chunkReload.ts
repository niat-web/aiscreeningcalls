import { lazy, type ComponentType } from "react";

// ─── Stale-chunk recovery ────────────────────────────────────────────────────
// Route components are code-split into content-hashed files (e.g.
// DashboardPage-BrHuX1S_.js). After a redeploy the old hashes are gone, so a
// tab that loaded the previous build throws "Failed to fetch dynamically
// imported module" when it lazy-loads a route. The fix is to reload ONCE so the
// browser fetches the new index.html (with the new filenames). A sessionStorage
// guard prevents an infinite reload loop if the asset is genuinely missing.

const RELOAD_FLAG = "nxtdial:chunk-reloaded";

/**
 * Reload the page once to recover from a stale hashed chunk. Returns true if a
 * reload was triggered, false if we already reloaded this session (so the caller
 * can surface the real error instead of looping).
 */
export function reloadForStaleChunk(): boolean {
  try {
    if (sessionStorage.getItem(RELOAD_FLAG)) return false;
    sessionStorage.setItem(RELOAD_FLAG, "1");
  } catch {
    // sessionStorage may be unavailable (private mode / quota) — reloading once
    // is still better than a dead screen, so fall through.
  }
  window.location.reload();
  return true;
}

/** Clear the guard after a successful load so a FUTURE deploy can recover too. */
function clearStaleChunkFlag(): void {
  try {
    sessionStorage.removeItem(RELOAD_FLAG);
  } catch {
    /* ignore */
  }
}

/**
 * Drop-in replacement for React.lazy that auto-recovers from post-deploy
 * dynamic-import failures by reloading once instead of showing the router's
 * "Unexpected Application Error" screen.
 */
// Mirror React.lazy's own signature (ComponentType<any>) so components with
// required props (e.g. page tabs) are accepted just like with plain lazy().
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function lazyWithReload<T extends ComponentType<any>>(
  factory: () => Promise<{ default: T }>
) {
  return lazy(() =>
    factory()
      .then((mod) => {
        clearStaleChunkFlag();
        return mod;
      })
      .catch((err) => {
        if (reloadForStaleChunk()) {
          // Reload is in flight — return a promise that never settles so React
          // doesn't paint the error boundary in the split-second before unload.
          return new Promise<{ default: T }>(() => {});
        }
        throw err;
      })
  );
}
