"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Database, KeyRound, RefreshCw, ShieldCheck, Wifi } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import type { HealthSnapshot } from "@/types/ui-contracts";

type HealthFull = HealthSnapshot & {
  local?: { tokens?: number; pools?: number; followedAccounts?: number };
  security?: { loopback?: boolean; password?: boolean };
};

function StatusRow(props: {
  label: string;
  detail: string;
  ok: boolean | undefined;
  icon: typeof Wifi;
  pending?: boolean;
}) {
  const Icon = props.icon;
  const tone = props.ok === undefined ? "bg-subtle" : props.ok ? "bg-positive" : "bg-danger";
  return (
    <div className="flex items-start justify-between gap-4 border-b border-line py-3.5 last:border-b-0">
      <div className="flex min-w-0 items-start gap-3">
        <Icon className="mt-0.5 size-4 flex-none text-accent/80" strokeWidth={1.5} aria-hidden="true" />
        <div className="min-w-0">
          <p className="text-sm text-ink">{props.label}</p>
          <p className="mt-0.5 truncate font-mono text-[11px] text-subtle tnum">{props.detail}</p>
        </div>
      </div>
      <span className="flex flex-none items-center gap-2 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
        <span className={`size-1.5 rounded-full ${tone}`} />
        {props.pending ? "…" : props.ok ? "prêt" : "absent"}
      </span>
    </div>
  );
}

export default function SettingsPage() {
  const [health, setHealth] = useState<HealthFull | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/health", { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      setHealth((await response.json()) as HealthFull);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Diagnostic indisponible.");
      setHealth(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <SiteShell>
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Infrastructure"
          title="Réglages & Connecteurs"
          description="Diagnostic en lecture seule. Aucune valeur secrète de .env.local n'est jamais exposée : uniquement des indicateurs de présence."
          actions={
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-2 rounded-full border border-line px-4 py-2 text-xs text-muted transition hover:border-accent/40 hover:text-ink disabled:opacity-50"
            >
              <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true" />
              Re-sonder
            </button>
          }
        />

        {error ? (
          <p role="alert" className="mt-6 rounded-lg border border-danger/30 bg-danger/5 p-4 text-sm text-danger">
            Diagnostic impossible : {error}
          </p>
        ) : null}

        <div className="mt-8 grid min-w-0 gap-4 lg:grid-cols-[1.4fr_1fr]">
          <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <h2 className="font-serif text-xl tracking-wide text-ink">Santé des services</h2>
            <p className="mt-1 text-xs text-muted">Sonde réelle via /api/health {health?.checkedAt ? `· ${health.checkedAt}` : ""}</p>
            <div className="mt-4">
              <StatusRow
                label="Helius RPC"
                detail={`cluster ${health?.rpc?.cluster ?? "?"} · ${health?.rpc?.detail ?? "…"}`}
                ok={health?.rpc?.ok}
                pending={loading && !health}
                icon={Wifi}
              />
              <StatusRow
                label="Pinata IPFS"
                detail={health?.pinata?.detail ?? "…"}
                ok={health?.pinata?.ok}
                pending={loading && !health}
                icon={Database}
              />
              <StatusRow
                label="Connecteur Trending"
                detail={health?.trending?.detail ?? "…"}
                ok={health?.trending?.ok}
                pending={loading && !health}
                icon={Activity}
              />
              <StatusRow
                label="Connecteur X-Feed"
                detail={health?.xfeed?.detail ?? "…"}
                ok={health?.xfeed?.ok}
                pending={loading && !health}
                icon={Activity}
              />
              <StatusRow
                label="Historique local"
                detail={`${health?.local?.tokens ?? 0} tokens · ${health?.local?.pools ?? 0} pools · ${health?.local?.followedAccounts ?? 0} comptes suivis`}
                ok={health?.local?.ok}
                pending={loading && !health}
                icon={Database}
              />
            </div>
          </section>

          <div className="grid content-start gap-4">
            <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <h2 className="flex items-center gap-2 font-serif text-xl tracking-wide text-ink">
                <ShieldCheck className="size-4 text-accent" strokeWidth={1.5} aria-hidden="true" />
                Mode local privé
              </h2>
              <dl className="mt-4 grid gap-2 text-xs">
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Écoute loopback uniquement</dt>
                  <dd className="truncate font-mono text-ink">{health?.security?.loopback ? "oui" : "non"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Mot de passe local</dt>
                  <dd className="truncate font-mono text-ink">{health?.security?.password ? "configuré" : "non configuré"}</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Télémétrie</dt>
                  <dd className="font-mono text-positive">aucune</dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-muted">Frais de service</dt>
                  <dd className="font-mono text-positive">aucun</dd>
                </div>
              </dl>
            </section>
            <section className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface p-6 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <h2 className="flex items-center gap-2 font-serif text-xl tracking-wide text-ink">
                <KeyRound className="size-4 text-accent" strokeWidth={1.5} aria-hidden="true" />
                Variables .env.local
              </h2>
              <p className="mt-1 text-xs text-muted">Présence uniquement — jamais de valeur.</p>
              <ul className="mt-4 grid gap-2 font-mono text-[11px]">
                {[
                  ["SOLANA_RPC_URL", health?.rpc?.ok],
                  ["PINATA (JWT ou couple)", health?.pinata?.ok],
                  ["X-FEED", health?.xfeed?.ok],
                  ["LOCAL_ACCESS_PASSWORD", health?.security?.password],
                ].map(([name, present]) => (
                  <li key={String(name)} className="flex items-center justify-between gap-3 border-b border-line pb-2 last:border-b-0">
                    <span className="text-muted">{String(name)}</span>
                    <span className={present ? "text-positive" : "text-subtle"}>{present ? "Configuré" : "Manquant"}</span>
                  </li>
                ))}
              </ul>
            </section>
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
