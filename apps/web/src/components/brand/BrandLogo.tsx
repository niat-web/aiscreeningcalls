interface BrandLogoProps {
  /** Controls orb + wordmark size. */
  size?: "sm" | "md" | "lg";
  /** Extra class on the root (e.g. for spacing in a specific context). */
  className?: string;
}

/**
 * The Veytrix brand lockup: a glowing iridescent "voice" orb that breathes and
 * emits rainbow sonar ripples, beside the "Veytrix" wordmark. Pure CSS (styled
 * via .brand-logo* in app.css), crisp at any size, works in light & dark, and
 * respects prefers-reduced-motion. Used everywhere the logo appears so all
 * surfaces stay in sync.
 */
export function BrandLogo({ size = "md", className }: BrandLogoProps) {
  return (
    <span className={`brand-logo brand-logo--${size}${className ? ` ${className}` : ""}`}>
      <span className="brand-logo__orb" aria-hidden="true">
        <span className="brand-logo__ring" />
        <span className="brand-logo__ring" />
        <span className="brand-logo__ring" />
        <span className="brand-logo__core" />
      </span>
      <span className="brand-logo__word">Veytrix</span>
    </span>
  );
}
