import type { ComponentProps } from "react";

export type InputProps = ComponentProps<"input"> & {
  invalid?: boolean;
};

export function Input({ invalid = false, className, ...props }: InputProps) {
  return (
    <input
      aria-invalid={invalid || undefined}
      className={["field-base", className].filter(Boolean).join(" ")}
      {...props}
    />
  );
}
