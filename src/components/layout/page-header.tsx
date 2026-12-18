import type { ReactNode } from "react";

/** En-tête de page éditorial (serif, tracking large) réutilisé par les nouvelles pages. */
export function PageHeader(props: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-6">
      <div className="min-w-0">
        {props.eyebrow ? (
          <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-accent/80">{props.eyebrow}</p>
        ) : null}
        <h1 className="mt-2 font-serif text-3xl tracking-[0.04em] text-ink sm:text-4xl">{props.title}</h1>
        {props.description ? (
          <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted">{props.description}</p>
        ) : null}
      </div>
      {props.actions ? <div className="flex flex-wrap items-center gap-2">{props.actions}</div> : null}
    </div>
  );
}
