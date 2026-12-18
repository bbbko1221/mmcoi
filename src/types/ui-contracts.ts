/** Contrats UI partagés entre les agents de la refonte (aucune logique métier). */

export type Cluster = "mainnet" | "devnet";

export type TokenRecord = Record<string, unknown> & {
  tokenAddress?: string;
  txId?: string;
  wallet?: string;
  name?: string;
  symbol?: string;
  status?: string;
  isPumpfun?: boolean;
};

export type PoolRecord = Record<string, unknown> & {
  txId?: string;
  wallet?: string;
  poolId?: string;
  dex?: string;
  status?: string;
};

export type HealthSnapshot = {
  checkedAt?: string;
  rpc?: { ok?: boolean; detail?: string; cluster?: Cluster; status?: string; latencyMs?: number };
  pinata?: { ok?: boolean; status?: string; detail?: string };
  trending?: { ok?: boolean; status?: string; detail?: string };
  xfeed?: { ok?: boolean; status?: string; detail?: string };
  local?: { ok?: boolean; status?: string; detail?: string };
  security?: { ok?: boolean; status?: string; detail?: string };
};

export type MintStatus = {
  mint?: string;
  decimals?: number;
  supply?: string;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  tokenProgram?: "spl-token" | "spl-token-2022";
  error?: string;
};

export type FeedItem = {
  id?: string;
  title?: string;
  text?: string;
  url?: string;
  image?: string | null;
  author?: string;
  createdAt?: string;
};

export type MarketItem = {
  mint?: string;
  name?: string;
  symbol?: string;
  priceUsd?: string | number | null;
  liquidityUsd?: number | null;
  volume24h?: number | null;
  change24h?: number | null;
  image?: string | null;
};

export type CommandItem = {
  id: string;
  label: string;
  hint?: string;
  href?: string;
  keywords?: string[];
  run?: () => void;
};

export type CoinFinish = "champagne" | "platinum" | "silver" | "obsidian";

export type CoinPreview = {
  name: string;
  symbol: string;
  imageUrl?: string | null;
  finish?: CoinFinish;
};
