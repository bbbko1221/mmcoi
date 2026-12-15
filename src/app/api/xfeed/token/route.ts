import { NextResponse } from "next/server";
import { apiError } from "@/lib/errors";

/**
 * Connecteur WebSocket personnel (optionnel).
 * Le jeton n'est exposé au navigateur QUE si XFEED_ALLOW_CLIENT_TOKEN=true,
 * et il doit alors s'agir d'un identifiant client à courte durée, lecture seule,
 * révocable — jamais d'un secret serveur permanent.
 */
export const runtime = "nodejs";

export async function GET() {
  const url = process.env.XFEED_WS_URL?.trim();
  if (!url) {
    return apiError("XFEED_WS_URL non configuré.", 404, "config");
  }
  if (process.env.XFEED_ALLOW_CLIENT_TOKEN !== "true") {
    return NextResponse.json(
      { url, token: null, clientTokenBlocked: true },
      { headers: { "Cache-Control": "no-store" } },
    );
  }
  const token = process.env.XFEED_WS_TOKEN?.trim() ?? null;
  return NextResponse.json({ url, token }, { headers: { "Cache-Control": "no-store" } });
}
