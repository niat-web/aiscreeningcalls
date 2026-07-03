import { Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import { Menu, Wrench, X } from "lucide-react";
import { SidebarNav } from "@/components/nav/SidebarNav";
import { BarsLogo } from "@/components/brand/BarsLogo";
import { RouteFallback } from "@/components/ui/RouteFallback";
import { DesktopAlertsBanner } from "@/components/ui/DesktopAlertsBanner";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { useNotifications } from "@/hooks/useNotifications";

// " until 01/11/2026, 9:15 AM" when an end time is set; otherwise "".
function maintenanceUntilLabel(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const when = d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  });
  return ` until ${when}`;
}

export function AppLayout() {
  const { data: platformStatus } = usePlatformStatus();
  const location = useLocation();
  // Single global subscription to the real-time notification hub. Stays open
  // as long as the user is inside the authenticated app shell.
  useNotifications();

  // Mobile (<=1024px) off-canvas nav. The sidebar is hidden on small screens;
  // this hamburger + drawer restores navigation. Close on every route change.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => {
    setNavOpen(false);
  }, [location.pathname]);

  // Desktop sidebar collapse (icon-only rail). Client-only preference —
  // persisted in localStorage, never sent to the backend.
  const [sidebarCollapsed, setSidebarCollapsed] = useState(
    () => typeof window !== "undefined" && localStorage.getItem("veytrix:sidebar-collapsed") === "1"
  );
  function toggleSidebar() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem("veytrix:sidebar-collapsed", next ? "1" : "0");
      } catch {
        /* storage unavailable (e.g. private mode) — keep the in-memory value */
      }
      return next;
    });
  }

  return (
    <div
      className={`app-shell${navOpen ? " app-shell--nav-open" : ""}${
        sidebarCollapsed ? " app-shell--collapsed" : ""
      }`}
    >
      {/* Mobile-only top bar (hidden >=1024px via CSS). */}
      <div className="app-mobile-bar">
        <button
          type="button"
          className="app-mobile-bar__toggle"
          aria-label={navOpen ? "Close navigation" : "Open navigation"}
          aria-expanded={navOpen}
          onClick={() => setNavOpen((v) => !v)}
        >
          {navOpen ? <X size={20} /> : <Menu size={20} />}
        </button>
        <span className="app-mobile-bar__brand"><BarsLogo size="sm" hideLeftBars /></span>
      </div>

      {/* Dim backdrop shown only while the drawer is open on mobile. */}
      <div className="app-nav-backdrop" onClick={() => setNavOpen(false)} aria-hidden="true" />

      <SidebarNav collapsed={sidebarCollapsed} onToggleCollapse={toggleSidebar} />
      <div className="app-shell__content">
        <DesktopAlertsBanner />
        {platformStatus?.maintenanceMode ? (
          <div className="app-maintenance-banner">
            <Wrench size={14} />
            <span>
              The platform is in maintenance mode{maintenanceUntilLabel(platformStatus.maintenanceUntil)}. Some actions may be temporarily unavailable.
            </span>
          </div>
        ) : null}
        <div className="app-shell__frame">
          <main className="app-shell__page">
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </main>
        </div>
      </div>
    </div>
  );
}
