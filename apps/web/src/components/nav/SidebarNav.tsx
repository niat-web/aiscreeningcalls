import {
  AudioLines,
  BarChart3,
  BookMarked,
  BookOpen,
  BotMessageSquare,
  Building2,
  CalendarCheck,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ExternalLink,
  Grid3x3,
  Layers,
  LayoutDashboard,
  LogOut,
  Megaphone,
  MessageCircle,
  PanelLeftClose,
  PanelLeftOpen,
  Phone,
  PhoneCall,
  ShieldCheck,
  Sparkles,
  Star,
  type LucideIcon,
} from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { api } from "@/lib/api";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAuthStore } from "@/stores/authStore";
import { BarsLogo } from "@/components/brand/BarsLogo";
import { SidebarSubmenu } from "@/components/nav/SidebarSubmenu";
import type { UserRole } from "@/types";

interface NavItem {
  label: string;
  to: string;
  icon: LucideIcon;
  roles: UserRole[];
}

// Top-level menu items (the "Platform" section).
const navItems: NavItem[] = [
  { label: "Dashboard", to: "/dashboard", icon: LayoutDashboard, roles: ["admin", "manager", "recruiter", "viewer"] },
  { label: "Agent Setup", to: "/agents", icon: BotMessageSquare, roles: ["admin", "manager"] },
  { label: "AI Agent Builder", to: "/agent-builder", icon: Sparkles, roles: ["admin", "manager"] },
  { label: "Knowledge Base", to: "/knowledge-base", icon: BookMarked, roles: ["admin", "manager"] },
  { label: "Templates", to: "/templates", icon: ClipboardList, roles: ["admin", "manager"] },
  { label: "Integrations", to: "/integrations", icon: CalendarCheck, roles: ["admin", "manager"] },
  { label: "Call History", to: "/calls", icon: PhoneCall, roles: ["admin", "manager", "recruiter", "viewer"] },
  { label: "Ratings", to: "/ratings", icon: Star, roles: ["admin", "manager", "recruiter", "viewer"] }
];

// Collapsible parents — same Platform section, rendered below the items. Each
// flies out a submenu to the right on click (see SidebarSubmenu).
const navGroups: { label: string; icon: LucideIcon; children: NavItem[] }[] = [
  {
    label: "Outreach",
    icon: Megaphone,
    children: [
      { label: "Batches", to: "/batches", icon: Layers, roles: ["admin", "manager", "recruiter", "viewer"] },
      { label: "Campaigns", to: "/campaigns", icon: Megaphone, roles: ["admin", "manager", "recruiter", "viewer"] },
      { label: "WhatsApp", to: "/whatsapp", icon: MessageCircle, roles: ["admin", "manager", "recruiter", "viewer"] },
      { label: "My Numbers", to: "/numbers", icon: Phone, roles: ["admin", "manager"] }
    ]
  },
  {
    label: "Insights",
    icon: BarChart3,
    children: [
      { label: "Analytics", to: "/analytics", icon: BarChart3, roles: ["admin", "manager", "recruiter", "viewer"] },
      { label: "Recordings", to: "/recordings", icon: AudioLines, roles: ["admin", "manager", "recruiter", "viewer"] },
      { label: "Keypad Activity", to: "/keypad", icon: Grid3x3, roles: ["admin", "manager", "recruiter", "viewer"] }
    ]
  }
];

const accountItems = [
  { label: "Workspace", to: "/settings/workspace", icon: Building2, roles: ["admin"] as UserRole[] }
];

interface SidebarNavProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
}

export function SidebarNav({ collapsed, onToggleCollapse }: SidebarNavProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const triggerWrapRef = useRef<HTMLDivElement | null>(null);
  const triggerButtonRef = useRef<HTMLButtonElement | null>(null);
  const menuPanelRef = useRef<HTMLDivElement | null>(null);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  // Start off-screen so the menu never paints at the top-left corner before
  // it's measured and moved next to the trigger.
  const [menuPosition, setMenuPosition] = useState({ top: -9999, left: -9999 });
  const { data: currentUser } = useCurrentUser();
  const { clearSession, email, role, setSession, userName, workspaceName } = useAuthStore();

  useEffect(() => {
    if (currentUser) {
      setSession(currentUser);
    }
  }, [currentUser, setSession]);

  useEffect(() => {
    setIsMenuOpen(false);
  }, [location.pathname]);

  const updateMenuPosition = useCallback(() => {
    if (!triggerButtonRef.current || !menuPanelRef.current) {
      return;
    }

    const triggerRect = triggerButtonRef.current.getBoundingClientRect();
    const menuRect = menuPanelRef.current.getBoundingClientRect();
    const gap = 14;
    const viewportPadding = 12;

    const left = Math.min(triggerRect.right + gap, window.innerWidth - menuRect.width - viewportPadding);
    const top = Math.max(
      viewportPadding,
      Math.min(triggerRect.bottom - menuRect.height, window.innerHeight - menuRect.height - viewportPadding)
    );

    setMenuPosition({ top, left });
  }, []);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      const target = event.target as Node;

      if (triggerWrapRef.current?.contains(target) || menuPanelRef.current?.contains(target)) {
        return;
      }

      setIsMenuOpen(false);
    }

    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Position the menu synchronously, before the browser paints, so it never
  // flashes at the top-left (0,0) corner before jumping next to the trigger.
  // useLayoutEffect runs after the portal mounts but before paint, so the menu
  // is already in its final spot the first time it's drawn.
  useLayoutEffect(() => {
    if (!isMenuOpen) {
      return;
    }

    updateMenuPosition();

    function handleViewportChange() {
      updateMenuPosition();
    }

    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);

    return () => {
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [isMenuOpen, updateMenuPosition]);

  const normalizedRole = (currentUser?.role || role || "admin").toLowerCase();
  const displayName = currentUser?.name || userName || "Workspace Admin";
  const displayEmail = currentUser?.email || email || "No email configured";
  const displayWorkspace = currentUser?.organization?.name || workspaceName || "Workspace";
  const roleLabel = normalizedRole.charAt(0).toUpperCase() + normalizedRole.slice(1);
  const visibleNavItems = useMemo(
    () => navItems.filter((item) => item.roles.includes(normalizedRole as UserRole)),
    [normalizedRole]
  );
  const visibleGroups = useMemo(
    () =>
      navGroups
        .map((g) => ({
          label: g.label,
          icon: g.icon,
          children: g.children.filter((c) => c.roles.includes(normalizedRole as UserRole))
        }))
        .filter((g) => g.children.length > 0),
    [normalizedRole]
  );
  const visibleAccountItems = useMemo(
    () => accountItems.filter((item) => item.roles.includes(normalizedRole as UserRole)),
    [normalizedRole]
  );
  const canViewNumbers = normalizedRole === "admin" || normalizedRole === "manager";
  const canViewWorkspaceSettings = normalizedRole === "admin";
  const avatarLabel = useMemo(() => {
    const source = displayName || displayWorkspace;
    return source.trim().charAt(0).toUpperCase() || "W";
  }, [displayName, displayWorkspace]);

  async function handleLogout() {
    try {
      await api.post("/auth/logout");
    } catch {
      // ignore logout transport issues for local scaffold
    } finally {
      clearSession();
      navigate("/login", { replace: true });
    }
  }

  const accountMenu = (
    <div
      ref={menuPanelRef}
      className="sidebar__account-menu sidebar__account-menu--floating"
      style={{ top: menuPosition.top, left: menuPosition.left }}
    >
      <div className="sidebar__account-menu-header">
        <div className="sidebar__avatar">{avatarLabel}</div>
        <div className="sidebar__account-meta">
          <strong>{displayName}</strong>
          <span>{displayEmail}</span>
        </div>
        <span className="sidebar__account-role">{roleLabel}</span>
      </div>

      {canViewWorkspaceSettings ? (
        <NavLink to="/settings/workspace" className="sidebar__account-action">
          <Building2 size={16} />
          <span>Workspace account</span>
        </NavLink>
      ) : null}
      {canViewNumbers ? (
        <NavLink to="/numbers" className="sidebar__account-action">
          <Phone size={16} />
          <span>Phone numbers</span>
        </NavLink>
      ) : null}
      <button type="button" className="sidebar__account-action sidebar__account-action--logout" onClick={handleLogout}>
        <LogOut size={16} />
        <span>Log out</span>
      </button>
    </div>
  );

  return (
    <>
      <aside className="sidebar">
        <div className="sidebar__masthead">
          <Link to="/dashboard" className="sidebar__wave-logo" aria-label="Go to dashboard">
            <BarsLogo hideLeftBars />
          </Link>
          <button
            type="button"
            className="sidebar__collapse-btn"
            onClick={onToggleCollapse}
            aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
          </button>
        </div>

        {visibleNavItems.length > 0 || visibleGroups.length > 0 ? (
          <div className="sidebar__section-label">Platform</div>
        ) : null}
        <nav className="sidebar__nav">
          {visibleNavItems.map(({ label, to, icon: Icon }) => (
            <NavLink
              key={label}
              to={to}
              title={label}
              className={({ isActive }) => `sidebar__link ${isActive ? "sidebar__link--active" : ""}`}
            >
              <Icon size={18} />
              <span>{label}</span>
            </NavLink>
          ))}
          {visibleGroups.map((g) => (
            <SidebarSubmenu key={g.label} label={g.label} icon={g.icon} items={g.children} />
          ))}
        </nav>

        {visibleAccountItems.length > 0 || currentUser?.isPlatformAdmin ? (
          <div className="sidebar__section-label">Account</div>
        ) : null}
        <nav className="sidebar__nav">
          {visibleAccountItems.map(({ label, to, icon: Icon }) => (
            <NavLink
              key={label}
              to={to}
              title={label}
              className={({ isActive }) => `sidebar__link ${isActive ? "sidebar__link--active" : ""}`}
            >
              <Icon size={18} />
              <span>{label}</span>
              {to === "/settings/workspace" ? (
                <span className="sidebar__link-trailing">
                  <ChevronRight size={16} />
                </span>
              ) : null}
            </NavLink>
          ))}
          {/* Organizations sits inside ACCOUNT, directly after Workspace. It
              previously had its own trailing "Platform" section, which rendered a
              SECOND Platform heading below Account and split the menu into three
              groups for super-admins. Same route, same guard — only the grouping
              changed. */}
          {currentUser?.isPlatformAdmin ? (
            <NavLink
              to="/platform"
              title="Organizations"
              className={({ isActive }) => `sidebar__link ${isActive ? "sidebar__link--active" : ""}`}
            >
              <ShieldCheck size={18} />
              <span>Organizations</span>
            </NavLink>
          ) : null}
        </nav>

        <a
          className="sidebar__link sidebar__doc-link"
          href="/agents-readme/documentation"
          target="_blank"
          rel="noreferrer"
          title="Documentation"
        >
          <BookOpen size={18} />
          <span>Documentation</span>
          <span className="sidebar__link-trailing">
            <ExternalLink size={14} />
          </span>
        </a>

        <div className="sidebar__profile-wrap" ref={triggerWrapRef}>
          <button
            type="button"
            className={`sidebar__profile${isMenuOpen ? " sidebar__profile--open" : ""}`}
            ref={triggerButtonRef}
            aria-haspopup="menu"
            aria-expanded={isMenuOpen}
            onClick={() => setIsMenuOpen((value) => !value)}
          >
            <div className="sidebar__avatar">{avatarLabel}</div>
            <div className="sidebar__profile-copy">
              <strong>{displayName}</strong>
              <span>{roleLabel} · {displayWorkspace}</span>
            </div>
            <ChevronDown size={15} className="sidebar__profile-chev" />
          </button>
        </div>
      </aside>

      {isMenuOpen ? createPortal(accountMenu, document.body) : null}
    </>
  );
}
