import type { ComponentProps, ReactNode } from "react";

export type IconButtonVariant = "ghost" | "outline" | "solid" | "danger";
export type IconButtonSize = "sm" | "md";

export type IconButtonProps = Omit<
  ComponentProps<"button">,
  "aria-label" | "children"
> & {
  /** Libellé accessible, aussi utilisé comme infobulle. */
  label: string;
  icon: ReactNode;
  variant?: IconButtonVariant;
  size?: IconButtonSize;
};

const BASE =
  "inline-flex shrink-0 items-center justify-center rounded-lg border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0";

const VARIANTS: Record<IconButtonVariant, string> = {
  ghost:
    "border-transparent bg-transparent text-muted hover:bg-accent-veil hover:text-ink",
  outline:
    "border-line bg-surface-2 text-ink hover:border-line-strong hover:text-accent-strong",
  solid:
    "border-accent/40 bg-accent text-canvas hover:border-accent-strong hover:bg-accent-strong",
  danger:
    "border-danger/40 bg-danger/10 text-danger hover:border-danger/60 hover:bg-danger/20",
};

const SIZES: Record<IconButtonSize, string> = {
  sm: "size-9",
  md: "size-11",
};

export function IconButton({
  label,
  icon,
  variant = "ghost",
  size = "md",
  type = "button",
  className,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={[BASE, VARIANTS[variant], SIZES[size], className]
        .filter(Boolean)
        .join(" ")}
      {...props}
    >
      {icon}
    </button>
  );
}
