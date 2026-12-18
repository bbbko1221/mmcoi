"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AreaSeries,
  ColorType,
  createChart,
  type IChartApi,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { ArrowUpRight, Check, Copy, ShieldCheck } from "lucide-react";

import { loadLocalDataAction } from "@/app/actions";
import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import type { LocalData } from "@/lib/localData";
import type { MintStatus } from "@/types/ui-contracts";

type PricePoint = { time: UTCTimestamp; value: number };
type Tab = "overview" | "liquidity" | "transactions" | "xfeed" | "security";

const TABS: Array<{ id: Tab; label: string }> = [
  { id: "overview", label: "Vue d'ensemble" },
  { id: "liquidity", label: "Liquidité CPMM" },
  { id: "transactions", label: "Transactions" },
  { id: "xfeed", label: "X-Feed" },
  { id: "security", label: "Sécurité" },
];

function short(value: string): string {
  return value.length > 14 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;
}

export default function TokenPage() {
  const params = useParams<{ mint: string }>();
  const mint = typeof params?.mint === "string" ? params.mint : "";
  const [status, setStatus] = useState<MintStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [local, setLocal] = useState<LocalData | null>(null);
  const [points, setPoints] = useState<PricePoint[]>([]);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("overview");
  const [copied, setCopied] = useState(false);
  const [cluster, setCluster] = useState<"devnet" | "mainnet" | null>(null);

  const chartContainer = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const seriesRef = useRef<ISeriesApi<"Area"> | null>(null);

  // Mint réel via l'endpoint existant.
  useEffect(() => {
    if (!mint) return;
    let cancelled = false;
    setStatus(null);
    setStatusError(null);
    fetch(`/api/tokens/status?mint=${encodeURIComponent(mint)}`, { cache: "no-store" })
      .then(async (response) => {
        const body = (await response.json()) as MintStatus;
        if (!response.ok) throw new Error(body.error ?? `HTTP ${response.status}`);
        return body;
      })
      .then((body) => {
        if (!cancelled) setStatus(body);
      })
      .catch((cause) => {
        if (!cancelled) setStatusError(cause instanceof Error ? cause.message : "Mint illisible.");
      });
    return () => {
      cancelled = true;
    };
  }, [mint]);

  // Historique local (entrée éventuelle pour ce mint).
  useEffect(() => {
    let cancelled = false;
    loadLocalDataAction()
      .then((data) => {
        if (!cancelled) setLocal(data);
      })
      .catch(() => {
        if (!cancelled) setLocal(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Cluster actif (indicateur, jamais deviné).
  useEffect(() => {
    fetch("/api/health", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { rpc?: { cluster?: string } } | null) => {
        const value = data?.rpc?.cluster;
        setCluster(value === "devnet" ? "devnet" : value === "mainnet" ? "mainnet" : null);
      })
      .catch(() => undefined);
  }, []);

  // Points de prix RÉELS observés via /api/trending (aucune donnée inventée) :
  // un point est ajouté à chaque relevé où le prix est connu et a changé.
  useEffect(() => {
    if (!mint) return;
    let cancelled = false;
    const sample = async () => {
      try {
        const response = await fetch("/api/trending", { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const coins = (await response.json()) as Array<{ mint?: string; price_usd?: number }>;
        if (cancelled || !Array.isArray(coins)) return;
        const coin = coins.find((entry) => entry.mint === mint);
        if (coin && typeof coin.price_usd === "number" && coin.price_usd > 0) {
          setPriceError(null);
          setPoints((current) => {
            const value = coin.price_usd as number;
            const last = current.at(-1);
            if (last && last.value === value) return current;
            const time = Math.floor(Date.now() / 1000) as UTCTimestamp;
            const next = [...current, { time: last && last.time >= time ? ((last.time + 1) as UTCTimestamp) : time, value }];
            return next.slice(-240);
          });
        } else {
          setPriceError("Prix indisponible pour ce mint dans le flux trending.");
        }
      } catch (cause) {
        if (!cancelled) setPriceError(cause instanceof Error ? cause.message : "Flux de prix indisponible.");
      }
    };
    void sample();
    const timer = setInterval(sample, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [mint]);

  // Graphique : créé seulement côté client, détruit au unmount (aucune fuite).
  useEffect(() => {
    const container = chartContainer.current;
    if (!container || points.length < 2) return;
    const chart = createChart(container, {
      layout: {
        background: { type: ColorType.Solid, color: "transparent" },
        textColor: "#68655E",
        fontFamily: "var(--font-mono), monospace",
      },
      grid: {
        vertLines: { color: "rgba(212,175,55,0.05)" },
        horzLines: { color: "rgba(212,175,55,0.05)" },
      },
      crosshair: {
        vertLine: { color: "rgba(212,175,55,0.6)", labelBackgroundColor: "#D4AF37" },
        horzLine: { color: "rgba(212,175,55,0.6)", labelBackgroundColor: "#D4AF37" },
      },
      rightPriceScale: { borderColor: "rgba(212,175,55,0.14)" },
      timeScale: { borderColor: "rgba(212,175,55,0.14)", timeVisible: true, secondsVisible: true },
      height: 320,
    });
    const series = chart.addSeries(AreaSeries, {
      lineColor: "#D4AF37",
      topColor: "rgba(212,175,55,0.22)",
      bottomColor: "rgba(212,175,55,0.01)",
      lineWidth: 1,
      priceLineColor: "#C9A84C",
    });
    series.setData(points);
    chart.timeScale().fitContent();
    chartRef.current = chart;
    seriesRef.current = series;
    const observer = new ResizeObserver(() => chart.applyOptions({ width: container.clientWidth }));
    observer.observe(container);
    return () => {
      observer.disconnect();
      chart.remove();
      chartRef.current = null;
      seriesRef.current = null;
    };
  }, [points]);

  const entry = useMemo(() => {
    if (!local) return undefined;
    return local.createdTokens.find((token) => String(token.tokenAddress ?? "") === mint);
  }, [local, mint]);

  const pools = useMemo(() => {
    if (!local) return [];
    return local.createdPools.filter(
      (pool) =>
        String(pool.mintA ?? "") === mint ||
        String(pool.mintB ?? "") === mint ||
        String(pool.poolId ?? "") === mint,
    );
  }, [local, mint]);

  const explorerBase = cluster === "devnet" ? "https://solscan.io" : "https://solscan.io";
  const explorerSuffix = cluster === "devnet" ? "?cluster=devnet" : "";

  const copyMint = async () => {
    try {
      await navigator.clipboard.writeText(mint);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };

  const authoritiesRevoked = status?.mintAuthority === null && status?.freezeAuthority === null;

  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Fiche token"
          title={entry?.name ? String(entry.name) : `Token ${short(mint)}`}
          description={entry?.symbol ? `$${String(entry.symbol)} · ${mint}` : mint}
          actions={
            <>
              <button
                type="button"
                onClick={() => void copyMint()}
                className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 font-mono text-[11px] text-muted transition hover:text-ink"
              >
                {copied ? <Check className="size-3.5 text-positive" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                {copied ? "Copié" : short(mint)}
              </button>
              <a
                href={`${explorerBase}/token/${mint}${explorerSuffix}`}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-line px-3 py-1.5 text-[11px] text-muted transition hover:text-ink"
              >
                Solscan <ArrowUpRight className="size-3.5" aria-hidden="true" />
              </a>
            </>
          }
        />

        <div className="mt-6 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
          <section className="min-w-0 rounded-xl border border-line bg-surface p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <div className="flex items-center justify-between gap-3">
              <h2 className="font-serif text-xl tracking-wide text-ink">Cours observé</h2>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-subtle">
                points réels · session
              </span>
            </div>
            {points.length >= 2 ? (
              <div ref={chartContainer} className="mt-3 w-full" />
            ) : (
              <div className="mt-3 flex h-72 flex-col items-center justify-center rounded-lg border border-dashed border-line px-6 text-center">
                <p className="font-serif text-lg text-ink">Aucune série de prix disponible</p>
                <p className="mt-1 max-w-sm text-xs leading-relaxed text-muted">
                  Le graphique n&apos;affiche que des prix réellement observés via le flux trending
                  ({points.length} point{points.length > 1 ? "s" : ""} en session). Aucune donnée n&apos;est inventée.
                  {priceError ? ` · ${priceError}` : ""}
                </p>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
            <h2 className="font-serif text-xl tracking-wide text-ink">Contrôle</h2>
            <dl className="mt-4 grid gap-2.5 text-xs">
              {[
                ["Programme", status?.tokenProgram ?? "…"],
                ["Décimales", status?.decimals !== undefined ? String(status.decimals) : "…"],
                ["Offre", status?.supply ?? "…"],
                ["Autorité mint", status?.mintAuthority === null ? "révoquée" : status?.mintAuthority ?? "…"],
                ["Autorité freeze", status?.freezeAuthority === null ? "révoquée" : status?.freezeAuthority ?? "…"],
                ["Cluster", cluster ?? "…"],
                ["Historique local", entry ? String(entry.status ?? "présent") : "absent"],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3 border-b border-line pb-2 last:border-b-0">
                  <dt className="text-muted">{label}</dt>
                  <dd className="truncate font-mono text-[11px] text-ink tnum">{value}</dd>
                </div>
              ))}
            </dl>
            {statusError ? <p className="mt-3 text-xs text-danger">{statusError}</p> : null}
            <div className="mt-4 flex flex-wrap gap-2">
              <Link href="/create-liquidity-pool" className="rounded-full border border-line px-3 py-1.5 text-[11px] text-muted transition hover:text-ink">
                Créer un pool
              </Link>
              <Link href="/dashboard" className="rounded-full border border-line px-3 py-1.5 text-[11px] text-muted transition hover:text-ink">
                Console
              </Link>
            </div>
          </section>
        </div>

        <div role="tablist" aria-label="Détails du token" className="mt-8 flex flex-wrap gap-1 border-b border-line">
          {TABS.map((item) => (
            <button
              key={item.id}
              role="tab"
              aria-selected={tab === item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`relative -mb-px border-b px-4 py-2.5 text-sm transition ${
                tab === item.id ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        <section className="mt-5 text-sm">
          {tab === "overview" ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <Metric label="Entrée locale" value={entry ? String(entry.symbol ?? "?") : "absente"} />
              <Metric label="Statut local" value={entry ? String(entry.status ?? "local") : "—"} />
              <Metric label="Pools liés" value={String(pools.length)} />
            </div>
          ) : null}
          {tab === "liquidity" ? (
            <div className="rounded-xl border border-line bg-surface p-5">
              <p className="text-sm text-ink">Liquidité Raydium CPMM</p>
              <p className="mt-1 text-xs leading-relaxed text-muted">
                {pools.length > 0
                  ? `${pools.length} pool(s) enregistré(s) localement pour ce mint.`
                  : "Aucun pool local pour ce mint."}{" "}
                {status?.tokenProgram === "spl-token-2022"
                  ? "Mint Token-2022 : la préparation de pool actuelle refuse ce programme (limite documentée)."
                  : "Le mint est SPL classique : la création de pool est prise en charge."}
              </p>
              <Link href="/create-liquidity-pool" className="mt-3 inline-block text-xs text-accent hover:text-accent-strong">
                Ouvrir le gestionnaire de liquidité
              </Link>
            </div>
          ) : null}
          {tab === "transactions" ? (
            <div className="rounded-xl border border-line bg-surface p-5">
              {entry?.txId ? (
                <a
                  href={`${explorerBase}/tx/${String(entry.txId)}${explorerSuffix}`}
                  target="_blank"
                  rel="noreferrer"
                  className="break-all font-mono text-[11px] text-accent hover:text-accent-strong"
                >
                  {String(entry.txId)}
                </a>
              ) : (
                <p className="text-sm text-muted">Aucune transaction locale enregistrée pour ce mint.</p>
              )}
              {pools.map((pool, index) => (
                <p key={index} className="mt-2 break-all font-mono text-[11px] text-subtle tnum">
                  pool · {String(pool.txId ?? "")}
                </p>
              ))}
            </div>
          ) : null}
          {tab === "xfeed" ? (
            <div className="rounded-xl border border-line bg-surface p-5 text-xs text-muted">
              Flux X consultable sur la page Drops. Aucune correspondance automatique n&apos;est inventée ici.
              <Link href="/drops" className="ml-2 text-accent hover:text-accent-strong">Voir le flux</Link>
            </div>
          ) : null}
          {tab === "security" ? (
            <div className="rounded-xl border border-line bg-surface p-5">
              <p className="flex items-center gap-2 text-sm text-ink">
                <ShieldCheck className={`size-4 ${authoritiesRevoked ? "text-positive" : "text-warning"}`} strokeWidth={1.5} aria-hidden="true" />
                {authoritiesRevoked ? "Autorités mint et freeze révoquées." : "Autorités encore actives ou inconnues."}
              </p>
              <ul className="mt-3 grid gap-1.5 text-xs text-muted">
                <li>Programme token : {status?.tokenProgram ?? "…"}</li>
                <li>Mint authority : {String(status?.mintAuthority ?? "…")}</li>
                <li>Freeze authority : {String(status?.freezeAuthority ?? "…")}</li>
                <li>Lecture serveur uniquement via /api/tokens/status (aucune clé privée).</li>
              </ul>
            </div>
          ) : null}
        </section>
      </main>
    </SiteShell>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-surface p-5">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">{label}</p>
      <p className="mt-2 font-mono text-xl text-ink tnum">{value}</p>
    </div>
  );
}
