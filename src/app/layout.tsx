import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "Token Studio — Créer un token SPL",
  description:
    "Outil personnel local, sans frais de service : création de tokens SPL, copie Pump.fun, pools Raydium et suivi de flux publics sur Solana.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
