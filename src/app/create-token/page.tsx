import { CreateTokenForm } from "@/components/CreateTokenForm";
import { GuideFaq } from "@/components/GuideFaq";
import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";

export default function CreateTokenPage() {
  const rpc = process.env.SOLANA_RPC_URL ?? "";
  const network = /devnet/i.test(rpc) ? "Devnet" : /testnet/i.test(rpc) ? "Testnet" : "Mainnet";

  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Studio · route historique"
          title="Créer un nouveau token"
          description="Créez un token SPL sur Solana depuis votre machine. Seuls les frais réseau sont payés."
          actions={
            <span className="rounded-full border border-line px-3 py-1 font-mono text-[10px] uppercase tracking-[0.16em] text-muted">
              Solana {network}
            </span>
          }
        />
        <div className="mt-8">
          <CreateTokenForm />
        </div>
        <GuideFaq />
      </main>
    </SiteShell>
  );
}
