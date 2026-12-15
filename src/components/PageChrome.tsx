"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const NAV = [
  { label: "Créer un token", href: "/create-token" },
  { label: "Copier Pump.fun", href: "/" },
  { label: "Mes tokens", href: "/portfolio" },
  { label: "X Tracker", href: "/x-feed" },
  { label: "Liquidité", href: "/create-liquidity-pool" },
  { label: "Dev", href: "/dev" },
];

export function PageChrome({ children }: { children: ReactNode }) {
  const pathname = usePathname();

  return (
    <div className="min-h-screen">
      <header className="border-b border-line/70 bg-canvas/70 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-8">
          <div className="flex items-center gap-3">
            <span className="flex size-9 items-center justify-center rounded-xl border border-line bg-surface-2 text-accent">
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                <path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z" />
                <path d="m4 7.5 8 4.5 8-4.5M12 12v9" />
              </svg>
            </span>
            <span className="text-sm font-semibold tracking-tight">Token Studio</span>
            <span className="rounded border border-line px-1.5 py-0.5 text-[10px] uppercase text-muted">local</span>
          </div>
          <nav aria-label="Outils" className="flex flex-wrap items-center gap-1 text-sm">
            {NAV.map((item) => {
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`min-h-11 rounded-lg px-3 py-2 transition focus-visible:outline-2 focus-visible:outline-accent ${
                    active ? "bg-surface-2 text-accent" : "text-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>
        </div>
      </header>

      {children}

      <footer className="mx-auto mt-12 max-w-6xl border-t border-line px-4 py-6 text-xs text-muted sm:px-8">
        <p>
          Outil personnel, exécuté localement. Aucun frais de service, aucun compte distant :
          seuls les frais réseau Solana sont payés.
        </p>
      </footer>
    </div>
  );
}
