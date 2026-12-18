import Link from "next/link";
import { ArrowUpRight, Check, CircleDashed } from "lucide-react";

import { loadLocalDataAction } from "@/app/actions";
import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";

export const dynamic = "force-dynamic";

function short(value: string): string {
  return value.length > 16 ? `${value.slice(0, 8)}…${value.slice(-6)}` : value;
}

export default async function DeployPage() {
  const data = await loadLocalDataAction();
  const recent = [...data.createdTokens].slice(-5).reverse();

  return (
    <SiteShell>
      <main className="mx-auto max-w-5xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Déploiement"
          title="Pipeline & confirmations"
          description="État réel des derniers déploiements enregistrés localement, avec leurs liens de transaction. Aucun chiffre n'est estimé ici : les coûts exacts figurent sur la transaction elle-même."
          actions={
            <Link
              href="/create"
              className="inline-flex items-center gap-2 rounded-full border border-accent/50 bg-accent px-5 py-2.5 text-xs font-semibold tracking-wide text-[#1a1405] transition hover:bg-accent-strong"
            >
              Nouveau déploiement
            </Link>
          }
        />

        {recent.length === 0 ? (
          <div className="mt-10 rounded-xl border border-dashed border-line p-10 text-center">
            <p className="font-serif text-xl text-ink">Aucun déploiement enregistré</p>
            <p className="mx-auto mt-2 max-w-md text-sm text-muted">
              Lancez votre premier jeton depuis le Studio : son pipeline apparaîtra ici, étape par étape.
            </p>
            <Link href="/create" className="mt-5 inline-block text-sm text-accent hover:text-accent-strong">
              Ouvrir le Studio
            </Link>
          </div>
        ) : (
          <div className="mt-8 grid min-w-0 gap-4">
            {recent.map((token, index) => {
              const mint = String(token.tokenAddress ?? "");
              const txId = String(token.txId ?? "");
              const status = String(token.status ?? "local");
              const confirmed = status === "confirmed";
              const steps = [
                { label: "Métadonnées IPFS", done: Boolean(token.image_uri) || confirmed, detail: token.image_uri ? String(token.image_uri) : "URI non conservée localement" },
                { label: "Mint créé", done: Boolean(mint), detail: mint },
                { label: "Transaction envoyée", done: Boolean(txId), detail: txId },
                { label: "Confirmation on-chain", done: confirmed, detail: confirmed ? `slot ${String(token.slot ?? "?")}` : status },
              ];
              return (
                <article key={`${mint}-${index}`} className="min-w-0 overflow-hidden rounded-xl border border-line bg-surface p-5 shadow-[inset_0_1px_0_rgba(255,255,255,0.04)]">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-serif text-2xl text-ink">
                        {String(token.name ?? "Token")}{" "}
                        <span className="font-mono text-sm uppercase tracking-[0.14em] text-accent/80">
                          ${String(token.symbol ?? "?")}
                        </span>
                      </p>
                      <p className="mt-1 font-mono text-[10px] text-subtle tnum">{short(mint) || "mint inconnu"}</p>
                    </div>
                    <span
                      className={`rounded-sm border px-2 py-1 font-mono text-[9px] uppercase tracking-[0.16em] ${
                        confirmed
                          ? "border-positive/30 text-positive"
                          : status === "failed"
                            ? "border-danger/30 text-danger"
                            : "border-warning/30 text-warning"
                      }`}
                    >
                      {status}
                    </span>
                  </div>

                  <ol className="mt-5 grid gap-0">
                    {steps.map((step, stepIndex) => (
                      <li key={step.label} className="flex gap-3">
                        <div className="flex flex-col items-center">
                          <span className={`flex size-6 flex-none items-center justify-center rounded-full border ${step.done ? "border-positive/40 text-positive" : "border-line text-subtle"}`}>
                            {step.done ? <Check className="size-3.5" strokeWidth={2} aria-hidden="true" /> : <CircleDashed className="size-3.5" strokeWidth={1.5} aria-hidden="true" />}
                          </span>
                          {stepIndex < steps.length - 1 ? <span className={`my-1 w-px flex-1 ${step.done ? "bg-positive/25" : "bg-line"}`} aria-hidden="true" /> : null}
                        </div>
                        <div className="min-w-0 pb-4">
                          <p className="text-sm text-ink">{step.label}</p>
                          <p className="mt-0.5 truncate font-mono text-[10px] text-subtle tnum">{step.detail}</p>
                        </div>
                      </li>
                    ))}
                  </ol>

                  <div className="mt-2 flex flex-wrap gap-3 border-t border-line pt-3 text-[11px]">
                    {mint ? (
                      <Link href={`/token/${mint}`} className="text-accent hover:text-accent-strong">
                        Fiche du token
                      </Link>
                    ) : null}
                    {txId ? (
                      <a
                        href={`https://solscan.io/tx/${txId}?cluster=devnet`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-muted hover:text-accent"
                      >
                        Transaction <ArrowUpRight className="size-3" aria-hidden="true" />
                      </a>
                    ) : null}
                    {mint ? (
                      <a
                        href={`https://solscan.io/token/${mint}?cluster=devnet`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-muted hover:text-accent"
                      >
                        Solscan Devnet <ArrowUpRight className="size-3" aria-hidden="true" />
                      </a>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        )}

        <p className="mt-6 rounded-lg border border-line bg-panel p-4 text-[11px] leading-relaxed text-subtle">
          Le cluster indiqué par les liens (Devnet) correspond au RPC actuellement configuré dans cette installation.
          Toute signature reste effectuée par votre wallet : cette page ne signe jamais à votre place.
        </p>
      </main>
    </SiteShell>
  );
}
