import { BarsLogo } from "@/components/brand/BarsLogo";

interface BrandLoaderProps {
  label?: string;
  /**
   * "fixed" (default) covers the whole viewport — used for the route Suspense
   * fallback. "inline" fills its parent and centers within it — used for
   * in-page data loading (page content area, report pages) so the sidebar and
   * page header stay visible.
   */
  variant?: "fixed" | "inline";
}

/**
 * Branded loader: the Veytrix logo (exact brand lockup, equalizer bars and all)
 * with a slim animated progress bar directly below it. Used both as the route
 * Suspense fallback (fixed) and for in-page data loading (inline).
 */
export function BrandLoader({ label = "Loading…", variant = "fixed" }: BrandLoaderProps) {
  return (
    <div
      className={`brand-loader${variant === "inline" ? " brand-loader--inline" : ""}`}
      role="status"
      aria-label={label}
    >
      <div className="brand-loader__inner">
        <BarsLogo size="lg" className="brand-loader__logo" />
        <div className="brand-loader__track">
          <div className="brand-loader__fill" />
        </div>
      </div>
    </div>
  );
}
