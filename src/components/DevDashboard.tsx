"use client";

import { useEffect, useState } from "react";

type Health = {
  rpc?: { ok: boolean; detail: string; cluster?: string };
  pinata?: { ok: boolean; detail: string };
  trending?: { ok: boolean; detail: string };
  xfeed?: { ok: boolean; detail: string };
  local?: { ok: boolean; tokens: number; pools: number; followedAccounts: number };
  security?: { loopback: boolean; password: boolean };
};

const TOOLS = [
  { label: "Créer un token SPL", href: "/create-token", detail: "Métadonnées, autorités, supply" },
  { label: "Copier Pump.fun", href: "/", detail: "Trending + dev buy" },
  { label: "Mes tokens", href: "/portfolio", detail: "Historique par wallet + vérification on-chain" },
  { label: "X Tracker", href: "/x-feed", detail: "Flux gratuit + comptes suivis" },
  { label: "Liquidité", href: "/create-liquidity-pool", detail: "Pool Raydium CPMM" },
];

const SCRIPTS = [
  ["npm run typecheck", "Typage strict"],
  ["npm run build", "Build production"],
  ["npm run test:client", "URL RPC + confirmation"],
  ["npm run test:wallet", "Connexion / déconnexion wallet"],
  ["npm run test:services", "Helius + Pinata"],
  ["npm run test:local-data", "Historique local"],
  ["npm run test:devnet -- --build-only", "Transaction SPL"],
  ["npm run test:pump-build", "Transaction Pump.fun"],
  ["npm run test:raydium-pool", "Pool Raydium"],
];

function Card({ title, ok, detail }: { title: string; ok?: boolean; detail?: string }) {
  return (
    <div className="rounded-xl border border-line bg-canvas/40 p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-semibold">{title}</p>
        <span className={`rounded-full px-2 py-0.5 text-[10px] ${ok ? "bg-accent/15 text-accent" : "bg-danger/15 text-danger"}`}>
          {ok ? "OK" : "ABSENT"}
        </span>
      </div>
      <p className="mt-2 break-all text-[11px] text-muted">{detail ?? "—"}</p>
    </div>
  );
}

export function DevDashboard() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/health");
        const value = (await response.json()) as Health;
        if (active) {
          setHealth(value);
          setError(null);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Diagnostic indisponible.");
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  return (
    <div className="grid gap-6">
      <section className="card-surface rounded-2xl p-6">
        <h2 className="text-lg font-bold">État des connecteurs</h2>
        <p className="mt-1 text-xs text-muted">Actualisation toutes les 30 secondes. Aucun secret affiché.</p>
        {error ? <p className="mt-3 text-xs text-danger">{error}</p> : null}
        {!health && !error ? <p className="mt-3 text-sm text-muted">Diagnostic…</p> : null}
        {health ? (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Card title="RPC Solana" ok={health.rpc?.ok} detail={`${health.rpc?.cluster ?? "—"} · ${health.rpc?.detail ?? ""}`} />
            <Card title="Pinata IPFS" ok={health.pinata?.ok} detail={health.pinata?.detail} />
            <Card title="Trending" ok={health.trending?.ok} detail={health.trending?.detail} />
            <Card title="X-Feed" ok={health.xfeed?.ok} detail={health.xfeed?.detail} />
            <Card
              title="Historique local"
              ok={health.local?.ok}
              detail={`${health.local?.tokens ?? 0} tokens · ${health.local?.pools ?? 0} pools · ${health.local?.followedAccounts ?? 0} comptes suivis`}
            />
            <Card
              title="Sécurité"
              ok={health.security?.loopback}
              detail={`${health.security?.loopback ? "loopback uniquement" : "accès réseau autorisé"} · mot de passe ${health.security?.password ? "actif" : "absent"}`}
            />
          </div>
        ) : null}
      </section>

      <section className="card-surface rounded-2xl p-6">
        <h2 className="text-lg font-bold">Tous les outils au même endroit</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {TOOLS.map((tool) => (
            <a key={tool.href} href={tool.href} className="rounded-xl border border-line bg-canvas/40 p-4 transition hover:border-accent-strong">
              <p className="text-sm font-semibold text-accent">{tool.label}</p>
              <p className="mt-1 text-[11px] text-muted">{tool.detail}</p>
            </a>
          ))}
        </div>
      </section>

      <section className="card-surface rounded-2xl p-6">
        <h2 className="text-lg font-bold">Commandes de vérification</h2>
        <p className="mt-1 text-xs text-muted">À lancer depuis un terminal dans le dossier du projet.</p>
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {SCRIPTS.map(([command, detail]) => (
            <div key={command} className="rounded-lg border border-line bg-canvas/40 p-3">
              <code className="break-all text-[11px] text-accent">{command}</code>
              <p className="mt-1 text-[11px] text-muted">{detail}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="card-surface rounded-2xl p-6">
        <h2 className="text-lg font-bold">Lancement</h2>
        <div className="mt-3 grid gap-2 text-xs text-muted sm:grid-cols-2">
          <code className="rounded border border-line p-2">start.bat</code>
          <code className="rounded border border-line p-2">stop.bat</code>
        </div>
        <p className="mt-3 text-[11px] text-muted">
          Rappel : révoquez et régénérez les clés Helius et Pinata qui ont été partagées en clair.
        </p>
      </section>
    </div>
  );
}
