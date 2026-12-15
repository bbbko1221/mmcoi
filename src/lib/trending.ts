/**
 * Connecteur trending direct, sans dépendance au site analysé.
 * Fournisseurs : "dexscreener" (défaut, public), "pumpfun" (API directe, si accessible),
 * ou "custom" (votre propre endpoint JSON).
 * Config : TRENDING_PROVIDER, PUMPFUN_API_BASE, PUMPFUN_API_KEY, TRENDING_URL.
 */

export type TrendingCoin = {
  mint: string;
  name: string;
  symbol: string;
  description?: string;
  image_uri?: string;
  metadata_uri?: string;
  twitter?: string | null;
  telegram?: string | null;
  website?: string | null;
  discord?: string | null;
  usd_market_cap?: number;
  volume_24h?: number;
  price_usd?: number;
  created_timestamp?: number;
  coin_link?: string;
};

type Category = "trending" | "top" | "all" | "new";

function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : undefined;
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

function httpsUrl(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://") && value.length <= 2048 ? value : null;
}

function capText(value: unknown, max: number): string | undefined {
  return typeof value === "string" ? value.slice(0, max) : undefined;
}

function provider(): string {
  return (process.env.TRENDING_PROVIDER ?? "dexscreener").toLowerCase();
}

async function fetchJson(url: string, headers: Record<string, string> = {}, maxBytes = 2 * 1024 * 1024): Promise<unknown> {
  const { readBounded } = await import("./bounded");
  const response = await fetch(url, {
    headers: { accept: "application/json", ...headers },
    next: { revalidate: 60 },
    redirect: "error",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`${new URL(url).host}: HTTP ${response.status}`);
  const bytes = await readBounded(response.body, maxBytes);
  if (bytes === null) throw new Error(`${new URL(url).host}: réponse trop volumineuse`);
  return JSON.parse(new TextDecoder().decode(bytes));
}

function fromPumpLike(raw: Record<string, unknown>): TrendingCoin | null {
  if (typeof raw.mint !== "string" || !MINT_RE.test(raw.mint)) return null;
  return {
    mint: raw.mint,
    name: capText(raw.name, 64) ?? raw.mint.slice(0, 6),
    symbol: capText(raw.symbol, 32) ?? "TOKEN",
    description: capText(raw.description, 1000),
    image_uri: httpsUrl(raw.image_uri) ?? undefined,
    metadata_uri: httpsUrl(raw.metadata_uri) ?? undefined,
    twitter: httpsUrl(raw.twitter),
    telegram: httpsUrl(raw.telegram),
    website: httpsUrl(raw.website),
    discord: httpsUrl(raw.discord),
    usd_market_cap: num(raw.usd_market_cap) ?? num(raw.market_cap),
    volume_24h: num(raw.volume_24h),
    price_usd: num(raw.price_usd),
    created_timestamp: num(raw.created_timestamp),
    coin_link: `https://pump.fun/coin/${raw.mint}`,
  };
}

async function fromDexScreener(category: Category): Promise<TrendingCoin[]> {
  const query = process.env.DEXSCREENER_QUERY ?? "pumpfun";
  const payload = (await fetchJson(
    `https://api.dexscreener.com/latest/dex/search?q=${encodeURIComponent(query)}`,
  )) as { pairs?: Array<Record<string, unknown>> };

  const pairs = (payload.pairs ?? []).filter((pair) => pair.chainId === "solana");
  // Les profils DexScreener fournissent des icônes pour les tokens sans image dans les pairs.
  let icons = new Map<string, string>();
  let linksByMint = new Map<string, { twitter?: string; telegram?: string; website?: string; discord?: string }>();
  try {
    const profiles = (await fetchJson("https://api.dexscreener.com/token-profiles/latest/v1")) as Array<{
      tokenAddress?: string;
      icon?: string;
      links?: Array<{ type?: string; url?: string }>;
    }>;
    icons = new Map(
      profiles
        .filter((item) => typeof item.tokenAddress === "string" && typeof item.icon === "string")
        .map((item) => [item.tokenAddress as string, item.icon as string]),
    );
    linksByMint = new Map(
      profiles
        .filter((item) => typeof item.tokenAddress === "string" && Array.isArray(item.links))
        .map((item) => {
          const links: { twitter?: string; telegram?: string; website?: string; discord?: string } = {};
          for (const link of item.links ?? []) {
            if (!link.url?.startsWith("https://")) continue;
            if (link.type === "twitter") links.twitter = link.url;
            else if (link.type === "telegram") links.telegram = link.url;
            else if (link.type === "website") links.website = link.url;
            else if (link.type === "discord") links.discord = link.url;
          }
          return [item.tokenAddress as string, links];
        }),
    );
  } catch {
    // Flux optionnel : on garde les images et liens déjà présents.
  }

  const mapped = pairs
    .map((pair): TrendingCoin | null => {
      const base = pair.baseToken as { address?: string; name?: string; symbol?: string } | undefined;
      if (!base?.address || !MINT_RE.test(base.address)) return null;
      const info = pair.info as { imageUrl?: string } | undefined;
      const volume = pair.volume as { h24?: number } | undefined;
      return {
        mint: base.address,
        name: capText(base.name, 64) ?? base.address.slice(0, 6),
        symbol: capText(base.symbol, 32) ?? "TOKEN",
        image_uri: httpsUrl(info?.imageUrl) ?? httpsUrl(icons.get(base.address)) ?? undefined,
        twitter: linksByMint.get(base.address)?.twitter ?? null,
        telegram: linksByMint.get(base.address)?.telegram ?? null,
        website: linksByMint.get(base.address)?.website ?? null,
        discord: linksByMint.get(base.address)?.discord ?? null,
        usd_market_cap: num(pair.fdv) ?? num(pair.marketCap),
        volume_24h: num(volume?.h24),
        price_usd: num(Number(pair.priceUsd)),
        created_timestamp: num(pair.pairCreatedAt),
        coin_link: httpsUrl(pair.url) ?? `https://pump.fun/coin/${base.address}`,
      };
    })
    .filter((coin): coin is TrendingCoin => coin !== null);

  const sorted = category === "new"
    ? mapped.sort((a, b) => (b.created_timestamp ?? 0) - (a.created_timestamp ?? 0))
    : mapped.sort((a, b) => (b.usd_market_cap ?? 0) - (a.usd_market_cap ?? 0));

  // Dédoublonne par mint en gardant le pair le plus liquide.
  const seen = new Map<string, TrendingCoin>();
  for (const coin of sorted) if (!seen.has(coin.mint)) seen.set(coin.mint, coin);
  return [...seen.values()];
}

async function fromPumpFun(category: Category): Promise<TrendingCoin[]> {
  const base = (process.env.PUMPFUN_API_BASE ?? "https://frontend-api-v3.pump.fun").replace(/\/$/, "");
  const sort = category === "new" || category === "all" ? "created_timestamp" : "market_cap";
  const params = new URLSearchParams({ limit: "50", offset: "0", sort, order: "DESC", includeNsfw: "false" });
  const headers: Record<string, string> = { origin: "https://pump.fun", referer: "https://pump.fun/" };
  const key = process.env.PUMPFUN_API_KEY?.trim();
  if (key) headers.authorization = `Bearer ${key}`;
  const payload = await fetchJson(`${base}/coins?${params.toString()}`, headers);
  const list = Array.isArray(payload) ? payload : [];
  return list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map(fromPumpLike)
    .filter((coin): coin is TrendingCoin => coin !== null);
}

async function fromCustom(category: Category): Promise<TrendingCoin[]> {
  const url = process.env.TRENDING_URL?.trim();
  if (!url) throw new Error("TRENDING_URL non configuré.");
  const separator = url.includes("?") ? "&" : "?";
  const payload = await fetchJson(`${url}${separator}category=${encodeURIComponent(category)}`);
  const list = Array.isArray(payload)
    ? payload
    : ((payload as { data?: unknown[] }).data ?? []);
  return list
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object")
    .map(fromPumpLike)
    .filter((coin): coin is TrendingCoin => coin !== null);
}

export async function fetchTrending(category: string): Promise<TrendingCoin[]> {
  const normalized: Category = (["trending", "top", "all", "new"] as const).includes(category as Category)
    ? (category as Category)
    : "trending";

  switch (provider()) {
    case "pumpfun":
      return fromPumpFun(normalized);
    case "custom":
      return fromCustom(normalized);
    default:
      return fromDexScreener(normalized);
  }
}
