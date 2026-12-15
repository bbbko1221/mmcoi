import { NextResponse } from "next/server";

import { fetchFeed, feedProvider } from "@/lib/xfeed";

/** Flux public GRATUIT : DexScreener (défaut) ou votre URL RSS. Aucune clé requise. */
export const runtime = "nodejs";

export async function GET() {
  try {
    const items = await fetchFeed();
    return NextResponse.json(
      { provider: feedProvider(), items },
      { headers: { "Cache-Control": "public, max-age=60" } },
    );
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Flux indisponible." },
      { status: 502 },
    );
  }
}
