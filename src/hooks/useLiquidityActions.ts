"use client";

import { useCallback, useRef, useState } from "react";
import type { Transaction } from "@solana/web3.js";

import { rpcEndpoint } from "@/lib/clientRpc";
import { RAYDIUM_CPMM_PROGRAM_ID, WSOL_MINT } from "@/lib/constants";
import { confirmSignature } from "@/lib/confirmSignature";
import {
  assertPreparedTransaction,
  buildPoolConfirmMessage,
  validatePoolAmounts,
  type ExpectedPool,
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
const CPMM_PROGRAM = RAYDIUM_CPMM_PROGRAM_ID;
const POOL_FEE_ACCOUNT = "DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8";

/**
 * Orchestration liquidité : préparation serveur d'abord, confirmation sur les frais
 * réellement préparés, puis simulation, signature, envoi et historique (submitted → confirmed).
 */
export function useLiquidityActions(
  wallet: WalletLike,
  appendPool: (entry: Record<string, unknown>) => Promise<void>,
  updatePool: (key: string, patch: Record<string, unknown>) => Promise<void>,
) {
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [signature, setSignature] = useState("");
  const [poolFeeLamports, setPoolFeeLamports] = useState(150_000_000);

  const createPool = useCallback(
    async (input: CreatePoolInput) => {
      if (busyRef.current) return;
      busyRef.current = true;
      setBusy(true);
      setNotice(null);
      try {
        if (!wallet.address) {
          setNotice({ tone: "error", text: "Connectez votre wallet." });
          return;
        }

        const { Connection, PublicKey, Transaction } = await import("@solana/web3.js");
        const { getAssociatedTokenAddressSync } = await import("@solana/spl-token");
        const walletPub = new PublicKey(wallet.address);

        let mintPub: InstanceType<typeof PublicKey>;
        try {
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

        const connection = new Connection(rpcEndpoint(), "confirmed");
        const request = {
          wallet: wallet.address,
          mintA: mintPub.toBase58(),
          mintB: WSOL,
          amountA: input.amountA.trim(),
          amountB: input.amountB.trim(),
        };

        const baseExpected: ExpectedPool = {
          mintA: mintPub.toBase58(),
          mintB: WSOL,
          amountA: BigInt(request.amountA),
          amountB: BigInt(request.amountB),
          ataA: getAssociatedTokenAddressSync(mintPub, walletPub).toBase58(),
          ataB: getAssociatedTokenAddressSync(new PublicKey(WSOL), walletPub).toBase58(),
        };

        const send = async (
          encoded: string,
          expected?: ExpectedPool,
          onSent?: (signature: string) => Promise<void>,
          onConfirmed?: (signature: string, slot: number) => Promise<void>,
        ): Promise<string> => {
          const transaction = Transaction.from(Buffer.from(encoded, "base64"));
          assertPreparedTransaction(
            {
              feePayer: transaction.feePayer?.toBase58() ?? null,
              instructions: transaction.instructions.map((i) => ({
                programId: i.programId.toBase58(),
                keys: i.keys.map((k) => k.pubkey.toBase58()),
                data: new Uint8Array(i.data),
                metas: i.keys.map((k) => ({ isSigner: k.isSigner, isWritable: k.isWritable })),
              })),
            },
            wallet.address as string,
            expected,
          );
          const simulation = await simulateTransaction(connection, transaction);
          if (!simulation.ok) throw new Error(formatSimulation(simulation));
          const signed = await wallet.signTransaction(transaction);
          const sig = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 5 });
          if (onSent) await onSent(sig).catch(() => undefined);
          const status = await confirmSignature(connection, sig);
          if (onConfirmed) await onConfirmed(sig, status.slot).catch(() => undefined);
          return sig;
        };

        // 1) Préparation AVANT toute confirmation : les frais affichés sont ceux de la tx réelle.
        let response = await fetch("/api/pools/raydium/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request),
        });
        let payload = await response.json();

        if (payload?.needsAta && typeof payload.setupTransaction === "string") {
          setNotice({ tone: "info", text: "Création du compte token (ATA)…" });
          await send(payload.setupTransaction, { ...baseExpected, kind: "setup" });
          response = await fetch("/api/pools/raydium/prepare", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(request),
          });
          payload = await response.json();
        }

        if (!response.ok || !Array.isArray(payload.transactions) || payload.transactions.length === 0) {
          throw new Error(payload.error ?? "Préparation impossible.");
        }
        const actualFee =
          typeof payload.createPoolFee === "string" && Number(payload.createPoolFee) > 0
            ? Number(payload.createPoolFee)
            : input.poolFeeLamports;
        setPoolFeeLamports(actualFee);

        // Comptes CPMM attendus (PDA) calculés localement à partir de la config réellement utilisée.
        const programPub = new PublicKey(CPMM_PROGRAM);
        const sortedMints = [mintPub, new PublicKey(WSOL)].sort((a, b) => {
          const ba = a.toBuffer();
          const bb = b.toBuffer();
          for (let i = 0; i < 32; i += 1) {
            const diff = ba[i] - bb[i];
            if (diff !== 0) return diff;
          }
          return 0;
        });
        const configPub = payload.feeConfigId ? new PublicKey(String(payload.feeConfigId)) : null;
        const findPda = (seeds: (Uint8Array | string)[]) =>
          PublicKey.findProgramAddressSync(
            seeds.map((seed) => (typeof seed === "string" ? Buffer.from(seed, "utf8") : Buffer.from(seed))),
            programPub,
          )[0];
        const authority = findPda(["vault_and_lp_mint_auth_seed"]);
        const poolId =
          configPub != null
            ? findPda([
                Buffer.from("pool", "utf8"),
                configPub.toBuffer(),
                sortedMints[0].toBuffer(),
                sortedMints[1].toBuffer(),
              ])
            : null;
        const lpMint = poolId ? findPda([Buffer.from("pool_lp_mint", "utf8"), poolId.toBuffer()]) : null;
        const vaultOf = (mint: InstanceType<typeof PublicKey>) =>
          poolId ? findPda([Buffer.from("pool_vault", "utf8"), poolId.toBuffer(), mint.toBuffer()]) : null;
        const observationId = poolId ? findPda([Buffer.from("observation", "utf8"), poolId.toBuffer()]) : null;

        const expectedPool: ExpectedPool = {
          ...baseExpected,
          kind: "pool",
          ...(configPub ? { configId: configPub.toBase58() } : {}),
          ...(authority ? { authority: authority.toBase58() } : {}),
          ...(poolId ? { poolId: poolId.toBase58() } : {}),
          ...(lpMint ? { lpMint: lpMint.toBase58() } : {}),
          ...(vaultOf(sortedMints[0]) ? { vaultA: vaultOf(sortedMints[0])!.toBase58() } : {}),
          ...(vaultOf(sortedMints[1]) ? { vaultB: vaultOf(sortedMints[1])!.toBase58() } : {}),
          ...(observationId ? { observationId: observationId.toBase58() } : {}),
          ...(lpMint
            ? { userLpAccount: getAssociatedTokenAddressSync(lpMint, walletPub).toBase58() }
            : {}),
          poolFeeAccount: POOL_FEE_ACCOUNT,
        };

        // 2) Confirmation sur les coûts réellement préparés.
        if (
          !window.confirm(
            buildPoolConfirmMessage({
              mintA: mintPub.toBase58(),
              amountA: input.amountA,
              amountB: input.amountB,
              createFeeLamports: actualFee,
            }) + "\n\nHors frais réseau Solana.",
          )
        ) {
          return;
        }

        // 3) Signature et envoi, historique dès l'envoi puis confirmé.
        const sent: string[] = [];
        for (const encoded of payload.transactions as string[]) {
          sent.push(
            await send(
              encoded,
              expectedPool,
              async (sig) => {
                await appendPool({
                  txId: sig,
                  dex: "raydium-cpmm",
                  mintA: mintPub.toBase58(),
                  mintB: WSOL,
                  amountA: input.amountA,
                  amountB: input.amountB,
                  status: "submitted",
                  createdAt: new Date().toISOString(),
                });
              },
              async (sig, slot) => {
                await updatePool(sig, {
                  status: "confirmed",
                  confirmedAt: new Date().toISOString(),
                  slot,
                });
              },
            ),
          );
        }

        const primary = sent[sent.length - 1];
        setSignature(primary);
        setNotice({ tone: "success", text: `Pool Raydium CPMM créé · ${sent.length} transaction(s).` });
        try {
          await updatePool(primary, { signatures: sent, status: "confirmed" });
        } catch {
          try {
            await appendPool({
              txId: primary,
              dex: "raydium-cpmm",
              mintA: mintPub.toBase58(),
              mintB: WSOL,
              amountA: input.amountA,
              amountB: input.amountB,
              signatures: sent,
              status: "confirmed",
              createdAt: new Date().toISOString(),
            });
          } catch {
            setNotice({ tone: "error", text: `Pool créé (${primary}), historique local non écrit.` });
          }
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
    [wallet, appendPool, updatePool],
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
        await updatePool(result.signature, {
          status: "confirmed",
          verifiedAt: new Date().toISOString(),
          programs: result.programs,
        });
      } catch {
        try {
          await appendPool({
            txId: result.signature,
            dex: "verified",
            programs: result.programs,
            status: "confirmed",
            verifiedAt: new Date().toISOString(),
          });
        } catch {
          setNotice({ tone: "error", text: "Pool vérifié, mais l'historique local n'a pas pu être écrit." });
        }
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
  }, [wallet, signature, appendPool, updatePool]);

  return {
    busy,
    notice,
    setNotice,
    signature,
    setSignature,
    poolFeeLamports,
    setPoolFeeLamports,
    createPool,
    verifyAndReport: verifyAndRecord,
    verifyAndRecord,
  };
}
