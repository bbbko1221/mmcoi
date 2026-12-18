"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CircleDollarSign, Layers, Search, Wallet } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import { useSolanaWallet } from "@/hooks/useSolanaWallet";
import { useUserData } from "@/hooks/useUserData";
import { rpcEndpoint } from "@/lib/clientRpc";
import type { HealthSnapshot } from "@/types/ui-contracts";

const STATUS_FILTERS = ["all", "confirmed", "submitted", "failed", "unknown"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

function short(value: string): string {
  return value.length > 12 ? `${value.slice(0, 6)}…${value.slice(-4)}` : value;
}

export default function DashboardPage() {
  const wallet = useSolanaWallet();
  const userData = useUserData(wallet.address);
  const [health, setHealth] = useState<HealthSnapshot | null>(null);
  const [balance, setBalance] = useState<number | null>(null);
  const [balanceError, setBalanceError] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [query, setQuery] = useState("");

  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: HealthSnapshot | null) => setHealth(data))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!wallet.address) {
      setBalance(null);
      return;
    }
    let cancelled = false;
    setBalanceError(null);
    fetch(rpcEndpoint(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getBalance", params: [wallet.address] }),
    })
      .then((r) => r.json())
      .then((data: { result?: { value?: number }; error?: { message?: string } }) => {
        if (cancelled) return;
        if (typeof data.result?.value === "number") setBalance(data.result.value);
        else setBalanceError(data.error?.message ?? "Solde indisponible.");
      })
      .catch((cause) => {
        if (!cancelled) setBalanceError(cause instanceof Error ? cause.message : "Solde indisponible.");
      });
    return () => {
      cancelled = true;
    };
  }, [wallet.address]);

  const rows = useMemo(() => {
    const tokens = userData.all.createdTokens.map((token, index) => ({
      key: `t-${String(token.tokenAddress ?? index)}`,
      kind: "token" as const,
      label: `${String(token.symbol ?? "?")} · ${String(token.name ?? "")}`,
      id: String(token.tokenAddress ?? token.txId ?? ""),
      status: String(token.status ?? "local"),
      href: token.tokenAddress ? `/token/${String(token.tokenAddress)}` : undefined,
    }));
    const pools = userData.all.createdPools.map((pool, index) => ({
      key: `p-${String(pool.txId ?? index)}`,
      kind: "pool" as const,
      label: String(pool.dex ?? "pool"),
      id: String(pool.poolId ?? pool.txId ?? ""),
      status: String(pool.status ?? "local"),
      href: undefined,
    }));
    const all = [...tokens, ...pools];
    const q = query.trim().toLowerCase();
    return all.filter(
      (row) =>
        (statusFilter === "all" || row.status === statusFilter) &&
        (!q || row.label.toLowerCase().includes(q) || row.id.toLowerCase().includes(q)),
    );
  }, [userData.all, statusFilter, query]);

  const kpis = [
    { label: "Tokens créés", value: String(userData.all.createdTokens.length), icon: Layers },
    { label: "Pools CPMM", value: String(userData.all.createdPools.length), icon: Layers },
    {
      label: "Solde SOL",
      value: balance === null ? "—" : (balance / 1_000_000_000).toFixed(4),
      icon: CircleDollarSign,
    },
    {
      label: "Cluster / RPC",
      value: health?.rpc?.cluster ? `${health.rpc.cluster} · ${health.rpc.ok ? "ok" : "ko"}` : "…",
      icon: Wallet,
    },
  ];

  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Console opérateur"
          title="Tableau de bord"
          description="Indicateurs réels, historique local complet et statuts. Le wallet est l'identité, sans compte ni login."
        />

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {kpis.map((kpi) => {
            const Icon = kpi.icon;
            return (
              <div key={kpi.label} className="rounded-xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                <div className="flex items-center justify-between">
                  <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">{kpi.label}</p>
                  <Icon className="size-4 text-accent/70" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <p className="mt-3 font-mono text-2xl text-ink tnum">{kpi.value}</p>
              </div>
            );
          })}
        </div>
        {balanceError ? <p className="mt-2 text-xs text-danger">{balanceError}</p> : null}

        <div className="mt-8 flex flex-wrap items-center gap-2">
          {STATUS_FILTERS.map((status) => (
            <button
              key={status}
              type="button"
              aria-pressed={statusFilter === status}
              onClick={() => setStatusFilter(status)}
              className={`rounded-full border px-3 py-1.5 text-xs capitalize transition ${
                statusFilter === status
                  ? "border-accent/40 bg-accent/10 text-accent"
                  : "border-line text-muted hover:text-ink"
              }`}
            >
              {status === "all" ? "Tous" : status}
            </button>
          ))}
          <label className="relative ml-auto">
            <span className="sr-only">Rechercher dans l&apos;historique</span>
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" aria-hidden="true" />
            <input
              className="field-base w-60 py-1.5 pl-8 text-xs"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Mint, symbole, signature…"
            />
          </label>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-line">
          <table className="w-full min-w-[640px] text-left text-xs">
            <thead className="bg-surface-2 font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">
              <tr>
                <th className="px-3 py-2.5">Type</th>
                <th className="px-3 py-2.5">Entrée</th>
                <th className="px-3 py-2.5">Identifiant</th>
                <th className="px-3 py-2.5">Statut</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-10 text-center text-muted">
                    {userData.loading ? "Chargement…" : userData.error ?? "Aucune entrée pour ce filtre."}
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr key={row.key} className="border-t border-line hover:bg-accent/5">
                    <td className="px-3 py-2 font-mono text-[10px] uppercase text-accent/70">{row.kind}</td>
                    <td className="max-w-56 truncate px-3 py-2 text-ink">{row.label}</td>
                    <td className="max-w-72 truncate px-3 py-2 font-mono text-[10px] text-subtle tnum">{short(row.id)}</td>
                    <td className="px-3 py-2">
                      <span className="rounded-sm border border-line px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] text-muted">
                        {row.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      {row.href ? (
                        <Link href={row.href} className="inline-flex items-center gap-1 text-accent hover:text-accent-strong">
                          Fiche <ArrowUpRight className="size-3" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="mt-4 flex flex-wrap gap-3 text-xs">
          <Link href="/create-liquidity-pool" className="text-accent hover:text-accent-strong">
            Gérer la liquidité CPMM
          </Link>
          <Link href="/create" className="text-accent hover:text-accent-strong">
            Lancer un nouveau token
          </Link>
          <Link href="/explore" className="text-accent hover:text-accent-strong">
            Explorer toutes les collections
          </Link>
        </div>
      </main>
    </SiteShell>
  );
}
