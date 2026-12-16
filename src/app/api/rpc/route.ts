import { NextResponse } from "next/server";

import { readBounded } from "@/lib/bounded";
import { apiError } from "@/lib/errors";

/** Proxy RPC : la vraie URL et la clé API restent côté serveur. */
export const runtime = "nodejs";

const MAX_BODY_BYTES = 64 * 1024;
const MAX_RESPONSE_BYTES = 512 * 1024;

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
  // Lecture seule (aucune mutation d'état) : requise par la simulation moderne
  // des flux navigateur (copie Pump, token, pool) via simulateTransaction().
  "simulateTransaction",
]);

async function handler(request: Request) {
  if (request.method !== "POST") {
    return apiError("Méthode non autorisée", 405, "validation");
  }

  const endpoint = process.env.SOLANA_RPC_URL;
  if (!endpoint) {
    return apiError("SOLANA_RPC_URL n'est pas configuré.", 500, "config");
  }

  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return apiError("Corps trop volumineux.", 413, "validation");
  }

  const rawBytes = await readBounded(request.body, MAX_BODY_BYTES);
  if (rawBytes === null) {
    return apiError("Corps trop volumineux.", 413, "validation");
  }
  const raw = new TextDecoder().decode(rawBytes);

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return apiError("Corps JSON invalide.", 400, "validation");
  }

  const requests = Array.isArray(body) ? body : [body];
  if (requests.length === 0 || requests.length > 20) {
    return apiError("Lot de requêtes invalide.", 400, "validation");
  }
  for (const entry of requests) {
    const method = (entry as { method?: unknown } | null)?.method;
    if (typeof method !== "string" || !ALLOWED_METHODS.has(method)) {
      return apiError(`Méthode RPC non autorisée: ${String(method)}`, 400, "validation");
    }
  }

  const headers: Record<string, string> = { "content-type": "application/json" };
  const apiKey = process.env.RPC_API_KEY?.trim();
  if (apiKey) headers["x-api-key"] = apiKey;

  let upstream: Response;
  try {
    upstream = await fetch(endpoint, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      cache: "no-store",
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    return apiError("Fournisseur RPC indisponible.", 502, "network");
  }

  const responseBytes = await readBounded(upstream.body, MAX_RESPONSE_BYTES);
  if (responseBytes === null) {
    // Refus propre plutôt qu'un JSON tronqué silencieusement.
    return apiError("Réponse RPC trop volumineuse.", 502, "provider");
  }

  return new NextResponse(responseBytes, {
    status: upstream.status,
    headers: { "content-type": "application/json", "Cache-Control": "no-store" },
  });
}

export { handler as POST };
