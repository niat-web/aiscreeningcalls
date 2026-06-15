import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NavLink, useLocation } from "react-router-dom";
import { ChevronRight, type LucideIcon } from "lucide-react";

export interface SubmenuChild {
  label: string;
  to: string;
  icon: LucideIcon;
}

/**
 * A collapsible sidebar parent item. Click it to flyout a submenu to the RIGHT
 * (rendered through a portal so the sidebar's overflow doesn't clip it — same
 * trick as the account menu). Clicking a child navigates and closes the flyout.
 */
export function SidebarSubmenu({
  label,
  icon: Icon,
  items
}: {
  label: string;
  icon: LucideIcon;
  items: SubmenuChild[];
}) {
  const location = useLocation();
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);
  // Start off-screen so the panel never flashes at (0,0) before it's measured.
  const [pos, setPos] = useState({ top: -9999, left: -9999 });

  // Highlight the parent when any of its children is the active route.
  const active = items.some(
    (c) => location.pathname === c.to || location.pathname.startsWith(`${c.to}/`)
  );

  // Close whenever the route changes.
  useEffect(() => {
    setOpen(false);
  }, [location.pathname]);

  // Position the flyout to the right of the trigger, vertically aligned to it.
  const reposition = useCallback(() => {
    if (!triggerRef.current || !panelRef.current) return;
    const t = triggerRef.current.getBoundingClientRect();
    const p = panelRef.current.getBoundingClientRect();
    const gap = 8;
    const pad = 12;
    const left = Math.min(t.right + gap, window.innerWidth - p.width - pad);
    const top = Math.max(pad, Math.min(t.top, window.innerHeight - p.height - pad));
    setPos({ top, left });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    reposition();
    const onChange = () => reposition();
    window.addEventListener("resize", onChange);
    window.addEventListener("scroll", onChange, true);
    return () => {
      window.removeEventListener("resize", onChange);
      window.removeEventListener("scroll", onChange, true);
    };
  }, [open, reposition]);

  // Click outside (trigger + panel) closes the flyout.
  useEffect(() => {
    if (!open) return;
    function onDown(e: MouseEvent) {
      const target = e.target as Node;
      if (triggerRef.current?.contains(target) || panelRef.current?.contains(target)) return;
      setOpen(false);
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [open]);

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className={`sidebar__link ${active ? "sidebar__link--active" : ""}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={label}
        onClick={() => setOpen((v) => !v)}
      >
        <Icon size={18} />
        <span>{label}</span>
        <span className="sidebar__link-trailing">
          <ChevronRight size={16} />
        </span>
      </button>
      {open
        ? createPortal(
            <div
              ref={panelRef}
              className="sidebar__submenu"
              style={{ top: pos.top, left: pos.left }}
              role="menu"
            >
              {items.map((c) => (
                <NavLink
                  key={c.to}
                  to={c.to}
                  role="menuitem"
                  title={c.label}
                  className={({ isActive }) =>
                    `sidebar__submenu-item ${isActive ? "sidebar__submenu-item--active" : ""}`
                  }
                  onClick={() => setOpen(false)}
                >
                  <c.icon size={16} />
                  <span>{c.label}</span>
                </NavLink>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
