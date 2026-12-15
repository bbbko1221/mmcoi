import {
  RAYDIUM_CPMM_DEVNET_FEE_ACCOUNT,
  RAYDIUM_CPMM_DEVNET_PROGRAM_ID,
  RAYDIUM_CPMM_FEE_ACCOUNT,
  RAYDIUM_CPMM_PROGRAM_ID,
} from "./constants";

export type SolanaCluster = "mainnet" | "devnet";

/**
 * Classe le cluster d'après le SEUL hostname de l'URL RPC (jamais la requête
 * complète : une query `?api-key=…` ne doit ni fuiter ni influencer le choix).
 * Heuristique assumée : les hôtes usuels contiennent `devnet` ou `mainnet`
 * (api.devnet.solana.com, mainnet.helius-rpc.com, api.mainnet-beta…).
 * Retourne null si indéterminable — l'appelant choisit alors explicitement
 * (défaut mainnet pour la compatibilité, refus pour les envois scriptés).
 */
export function clusterFromRpcUrl(url: string | undefined | null): SolanaCluster | null {
  if (!url) return null;
  let hostname: string;
  try {
    hostname = new URL(url).hostname.toLowerCase();
  } catch {
    return null;
  }
  if (hostname.includes("devnet")) return "devnet";
  if (hostname.includes("mainnet")) return "mainnet";
  return null;
}

export function cpmmProgramForCluster(cluster: SolanaCluster): string {
  return cluster === "devnet" ? RAYDIUM_CPMM_DEVNET_PROGRAM_ID : RAYDIUM_CPMM_PROGRAM_ID;
}

export function cpmmFeeAccountForCluster(cluster: SolanaCluster): string {
  return cluster === "devnet" ? RAYDIUM_CPMM_DEVNET_FEE_ACCOUNT : RAYDIUM_CPMM_FEE_ACCOUNT;
}
