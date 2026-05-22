import { Search } from "lucide-react";
import { Input } from "./Input";

interface ListSearchProps {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  /** Optional fixed width — defaults to fluid. */
  width?: number | string;
}

/**
 * Search input used above list pages. Lives at the top of the page next to
 * the action buttons. Use for both:
 *   - Small Tier-2 lists (Templates, KB, Numbers): the parent filters
 *     in-memory on every keystroke.
 *   - Larger Tier-1 lists (Call History, Batches, etc.): the parent debounces
 *     and forwards the query to the server, paired with <Pagination>.
 *
 * The component itself is intentionally minimal — debouncing / filtering is
 * a parent concern so each page can pick the right strategy.
 */
export function ListSearch({ value, onChange, placeholder = "Search...", width }: ListSearchProps) {
  return (
    <div style={{ ...wrapStyle, ...(width ? { width } : {}) }}>
      <Search size={15} style={iconStyle} aria-hidden="true" />
      <Input
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ paddingLeft: 32 }}
        aria-label={placeholder}
      />
    </div>
  );
}

const wrapStyle: React.CSSProperties = {
  position: "relative",
  flex: 1,
  minWidth: 200
};

const iconStyle: React.CSSProperties = {
  position: "absolute",
  left: 10,
  top: "50%",
  transform: "translateY(-50%)",
  color: "#9ca3af",
  pointerEvents: "none",
  zIndex: 1
};
