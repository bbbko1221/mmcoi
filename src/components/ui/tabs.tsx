"use client";

import {
  useId,
  useRef,
  type KeyboardEvent,
  type ReactNode,
} from "react";

export type TabItem = {
  value: string;
  label: ReactNode;
  content?: ReactNode;
  disabled?: boolean;
};

export type TabsProps = {
  items: TabItem[];
  /** Onglet actif (composant contrôlé). */
  value: string;
  onValueChange: (value: string) => void;
  "aria-label": string;
  className?: string;
  listClassName?: string;
  panelClassName?: string;
};

export function Tabs({
  items,
  value,
  onValueChange,
  "aria-label": ariaLabel,
  className,
  listClassName,
  panelClassName,
}: TabsProps) {
  const baseId = useId();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const activeIndex = items.findIndex((item) => item.value === value);
  const active = activeIndex >= 0 ? items[activeIndex] : items[0];
  const resolvedIndex = active ? items.indexOf(active) : -1;

  function focusTab(index: number) {
    const item = items[index];
    if (!item || item.disabled) return;
    onValueChange(item.value);
    tabRefs.current[index]?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const enabled = items
      .map((item, index) => ({ item, index }))
      .filter(({ item }) => !item.disabled);

    if (enabled.length === 0) return;

    const position = enabled.findIndex(
      ({ index }) => index === resolvedIndex,
    );
    const safePosition = position >= 0 ? position : 0;

    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
      event.preventDefault();
      focusTab(enabled[(safePosition + 1) % enabled.length].index);
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
      event.preventDefault();
      focusTab(
        enabled[(safePosition - 1 + enabled.length) % enabled.length].index,
      );
    } else if (event.key === "Home") {
      event.preventDefault();
      focusTab(enabled[0].index);
    } else if (event.key === "End") {
      event.preventDefault();
      focusTab(enabled[enabled.length - 1].index);
    }
  }

  return (
    <div className={className}>
      <div
        role="tablist"
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
        className={[
          "flex flex-wrap gap-1 border-b border-line",
          listClassName,
        ]
          .filter(Boolean)
          .join(" ")}
      >
        {items.map((item, index) => {
          const selected = active?.value === item.value;

          return (
            <button
              key={item.value}
              ref={(node) => {
                tabRefs.current[index] = node;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${index}`}
              aria-selected={selected}
              aria-controls={
                item.content !== undefined
                  ? `${baseId}-panel-${index}`
                  : undefined
              }
              tabIndex={selected ? 0 : -1}
              disabled={item.disabled}
              onClick={() => onValueChange(item.value)}
              className={[
                "-mb-px border-b-2 px-4 py-2.5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 disabled:pointer-events-none disabled:opacity-40",
                selected
                  ? "border-accent text-ink"
                  : "border-transparent text-muted hover:text-ink",
              ].join(" ")}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {items.map((item, index) =>
        item.content !== undefined ? (
          <div
            key={item.value}
            role="tabpanel"
            id={`${baseId}-panel-${index}`}
            aria-labelledby={`${baseId}-tab-${index}`}
            hidden={active?.value !== item.value}
            tabIndex={0}
            className={["pt-4 focus-visible:outline-none", panelClassName]
              .filter(Boolean)
              .join(" ")}
          >
            {item.content}
          </div>
        ) : null,
      )}
    </div>
  );
}
