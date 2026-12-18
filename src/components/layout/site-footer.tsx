import Link from "next/link";

import { FOOTER_LINKS } from "@/components/layout/nav";

export function SiteFooter() {
  return (
    <footer className="mt-20 border-t border-line">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-10 sm:px-6 lg:flex-row lg:items-end lg:justify-between lg:px-8">
        <div className="max-w-md">
          <p className="font-serif text-2xl tracking-[0.06em] text-ink">TOKEN STUDIO</p>
          <p className="mt-2 text-xs leading-relaxed text-muted">
            Launchpad privé, exécuté localement sur votre machine. Aucun compte distant, aucun
            frais de service, aucune télémétrie : seuls les frais réseau Solana sont payés.
          </p>
        </div>
        <nav aria-label="Liens de pied de page" className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-muted">
          {FOOTER_LINKS.map((item) => (
            <Link key={item.href} href={item.href} className="transition hover:text-accent">
              {item.label}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
