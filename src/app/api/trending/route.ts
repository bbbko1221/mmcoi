import { NextResponse } from "next/server";

import { apiError } from "@/lib/errors";
import { fetchTrending } from "@/lib/trending";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const category = new URL(request.url).searchParams.get("category") ?? "trending";
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(category)) {
    return apiError("Catégorie invalide.", 400, "validation");
  }
  try {
    const coins = await fetchTrending(category);
    return NextResponse.json(coins, {
      headers: { "Cache-Control": "public, max-age=60" },
    });
  } catch {
    return apiError("Flux trending indisponible.", 502, "provider");
  }
}
