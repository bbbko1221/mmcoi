import { NextResponse } from "next/server";

import { readBounded } from "@/lib/bounded";
import { apiError } from "@/lib/errors";

/** Prix SOL/USD côté serveur (cache 60 s), avec repli DexScreener. */
export const runtime = "nodejs";

const CACHE_MS = 60_000;
let cached: { price: number; at: number } | null = null;

async function readJsonCapped(response: Response, maxBytes: number): Promise<unknown> {
  const bytes = await readBounded(response.body, maxBytes);
  if (bytes === null) throw new Error("Réponse trop volumineuse.");
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function fromCoinGecko(): Promise<number | null> {
  const response = await fetch(
    "https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd",
    { signal: AbortSignal.timeout(10_000), redirect: "error", headers: { accept: "application/json" } },
  );
  if (!response.ok) return null;
  const data = (await readJsonCapped(response, 64 * 1024)) as { solana?: { usd?: number } };
  const price = data.solana?.usd;
  return typeof price === "number" && Number.isFinite(price) && price > 0 ? price : null;
}

async function fromDexScreener(): Promise<number | null> {
  const response = await fetch(
    "https://api.dexscreener.com/latest/dex/search?q=SOL%2FUSDC",
    { signal: AbortSignal.timeout(10_000), redirect: "error", headers: { accept: "application/json" } },
  );
  if (!response.ok) return null;
  const data = (await readJsonCapped(response, 1024 * 1024)) as { pairs?: Array<Record<string, unknown>> };
  const pair = (data.pairs ?? []).find(
    (item) => item.chainId === "solana" && item.dexId === "raydium",
  );
  const price = pair?.priceUsd ? Number(pair.priceUsd) : NaN;
  return Number.isFinite(price) && price > 0 ? price : null;
}

export async function GET() {
  if (cached && Date.now() - cached.at < CACHE_MS) {
    return NextResponse.json(
      { solUsd: cached.price, source: "cache" },
      { headers: { "Cache-Control": "no-store" } },
    );
  }

  let price: number | null = null;
  let source = "coingecko";
  try {
    price = await fromCoinGecko();
  } catch {
    price = null;
  }
  if (!price) {
    source = "dexscreener";
    try {
      price = await fromDexScreener();
    } catch {
      price = null;
    }
  }

  if (!price) {
    return apiError("Prix SOL indisponible.", 502, "provider");
  }
  cached = { price, at: Date.now() };
  return NextResponse.json({ solUsd: price, source }, { headers: { "Cache-Control": "no-store" } });
}
