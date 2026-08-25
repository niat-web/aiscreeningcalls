interface BarsLogoProps {
  /** Controls the rendered height (via .bars-logo--* in app.css). Omit for the
   *  sidebar default. */
  size?: "sm" | "md" | "lg";
  /** Extra class on the root <svg> (e.g. for spacing in a specific context). */
  className?: string;
  /** Retained so every existing call site keeps compiling and rendering the
   *  same lockup. The equalizer bars that used to sit LEFT of the wordmark are
   *  gone from the brand entirely, so there is nothing left to hide and this is
   *  now a no-op. Kept rather than removed to avoid touching a dozen callers
   *  for a prop that no longer changes anything. */
  hideLeftBars?: boolean;
}

/* Brand equalizer palette — flat solid fills, vibrant on light & dark. */
const BLUE = "#3f92ea";
const TEAL = "#1bb3a3";
const RED = "#f15f5b";

const BAR_W = 9;
/* Top cluster floats above the wordmark baseline. */
const TOP_BASE = 36;

/* Six bars floating ABOVE the word — the only equalizer the brand keeps. */
const TOP_BARS = [
  { x: 60, y: 18, fill: TEAL },
  { x: 76, y: 6, fill: BLUE },
  { x: 92, y: 16, fill: BLUE },
  { x: 108, y: 4, fill: BLUE },
  { x: 124, y: 20, fill: TEAL },
  { x: 140, y: 10, fill: RED },
];

/**
 * The NxtDial brand lockup: a bold "NxtDial" wordmark — "N" and "D" prominent
 * capitals on a shared baseline — under a colourful audio equalizer floating
 * above the word. Pure inline SVG, crisp at any size; the wordmark uses
 * --text-primary so it stays legible in light and dark themes.
 *
 * The four bars that used to sit to the LEFT of the mark were dropped with the
 * rebrand, along with the teal accent wedge that tucked into the old "V". The
 * viewBox starts at the wordmark so it always sits flush-left, which is what
 * the sidebar and the auth screens want.
 */
export function BarsLogo({ size, className }: BarsLogoProps) {
  const classes = ["bars-logo", size && `bars-logo--${size}`, className]
    .filter(Boolean)
    .join(" ");
  return (
    <svg
      className={classes}
      viewBox="42 0 258 102"
      role="img"
      aria-label="NxtDial"
      xmlns="http://www.w3.org/2000/svg"
    >
      <text className="bars-logo__word" x="48" y="80" fontSize="66" fontWeight="800">
        N
      </text>
      <text
        className="bars-logo__word"
        x="100"
        y="80"
        fontSize="58"
        fontWeight="600"
        letterSpacing="-0.5"
      >
        xt
      </text>
      <text className="bars-logo__word" x="152" y="80" fontSize="66" fontWeight="800">
        D
      </text>
      <text
        className="bars-logo__word"
        x="200"
        y="80"
        fontSize="58"
        fontWeight="600"
        letterSpacing="-0.5"
      >
        ial
      </text>

      {TOP_BARS.map((b, i) => (
        <rect
          key={`t${i}`}
          x={b.x}
          y={b.y}
          width={BAR_W}
          height={TOP_BASE - b.y}
          rx={BAR_W / 2}
          fill={b.fill}
        />
      ))}
    </svg>
  );
}
