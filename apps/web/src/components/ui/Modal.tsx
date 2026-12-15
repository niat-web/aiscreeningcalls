import { useEffect, type ReactNode } from "react";
import { X } from "lucide-react";

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Max width in px. */
  width?: number;
  /** Let dropdown menus inside the body spill past the modal's edges. */
  allowOverflow?: boolean;
}

/**
 * Lightweight, theme-aware modal dialog. Closes on overlay click and Escape.
 * Used for forms that shouldn't render inline (e.g. Add User).
 */
export function Modal({ open, onClose, title, subtitle, children, footer, width = 520, allowOverflow = false }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
    }
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="ui-modal__overlay" role="presentation" onClick={onClose}>
      <div
        className="ui-modal"
        style={{ maxWidth: width, ...(allowOverflow ? { overflow: "visible" } : {}) }}
        role="dialog"
        aria-modal="true"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ui-modal__head">
          <div>
            <h3 className="ui-modal__title">{title}</h3>
            {subtitle ? <p className="ui-modal__sub">{subtitle}</p> : null}
          </div>
          <button type="button" className="ui-modal__close" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>
        <div className="ui-modal__body" style={allowOverflow ? { overflow: "visible" } : undefined}>
          {children}
        </div>
        {footer ? <div className="ui-modal__footer">{footer}</div> : null}
      </div>
    </div>
  );
}
