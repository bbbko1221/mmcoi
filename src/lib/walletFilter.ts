import type { LocalData, LocalToken, LocalPool } from "./localData";

export const BASE58_ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export type WalletBuckets = {
  own: LocalData;
  unassigned: LocalData;
  otherCount: number;
  malformedCount: number;
};

function ownerOf(entry: LocalToken | LocalPool): string | null | "malformed" {
  const wallet = (entry as { wallet?: unknown }).wallet;
  if (wallet === undefined || wallet === null || wallet === "") return null;
  if (typeof wallet !== "string" || !BASE58_ADDRESS.test(wallet)) return "malformed";
  return wallet;
}

/**
 * Isolation stricte par wallet :
 * - connecté → seules les entrées du wallet courant sont « own » ;
 * - déconnecté → aucune entrée n'est « own » ;
 * - entrées sans propriétaire → « unassigned » (réclamables explicitement) ;
 * - propriétaire malformé → compté à part, jamais affiché comme propre.
 */
export function categorizeByWallet(data: LocalData, wallet: string | null | undefined): WalletBuckets {
  const ownTokens: LocalToken[] = [];
  const unassignedTokens: LocalToken[] = [];
  const ownPools: LocalPool[] = [];
  const unassignedPools: LocalPool[] = [];
  let otherCount = 0;
  let malformedCount = 0;

  for (const item of data.createdTokens) {
    const owner = ownerOf(item);
    if (owner === "malformed") malformedCount += 1;
    else if (owner === null) unassignedTokens.push(item);
    else if (wallet && owner === wallet) ownTokens.push(item);
    else otherCount += 1;
  }
  for (const item of data.createdPools) {
    const owner = ownerOf(item);
    if (owner === "malformed") malformedCount += 1;
    else if (owner === null) unassignedPools.push(item);
    else if (wallet && owner === wallet) ownPools.push(item);
    else otherCount += 1;
  }

  return {
    own: { createdTokens: ownTokens, createdPools: ownPools },
    unassigned: { createdTokens: unassignedTokens, createdPools: unassignedPools },
    otherCount,
    malformedCount,
  };
}
