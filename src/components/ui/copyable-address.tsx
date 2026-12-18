"use client";

import { Check, Copy } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type CopyableAddressProps = {
  /** Valeur complète copiée dans le presse-papiers. */
  value: string;
  /** Libellé court affiché avant l'adresse. */
  label?: string;
  /** Texte affiché à la place de l'adresse tronquée. */
  display?: string;
  className?: string;
  copyLabel?: string;
  copiedLabel?: string;
  /** Libellé accessible du bouton. */
  ariaLabel?: string;
};

function shorten(value: string): string {
  if (value.length <= 14) return value;
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

export function CopyableAddress({
  value,
  label,
  display,
  className,
  copyLabel = "Copier",
  copiedLabel = "Copié",
  ariaLabel,
}: CopyableAddressProps) {
  const [copied, setCopied] = useState(false);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (timeout.current) clearTimeout(timeout.current);
    };
  }, []);

  async function copy() {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(value);
      } else {
        const area = document.createElement("textarea");
        area.value = value;
        area.setAttribute("readonly", "");
        area.style.position = "fixed";
        area.style.opacity = "0";
        document.body.appendChild(area);
        area.select();
        document.execCommand("copy");
        document.body.removeChild(area);
      }

      setCopied(true);
      if (timeout.current) clearTimeout(timeout.current);
      timeout.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <span
      className={[
        "inline-flex max-w-full items-center gap-2 rounded-lg border border-line bg-surface-2/70 px-3 py-1.5",
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {label ? (
        <span className="text-[11px] uppercase tracking-wider text-subtle">
          {label}
        </span>
      ) : null}

      <code
        title={value}
        className="tnum truncate font-mono text-xs text-muted"
      >
        {display ?? shorten(value)}
      </code>

      <button
        type="button"
        onClick={() => void copy()}
        aria-label={ariaLabel ?? `${copyLabel} l'adresse`}
        className="inline-flex items-center gap-1 rounded text-[11px] font-medium text-accent transition-colors hover:text-accent-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
      >
        {copied ? (
          <Check aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
        ) : (
          <Copy aria-hidden="true" strokeWidth={1.5} className="size-3.5" />
        )}
        <span aria-live="polite">{copied ? copiedLabel : copyLabel}</span>
      </button>
    </span>
  );
}
