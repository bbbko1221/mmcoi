import { LiquidityManager } from "@/components/LiquidityManager";
import { PageChrome } from "@/components/PageChrome";

export default function LiquidityPage() {
  return (
    <PageChrome>
      <main className="mx-auto max-w-6xl px-4 pb-4 pt-8 sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Gérer la liquidité</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Vérifiez et suivez vos positions de liquidité Raydium, Meteora DLMM et Pump.fun.
        </p>
        <div className="mt-8">
          <LiquidityManager />
        </div>
      </main>
    </PageChrome>
  );
}
