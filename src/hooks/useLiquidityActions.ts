"use client";

import { useCallback, useRef, useState } from "react";
import type { Transaction } from "@solana/web3.js";

import { rpcEndpoint } from "@/lib/clientRpc";
import { WSOL_MINT } from "@/lib/constants";
import { confirmSignature } from "@/lib/confirmSignature";
import {
  assertPreparedTransaction,
  buildPoolConfirmMessage,
  validatePoolAmounts,
} from "@/lib/liquidityTx";
import { formatSimulation, simulateTransaction } from "@/lib/simulate";

export type Notice = { tone: "info" | "success" | "error"; text: string };

type WalletLike = {
  address: string | null;
  signTransaction: <T extends Transaction>(transaction: T) => Promise<T>;
};

export type CreatePoolInput = {
  mintA: string;
  amountA: string;
  amountB: string;
  poolFeeLamports: number;
};

const WSOL = WSOL_MINT;

/** Orchestration des actions de liquidité : préparation, simulation, signature, confirmation, historique. */
export function useLiquidityActions(wallet: WalletLike, appendPool: (entry: Record<string, unknown>) => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [signature, setSignature] = useState("");
  const [poolFeeLamports, setPoolFeeLamports] = useState(150_000_000);

  const createPool = useCallback(
    async (input: CreatePoolInput) => {
      if (busyRef.current) return;
      setNotice(null);
      if (!wallet.address) {
        setNotice({ tone: "error", text: "Connectez votre wallet." });
        return;
      }
      let mintPub: InstanceType<typeof import("@solana/web3.js").PublicKey>;
      try {
        const { PublicKey } = await import("@solana/web3.js");
        mintPub = new PublicKey(input.mintA.trim());
      } catch {
        setNotice({ tone: "error", text: "Adresse du mint A invalide." });
        return;
      }
      const amountProblem = validatePoolAmounts(input.amountA, input.amountB);
      if (amountProblem) {
        setNotice({ tone: "error", text: amountProblem });
        return;
      }

      if (
        !window.confirm(
          buildPoolConfirmMessage({
            mintA: mintPub.toBase58(),
            amountA: input.amountA,
            amountB: input.amountB,
            createFeeLamports: input.poolFeeLamports,
          }),
        )
      ) {
        return;
      }

      busyRef.current = true;
      setBusy(true);
      try {
        const { Connection, PublicKey, Transaction } = await import("@solana/web3.js");
        const { getAssociatedTokenAddressSync } = await import("@solana/spl-token");
        const connection = new Connection(rpcEndpoint(), "confirmed");
        const request = {
          wallet: wallet.address,
          mintA: mintPub.toBase58(),
          mintB: WSOL,
          amountA: input.amountA.trim(),
          amountB: input.amountB.trim(),
        };

        const expectedPool = {
          mintA: mintPub.toBase58(),
          mintB: WSOL,
          amountA: BigInt(request.amountA),
          amountB: BigInt(request.amountB),
          ataA: getAssociatedTokenAddressSync(mintPub, new PublicKey(wallet.address as string)).toBase58(),
          ataB: getAssociatedTokenAddressSync(new PublicKey(WSOL), new PublicKey(wallet.address as string)).toBase58(),
        };

        const send = async (
          encoded: string,
          expected?: typeof expectedPool,
          onSent?: (signature: string) => Promise<void>,
        ): Promise<string> => {
          const transaction = Transaction.from(Buffer.from(encoded, "base64"));
          assertPreparedTransaction(
            {
              feePayer: transaction.feePayer?.toBase58() ?? null,
              instructions: transaction.instructions.map((i) => ({
                programId: i.programId.toBase58(),
                keys: i.keys.map((k) => k.pubkey.toBase58()),
                data: new Uint8Array(i.data),
              })),
            },
            wallet.address as string,
            expected,
          );
          const simulation = await simulateTransaction(connection, transaction);
          if (!simulation.ok) throw new Error(formatSimulation(simulation));
          const signed = await wallet.signTransaction(transaction);
          const sig = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 5 });
          // Trace locale dès l'envoi : un timeout de confirmation ne perd plus la preuve.
          if (onSent) await onSent(sig).catch(() => undefined);
          await confirmSignature(connection, sig);
          return sig;
        };

        let response = await fetch("/api/pools/raydium/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request),
        });
        let payload = await response.json();

        if (payload?.needsAta && typeof payload.setupTransaction === "string") {
          setNotice({ tone: "info", text: "Création du compte token (ATA)…" });
          await send(payload.setupTransaction);
          response = await fetch("/api/pools/raydium/prepare", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(request),
          });
          payload = await response.json();
        }

        if (!response.ok || !Array.isArray(payload.transactions)) {
          throw new Error(payload.error ?? "Préparation impossible.");
        }
        if (typeof payload.createPoolFee === "string") {
          setPoolFeeLamports(Number(payload.createPoolFee) || 0);
        }

        const sent: string[] = [];
        for (const encoded of payload.transactions as string[]) {
          sent.push(
            await send(encoded, expectedPool, async (sig) => {
              await appendPool({
                txId: sig,
                dex: "raydium-cpmm",
                mintA: mintPub.toBase58(),
                mintB: WSOL,
                amountA: input.amountA,
                amountB: input.amountB,
                createdAt: new Date().toISOString(),
              });
            }),
          );
        }

        const primary = sent[sent.length - 1];
        setSignature(primary);
        setNotice({ tone: "success", text: `Pool Raydium CPMM créé · ${sent.length} transaction(s).` });
        try {
          await appendPool({
            txId: primary,
            dex: "raydium-cpmm",
            mintA: mintPub.toBase58(),
            mintB: WSOL,
            amountA: input.amountA,
            amountB: input.amountB,
            signatures: sent,
            createdAt: new Date().toISOString(),
          });
        } catch {
          setNotice({ tone: "error", text: `Pool créé (${primary}), historique local non écrit.` });
        }
      } catch (error) {
        setNotice({
          tone: "error",
          text: error instanceof Error ? error.message : "Création du pool impossible.",
        });
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [wallet, appendPool],
  );

  const verifyAndRecord = useCallback(async () => {
    if (busyRef.current) return;
    if (!wallet.address || !signature.trim()) {
      setNotice({ tone: "error", text: "Connectez le wallet et saisissez une signature." });
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/pools/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: wallet.address, signature: signature.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.verified) throw new Error(result.error ?? "Vérification échouée.");
      setSignature("");
      setNotice({
        tone: "success",
        text: `Pool vérifié · ${(result.programs as string[]).join(", ") || "programme inconnu"}`,
      });
      try {
        await appendPool({
          txId: result.signature,
          dex: "verified",
          programs: result.programs,
          verifiedAt: new Date().toISOString(),
        });
      } catch {
        setNotice({ tone: "error", text: "Pool vérifié, mais l'historique local n'a pas pu être écrit." });
      }
    } catch (error) {
      setNotice({
        tone: "error",
        text: error instanceof Error ? error.message : "Vérification impossible.",
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [wallet, signature, appendPool]);

  return {
    busy,
    notice,
    setNotice,
    signature,
    setSignature,
    poolFeeLamports,
    setPoolFeeLamports,
    createPool,
    verifyAndRecord,
  };
}
