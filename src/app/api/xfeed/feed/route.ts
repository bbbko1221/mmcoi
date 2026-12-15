import { NextResponse } from "next/server";

import { apiError } from "@/lib/errors";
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
  } catch {
    return apiError("Flux indisponible.", 502, "provider");
  }
}
