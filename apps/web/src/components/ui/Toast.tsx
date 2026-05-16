import { useEffect, useState } from "react";
import { CheckCircle, XCircle, AlertTriangle, Info, X } from "lucide-react";

type ToastVariant = "success" | "error" | "info" | "warning";

interface ToastItem {
  id: number;
  message: string;
  variant: ToastVariant;
}

let pushToast: ((message: string, variant: ToastVariant) => void) | null = null;
let nextId = 1;

function emit(message: unknown, variant: ToastVariant) {
  const text = String(message ?? "").trim();
  if (!text) return;
  pushToast?.(text, variant);
}

// `toast(msg)` stays callable for backward compatibility (defaults to success).
// Prefer the explicit helpers: toast.success / toast.error / toast.info / toast.warning.
export const toast = Object.assign((message: unknown) => emit(message, "success"), {
  success: (message: unknown) => emit(message, "success"),
  error: (message: unknown) => emit(message, "error"),
  info: (message: unknown) => emit(message, "info"),
  warning: (message: unknown) => emit(message, "warning")
});

const ICONS = {
  success: CheckCircle,
  error: XCircle,
  warning: AlertTriangle,
  info: Info
} as const;

const DURATION: Record<ToastVariant, number> = {
  success: 3500,
  info: 3500,
  warning: 5000,
  error: 6000
};

export function ToastProvider() {
  const [items, setItems] = useState<ToastItem[]>([]);

  useEffect(() => {
    pushToast = (message, variant) => {
      const id = nextId++;
      setItems((prev) => {
        // De-dupe: if an identical toast is already on screen, ignore the
        // repeat — prevents the same message stacking up multiple times.
        if (prev.some((t) => t.message === message && t.variant === variant)) {
          return prev;
        }
        // Keep at most 4 stacked; drop the oldest.
        return [...prev, { id, message, variant }].slice(-4);
      });
      setTimeout(() => {
        setItems((prev) => prev.filter((t) => t.id !== id));
      }, DURATION[variant]);
    };
    return () => {
      pushToast = null;
    };
  }, []);

  function dismiss(id: number) {
    setItems((prev) => prev.filter((t) => t.id !== id));
  }

  if (items.length === 0) return null;

  return (
    <div className="toast-stack" role="region" aria-label="Notifications">
      {items.map((t) => {
        const Icon = ICONS[t.variant];
        return (
          <div key={t.id} className={`toast-item toast-item--${t.variant}`} role="status">
            <Icon size={16} className="toast-item__icon" />
            <span className="toast-item__msg">{t.message}</span>
            <button
              type="button"
              className="toast-item__close"
              aria-label="Dismiss notification"
              onClick={() => dismiss(t.id)}
            >
              <X size={14} />
            </button>
          </div>
        );
      })}
    </div>
  );
}
