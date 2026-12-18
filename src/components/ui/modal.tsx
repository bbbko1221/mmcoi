"use client";

import { X } from "lucide-react";
import {
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type ReactNode,
} from "react";
import { IconButton } from "./icon-button";

export type ModalSize = "sm" | "md" | "lg";

export type ModalProps = {
  open: boolean;
  onClose: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: ModalSize;
  className?: string;
  contentClassName?: string;
  hideCloseButton?: boolean;
  /** Nom accessible utilisé lorsque `title` est absent. */
  ariaLabel?: string;
};

const SIZES: Record<ModalSize, string> = {
  sm: "max-w-sm",
  md: "max-w-lg",
  lg: "max-w-2xl",
};

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  className,
  contentClassName = "px-6 py-5",
  hideCloseButton = false,
  ariaLabel,
}: ModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && !dialog.open) {
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;

    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  function handleBackdropClick(event: MouseEvent<HTMLDialogElement>) {
    if (event.target === event.currentTarget) onClose();
  }

  const hasHeader = Boolean(title || description) || !hideCloseButton;

  return (
    <dialog
      ref={dialogRef}
      aria-modal="true"
      aria-label={title ? undefined : ariaLabel}
      aria-labelledby={title ? titleId : undefined}
      aria-describedby={description ? descriptionId : undefined}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={handleBackdropClick}
      className={[
        "m-auto max-h-[calc(100vh-2rem)] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border border-line bg-surface p-0 text-ink shadow-panel backdrop:bg-black/70 backdrop:backdrop-blur-sm",
        SIZES[size],
        className,
      ]
        .filter(Boolean)
        .join(" ")}
    >
      {hasHeader ? (
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div className="min-w-0 space-y-1">
            {title ? (
              <h2
                id={titleId}
                className="font-serif text-xl leading-tight tracking-tight text-ink"
              >
                {title}
              </h2>
            ) : null}
            {description ? (
              <p
                id={descriptionId}
                className="text-sm leading-relaxed text-muted"
              >
                {description}
              </p>
            ) : null}
          </div>

          {!hideCloseButton ? (
            <IconButton
              label="Fermer"
              size="sm"
              variant="ghost"
              onClick={onClose}
              icon={<X aria-hidden="true" strokeWidth={1.5} />}
            />
          ) : null}
        </div>
      ) : null}

      {children !== undefined ? (
        <div className={contentClassName}>{children}</div>
      ) : null}

      {footer ? (
        <div className="flex items-center justify-end gap-3 border-t border-line px-6 py-4">
          {footer}
        </div>
      ) : null}
    </dialog>
  );
}
