import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import { XFeed } from "@/components/XFeed";

export default function XFeedPage() {
  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="X Tracker"
          title="Flux X public"
          description="Flux public gratuit (DexScreener ou votre RSS), sans clé ni abonnement. Créez un token directement depuis une publication ; un WebSocket personnel peut être branché plus tard."
        />
        <div className="mt-8">
          <XFeed />
        </div>
      </main>
    </SiteShell>
  );
}
