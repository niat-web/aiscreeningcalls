interface BarsLogoProps {
  /** Controls the rendered height (via .bars-logo--* in app.css). Omit for the
   *  sidebar default. */
  size?: "sm" | "md" | "lg";
  /** Extra class on the root <svg> (e.g. for spacing in a specific context). */
  className?: string;
  /** Hide the four equalizer bars to the LEFT of the "V" and crop the empty
   *  space they leave, so the wordmark sits flush-left. Used in the sidebar. */
  hideLeftBars?: boolean;
}

/* Brand equalizer palette — flat solid fills, vibrant on light & dark. */
const BLUE = "#3f92ea";
const TEAL = "#1bb3a3";
const RED = "#f15f5b";

const BAR_W = 9;
/* Left cluster stands on the wordmark baseline; top cluster floats above it. */
const LEFT_BASE = 80;
const TOP_BASE = 36;

/* Four bars LEFT of the "V" — blue, teal-green, blue, coral-red. */
const LEFT_BARS = [
  { x: 3, y: 44, fill: BLUE },
  { x: 16, y: 22, fill: TEAL },
  { x: 29, y: 50, fill: BLUE },
  { x: 42, y: 30, fill: RED },
];

/* Six bars floating ABOVE the word — starting at the V and spanning "eytr". */
const TOP_BARS = [
  { x: 98, y: 18, fill: TEAL },
  { x: 114, y: 6, fill: BLUE },
  { x: 130, y: 16, fill: BLUE },
  { x: 146, y: 4, fill: BLUE },
  { x: 162, y: 20, fill: TEAL },
  { x: 178, y: 10, fill: RED },
];

/**
 * The NxtDial brand lockup: a cohesive bold "NxtDial" wordmark — the "V" a
 * prominent capital, "eytrix" lowercase on the same baseline — framed by a
 * colourful audio equalizer (four bars left of the V, six floating above the
 * right of the word) with a teal accent tucked into the base of the V. Pure
 * inline SVG, crisp at any size; the wordmark uses --text-primary so it stays
 * legible in light and dark themes. Paint order: left bars → teal V accent →
 * wordmark (accent shows through the V's counter) → top bars.
 */
export function BarsLogo({ size, className, hideLeftBars }: BarsLogoProps) {
  const classes = ["bars-logo", size && `bars-logo--${size}`, className]
    .filter(Boolean)
    .join(" ");
  // With the left bars removed, crop the viewBox so the "V" sits flush-left
  // instead of leaving a gap where the bars used to be.
  const viewBox = hideLeftBars ? "42 0 258 102" : "0 0 300 102";
  return (
    <svg
      className={classes}
      viewBox={viewBox}
      role="img"
      aria-label="NxtDial"
      xmlns="http://www.w3.org/2000/svg"
    >
      {hideLeftBars
        ? null
        : LEFT_BARS.map((b, i) => (
            <rect
              key={`l${i}`}
              x={b.x}
              y={b.y}
              width={BAR_W}
              height={LEFT_BASE - b.y}
              rx={BAR_W / 2}
              fill={b.fill}
            />
          ))}

      {/* Teal accent tucked into the base of the V — peeks through its counter. */}
      <polygon points="60,55 74,55 67,76" fill={TEAL} />

      <text className="bars-logo__word" x="48" y="80" fontSize="66" fontWeight="800">
        V
      </text>
      <text
        className="bars-logo__word"
        x="92"
        y="80"
        fontSize="58"
        fontWeight="600"
        letterSpacing="-0.5"
      >
        eytrix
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
