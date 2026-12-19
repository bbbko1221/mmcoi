import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import { Portfolio } from "@/components/Portfolio";

export default function PortfolioPage() {
  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Portefeuille"
          title="Mes tokens"
          description="Tous les tokens et pools créés depuis ce wallet, enregistrés localement et vérifiables on-chain. Aucun compte, aucun login : le wallet est l'identité."
        />
        <div className="mt-8">
          <Portfolio />
        </div>
      </main>
    </SiteShell>
  );
}
