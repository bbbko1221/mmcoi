"use client";

import type { CoinPreview } from "@/types/ui-contracts";
import { TokenCoin3D, type TokenCoin3DProps } from "./token-coin-3d";

/**
 * Vitrine allégée pour la page d'accueil : même pièce, rotation autonome lente,
 * sans interaction pointeur.
 */

export type HeroCoinShowcaseProps = Omit<TokenCoin3DProps, "interactive" | "preview"> & {
  /** Aperçu du jeton ; un aperçu neutre est utilisé par défaut sur l'accueil. */
  preview?: CoinPreview;
};

const DEFAULT_PREVIEW: CoinPreview = {
  name: "Token Studio",
  symbol: "TS",
  finish: "champagne",
};

export function HeroCoinShowcase({
  preview = DEFAULT_PREVIEW,
  height = 320,
  ...props
}: HeroCoinShowcaseProps): React.JSX.Element {
  return <TokenCoin3D {...props} preview={preview} height={height} interactive={false} />;
}
