import { CreateTokenForm } from "@/components/CreateTokenForm";
import { GuideFaq } from "@/components/GuideFaq";
import { PageChrome } from "@/components/PageChrome";

export default function CreateTokenPage() {
  const rpc = process.env.SOLANA_RPC_URL ?? "";
  const network = /devnet/i.test(rpc) ? "Devnet" : /testnet/i.test(rpc) ? "Testnet" : "Mainnet";

  return (
    <PageChrome>
      <main className="mx-auto max-w-6xl px-4 pb-4 pt-8 sm:px-8">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Créer un nouveau token</h1>
            <p className="mt-2 max-w-2xl text-sm text-muted">
              Créez un token SPL sur Solana depuis votre machine. Seuls les frais réseau sont payés.
            </p>
          </div>
          <span className="rounded-full border border-line px-3 py-1 text-xs text-muted">Solana {network}</span>
        </div>

        <CreateTokenForm />
        <GuideFaq />
      </main>
    </PageChrome>
  );
}
