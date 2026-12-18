"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, Search, X } from "lucide-react";
import { useState } from "react";

import { CommandMenu } from "@/components/layout/command-menu";
import { LiveStatusStrip } from "@/components/layout/live-status-strip";
import { NAV } from "@/components/layout/nav";
import { WalletControl } from "@/components/layout/wallet-control";

function BrandMark() {
  return (
    <svg viewBox="0 0 32 32" className="size-7" fill="none" aria-hidden="true">
      <path d="M16 3 5 9.5v13L16 29l11-6.5v-13L16 3Z" stroke="#D4AF37" strokeWidth="1.25" />
      <path d="M16 9.5 10.5 12.75v6.5L16 22.5l5.5-3.25v-6.5L16 9.5Z" stroke="#D4AF37" strokeWidth="1.25" opacity="0.7" />
      <circle cx="16" cy="16" r="1.6" fill="#D4AF37" />
    </svg>
  );
}

export function SiteHeader() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const isActive = (href: string, match?: string[]) =>
    pathname === href || (match ?? []).some((prefix) => pathname.startsWith(prefix));

  return (
    <header className="sticky top-0 z-40 border-b border-line bg-canvas/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-6">
          <Link href="/" className="flex items-center gap-2.5 focus-visible:outline-2 focus-visible:outline-accent" aria-label="Token Studio, accueil">
            <BrandMark />
            <span className="whitespace-nowrap font-serif text-lg tracking-[0.08em] text-ink">TOKEN STUDIO</span>
            <span className="hidden rounded-sm border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.2em] text-subtle sm:inline">
              local
            </span>
          </Link>
        </div>

        <nav aria-label="Navigation principale" className="hidden items-center gap-0.5 lg:flex">
          {NAV.map((item) => {
            const active = isActive(item.href, item.match);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={`relative rounded-md px-3 py-2 text-[13px] tracking-wide transition focus-visible:outline-2 focus-visible:outline-accent ${
                  active ? "text-accent" : "text-muted hover:text-ink"
                }`}
              >
                {item.label}
                {active ? <span className="absolute inset-x-3 -bottom-px h-px bg-accent/70" aria-hidden="true" /> : null}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(new KeyboardEvent("keydown", { key: "k", ctrlKey: true }))
            }
            aria-label="Ouvrir la palette de commandes"
            className="hidden items-center gap-2 rounded-full border border-line px-3 py-1.5 text-[11px] text-muted transition hover:border-accent/25 hover:text-ink md:inline-flex"
          >
            <Search className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
            Rechercher
            <kbd className="rounded border border-line px-1 font-mono text-[9px] text-subtle">Ctrl K</kbd>
          </button>
          <CommandMenu />
          <div className="hidden xl:block">
            <LiveStatusStrip compact />
          </div>
          <WalletControl />
          <button
            type="button"
            className="inline-flex size-9 items-center justify-center rounded-full border border-line text-muted transition hover:text-ink lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? "Fermer le menu" : "Ouvrir le menu"}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X className="size-4" aria-hidden="true" /> : <Menu className="size-4" aria-hidden="true" />}
          </button>
        </div>
      </div>

      {open ? (
        <div id="mobile-nav" className="border-t border-line bg-surface px-4 py-3 lg:hidden">
          <nav aria-label="Navigation mobile" className="grid gap-1">
            {NAV.map((item) => {
              const Icon = item.icon;
              const active = isActive(item.href, item.match);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  onClick={() => setOpen(false)}
                  aria-current={active ? "page" : undefined}
                  className={`flex min-h-11 items-center gap-3 rounded-md px-3 text-sm ${
                    active ? "bg-accent/8 text-accent" : "text-muted hover:bg-surface-2 hover:text-ink"
                  }`}
                >
                  <Icon className="size-4" strokeWidth={1.5} aria-hidden="true" />
                  {item.label}
                </Link>
              );
            })}
          </nav>
          <div className="mt-3 border-t border-line pt-3">
            <LiveStatusStrip />
          </div>
        </div>
      ) : null}
    </header>
  );
}
