import type { ComponentProps } from "react";

export type SkeletonVariant = "block" | "text" | "circle";

export type SkeletonProps = ComponentProps<"div"> & {
  variant?: SkeletonVariant;
};

const SHAPES: Record<SkeletonVariant, string> = {
  block: "rounded-xl",
  text: "h-3 rounded-md",
  circle: "rounded-full",
};

export function Skeleton({
  variant = "block",
  className,
  ...props
}: SkeletonProps) {
  return (
    <div
      aria-hidden="true"
      className={[
        "animate-pulse bg-surface-2 motion-reduce:animate-none",
        SHAPES[variant],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
      {...props}
    />
  );
}
