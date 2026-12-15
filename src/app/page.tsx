import { PageChrome } from "@/components/PageChrome";
import { TrendingBoard } from "@/components/TrendingBoard";

export default function Home() {
  return (
    <PageChrome>
      <main className="mx-auto max-w-6xl px-4 pb-4 pt-8 sm:px-8">
        <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Copier les coins tendances</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted">
          Explorez les tokens tendance et créez-en une copie indépendante avec votre wallet.
        </p>
        <div className="mt-8">
          <TrendingBoard />
        </div>
      </main>
    </PageChrome>
  );
}
