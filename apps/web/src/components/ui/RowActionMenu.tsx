import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { MoreVertical } from "lucide-react";

export interface RowActionItem {
  label: string;
  icon: ReactNode;
  /** Click handler — the menu closes automatically before this runs. */
  onSelect: () => void;
  /** Renders the row in danger red. */
  danger?: boolean;
  /** When true, the item is shown but disabled (e.g., mutation pending). */
  disabled?: boolean;
}

interface RowActionMenuProps {
  items: RowActionItem[];
  /** Optional aria label for the trigger. */
  ariaLabel?: string;
}

/**
 * Kebab (⋮) trigger that opens a small action menu, rendered via portal so
 * it can escape the row / card's `overflow: hidden`. Used by list pages
 * (batches, campaigns) to consolidate row actions into one icon.
 *
 * The portal is positioned each time the menu opens, using the trigger's
 * bounding rect. We don't re-position on scroll — instead the menu closes
 * on any outside interaction, which keeps state simple.
 */
export function RowActionMenu({ items, ariaLabel = "More actions" }: RowActionMenuProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);

  // Close on outside-click and Escape. Stop propagation on the trigger /
  // menu themselves so clicking inside doesn't immediately close.
  useEffect(() => {
    if (!open) return;
    function onMouseDown(e: MouseEvent) {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onMouseDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggle(e: React.MouseEvent) {
    e.stopPropagation(); // don't trigger the row's onClick
    if (open) {
      setOpen(false);
      return;
    }
    const rect = triggerRef.current?.getBoundingClientRect();
    if (rect) {
      setPos({
        top: rect.bottom + 4,
        right: window.innerWidth - rect.right
      });
    }
    setOpen(true);
  }

  function pick(item: RowActionItem, e: React.MouseEvent) {
    e.stopPropagation();
    if (item.disabled) return;
    setOpen(false);
    item.onSelect();
  }

  return (
    <>
      <button
        type="button"
        ref={triggerRef}
        className="row-action-trigger"
        aria-label={ariaLabel}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={toggle}
      >
        <MoreVertical size={16} />
      </button>

      {open && pos
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              className="row-action-menu row-action-menu--portal"
              style={{ top: pos.top, right: pos.right }}
            >
              {items.map((item) => (
                <button
                  key={item.label}
                  type="button"
                  role="menuitem"
                  className={`row-action-menu__item ${
                    item.danger ? "row-action-menu__item--danger" : ""
                  }`}
                  onClick={(e) => pick(item, e)}
                  disabled={item.disabled}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  );
}
