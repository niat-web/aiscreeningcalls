import type { CSSProperties } from "react";
import clsx from "clsx";

interface SkeletonProps {
  width?: number | string;
  height?: number | string;
  radius?: number | string;
  className?: string;
  style?: CSSProperties;
}

export function Skeleton({ width, height = 12, radius = 6, className, style }: SkeletonProps) {
  return (
    <span
      className={clsx("skeleton", className)}
      style={{
        width: typeof width === "number" ? `${width}px` : width,
        height: typeof height === "number" ? `${height}px` : height,
        borderRadius: typeof radius === "number" ? `${radius}px` : radius,
        ...style
      }}
      aria-hidden="true"
    />
  );
}
