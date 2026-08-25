interface BarsMarkProps {
  /** Extra class on the root <svg> (sizing/spacing in a specific context). */
  className?: string;
}

/* Brand equalizer palette — matches the full BarsLogo wordmark. */
const BLUE = "#3f92ea";
const TEAL = "#1bb3a3";
const RED = "#f15f5b";

/**
 * Compact NxtDial brand mark — three equalizer bars beside a bold "N", the
 * square-ish icon counterpart to <BarsLogo>. Used where a small standalone mark
 * is needed (docs badge, favicon), so it carries the initial rather than the
 * full wordmark. Pure inline SVG; the letter uses --text-primary so it stays
 * legible in light and dark themes.
 */
export function BarsMark({ className }: BarsMarkProps) {
  return (
    <svg
      className={`bars-mark${className ? ` ${className}` : ""}`}
      viewBox="0 0 64 64"
      role="img"
      aria-label="NxtDial"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="4" y="28" width="7" height="20" rx="3.5" fill={BLUE} />
      <rect x="13" y="16" width="7" height="32" rx="3.5" fill={TEAL} />
      <rect x="22" y="24" width="7" height="24" rx="3.5" fill={RED} />
      <text className="bars-mark__v" x="27" y="48" fontSize="42" fontWeight="800">
        N
      </text>
    </svg>
  );
}
