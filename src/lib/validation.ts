import type { AppConfig, TokenFormValues, TokenOptions } from "./types";

export const LIMITS = {
  name: 32,
  symbol: 8,
  decimals: 18,
  defaultMaxImageBytes: 2 * 1024 * 1024,
} as const;

export const MAX_U64 = 2n ** 64n - 1n;

export function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

export const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;

const BASE58_LIKE = /^[A-Za-z0-9]{1,128}$/;
const WALLET_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export const HISTORY_STATUSES = ["submitted", "confirmed", "failed", "unknown"] as const;
export type HistoryStatus = (typeof HISTORY_STATUSES)[number];

const STATUS_RANK: Record<HistoryStatus, number> = {
  submitted: 1,
  unknown: 2,
  confirmed: 3,
  failed: 3,
};

function cleanStatus(value: unknown): HistoryStatus | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string" || !(HISTORY_STATUSES as readonly string[]).includes(value)) {
    throw new Error("status invalide.");
  }
  return value as HistoryStatus;
}

function cleanString(value: unknown, field: string, max = 200): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") throw new Error(`Champ ${field} invalide.`);
  if (value.length > max) throw new Error(`Champ ${field} trop long.`);
  return value;
}

function cleanBool(value: unknown, field: string): boolean | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "boolean") throw new Error(`Champ ${field} invalide.`);
  return value;
}

/**
 * Valide et borne une entrée d'historique avant persistance.
 * Liste blanche de champs : tout champ inconnu est retiré, jamais persisté.
 * Le serveur ne fait jamais confiance au navigateur pour la forme des données.
 */
export function sanitizeHistoryEntry(
  kind: "tokens" | "pools",
  entry: Record<string, unknown>,
): Record<string, unknown> {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new Error("Entrée invalide.");
  }

  const wallet = cleanString(entry.wallet, "wallet", 44);
  if (wallet !== undefined && !WALLET_ADDRESS.test(wallet)) {
    throw new Error("Adresse de wallet invalide.");
  }

  const out: Record<string, unknown> = {};
  if (wallet !== undefined) out.wallet = wallet;

  if (kind === "tokens") {
    const tokenAddress = cleanString(entry.tokenAddress, "tokenAddress", 128);
    if (tokenAddress !== undefined && !BASE58_LIKE.test(tokenAddress)) throw new Error("tokenAddress invalide.");
    const txId = cleanString(entry.txId, "txId", 128);
    if (txId !== undefined && !BASE58_LIKE.test(txId)) throw new Error("txId invalide.");
    const totalSupply = cleanString(entry.totalSupply, "totalSupply", 64);
    if (totalSupply !== undefined && !/^\d+$/.test(totalSupply)) throw new Error("totalSupply invalide.");
    const decimals = entry.decimals;
    if (decimals !== undefined && (!Number.isInteger(decimals) || Number(decimals) < 0 || Number(decimals) > 18)) {
      throw new Error("decimals invalide.");
    }
    if (tokenAddress) out.tokenAddress = tokenAddress;
    if (txId) out.txId = txId;
    if (totalSupply) out.totalSupply = totalSupply;
    if (decimals !== undefined) out.decimals = decimals;
    for (const field of ["name", "symbol", "creationDate", "source", "image_uri"] as const) {
      const value = cleanString(entry[field], field, field === "name" ? 64 : 200);
      if (value !== undefined) out[field] = value;
    }
    const isPumpfun = cleanBool(entry.isPumpfun, "isPumpfun");
    if (isPumpfun !== undefined) out.isPumpfun = isPumpfun;
    const lpLocked = cleanBool(entry.lpLocked, "lpLocked");
    if (lpLocked !== undefined) out.lpLocked = lpLocked;
    const status = cleanStatus(entry.status);
    if (status !== undefined) out.status = status;
    for (const field of ["confirmedAt", "statusCheckedAt"] as const) {
      const value = cleanString(entry[field], field, 64);
      if (value !== undefined) out[field] = value;
    }
    if (Number.isSafeInteger(entry.slot)) out.slot = entry.slot;
    return out;
  }

  const txId = cleanString(entry.txId, "txId", 128);
  if (txId !== undefined && !BASE58_LIKE.test(txId)) throw new Error("txId invalide.");
  if (txId) out.txId = txId;
  for (const field of ["poolId", "dex", "mintA", "mintB", "amountA", "amountB", "createdAt", "verifiedAt"] as const) {
    const value = cleanString(entry[field], field, 128);
    if (value !== undefined) out[field] = value;
  }
  if (Array.isArray(entry.signatures)) {
    out.signatures = entry.signatures
      .filter((item): item is string => typeof item === "string" && item.length <= 128)
      .slice(0, 10);
  }
  if (Array.isArray(entry.programs)) {
    out.programs = entry.programs
      .filter((item): item is string => typeof item === "string" && item.length <= 128)
      .slice(0, 10);
  }
  if (Number.isSafeInteger(entry.slot)) out.slot = entry.slot;
  const lpLocked = cleanBool(entry.lpLocked, "lpLocked");
  if (lpLocked !== undefined) out.lpLocked = lpLocked;
  const status = cleanStatus(entry.status);
  if (status !== undefined) out.status = status;
  for (const field of ["confirmedAt", "statusCheckedAt"] as const) {
    const value = cleanString(entry[field], field, 64);
    if (value !== undefined) out[field] = value;
  }
  return out;
}

/**
 * Valide un correctif d'historique (mise à jour de statut/enrichissement uniquement).
 * Les champs d'identité (wallet, mints, montants) ne sont jamais modifiables par un patch.
 */
export function sanitizeHistoryUpdate(
  kind: "tokens" | "pools",
  patch: Record<string, unknown>,
): Record<string, unknown> {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    throw new Error("Correctif invalide.");
  }
  const allowed =
    kind === "tokens"
      ? ["status", "confirmedAt", "statusCheckedAt", "slot"]
      : ["status", "confirmedAt", "statusCheckedAt", "slot", "verifiedAt", "signatures", "programs"];
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(patch)) {
    if (!allowed.includes(key)) throw new Error(`Champ non modifiable: ${key}.`);
  }
  const status = cleanStatus(patch.status);
  if (status !== undefined) out.status = status;
  for (const field of ["confirmedAt", "statusCheckedAt", "verifiedAt"] as const) {
    const value = cleanString(patch[field], field, 64);
    if (value !== undefined) out[field] = value;
  }
  if (Number.isSafeInteger(patch.slot)) out.slot = patch.slot;
  if (Array.isArray(patch.signatures)) {
    out.signatures = patch.signatures
      .filter((item): item is string => typeof item === "string" && item.length <= 128)
      .slice(0, 10);
  }
  if (Array.isArray(patch.programs)) {
    out.programs = patch.programs
      .filter((item): item is string => typeof item === "string" && item.length <= 128)
      .slice(0, 10);
  }
  return out;
}

export function statusRank(status: unknown): number {
  return typeof status === "string" && status in STATUS_RANK
    ? STATUS_RANK[status as HistoryStatus]
    : 0;
}

export function validateTokenForm(
  values: TokenFormValues,
  options: TokenOptions,
  config?: AppConfig,
): string | null {
  if (!values.name.trim()) return "Le nom du token est requis.";
  if (byteLength(values.name.trim()) > LIMITS.name) {
    return `Le nom ne peut pas dépasser ${LIMITS.name} octets (limite on-chain Metaplex).`;
  }

  const symbol = values.symbol.trim();
  if (!symbol) return "Le symbole est requis.";
  if (byteLength(symbol) > LIMITS.symbol) {
    return `Le symbole ne peut pas dépasser ${LIMITS.symbol} octets.`;
  }
  if (!/^[A-Za-z0-9]+$/.test(symbol)) return "Le symbole ne doit contenir que des lettres et des chiffres.";

  if (!values.image) return "Une image est requise.";
  if (!IMAGE_TYPES.includes(values.image.type as (typeof IMAGE_TYPES)[number])) {
    return "Formats d'image acceptés : PNG, JPEG ou WebP.";
  }
  const maxBytes = config?.maxImageBytes ?? LIMITS.defaultMaxImageBytes;
  if (values.image.size > maxBytes) {
    return `L'image ne peut pas dépasser ${Math.round(maxBytes / 1024 / 1024)} Mo.`;
  }

  if (!/^\d+$/.test(values.supply) || BigInt(values.supply) <= 0n) {
    return "L'offre totale doit être un entier positif.";
  }
  if (!/^\d+$/.test(values.decimals)) return "Les décimales doivent être un entier.";
  const decimals = Number(values.decimals);
  if (decimals < 0 || decimals > LIMITS.decimals) {
    return `Les décimales doivent être comprises entre 0 et ${LIMITS.decimals}.`;
  }

  const rawSupply = BigInt(values.supply) * 10n ** BigInt(decimals);
  if (rawSupply > MAX_U64) {
    return "Offre × 10^décimales dépasse la limite u64 de la blockchain Solana.";
  }

  if (options.customCreator) {
    if (!values.creatorName.trim()) return "Le nom du créateur est requis.";
    if (!values.creatorWebsite.trim()) return "Le site du créateur est requis.";
    if (!isHttpUrl(values.creatorWebsite)) return "Le site du créateur doit être une URL valide.";
  }

  for (const [key, label] of [
    ["website", "Site web"],
    ["twitter", "Twitter"],
    ["telegram", "Telegram"],
    ["discord", "Discord"],
  ] as const) {
    if (values[key] && !isHttpUrl(values[key])) return `${label} doit être une URL valide.`;
  }

  return null;
}

export function isHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}
