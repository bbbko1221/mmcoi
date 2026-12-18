"use client";

import dynamic from "next/dynamic";

/**
 * Montage client-only de la pièce 3D du hero (WebGL interdit en SSR).
 * Le composant 3D (périmètre agent studio-3d) fournit son propre fallback
 * WebGL ; ici on ne gère que l'état de chargement initial.
 */
const HeroCoinShowcase = dynamic(
  () => import("@/components/three/hero-coin-showcase").then((module) => module.HeroCoinShowcase),
  {
    ssr: false,
    loading: () => (
      <div
        aria-hidden="true"
        className="mx-auto aspect-square w-full max-w-md animate-pulse rounded-full border border-line bg-[radial-gradient(circle_at_35%_30%,rgba(212,175,55,0.18),rgba(17,17,19,0.9)_55%,#050505_78%)]"
      />
    ),
  },
);

export function HeroCoinMount({ className }: { className?: string }) {
  return (
    <div className={className}>
      <HeroCoinShowcase />
    </div>
  );
}
