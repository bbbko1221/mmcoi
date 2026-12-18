export type StatusTone = "positive" | "warning" | "danger" | "neutral";

export type StatusDotProps = {
  tone?: StatusTone;
  /** Texte visible à côté du point. Sans libellé, le point est décoratif. */
  label?: string;
  pulse?: boolean;
  className?: string;
};

const DOTS: Record<StatusTone, string> = {
  positive: "bg-positive shadow-[0_0_0_3px_rgba(46,204,139,0.15)]",
  warning: "bg-warning shadow-[0_0_0_3px_rgba(229,169,59,0.15)]",
  danger: "bg-danger shadow-[0_0_0_3px_rgba(224,82,82,0.15)]",
  neutral: "bg-subtle shadow-[0_0_0_3px_rgba(104,101,94,0.18)]",
};

const TEXT: Record<StatusTone, string> = {
  positive: "text-positive",
  warning: "text-warning",
  danger: "text-danger",
  neutral: "text-muted",
};

export function StatusDot({
  tone = "neutral",
  label,
  pulse = false,
  className,
}: StatusDotProps) {
  const dot = (
    <span
      aria-hidden="true"
      className={[
        "size-1.5 shrink-0 rounded-full",
        DOTS[tone],
        pulse ? "animate-pulse motion-reduce:animate-none" : "",
      ]
        .filter(Boolean)
        .join(" ")}
    />
  );

  if (!label) {
    return <span className={["inline-flex", className].filter(Boolean).join(" ")}>{dot}</span>;
  }

  return (
    <span
      className={[
        "inline-flex items-center gap-2 text-xs font-medium",
        TEXT[tone],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {dot}
      {label}
    </span>
  );
}
