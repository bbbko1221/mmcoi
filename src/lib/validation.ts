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
