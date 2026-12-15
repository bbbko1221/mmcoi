import { DevDashboard } from "@/components/DevDashboard";
import { PageChrome } from "@/components/PageChrome";

export default function DevPage() {
  return (
    <PageChrome>
      <main className="mx-auto max-w-6xl px-4 pb-4 pt-8 sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Tableau de bord développeur</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Connecteurs, historique, outils et commandes de vérification réunis au même endroit.
        </p>
        <div className="mt-8">
          <DevDashboard />
        </div>
      </main>
    </PageChrome>
  );
}
