interface BarsMarkProps {
  /** Extra class on the root <svg> (sizing/spacing in a specific context). */
  className?: string;
}

/**
 * Compact NxtDial brand mark: a bold "N", the square icon counterpart to
 * <BarsLogo>. Used where a small standalone mark is needed (docs badge). Pure
 * inline SVG; the letter uses --text-primary so it stays legible in light and
 * dark themes.
 */
export function BarsMark({ className }: BarsMarkProps) {
  return (
    <svg
      className={`bars-mark${className ? ` ${className}` : ""}`}
      viewBox="25 14 36 36"
      role="img"
      aria-label="NxtDial"
      xmlns="http://www.w3.org/2000/svg"
    >
      <text className="bars-mark__v" x="27" y="48" fontSize="42" fontWeight="800">
        N
      </text>
    </svg>
  );
}
