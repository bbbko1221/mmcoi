import { NextResponse } from "next/server";

/** Téléchargement d'image avec liste blanche stricte (anti-SSRF) pour « créer depuis un tweet ». */
export const runtime = "nodejs";

const DEFAULT_HOSTS = ["pbs.twimg.com", "static.datapi.jup.ag", "cdn.dexscreener.com", "ipfs.io"];
const ALLOWED_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const MAX_BYTES = 4 * 1024 * 1024;

export async function GET(request: Request) {
  const raw = new URL(request.url).searchParams.get("url") ?? "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return NextResponse.json({ error: "URL invalide." }, { status: 400 });
  }
  if (url.protocol !== "https:") return NextResponse.json({ error: "HTTPS requis." }, { status: 400 });

  const extra = (process.env.IMAGE_FETCH_ALLOWLIST ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (![...DEFAULT_HOSTS, ...extra].includes(url.hostname)) {
    return NextResponse.json({ error: `Hôte non autorisé: ${url.hostname}` }, { status: 400 });
  }

  try {
    const response = await fetch(url, {
      redirect: "error", // une redirection sortirait de l'allowlist
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return NextResponse.json({ error: `HTTP ${response.status}` }, { status: 502 });

    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
      return NextResponse.json({ error: "Image trop volumineuse." }, { status: 413 });
    }

    const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.has(type)) {
      return NextResponse.json({ error: `Type non autorisé: ${type || "inconnu"}` }, { status: 415 });
    }

    // Lecture bornée : on n'accumule jamais plus de MAX_BYTES en mémoire.
    if (!response.body) return NextResponse.json({ error: "Réponse vide." }, { status: 502 });
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        return NextResponse.json({ error: "Image trop volumineuse." }, { status: 413 });
      }
      chunks.push(value);
    }
    const buffer = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      buffer.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return new NextResponse(buffer, {
      headers: {
        "content-type": type,
        "content-length": String(total),
        "content-disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return NextResponse.json({ error: "Téléchargement impossible." }, { status: 502 });
  }
}
