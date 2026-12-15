"use client";

import { useState } from "react";

import { useSolanaWallet } from "@/hooks/useSolanaWallet";
import { useUserData } from "@/hooks/useUserData";

type Status = {
  decimals?: number;
  supply?: string;
  mintAuthority?: string | null;
  freezeAuthority?: string | null;
  error?: string;
};

function short(value: string, size = 8): string {
  return value.length > size * 2 ? `${value.slice(0, size)}…${value.slice(-size)}` : value;
}

function StatusBadge({ status }: { status: unknown }) {
  const value = typeof status === "string" ? status : "";
  const styles: Record<string, { label: string; cls: string }> = {
    submitted: { label: "envoyée", cls: "border-amber-400/40 bg-amber-400/10 text-amber-200" },
    confirmed: { label: "confirmée", cls: "border-accent/40 bg-accent/10 text-accent" },
    failed: { label: "échouée", cls: "border-danger/40 bg-danger/10 text-danger" },
    unknown: { label: "statut inconnu", cls: "border-line text-muted" },
  };
  const item = styles[value] ?? { label: "hérité", cls: "border-line text-muted" };
  return <span className={`rounded border px-1.5 py-0.5 text-[10px] ${item.cls}`}>{item.label}</span>;
}

export function Portfolio() {
  const wallet = useSolanaWallet();
  const { data, loading, error, all, unassigned, removeToken, removePool, claimToken, claimPool } =
    useUserData(wallet.address);
  const [statuses, setStatuses] = useState<Record<string, Status>>({});
  const [busy, setBusy] = useState(false);

  async function check(mint: string) {
    setBusy(true);
    try {
      const response = await fetch(`/api/tokens/status?mint=${encodeURIComponent(mint)}`);
      const status = (await response.json()) as Status;
      setStatuses((current) => ({ ...current, [mint]: status }));
    } catch (cause) {
      setStatuses((current) => ({
        ...current,
        [mint]: { error: cause instanceof Error ? cause.message : "Vérification impossible." },
      }));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card-surface rounded-2xl p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Portefeuille &amp; historique</h2>
          <p className="text-xs text-muted">
            {wallet.address
              ? `Connecté : ${short(wallet.address, 6)} · ${data.createdTokens.length} tokens · ${data.createdPools.length} pools`
              : "Connectez votre wallet pour voir ses tokens et pools."}
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost text-xs"
          onClick={() => void (wallet.address ? wallet.disconnect() : wallet.connect())}
          disabled={wallet.connecting}
        >
          {wallet.address ? "Déconnecter" : wallet.connecting ? "Connexion…" : "Connecter"}
        </button>
      </div>
      {wallet.error ? <p className="mt-3 text-xs text-danger">{wallet.error}</p> : null}
      {wallet.switchHint ? (
        <p className="mt-3 rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-xs leading-relaxed text-amber-200">
          {wallet.switchHint}
        </p>
      ) : null}
      {error ? <p className="mt-3 text-xs text-danger">{error}</p> : null}

      <div className="mt-5 flex flex-wrap gap-3 text-xs text-muted">
        <span className="rounded border border-line px-2 py-1">Total local : {all.createdTokens.length} tokens</span>
        <span className="rounded border border-line px-2 py-1">Historique : ./data/tokens.json</span>
        <span className="rounded border border-line px-2 py-1">Filtre : wallet connecté</span>
      </div>

      <h3 className="mt-6 text-sm font-semibold">Tokens créés</h3>
      {loading ? <p className="mt-3 text-sm text-muted">Chargement…</p> : null}
      {!loading && !error && data.createdTokens.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Aucun token enregistré pour ce wallet.</p>
      ) : null}
      <div className="mt-3 grid gap-3">
        {data.createdTokens.map((token, index) => {
          const mint = String(token.tokenAddress ?? "");
          const status = statuses[mint];
          return (
            <article key={`${mint}-${index}`} className="rounded-xl border border-line bg-canvas/40 p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">
                    {String(token.name ?? "Token")} <span className="font-mono text-accent">${String(token.symbol ?? "")}</span>{" "}
                    <StatusBadge status={token.status} />
                  </p>
                  <p className="break-all font-mono text-[11px] text-muted">{mint}</p>
                  <p className="mt-1 text-[11px] text-muted">
                    {String(token.creationDate ?? token.createdAt ?? "")}
                    {token.isPumpfun ? " · Pump.fun" : ""}
                    {token.source ? ` · ${String(token.source)}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={() => void check(mint)}>
                    Vérifier on-chain
                  </button>
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    onClick={() => void navigator.clipboard.writeText(mint)}
                  >
                    Copier
                  </button>
                  <button
                    type="button"
                    className="btn-ghost text-xs"
                    title="Retirer de l'historique local"
                    onClick={() => {
                      if (window.confirm("Retirer ce token de l'historique local ?")) void removeToken(mint);
                    }}
                  >
                    Retirer
                  </button>
                  <a
                    href={`https://explorer.solana.com/address/${mint}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn-ghost text-xs"
                  >
                    Explorer ↗
                  </a>
                </div>
              </div>
              {status ? (
                <div className="mt-3 grid gap-1 border-t border-line pt-3 text-[11px]">
                  {status.error ? (
                    <p className="text-danger">{status.error}</p>
                  ) : (
                    <>
                      <p>Décimales : <span className="font-mono">{status.decimals}</span></p>
                      <p>Offre : <span className="font-mono">{status.supply}</span></p>
                      <p>
                        Autorité mint : <span className="font-mono">{status.mintAuthority ? short(status.mintAuthority) : "révoquée"}</span>
                        {" · "} freeze : <span className="font-mono">{status.freezeAuthority ? short(status.freezeAuthority) : "révoquée"}</span>
                      </p>
                    </>
                  )}
                </div>
              ) : null}
              {token.txId ? (
                <a
                  className="mt-2 inline-block text-[11px] text-accent hover:underline"
                  href={`https://solscan.io/tx/${String(token.txId)}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Transaction {short(String(token.txId), 6)} ↗
                </a>
              ) : null}
            </article>
          );
        })}
      </div>

      <h3 className="mt-7 text-sm font-semibold">Pools créés / vérifiés</h3>
      {!error && data.createdPools.length === 0 ? (
        <p className="mt-3 text-sm text-muted">Aucun pool enregistré pour ce wallet.</p>
      ) : (
        <div className="mt-3 grid gap-3">
          {data.createdPools.map((pool, index) => (
            <article key={`${String(pool.txId)}-${index}`} className="rounded-xl border border-line bg-canvas/40 p-4">
              <p className="text-sm font-semibold">
                {String(pool.dex ?? "pool")} <StatusBadge status={pool.status} />
              </p>
              <p className="mt-1 text-[11px]">
                {String(pool.lpLocked) === "true" ? (
                  <span className="rounded bg-accent/15 px-1.5 py-0.5 text-accent">LP verrouillée</span>
                ) : (
                  <span className="rounded bg-danger/15 px-1.5 py-0.5 text-danger">LP non verrouillée</span>
                )}
              </p>
              <p className="break-all font-mono text-[11px] text-muted">{String(pool.txId ?? "")}</p>
              <a
                className="mt-2 inline-block text-[11px] text-accent hover:underline"
                href={`https://solscan.io/tx/${String(pool.txId ?? "")}`}
                target="_blank"
                rel="noreferrer"
              >
                Voir la transaction ↗
              </a>
              <button
                type="button"
                className="btn-ghost ml-3 text-[11px]"
                onClick={() => {
                  if (window.confirm("Retirer ce pool de l'historique local ?")) {
                    void removePool(String(pool.txId ?? ""));
                  }
                }}
              >
                Retirer
              </button>
            </article>
          ))}
        </div>
      )}

      {wallet.address && (unassigned.createdTokens.length > 0 || unassigned.createdPools.length > 0) ? (
        <div className="mt-7">
          <h3 className="text-sm font-semibold">Non attribué</h3>
          <p className="mt-1 text-xs text-muted">
            Entrées héritées sans wallet. Attribuez-les explicitement à ce wallet si elles vous appartiennent.
          </p>
          <div className="mt-3 grid gap-3">
            {unassigned.createdTokens.map((token, index) => (
              <article key={`claim-token-${index}`} className="rounded-xl border border-dashed border-line bg-canvas/40 p-4">
                <p className="text-sm font-semibold">
                  {String(token.name ?? "Token")} <span className="font-mono text-accent">${String(token.symbol ?? "")}</span>
                </p>
                <p className="break-all font-mono text-[11px] text-muted">{String(token.tokenAddress ?? "")}</p>
                <button
                  type="button"
                  className="btn-primary mt-3 text-xs"
                  onClick={() => void claimToken(String(token.tokenAddress ?? token.txId ?? ""))}
                >
                  Attribuer à ce wallet
                </button>
              </article>
            ))}
            {unassigned.createdPools.map((pool, index) => (
              <article key={`claim-pool-${index}`} className="rounded-xl border border-dashed border-line bg-canvas/40 p-4">
                <p className="text-sm font-semibold">{String(pool.dex ?? "pool")}</p>
                <p className="break-all font-mono text-[11px] text-muted">{String(pool.txId ?? "")}</p>
                <button
                  type="button"
                  className="btn-primary mt-3 text-xs"
                  onClick={() => void claimPool(String(pool.txId ?? ""))}
                >
                  Attribuer à ce wallet
                </button>
              </article>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
