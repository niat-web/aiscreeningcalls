import { Outlet } from "react-router-dom";
import { Wrench } from "lucide-react";
import { SidebarNav } from "@/components/nav/SidebarNav";
import { usePlatformStatus } from "@/hooks/usePlatform";
import { useNotifications } from "@/hooks/useNotifications";

export function AppLayout() {
  const { data: platformStatus } = usePlatformStatus();
  // Single global subscription to the real-time notification hub. Stays open
  // as long as the user is inside the authenticated app shell.
  useNotifications();

  return (
    <div className="app-shell">
      <SidebarNav />
      <div className="app-shell__content">
        {platformStatus?.maintenanceMode ? (
          <div className="app-maintenance-banner">
            <Wrench size={14} />
            <span>
              The platform is in maintenance mode. Some actions may be temporarily unavailable.
            </span>
          </div>
        ) : null}
        <div className="app-shell__frame">
          <main className="app-shell__page">
            <Outlet />
          </main>
        </div>
      </div>
    </div>
  );
}
