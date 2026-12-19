"use client";

import { useCallback, useRef, useState } from "react";
import { Transaction } from "@solana/web3.js";

import { confirmSignature, signatureFailureStatus } from "@/lib/confirmSignature";
import { assertTransactionMessageUnchanged } from "@/lib/liquidityTx";
import { formatSimulation, refreshTransactionBlockhash, simulateTransaction } from "@/lib/simulate";
import { assertPreparedWithdraw, type ExpectedWithdraw } from "@/lib/withdrawTx";

export type WithdrawNotice = { tone: "info" | "success" | "error"; text: string };

type WalletLike = {
  address: string | null;
  signTransaction: <T extends Transaction>(transaction: T) => Promise<T>;
};

export type WithdrawInput = {
  poolId: string;
  lpAmount: string;
  slippageBps: number;
};

type PreparePayload = {
  cluster?: string;
  cpmmProgramId?: string;
  lpMint?: string;
  lpAmount?: string;
  amountMinA?: string;
  amountMinB?: string;
  walletLpBalance?: string;
  userLpAccount?: string;
  userVaultA?: string;
  userVaultB?: string;
  mintA?: string;
  mintB?: string;
  vaultA?: string;
  vaultB?: string;
  authority?: string;
  transaction?: string;
  error?: string;
};

/**
 * Orchestration du retrait CPMM : préparation serveur (solde LP et montants relus
 * via RPC), validation dédiée, simulation, signature Phantom, revalidation
 * post-signature, comparaison intégrale du message, envoi, confirmation et
 * historique (submitted → confirmed / failed / unknown).
 */
export function useWithdrawLiquidity(
  wallet: WalletLike,
  appendPool: (entry: Record<string, unknown>) => Promise<void>,
  updatePool: (key: string, patch: Record<string, unknown>) => Promise<void>,
) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<WithdrawNotice | null>(null);
  const [signature, setSignature] = useState("");

  const withdraw = useCallback(
    async (input: WithdrawInput) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      setSignature("");
      try {
        if (!wallet.address) {
          setNotice({ tone: "error", text: "Connectez votre wallet." });
          return;
        }
        const { Connection, PublicKey, Transaction } = await import("@solana/web3.js");
        const { rpcEndpoint } = await import("@/lib/clientRpc");
        const connection = new Connection(rpcEndpoint(), "confirmed");

        // 1) Préparation serveur : aucune confiance dans les valeurs du navigateur
        //    autres que l'intention (poolId, montant LP, slippage).
        const response = await fetch("/api/pools/raydium/withdraw/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            wallet: wallet.address,
            poolId: input.poolId.trim(),
            lpAmount: input.lpAmount.trim() || undefined,
            slippageBps: input.slippageBps,
          }),
        });
        const payload = (await response.json()) as PreparePayload;
        if (!response.ok || typeof payload.transaction !== "string") {
          throw new Error(payload.error ?? "Préparation du retrait impossible.");
        }
        const required = [
          "cpmmProgramId", "lpMint", "lpAmount", "amountMinA", "amountMinB",
          "userLpAccount", "mintA", "mintB", "vaultA", "vaultB", "authority",
          "userVaultA", "userVaultB",
        ] as const;
        for (const key of required) {
          if (typeof payload[key] !== "string" || !payload[key]) {
            throw new Error(`Préparation incomplète (${key} manquant).`);
          }
        }

        const expected: ExpectedWithdraw = {
          wallet: wallet.address,
          poolId: input.poolId.trim(),
          lpMint: String(payload.lpMint),
          mintA: String(payload.mintA),
          mintB: String(payload.mintB),
          vaultA: String(payload.vaultA),
          vaultB: String(payload.vaultB),
          authority: String(payload.authority),
          userLpAccount: String(payload.userLpAccount),
          userVaultA: String(payload.userVaultA),
          userVaultB: String(payload.userVaultB),
          lpAmount: BigInt(String(payload.lpAmount)),
          amountMinA: BigInt(String(payload.amountMinA)),
          amountMinB: BigInt(String(payload.amountMinB)),
        };
        const tx = Transaction.from(Buffer.from(payload.transaction, "base64"));
        const toLike = (t: Transaction) => ({
          feePayer: t.feePayer?.toBase58() ?? null,
          instructions: t.instructions.map((i) => ({
            programId: i.programId.toBase58(),
            keys: i.keys.map((k) => k.pubkey.toBase58()),
            data: new Uint8Array(i.data),
            metas: i.keys.map((k) => ({ isSigner: k.isSigner, isWritable: k.isWritable })),
          })),
        });
        // 2) Validation stricte + simulation AVANT signature wallet.
        assertPreparedWithdraw(toLike(tx), expected);
        const simulation = await simulateTransaction(connection, tx);
        if (!simulation.ok) throw new Error(formatSimulation(simulation));

        // 3) Blockhash frais juste avant Phantom. On capture le message validé
        //    sous forme d'OCTETS (copie indépendante) : signTransaction peut muter
        //    l'objet Transaction en place, donc comparer deux serializeMessage()
        //    sur le MÊME objet après signature donnait une fausse différence.
        await refreshTransactionBlockhash(connection, tx);
        const validatedMessageBytes = new Uint8Array(tx.serializeMessage());
        assertPreparedWithdraw(toLike(tx), expected);
        const signed = await wallet.signTransaction(tx);
        assertPreparedWithdraw(toLike(signed), expected);
        assertTransactionMessageUnchanged(validatedMessageBytes, new Uint8Array(signed.serializeMessage()), {
          allowBlockhashRefresh: true,
        });
        const payerSignature = signed.signatures.find((entry) =>
          entry.publicKey.equals(new PublicKey(wallet.address as string)),
        )?.signature;
        if (!payerSignature) throw new Error("Signature du payeur absente après signature wallet.");

        // 4) Envoi, historique submitted, confirmation.
        const sig = await connection.sendRawTransaction(signed.serialize(), {
          skipPreflight: false,
          maxRetries: 5,
        });
        setSignature(sig);
        try {
          await appendPool({
            txId: sig,
            wallet: wallet.address,
            dex: "raydium-cpmm-withdraw",
            poolId: input.poolId.trim(),
            status: "submitted",
            createdAt: new Date().toISOString(),
          });
        } catch {
          setNotice({ tone: "error", text: "Retrait envoyé, mais l'historique local n'a pas pu être écrit." });
        }
        try {
          const status = await confirmSignature(connection, sig);
          await updatePool(sig, {
            status: "confirmed",
            confirmedAt: new Date().toISOString(),
            slot: status.slot,
          }).catch(() => undefined);
          setNotice({
            tone: "success",
            text: `Liquidité retirée · LP brûlés ${String(payload.lpAmount)} · min. reçu ${String(payload.amountMinA)} / ${String(payload.amountMinB)} · tx ${sig}`,
          });
        } catch (error) {
          await updatePool(sig, {
            status: signatureFailureStatus(error),
            statusCheckedAt: new Date().toISOString(),
          }).catch(() => undefined);
          throw error;
        }
      } catch (error) {
        setNotice({
          tone: "error",
          text: error instanceof Error ? error.message : "Retrait impossible.",
        });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [wallet, appendPool, updatePool],
  );

  return { busy, notice, setNotice, signature, withdraw };
}
