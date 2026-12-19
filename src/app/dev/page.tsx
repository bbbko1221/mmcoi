import { DevDashboard } from "@/components/DevDashboard";
import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";

export default function DevPage() {
  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Diagnostics opérateur"
          title="Tableau de bord développeur"
          description="Connecteurs, historique, outils et commandes de vérification réunis au même endroit."
        />
        <div className="mt-8">
          <DevDashboard />
        </div>
      </main>
    </SiteShell>
  );
}
