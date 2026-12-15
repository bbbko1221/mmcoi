import { PageChrome } from "@/components/PageChrome";
import { Portfolio } from "@/components/Portfolio";

export default function PortfolioPage() {
  return (
    <PageChrome>
      <main className="mx-auto max-w-6xl px-4 pb-4 pt-8 sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Mes tokens</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Tous les tokens et pools créés depuis ce wallet, enregistrés localement et vérifiables
          on-chain. Aucun compte, aucun login : le wallet est l&apos;identité.
        </p>
        <div className="mt-8">
          <Portfolio />
        </div>
      </main>
    </PageChrome>
  );
}
