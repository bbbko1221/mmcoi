import { LiquidityManager } from "@/components/LiquidityManager";
import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";

export default function LiquidityPage() {
  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Liquidité"
          title="Gérer la liquidité"
          description="Créez, vérifiez et retirez vos positions de liquidité Raydium CPMM. Solde LP et montants sont relus on-chain côté serveur."
        />
        <div className="mt-8">
          <LiquidityManager />
        </div>
      </main>
    </SiteShell>
  );
}
