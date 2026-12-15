import { NextResponse } from "next/server";

import { readBounded } from "@/lib/bounded";
import { apiError } from "@/lib/errors";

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
    return apiError("URL invalide.", 400, "validation");
  }
  if (url.protocol !== "https:") return apiError("HTTPS requis.", 400, "validation");

  const extra = (process.env.IMAGE_FETCH_ALLOWLIST ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  if (![...DEFAULT_HOSTS, ...extra].includes(url.hostname)) {
    return apiError(`Hôte non autorisé: ${url.hostname}`, 400, "validation");
  }

  try {
    const response = await fetch(url, {
      redirect: "error", // une redirection sortirait de l'allowlist
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return apiError(`HTTP ${response.status}`, 502, "provider");

    const declared = Number(response.headers.get("content-length"));
    if (Number.isFinite(declared) && declared > MAX_BYTES) {
      return apiError("Image trop volumineuse.", 413, "validation");
    }

    const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (!ALLOWED_TYPES.has(type)) {
      return apiError(`Type non autorisé: ${type || "inconnu"}`, 415, "validation");
    }

    const buffer = await readBounded(response.body, MAX_BYTES);
    if (buffer === null) return apiError("Image trop volumineuse.", 413, "validation");
    if (buffer.byteLength === 0) return apiError("Réponse vide.", 502, "provider");

    return new NextResponse(buffer, {
      headers: {
        "content-type": type,
        "content-length": String(buffer.byteLength),
        "content-disposition": "inline",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, max-age=300",
      },
    });
  } catch {
    return apiError("Téléchargement impossible.", 502, "network");
  }
}
