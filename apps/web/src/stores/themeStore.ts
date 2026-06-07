import { create } from "zustand";
import { api } from "@/lib/api";

export type Theme = "light" | "dark";

const KEY = "screening.theme";

function readStored(): Theme {
  if (typeof window === "undefined") return "light";
  return window.localStorage.getItem(KEY) === "dark" ? "dark" : "light";
}

function applyTheme(theme: Theme) {
  if (typeof document !== "undefined") {
    document.documentElement.setAttribute("data-theme", theme);
  }
}

// Set the document theme attribute directly, WITHOUT touching the store or
// localStorage. Used to force the public pages (login/register/landing) to
// light regardless of the account's saved theme.
export function setDocumentTheme(theme: Theme) {
  applyTheme(theme);
}

// Public, pre-auth routes that must always render in light theme — the theme
// is a per-account preference applied only inside the signed-in app.
function isPublicRoute(path: string) {
  return path === "/" || path.startsWith("/login") || path.startsWith("/register");
}

// Apply the right theme as early as possible (called from main.tsx before
// React renders) so there's no flash. Public routes start light; the app
// starts on the locally-remembered theme (the server value re-syncs on login).
export function initTheme() {
  const path = typeof window !== "undefined" ? window.location.pathname : "/";
  applyTheme(isPublicRoute(path) ? "light" : readStored());
}

interface ThemeState {
  theme: Theme;
  // Apply + persist to localStorage; also save to the account unless
  // persistRemote is false (used when syncing FROM the server on login).
  setTheme: (theme: Theme, persistRemote?: boolean) => void;
  toggle: () => void;
}

export const useThemeStore = create<ThemeState>((set, get) => ({
  theme: readStored(),
  setTheme: (theme, persistRemote = true) => {
    applyTheme(theme);
    if (typeof window !== "undefined") window.localStorage.setItem(KEY, theme);
    set({ theme });
    if (persistRemote) {
      // Best-effort save to the account — localStorage already keeps it for
      // this device, so a failed request never blocks the toggle.
      api.patch("/auth/theme", { theme }).catch(() => {});
    }
  },
  toggle: () => get().setTheme(get().theme === "dark" ? "light" : "dark", true)
}));
