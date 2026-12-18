/**
 * Composants 3D de la refonte « Obsidian & Champagne Gold ».
 * Importables via next/dynamic({ ssr: false }) depuis les pages.
 */

export { TokenCoin3D } from "./token-coin-3d";
export type { TokenCoin3DProps } from "./token-coin-3d";
export { HeroCoinShowcase } from "./hero-coin-showcase";
export type { HeroCoinShowcaseProps } from "./hero-coin-showcase";
export { createCoinTextures, coinMonogram, COIN_TEXTURE_SIZE } from "./coin-texture";
export type { CoinTextureSet } from "./coin-texture";
export type { CoinFinish, CoinPreview } from "@/types/ui-contracts";
