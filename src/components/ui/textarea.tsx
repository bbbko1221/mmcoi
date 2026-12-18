import type { ComponentProps } from "react";

export type TextareaProps = ComponentProps<"textarea"> & {
  invalid?: boolean;
};

export function Textarea({
  invalid = false,
  className,
  rows = 4,
  ...props
}: TextareaProps) {
  return (
    <textarea
      rows={rows}
      aria-invalid={invalid || undefined}
      className={["field-base min-h-24 resize-y", className]
        .filter(Boolean)
        .join(" ")}
      {...props}
    />
  );
}
