import { ChevronDown } from "lucide-react";
import type { ComponentProps } from "react";

export type SelectProps = ComponentProps<"select"> & {
  invalid?: boolean;
  /** Classes du conteneur (le select reçoit `className`). */
  wrapperClassName?: string;
};

export function Select({
  invalid = false,
  className,
  wrapperClassName,
  children,
  ...props
}: SelectProps) {
  return (
    <div
      className={["relative w-full", wrapperClassName]
        .filter(Boolean)
        .join(" ")}
    >
      <select
        aria-invalid={invalid || undefined}
        className={["field-base appearance-none pr-9", className]
          .filter(Boolean)
          .join(" ")}
        {...props}
      >
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        strokeWidth={1.5}
        className="pointer-events-none absolute right-3 top-1/2 size-4 -translate-y-1/2 text-muted"
      />
    </div>
  );
}
