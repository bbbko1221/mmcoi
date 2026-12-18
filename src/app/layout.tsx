import type { Metadata } from "next";
import { Cormorant_Garamond, Inter, JetBrains_Mono } from "next/font/google";

import "./globals.css";

// Polices auto-hébergées au build (aucune requête runtime, compatible CSP).
// Les variables "loaded" sont mappées dans globals.css (@theme).
const serif = Cormorant_Garamond({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-serif-loaded",
});
const sans = Inter({ subsets: ["latin"], variable: "--font-sans-loaded" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono-loaded" });

export const metadata: Metadata = {
  title: "Token Studio — Launchpad Solana privé",
  description:
    "Outil personnel local, sans frais de service : création de tokens SPL, copie Pump.fun, pools Raydium et suivi de flux publics sur Solana.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="fr" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
