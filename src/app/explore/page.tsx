"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ExternalLink, LayoutGrid, Rows3, Search } from "lucide-react";

import { loadLocalDataAction } from "@/app/actions";
import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import type { LocalData } from "@/lib/localData";
import type { TrendingCoin } from "@/lib/trending";
import type { FeedItem } from "@/lib/xfeed";

type ItemKind = "token" | "trending" | "xfeed" | "pool";
type Pill = "all" | "new" | "trending" | "cpmm" | "xfeed" | "mine";
type Item = {
  id: string;
  kind: ItemKind;
  title: string;
  subtitle: string;
  mint?: string;
  url?: string;
  status?: string;
};

const PILLS: Array<{ id: Pill; label: string }> = [
  { id: "all", label: "Tous" },
  { id: "new", label: "Nouveaux" },
  { id: "trending", label: "Trending" },
  { id: "cpmm", label: "Raydium CPMM" },
  { id: "xfeed", label: "X-Feed" },
  { id: "mine", label: "Mes Tokens" },
];

const EMPTY_LOCAL: LocalData = { createdTokens: [], createdPools: [] };

export default function ExplorePage() {
  const [local, setLocal] = useState<LocalData>(EMPTY_LOCAL);
  const [trending, setTrending] = useState<TrendingCoin[]>([]);
  const [feed, setFeed] = useState<FeedItem[]>([]);
  const [query, setQuery] = useState("");
  const [pill, setPill] = useState<Pill>("all");
  const [view, setView] = useState<"grid" | "terminal">("grid");
  const [loading, setLoading] = useState(true);
  const [errors, setErrors] = useState<string[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setErrors([]);
    const problems: string[] = [];
    const [localResult, trendingResult, feedResult] = await Promise.allSettled([
      loadLocalDataAction(),
      fetch("/api/trending", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`trending HTTP ${r.status}`)))),
      fetch("/api/xfeed/feed", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`x-feed HTTP ${r.status}`)))),
    ]);
    if (localResult.status === "fulfilled") setLocal(localResult.value);
    else problems.push("historique local illisible");
    if (trendingResult.status === "fulfilled") setTrending(Array.isArray(trendingResult.value) ? (trendingResult.value as TrendingCoin[]) : []);
    else problems.push("flux trending indisponible");
    if (feedResult.status === "fulfilled") {
      const payload = feedResult.value as { items?: FeedItem[] };
      setFeed(Array.isArray(payload.items) ? payload.items : []);
    } else problems.push("flux X indisponible");
    setErrors(problems);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const items = useMemo<Item[]>(() => {
    const out: Item[] = [];
    for (const [index, token] of local.createdTokens.entries()) {
      const mint = String(token.tokenAddress ?? "");
      out.push({
        id: `token-${mint || index}`,
        kind: "token",
        title: String(token.symbol ?? "TOKEN"),
        subtitle: String(token.name ?? mint),
        mint: mint || undefined,
        status: String(token.status ?? "local"),
        url: mint ? `/token/${mint}` : undefined,
      });
    }
    for (const [index, pool] of local.createdPools.entries()) {
      out.push({
        id: `pool-${String(pool.txId ?? index)}`,
        kind: "pool",
        title: "POOL CPMM",
        subtitle: String(pool.poolId ?? pool.txId ?? ""),
        status: String(pool.status ?? "local"),
        url: "/dashboard",
      });
    }
    for (const coin of trending) {
      out.push({
        id: `trending-${coin.mint}`,
        kind: "trending",
        title: (coin.symbol || "?").toUpperCase(),
        subtitle: coin.name || coin.mint,
        mint: coin.mint,
        url: coin.coin_link ?? undefined,
        status: typeof coin.price_usd === "number" ? `$${coin.price_usd.toPrecision(4)}` : undefined,
      });
    }
    for (const [index, entry] of feed.entries()) {
      out.push({
        id: `xfeed-${entry.id ?? index}`,
        kind: "xfeed",
        title: `@${entry.username}`,
        subtitle: entry.text.slice(0, 140),
        url: entry.url ?? undefined,
        status: entry.created_at ?? undefined,
      });
    }
    return out;
  }, [local, trending, feed]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const byPill = (item: Item): boolean => {
      switch (pill) {
        case "new":
          return item.kind === "token" && item.status !== "confirmed" ? true : item.kind === "trending";
        case "trending":
          return item.kind === "trending";
        case "cpmm":
          return item.kind === "pool";
        case "xfeed":
          return item.kind === "xfeed";
        case "mine":
          return item.kind === "token" || item.kind === "pool";
        default:
          return true;
      }
    };
    return items.filter(
      (item) =>
        byPill(item) &&
        (!q ||
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          (item.mint ?? "").toLowerCase().includes(q)),
    );
  }, [items, pill, query]);

  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Collections"
          title="Explorer les flux"
          description="Collections locales, tendances et flux X réunis dans une seule vue. Données réelles uniquement."
        />

        <div className="mt-6 flex flex-wrap items-center gap-2">
          {PILLS.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setPill(item.id)}
              aria-pressed={pill === item.id}
              className={`rounded-full border px-3.5 py-1.5 text-xs transition ${
                pill === item.id
                  ? "border-accent/40 bg-accent/10 text-accent"
                  : "border-line text-muted hover:border-accent/25 hover:text-ink"
              }`}
            >
              {item.label}
            </button>
          ))}
          <div className="ml-auto flex items-center gap-2">
            <label className="relative">
              <span className="sr-only">Rechercher</span>
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-subtle" aria-hidden="true" />
              <input
                className="field-base w-56 py-1.5 pl-8 text-xs"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Rechercher…"
              />
            </label>
            <div className="flex overflow-hidden rounded-md border border-line">
              {([["grid", LayoutGrid], ["terminal", Rows3]] as const).map(([mode, Icon]) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setView(mode)}
                  aria-pressed={view === mode}
                  aria-label={mode === "grid" ? "Vue grille" : "Vue terminal"}
                  className={`px-2.5 py-1.5 ${view === mode ? "bg-accent/10 text-accent" : "text-muted hover:text-ink"}`}
                >
                  <Icon className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="rounded-md border border-line px-2.5 py-1.5 text-[11px] text-muted transition hover:text-ink"
            >
              Rafraîchir
            </button>
          </div>
        </div>

        {errors.length > 0 ? (
          <p role="status" className="mt-4 rounded-lg border border-warning/30 bg-warning/5 p-3 text-xs text-warning">
            {errors.join(" · ")} — les autres sources restent affichées.
          </p>
        ) : null}

        {loading ? (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, index) => (
              <div key={index} className="h-28 animate-pulse rounded-xl border border-line bg-surface" />
            ))}
          </div>
        ) : filtered.length === 0 ? (
          <div className="mt-10 rounded-xl border border-dashed border-line p-10 text-center">
            <p className="font-serif text-xl text-ink">Aucun résultat</p>
            <p className="mt-2 text-sm text-muted">Modifiez la recherche ou le filtre.</p>
          </div>
        ) : view === "grid" ? (
          <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {filtered.map((item) => (
              <article
                key={item.id}
                className="flex min-w-0 flex-col justify-between rounded-xl border border-line bg-surface p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)] transition hover:border-accent/30"
              >
                <div className="min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-accent/70">{item.kind}</span>
                    {item.status ? <span className="truncate font-mono text-[10px] text-subtle tnum">{item.status}</span> : null}
                  </div>
                  <p className="mt-2 truncate font-serif text-lg text-ink">{item.title}</p>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-muted">{item.subtitle}</p>
                </div>
                <div className="mt-3 flex items-center justify-between gap-2 border-t border-line pt-2.5">
                  <span className="min-w-0 truncate font-mono text-[10px] text-subtle tnum">{item.mint ?? ""}</span>
                  {item.url ? (
                    item.url.startsWith("/") ? (
                      <Link href={item.url} className="text-[11px] text-accent hover:text-accent-strong">Ouvrir</Link>
                    ) : (
                      <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[11px] text-accent hover:text-accent-strong">
                        Source <ExternalLink className="size-3" aria-hidden="true" />
                      </a>
                    )
                  ) : null}
                </div>
              </article>
            ))}
          </div>
        ) : (
          <div className="mt-6 overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[640px] text-left text-xs">
              <thead className="bg-surface-2 font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">
                <tr>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-3 py-2.5">Nom</th>
                  <th className="px-3 py-2.5">Identifiant</th>
                  <th className="px-3 py-2.5">Statut</th>
                  <th className="px-3 py-2.5" />
                </tr>
              </thead>
              <tbody>
                {filtered.map((item) => (
                  <tr key={item.id} className="border-t border-line hover:bg-accent/5">
                    <td className="px-3 py-2 font-mono text-[10px] uppercase text-accent/70">{item.kind}</td>
                    <td className="max-w-64 truncate px-3 py-2 text-ink">{item.title}</td>
                    <td className="max-w-72 truncate px-3 py-2 font-mono text-[10px] text-subtle tnum">{item.mint ?? item.subtitle}</td>
                    <td className="px-3 py-2 font-mono text-[10px] text-muted tnum">{item.status ?? "—"}</td>
                    <td className="px-3 py-2 text-right">
                      {item.url ? (
                        item.url.startsWith("/") ? (
                          <Link href={item.url} className="text-accent hover:text-accent-strong">Ouvrir</Link>
                        ) : (
                          <a href={item.url} target="_blank" rel="noreferrer" className="text-accent hover:text-accent-strong">Source</a>
                        )
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </SiteShell>
  );
}
