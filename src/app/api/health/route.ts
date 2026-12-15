import { NextResponse } from "next/server";

import { readBounded } from "@/lib/bounded";
import { pinataEnabled } from "@/lib/ipfs";
import { readLocalData, readWatchlist } from "@/lib/localData";
import { feedProvider } from "@/lib/xfeed";

export const runtime = "nodejs";

async function probe(url: string, timeoutMs = 8_000): Promise<{ ok: boolean; latencyMs: number; detail: string }> {
  const started = Date.now();
  try {
    const response = await fetch(url, {
      headers: { accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
    });
    const latencyMs = Date.now() - started;
    // Corps non lu : annuler immédiatement pour ne pas retenir la connexion.
    await response.body?.cancel().catch(() => undefined);
    return {
      ok: response.ok,
      latencyMs,
      detail: response.ok ? `${latencyMs} ms` : `HTTP ${response.status}`,
    };
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - started,
      detail: error instanceof Error ? error.message.slice(0, 120) : "erreur",
    };
  }
}

async function rpcHealth(): Promise<{ ok: boolean; detail: string }> {
  const url = process.env.SOLANA_RPC_URL;
  if (!url) return { ok: false, detail: "SOLANA_RPC_URL absent" };
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth" }),
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    const bytes = await readBounded(response.body, 64 * 1024);
    if (bytes === null) return { ok: false, detail: "réponse trop volumineuse" };
    const data = JSON.parse(new TextDecoder().decode(bytes)) as { result?: unknown };
    const healthy = response.ok && data.result === "ok";
    return { ok: healthy, detail: healthy ? "ok" : "indisponible" };
  } catch (error) {
    return { ok: false, detail: error instanceof Error ? error.message.slice(0, 120) : "erreur" };
  }
}

export async function GET() {
  const provider = feedProvider();
  const trendingUrl =
    provider === "rss"
      ? null
      : "https://api.dexscreener.com/latest/dex/search?q=pumpfun";
  const xfeedUrl =
    provider === "rss"
      ? (process.env.XFEED_RSS_URL ?? null)
      : provider === "websocket"
        ? null
        : "https://api.dexscreener.com/token-profiles/latest/v1";

  const [rpc, data, watch, trendingProbe, xfeedProbe] = await Promise.all([
    rpcHealth(),
    readLocalData().catch(() => null),
    readWatchlist().catch(() => null),
    trendingUrl ? probe(trendingUrl) : Promise.resolve({ ok: true, latencyMs: 0, detail: "RSS : sondage ignoré" }),
    xfeedUrl ? probe(xfeedUrl) : Promise.resolve({ ok: provider === "websocket", latencyMs: 0, detail: "WebSocket personnel : non sondé" }),
  ]);

  const cluster = /devnet/i.test(process.env.SOLANA_RPC_URL ?? "")
    ? "devnet"
    : /mainnet/i.test(process.env.SOLANA_RPC_URL ?? "")
      ? "mainnet-beta"
      : "personnalisé";

  const pinataConfigured = pinataEnabled();
  const xfeedConfigured =
    provider === "websocket"
      ? Boolean(process.env.XFEED_WS_URL?.trim())
      : provider === "rss"
        ? Boolean(process.env.XFEED_RSS_URL?.trim())
        : true;

  return NextResponse.json(
    {
      checkedAt: new Date().toISOString(),
      rpc: {
        ...rpc,
        cluster,
        status: rpc.ok ? "healthy" : "unavailable",
      },
      pinata: {
        ok: pinataConfigured,
        status: pinataConfigured ? "unknown" : "not_configured",
        detail: pinataConfigured
          ? "JWT ou clé/secret configurés (non sondé)"
          : "non configuré (stockage local bloqué)",
      },
      trending: {
        ok: trendingProbe.ok,
        status: trendingProbe.ok ? "healthy" : "unavailable",
        detail: `${process.env.TRENDING_PROVIDER ?? "dexscreener"} · ${process.env.DEXSCREENER_QUERY ?? "pumpfun"} · ${trendingProbe.detail}`,
      },
      xfeed: {
        ok: xfeedProbe.ok,
        status: !xfeedConfigured ? "not_configured" : xfeedProbe.ok ? "healthy" : "degraded",
        detail: `${provider}${provider === "rss" ? ` · ${process.env.XFEED_RSS_URL ? "URL définie" : "URL absente"}` : ""} · ${xfeedProbe.detail}`,
      },
      local: {
        ok: data !== null,
        status: data !== null ? "healthy" : "unavailable",
        tokens: data?.createdTokens.length ?? 0,
        pools: data?.createdPools.length ?? 0,
        followedAccounts: watch?.accounts.length ?? 0,
      },
      security: {
        loopback: process.env.ALLOW_REMOTE !== "true",
        password: Boolean(process.env.LOCAL_ACCESS_PASSWORD?.trim()),
      },
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
