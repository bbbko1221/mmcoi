import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Token Studio — Créer un token SPL",
  description:
    "Interface non dépositaire pour créer un token SPL sur Solana : métadonnées, offre, autorités et frais de service configurables.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
