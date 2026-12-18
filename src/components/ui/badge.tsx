import type { ComponentProps } from "react";

export type BadgeVariant =
  | "neutral"
  | "accent"
  | "positive"
  | "warning"
  | "danger";

export type BadgeProps = ComponentProps<"span"> & {
  variant?: BadgeVariant;
  /** Petit point de statut avant le libellé. */
  dot?: boolean;
};

const BASE =
  "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium tracking-[0.02em]";

const VARIANTS: Record<BadgeVariant, string> = {
  neutral: "border-line bg-surface-2 text-muted",
  accent: "border-accent/30 bg-accent/10 text-accent",
  positive: "border-positive/30 bg-positive/10 text-positive",
  warning: "border-warning/30 bg-warning/10 text-warning",
  danger: "border-danger/30 bg-danger/10 text-danger",
};

export function Badge({
  variant = "neutral",
  dot = false,
  className,
  children,
  ...props
}: BadgeProps) {
  return (
    <span
      className={[BASE, VARIANTS[variant], className].filter(Boolean).join(" ")}
      {...props}
    >
      {dot ? (
        <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      ) : null}
      {children}
    </span>
  );
}
