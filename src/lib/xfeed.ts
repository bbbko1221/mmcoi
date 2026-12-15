/** Sources de flux GRATUITES et sans clé : DexScreener (défaut) ou RSS au choix. */

export type FeedItem = {
  id: string;
  text: string;
  username: string;
  avatar: string | null;
  created_at: string | null;
  url: string | null;
  images: string[];
};

type DexProfile = {
  tokenAddress?: string;
  icon?: string;
  header?: string;
  links?: Array<{ type?: string; url?: string }>;
};

async function getJson(url: string, timeoutMs = 12_000): Promise<unknown> {
  const { readBounded } = await import("./bounded");
  const response = await fetch(url, {
    headers: { accept: "application/json" },
    next: { revalidate: 120 },
    redirect: "error",
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = await readBounded(response.body, 1024 * 1024);
  if (bytes === null) throw new Error("Réponse trop volumineuse.");
  return JSON.parse(new TextDecoder().decode(bytes));
}

const MINT_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
function httpsOnly(value: unknown): string | null {
  return typeof value === "string" && value.startsWith("https://") && value.length <= 2048 ? value : null;
}

function twitterHandle(links: DexProfile["links"]): string {
  const twitter = links?.find((link) => link.type === "twitter" && link.url);
  if (!twitter?.url) return "dexscreener";
  try {
    return new URL(twitter.url).pathname.replace(/^\//, "").replace(/\/$/, "") || "dexscreener";
  } catch {
    return "dexscreener";
  }
}

async function fromDexScreener(): Promise<FeedItem[]> {
  const profiles = (await getJson("https://api.dexscreener.com/token-profiles/latest/v1")) as DexProfile[];
  const solana = (Array.isArray(profiles) ? profiles : [])
    .filter((item) => typeof item.tokenAddress === "string" && MINT_RE.test(item.tokenAddress))
    .slice(0, 12);

  const enriched = await Promise.all(
    solana.map(async (profile): Promise<FeedItem> => {
      const mint = profile.tokenAddress as string;
      let name = mint.slice(0, 6);
      let symbol = "TOKEN";
      let created: string | null = null;
      let text = `Nouveau token Solana · ${mint}`;
      let images = httpsOnly(profile.header) ? [httpsOnly(profile.header) as string] : [];

      try {
        const pairs = (await getJson(
          `https://api.dexscreener.com/latest/dex/tokens/${encodeURIComponent(mint)}`,
          10_000,
        )) as { pairs?: Array<Record<string, unknown>> };
        const pair = (pairs.pairs ?? []).find((item) => item.chainId === "solana");
        if (pair) {
          const base = pair.baseToken as { name?: string; symbol?: string } | undefined;
          name = typeof base?.name === "string" ? base.name.slice(0, 64) : name;
          symbol = typeof base?.symbol === "string" ? base.symbol.slice(0, 32) : symbol;
          const ts = Number(pair.pairCreatedAt);
          const createdDate = Number.isFinite(ts) && ts > 0 && ts < 8.64e15 ? new Date(ts) : null;
          created = createdDate && !Number.isNaN(createdDate.getTime()) ? createdDate.toISOString() : null;
          const price = typeof pair.priceUsd === "string" ? Number(pair.priceUsd) : NaN;
          text = `Nouveau token $${symbol} (${name})${Number.isFinite(price) && price >= 0 ? ` · $${price}` : ""}`;
        }
      } catch {
        // Le profil reste exploitable même si le détail du pair échoue.
      }

      const twitter = profile.links?.find((link) => link.type === "twitter" && link.url);
      const url =
        twitter?.url && twitter.url.startsWith("https://")
          ? twitter.url
          : `https://dexscreener.com/solana/${mint}`;
      const icon = httpsOnly(profile.icon);
      if (icon && images.length === 0) images = [icon];

      return {
        id: mint,
        text,
        username: twitterHandle(profile.links),
        avatar: icon,
        created_at: created,
        url,
        images,
      };
    }),
  );

  return enriched;
}

function decode(value: string): string {
  return value
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/<[^>]+>/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();
}

function tag(block: string, name: string): string {
  const match = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`, "i"));
  return match ? decode(match[1]) : "";
}

async function fromRss(): Promise<FeedItem[]> {
  const url = process.env.XFEED_RSS_URL?.trim();
  if (!url) throw new Error("XFEED_RSS_URL non configuré.");
  const { readBounded } = await import("./bounded");
  const response = await fetch(url, {
    headers: { accept: "application/rss+xml, application/xml, text/xml" },
    next: { revalidate: 120 },
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > 2 * 1024 * 1024) {
    throw new Error("Flux RSS trop volumineux.");
  }
  const bytes = await readBounded(response.body, 2 * 1024 * 1024);
  if (bytes === null) throw new Error("Flux RSS trop volumineux.");
  const xml = new TextDecoder().decode(bytes);
  const blocks = xml.match(/<(item|entry)[\s>][\s\S]*?<\/\1>/gi) ?? [];
  const host = new URL(url).hostname.replace(/^www\./, "");

  const items: FeedItem[] = [];
  for (const [index, block] of blocks.slice(0, 50).entries()) {
    try {
      const link = tag(block, "link");
      const title = tag(block, "title");
      const description = tag(block, "description") || tag(block, "summary") || tag(block, "content");
      const date = tag(block, "pubDate") || tag(block, "published") || tag(block, "updated");
      const guid = tag(block, "guid") || link || `${index}`;
      const image = block.match(/https:\/\/[^"'\s<>]+\.(?:png|jpe?g|webp)(?:\?[^"'\s<>]*)?/i)?.[0] ?? null;
      const timestamp = date ? Date.parse(date) : NaN;
      let safeUrl: string | null = null;
      try {
        const parsed = new URL(link);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") safeUrl = parsed.toString();
      } catch {
        safeUrl = null;
      }
      items.push({
        id: guid,
        text: [title, description].filter(Boolean).join(" — ").slice(0, 600) || "(sans texte)",
        username: host,
        avatar: null,
        created_at: Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null,
        url: safeUrl,
        images: image ? [image] : [],
      });
    } catch {
      // Un item malformé ne doit pas invalider tout le flux.
    }
  }
  return items;
}

export function feedProvider(): "dexscreener" | "rss" | "websocket" {
  const value = (process.env.XFEED_PROVIDER ?? "dexscreener").toLowerCase();
  return value === "rss" || value === "websocket" ? value : "dexscreener";
}

export async function fetchFeed(): Promise<FeedItem[]> {
  const provider = feedProvider();
  if (provider === "rss") return fromRss();
  return fromDexScreener();
}
