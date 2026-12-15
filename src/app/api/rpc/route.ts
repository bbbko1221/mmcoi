import { NextResponse } from "next/server";

/** Proxy RPC : la vraie URL et la clé API restent côté serveur. */
export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;

const ALLOWED_METHODS = new Set([
  "getBalance",
  "getLatestBlockhash",
  "getSignatureStatuses",
  "getTransaction",
  "getAccountInfo",
  "getMultipleAccounts",
  "getTokenSupply",
  "getTokenAccountBalance",
  "getMinimumBalanceForRentExemption",
  "getBlockHeight",
  "getSlot",
  "getHealth",
  "sendTransaction",
]);

async function handler(request: Request) {
  if (request.method !== "POST") {
    return NextResponse.json({ error: "Méthode non autorisée" }, { status: 405 });
  }

  const endpoint = process.env.SOLANA_RPC_URL;
  if (!endpoint) {
    return NextResponse.json({ error: "SOLANA_RPC_URL n'est pas configuré." }, { status: 500 });
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Corps trop volumineux." }, { status: 413 });
  }

  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) {
    return NextResponse.json({ error: "Corps trop volumineux." }, { status: 413 });
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide." }, { status: 400 });
  }

  const requests = Array.isArray(body) ? body : [body];
  if (requests.length === 0 || requests.length > 20) {
    return NextResponse.json({ error: "Lot de requêtes invalide." }, { status: 400 });
  }
  for (const entry of requests) {
    const method = (entry as { method?: unknown } | null)?.method;
    if (typeof method !== "string" || !ALLOWED_METHODS.has(method)) {
      return NextResponse.json({ error: `Méthode RPC non autorisée: ${String(method)}` }, { status: 400 });
    }
  }

  const headers: Record<string, string> = { "content-type": "application/json" };
  const apiKey = process.env.RPC_API_KEY?.trim();
  if (apiKey) headers["x-api-key"] = apiKey;

  try {
    const upstream = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
    const text = await upstream.text();
    return new NextResponse(text.slice(0, 512 * 1024), {
      status: upstream.status,
      headers: { "content-type": "application/json", "Cache-Control": "no-store" },
    });
  } catch {
    return NextResponse.json({ error: "Fournisseur RPC indisponible." }, { status: 502 });
  }
}

export { handler as POST };
