import Link from "next/link";
import {
  ArrowRight,
  ArrowUpRight,
  Compass,
  FlaskConical,
  LayoutDashboard,
  Radio,
  Settings,
} from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { HeroCoinMount } from "@/components/layout/hero-coin-mount";
import { LiveStatusStrip } from "@/components/layout/live-status-strip";
import { SiteShell } from "@/components/layout/site-shell";
import { loadLocalDataAction } from "@/app/actions";

export const dynamic = "force-dynamic";

const WORKSHOPS = [
  { href: "/create", label: "Studio", text: "Configurateur de lancement, aperçu de la pièce, métadonnées.", icon: FlaskConical },
  { href: "/explore", label: "Explorer", text: "Collections locales, trending et flux X réunis.", icon: Compass },
  { href: "/drops", label: "Drops", text: "Radar des tendances et du flux X en direct.", icon: Radio },
  { href: "/dashboard", label: "Console", text: "KPIs, historique local, statuts et pools.", icon: LayoutDashboard },
  { href: "/settings", label: "Réglages", text: "Santé RPC, IPFS, connecteurs, mode local privé.", icon: Settings },
];

export default async function Home() {
  const data = await loadLocalDataAction();
  const latest = [...data.createdTokens].slice(-4).reverse();
  const latestPools = [...data.createdPools].slice(-2).reverse();

  return (
    <SiteShell>
      <main>
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-line">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(900px_480px_at_70%_10%,rgba(212,175,55,0.08),transparent_65%)]"
          />
          <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:px-8 lg:py-24">
            <div className="min-w-0">
              <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-accent/80">
                Launchpad privé · Solana · Devnet & Mainnet
              </p>
              <h1 className="mt-5 font-serif text-5xl leading-[1.02] tracking-[0.02em] text-ink sm:text-6xl lg:text-7xl">
                Frappez vos jetons
                <span className="block text-accent">comme une maison de couture.</span>
              </h1>
              <p className="mt-6 max-w-xl text-sm leading-relaxed text-muted sm:text-base">
                Studio de lancement personnel : création SPL, copie Pump.fun, pools Raydium CPMM
                sans OpenBook, suivi des flux publics. Tout s&apos;exécute sur votre machine,
                sans compte ni frais de service.
              </p>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <Link
                  href="/create"
                  className="inline-flex items-center gap-2 rounded-full border border-accent/50 bg-accent px-6 py-3 text-sm font-semibold tracking-wide text-[#1a1405] transition hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                >
                  Créer un Token
                  <ArrowRight className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </Link>
                <Link
                  href="/explore"
                  className="inline-flex items-center gap-2 rounded-full border border-line px-6 py-3 text-sm tracking-wide text-ink transition hover:border-accent/40 hover:text-accent focus-visible:outline-2 focus-visible:outline-accent"
                >
                  Explorer les Flux
                  <ArrowUpRight className="size-4" strokeWidth={1.5} aria-hidden="true" />
                </Link>
              </div>
              <div className="mt-10 border-t border-line pt-4">
                <LiveStatusStrip />
              </div>
            </div>
            <HeroCoinMount className="mx-auto w-full max-w-md lg:max-w-none" />
          </div>
        </section>

        {/* Derniers lancements */}
        <section className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
          <PageHeader
            eyebrow="Journal local"
            title="Derniers lancements"
            description="Entrées réellement enregistrées dans ./data/tokens.json sur cette machine."
            actions={
              <Link href="/dashboard" className="inline-flex items-center gap-1.5 text-xs text-muted transition hover:text-accent">
                Console complète <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            }
          />
          {latest.length === 0 && latestPools.length === 0 ? (
            <div className="mt-8 rounded-xl border border-dashed border-line p-10 text-center">
              <p className="font-serif text-xl text-ink">Aucun lancement enregistré</p>
              <p className="mx-auto mt-2 max-w-md text-sm text-muted">
                Créez votre premier jeton depuis le Studio : l&apos;historique local apparaîtra ici,
                vérifiable on-chain.
              </p>
              <Link href="/create" className="mt-5 inline-flex items-center gap-2 text-sm text-accent hover:text-accent-strong">
                Ouvrir le Studio <ArrowRight className="size-4" aria-hidden="true" />
              </Link>
            </div>
          ) : (
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {latest.map((token, index) => {
                const mint = String(token.tokenAddress ?? "");
                return (
                  <Link
                    key={`${mint}-${index}`}
                    href={mint ? `/token/${mint}` : "/dashboard"}
                    className="group rounded-xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition hover:border-accent/30"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate font-serif text-xl text-ink">
                          {String(token.name ?? "Token")}
                        </p>
                        <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-accent/80">
                          ${String(token.symbol ?? "?")}
                        </p>
                      </div>
                      <span className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.16em] text-subtle">
                        {String(token.status ?? "local")}
                      </span>
                    </div>
                    <p className="mt-4 truncate font-mono text-[10px] text-subtle tnum">{mint || "sans mint"}</p>
                  </Link>
                );
              })}
              {latestPools.map((pool, index) => (
                <Link
                  key={`pool-${index}`}
                  href="/dashboard"
                  className="rounded-xl border border-line bg-surface p-5 transition hover:border-accent/30"
                >
                  <p className="font-serif text-xl text-ink">Pool CPMM</p>
                  <p className="mt-0.5 font-mono text-[11px] uppercase tracking-[0.14em] text-warning/90">
                    {String(pool.dex ?? "raydium-cpmm")}
                  </p>
                  <p className="mt-4 truncate font-mono text-[10px] text-subtle tnum">{String(pool.txId ?? "")}</p>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* Ateliers */}
        <section className="border-t border-line bg-panel/60">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6 lg:px-8">
            <p className="font-mono text-[10px] uppercase tracking-[0.24em] text-accent/80">Ateliers</p>
            <h2 className="mt-2 font-serif text-3xl tracking-[0.04em] text-ink">Un seul endroit, tout le cycle</h2>
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {WORKSHOPS.map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="group rounded-xl border border-line bg-surface p-5 transition hover:border-accent/30 hover:bg-surface-2"
                  >
                    <Icon className="size-5 text-accent" strokeWidth={1.5} aria-hidden="true" />
                    <p className="mt-4 text-sm font-semibold text-ink">{item.label}</p>
                    <p className="mt-1 text-xs leading-relaxed text-muted">{item.text}</p>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      </main>
    </SiteShell>
  );
}
