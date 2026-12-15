import { NextResponse } from "next/server";

import { fetchTrending } from "@/lib/trending";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const category = new URL(request.url).searchParams.get("category") ?? "trending";
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(category)) {
    return NextResponse.json({ error: "Catégorie invalide." }, { status: 400 });
  }
  try {
    const coins = await fetchTrending(category);
    return NextResponse.json(coins, {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Flux Pump.fun indisponible.", detail: error instanceof Error ? error.message : undefined },
      { status: 502 },
    );
  }
}
