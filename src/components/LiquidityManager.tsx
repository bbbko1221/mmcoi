"use client";

import { useState } from "react";

import { useLiquidityActions } from "@/hooks/useLiquidityActions";
import { useSolPrice } from "@/hooks/useSolPrice";
import { useSolanaWallet } from "@/hooks/useSolanaWallet";
import { useUserData } from "@/hooks/useUserData";
import {
  DEX_LINKS,
  LiquidityCreateForm,
  LiquidityVerifyForm,
  LiquidityWithdrawForm,
  PoolHistory,
} from "@/components/liquidity/PoolForms";
import { useWithdrawLiquidity } from "@/hooks/useWithdrawLiquidity";

export function LiquidityManager() {
  const [tab, setTab] = useState<"create" | "track" | "withdraw">("create");
  const [mintA, setMintA] = useState("");
  const [amountA, setAmountA] = useState("");
  const [amountB, setAmountB] = useState("");
  const wallet = useSolanaWallet();
  const userData = useUserData(wallet.address);
  const solUsd = useSolPrice();

  const actions = useLiquidityActions(
    { address: wallet.address, signTransaction: wallet.signTransaction },
    userData.appendPool,
    userData.updatePool,
  );
  const [withdrawPoolId, setWithdrawPoolId] = useState("");
  const [withdrawLpAmount, setWithdrawLpAmount] = useState("");
  const [withdrawSlippageBps, setWithdrawSlippageBps] = useState(100);
  const [withdrawLpBalance, setWithdrawLpBalance] = useState("");
  const [checkingLp, setCheckingLp] = useState(false);
  const [lpNotice, setLpNotice] = useState<{ tone: "info" | "error"; text: string } | null>(null);
  const withdraw = useWithdrawLiquidity(
    { address: wallet.address, signTransaction: wallet.signTransaction },
    userData.appendPool,
    userData.updatePool,
  );

  // Coins créés localement (historique complet) pour remplir le mint A en un clic,
  // étiquetés selon le wallet propriétaire et le programme (classique poolable /
  // Token-2022 Pump.fun refusé par la préparation actuelle).
  const ownMints = new Set(
    userData.data.createdTokens.map((t) => String(t.tokenAddress ?? "")).filter(Boolean),
  );
  // Pré-remplissage automatique : un seul clic sur un pool vérifie le solde LP
  // via l'API (lecture RPC) et remplit montant + slippage — aucune saisie manuelle.
  const checkLpBalance = async (poolId: string) => {
    if (!wallet.address || !poolId.trim()) {
      setLpNotice({ tone: "error", text: "Connectez le wallet et sélectionnez un pool." });
      return;
    }
    setWithdrawPoolId(poolId);
    setCheckingLp(true);
    setLpNotice(null);
    try {
      const res = await fetch("/api/pools/raydium/withdraw/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: wallet.address, poolId: poolId.trim(), slippageBps: withdrawSlippageBps }),
      });
      const data = (await res.json()) as { walletLpBalance?: string; lpAmount?: string; error?: string };
      if (!res.ok) throw new Error(data.error ?? "Solde LP illisible.");
      setWithdrawLpBalance(String(data.walletLpBalance ?? data.lpAmount ?? "0"));
      setWithdrawLpAmount(String(data.lpAmount ?? ""));
      setLpNotice({ tone: "info", text: "Solde LP trouvé : la transaction est prête à être signée." });
    } catch (error) {
      setWithdrawLpBalance("");
      setWithdrawLpAmount("");
      setLpNotice({ tone: "error", text: error instanceof Error ? error.message : "Solde LP illisible." });
    } finally {
      setCheckingLp(false);
    }
  };

  const mintOptions = userData.all.createdTokens.flatMap((t) => {
    const mint = String(t.tokenAddress ?? "");
    if (!mint) return [];
    const walletOf = typeof t.wallet === "string" ? t.wallet : "";
    const who = walletOf
      ? wallet.address
        ? ownMints.has(mint)
          ? "ce wallet"
          : "autre wallet"
        : "wallet enregistré"
      : "sans wallet";
    const isPumpfun = t.isPumpfun === true;
    return [
      {
        mint,
        isPumpfun,
        label: `${String(t.symbol ?? "?")} — ${String(t.name ?? mint)} · ${mint.slice(0, 6)}… · ${who} · ${
          isPumpfun ? "Token-2022" : "SPL classique"
        }`,
      },
    ];
  });

  return (
    <section className="card-surface rounded-2xl p-6">
      <div className="flex flex-wrap gap-2">
        {DEX_LINKS.map((item) => (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent-strong hover:text-ink"
          >
            {item.label} ↗
          </a>
        ))}
        <span className="ml-auto rounded-lg border border-line px-3 py-1.5 text-xs text-muted">
          SOL {solUsd ? `$${solUsd.toFixed(2)}` : "—"}
        </span>
      </div>

      <div role="tablist" aria-label="Liquidité" className="mt-6 flex gap-1 border-b border-line">
        {(["create", "withdraw", "track"] as const).map((value) => (
          <button
            key={value}
            role="tab"
            aria-selected={tab === value}
            type="button"
            onClick={() => setTab(value)}
            className={`relative -mb-px border-b px-4 py-2.5 text-sm transition ${
              tab === value ? "border-accent text-accent" : "border-transparent text-muted hover:text-ink"
            }`}
          >
            {value === "create" ? "Créer un pool" : value === "withdraw" ? "Retirer" : "Suivre / vérifier"}
          </button>
        ))}
      </div>

      {tab === "create" ? (
        <LiquidityCreateForm
          mintA={mintA}
          mintOptions={mintOptions}
          amountA={amountA}
          amountB={amountB}
          poolFeeLamports={actions.poolFeeLamports}
          solUsd={solUsd}
          busy={actions.busy}
          onMint={setMintA}
          onAmountA={setAmountA}
          onAmountB={setAmountB}
          onSubmit={() => void actions.createPool({ mintA, amountA, amountB, poolFeeLamports: actions.poolFeeLamports })}
        />
      ) : tab === "withdraw" ? (
        <LiquidityWithdrawForm
          poolId={withdrawPoolId}
          pools={userData.data.createdPools}
          onSelectPool={(id) => void checkLpBalance(id)}
          checkingLp={checkingLp}
          lpBalance={withdrawLpBalance}
          lpAmount={withdrawLpAmount}
          slippageBps={withdrawSlippageBps}
          busy={withdraw.busy}
          onPoolId={setWithdrawPoolId}
          onLpAmount={setWithdrawLpAmount}
          onSlippage={setWithdrawSlippageBps}
          onSubmit={() =>
            void withdraw.withdraw({
              poolId: withdrawPoolId,
              lpAmount: withdrawLpAmount,
              slippageBps: withdrawSlippageBps,
            })
          }
        />
      ) : (
        <LiquidityVerifyForm
          signature={actions.signature}
          busy={actions.busy}
          onSignature={actions.setSignature}
          onSubmit={() => void actions.verifyAndRecord()}
        />
      )}

      {actions.notice ? (
        <p
          role={actions.notice.tone === "error" ? "alert" : "status"}
          className={`mt-4 text-xs ${actions.notice.tone === "error" ? "text-danger" : "text-accent"}`}
        >
          {actions.notice.text}
        </p>
      ) : null}
      {lpNotice ? (
        <p
          role={lpNotice.tone === "error" ? "alert" : "status"}
          className={`mt-2 text-xs ${lpNotice.tone === "error" ? "text-danger" : "text-accent"}`}
        >
          {lpNotice.text}
        </p>
      ) : null}
      {withdraw.notice ? (
        <p
          role={withdraw.notice.tone === "error" ? "alert" : "status"}
          className={`mt-2 text-xs ${withdraw.notice.tone === "error" ? "text-danger" : "text-accent"}`}
        >
          {withdraw.notice.text}
        </p>
      ) : null}

      <p className="mt-4 rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-[11px] leading-relaxed text-amber-200">
        Après la création d&apos;un pool, verrouillez la liquidité (LP Lock) avant toute promotion :
        sans verrouillage, les jetons LP restent dans votre wallet et le pool est retirable.{" "}
        <a href="https://raydium.io/liquidity/lock/" target="_blank" rel="noreferrer" className="underline">
          Ouvrir Raydium LP Lock ↗
        </a>
      </p>

      <PoolHistory
        pools={userData.data.createdPools}
        onRemove={(txId) => {
          if (window.confirm("Retirer ce pool de l'historique local ?")) void userData.removePool(txId);
        }}
      />
    </section>
  );
}
