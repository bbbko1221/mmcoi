import { NextResponse } from "next/server";

/** Jeton du flux WebSocket X Tracker, fourni par VOTRE propre connecteur. */
export const runtime = "nodejs";

export async function GET() {
  const url = process.env.XFEED_WS_URL?.trim();
  const token = process.env.XFEED_WS_TOKEN?.trim();
  if (!url) {
    return NextResponse.json({ error: "XFEED_WS_URL non configuré." }, { status: 404 });
  }
  return NextResponse.json({ url, token: token ?? null }, { headers: { "Cache-Control": "no-store" } });
}
