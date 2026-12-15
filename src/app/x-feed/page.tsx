import { PageChrome } from "@/components/PageChrome";
import { XFeed } from "@/components/XFeed";

export default function XFeedPage() {
  return (
    <PageChrome>
      <main className="mx-auto max-w-6xl px-4 pb-4 pt-8 sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">X Tracker</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Flux public gratuit (DexScreener ou votre RSS), sans clé ni abonnement. Créez un token
          directement depuis une publication. Un WebSocket personnel peut être branché plus tard.
        </p>
        <div className="mt-8">
          <XFeed />
        </div>
      </main>
    </PageChrome>
  );
}
