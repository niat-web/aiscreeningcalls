interface BarsLogoProps {
  /** Controls the rendered height (via .bars-logo--* in app.css). Omit for the
   *  sidebar default. */
  size?: "sm" | "md" | "lg";
  /** Extra class on the root <svg> (e.g. for spacing in a specific context). */
  className?: string;
  /** Retained so every existing call site keeps compiling. The logo has no
   *  bars any more, so this is a no-op. */
  hideLeftBars?: boolean;
}

/**
 * The NxtDial brand lockup: a bold "NxtDial" wordmark, "N" and "D" prominent
 * capitals on a shared baseline. Pure inline SVG, crisp at any size; the
 * wordmark uses --text-primary so it stays legible in light and dark themes.
 *
 * The viewBox is cropped tight to the glyphs and starts at the wordmark, so it
 * sits flush-left, which is what the sidebar and the auth screens want.
 */
export function BarsLogo({ size, className }: BarsLogoProps) {
  const classes = ["bars-logo", size && `bars-logo--${size}`, className]
    .filter(Boolean)
    .join(" ");
  return (
    <svg
      className={classes}
      viewBox="42 28 258 58"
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
    </svg>
  );
}
