import { Check } from "lucide-react";
import type { ReactNode } from "react";

export type StepperStepStatus = "complete" | "current" | "upcoming";

export type StepperStep = {
  title: ReactNode;
  description?: ReactNode;
  /** Prioritaire sur `currentStep` lorsqu'il est fourni. */
  status?: StepperStepStatus;
};

export type StepperProps = {
  steps: StepperStep[];
  /** Index (base 0) de l'étape en cours. */
  currentStep?: number;
  "aria-label"?: string;
  className?: string;
};

const CIRCLE: Record<StepperStepStatus, string> = {
  complete: "border-accent/40 bg-accent/10 text-accent",
  current:
    "border-accent bg-accent-veil text-accent shadow-[0_0_0_4px_rgba(212,175,55,0.08)]",
  upcoming: "border-line bg-panel text-subtle",
};

const TITLE: Record<StepperStepStatus, string> = {
  complete: "text-muted",
  current: "text-ink",
  upcoming: "text-subtle",
};

export function Stepper({
  steps,
  currentStep,
  "aria-label": ariaLabel = "Progression",
  className,
}: StepperProps) {
  return (
    <ol
      aria-label={ariaLabel}
      className={["flex flex-col", className].filter(Boolean).join(" ")}
    >
      {steps.map((step, index) => {
        const status: StepperStepStatus =
          step.status ??
          (currentStep === undefined
            ? "upcoming"
            : index < currentStep
              ? "complete"
              : index === currentStep
                ? "current"
                : "upcoming");

        return (
          <li
            key={index}
            aria-current={status === "current" ? "step" : undefined}
            className="relative grid grid-cols-[32px_1fr] gap-3 pb-6 last:pb-0"
          >
            {index < steps.length - 1 ? (
              <span
                aria-hidden="true"
                className="absolute bottom-0 left-4 top-8 w-px bg-line"
              />
            ) : null}

            <span
              className={[
                "relative z-10 flex size-8 items-center justify-center rounded-full border",
                CIRCLE[status],
              ].join(" ")}
            >
              {status === "complete" ? (
                <Check aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
              ) : (
                <span className="tnum font-mono text-[11px]">
                  {String(index + 1).padStart(2, "0")}
                </span>
              )}
            </span>

            <div className="pt-1">
              <p className={["text-sm font-medium", TITLE[status]].join(" ")}>
                {step.title}
              </p>
              {step.description ? (
                <p className="mt-1 text-xs leading-relaxed text-muted">
                  {step.description}
                </p>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
