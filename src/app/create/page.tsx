"use client";

import dynamic from "next/dynamic";
import { useState } from "react";
import { Box, Share2 } from "lucide-react";

import { CreateTokenForm } from "@/components/CreateTokenForm";
import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import type { CoinFinish, CoinPreview } from "@/types/ui-contracts";

const TokenCoin3D = dynamic(
  () => import("@/components/three/token-coin-3d").then((module) => module.TokenCoin3D),
  {
    ssr: false,
    loading: () => (
      <div className="aspect-square w-full animate-pulse rounded-full border border-line bg-[radial-gradient(circle_at_35%_30%,rgba(212,175,55,0.16),rgba(17,17,19,0.9)_55%,#050505_78%)]" />
    ),
  },
);

const FINISHES: Array<{ id: CoinFinish; label: string; swatch: string }> = [
  { id: "champagne", label: "Or Champagne", swatch: "#D4AF37" },
  { id: "platinum", label: "Platine", swatch: "#E5E4E2" },
  { id: "silver", label: "Argent brossé", swatch: "#C0C0C0" },
  { id: "obsidian", label: "Obsidienne", swatch: "#2A2A2E" },
];

export default function CreateStudioPage() {
  const [preview, setPreview] = useState<CoinPreview>({ name: "", symbol: "" });
  const [finish, setFinish] = useState<CoinFinish>("champagne");
  const [view, setView] = useState<"3d" | "social">("3d");

  return (
    <SiteShell>
      <main className="mx-auto max-w-7xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Token Launch Studio"
          title="Configurateur de lancement"
          description="Composez votre jeton : l'aperçu se met à jour en direct pendant la saisie. La création réelle passe par votre wallet, sur le cluster actif."
        />

        <div className="mt-8 grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
          <div className="lg:sticky lg:top-24 lg:h-fit">
            <div className="rounded-xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
              <div className="flex items-center justify-between gap-3">
                <div className="flex overflow-hidden rounded-full border border-line">
                  <button
                    type="button"
                    onClick={() => setView("3d")}
                    aria-pressed={view === "3d"}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11px] transition ${
                      view === "3d" ? "bg-accent/10 text-accent" : "text-muted hover:text-ink"
                    }`}
                  >
                    <Box className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                    Aperçu 3D
                  </button>
                  <button
                    type="button"
                    onClick={() => setView("social")}
                    aria-pressed={view === "social"}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-[11px] transition ${
                      view === "social" ? "bg-accent/10 text-accent" : "text-muted hover:text-ink"
                    }`}
                  >
                    <Share2 className="size-3.5" strokeWidth={1.5} aria-hidden="true" />
                    Carte sociale X
                  </button>
                </div>
              </div>

              <div className="mx-auto mt-4 w-full max-w-sm">
                {view === "3d" ? (
                  <TokenCoin3D
                    preview={{
                      name: preview.name || "Votre token",
                      symbol: preview.symbol || "SYMB",
                      imageUrl: preview.imageUrl ?? null,
                      finish,
                    }}
                  />
                ) : (
                  <div className="overflow-hidden rounded-xl border border-line bg-panel">
                    <div className="flex items-center gap-3 border-b border-line p-4">
                      <div className="flex size-12 flex-none items-center justify-center overflow-hidden rounded-full border border-accent/30 bg-surface-2">
                        {preview.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={preview.imageUrl} alt="" className="size-full object-cover" />
                        ) : (
                          <span className="font-serif text-lg text-accent">
                            {(preview.symbol || "TS").slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="truncate font-serif text-xl text-ink">{preview.name || "Votre token"}</p>
                        <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-accent/80">
                          ${preview.symbol || "SYMB"}
                        </p>
                      </div>
                    </div>
                    <div className="p-4">
                      <p className="text-sm leading-relaxed text-ink">
                        Nouveau lancement sur Token Studio. Métadonnées publiées sur IPFS, autorités sous contrôle du créateur.
                      </p>
                      <p className="mt-3 font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">
                        aperçu local · aucune publication
                      </p>
                    </div>
                  </div>
                )}
              </div>

              <div className="mt-5">
                <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-subtle">Finition de la pièce</p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {FINISHES.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setFinish(item.id)}
                      aria-pressed={finish === item.id}
                      className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-[11px] transition ${
                        finish === item.id
                          ? "border-accent/50 bg-accent/8 text-ink"
                          : "border-line text-muted hover:border-accent/25 hover:text-ink"
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="size-3 rounded-full border border-black/30"
                        style={{ backgroundColor: item.swatch }}
                      />
                      {item.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="mt-3 px-1 text-[11px] leading-relaxed text-subtle">
              L&apos;aperçu 3D et la carte sociale sont purement visuels : aucune donnée n&apos;est publiée avant votre
              signature dans le wallet.
            </p>
          </div>

          <div className="min-w-0">
            <CreateTokenForm embedded onPreview={setPreview} />
          </div>
        </div>
      </main>
    </SiteShell>
  );
}
