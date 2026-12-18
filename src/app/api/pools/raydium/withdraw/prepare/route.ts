import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import BN from "bn.js";

import { readJsonBounded } from "@/lib/bounded";
import { clusterFromRpcUrl } from "@/lib/cluster";
import { apiError } from "@/lib/errors";
import { getAssociatedTokenAddressSync } from "@solana/spl-token";

export const runtime = "nodejs";

const MAX_SLIPPAGE_BPS = 1000; // 10 % maximum, borné côté serveur
const MIN_SLIPPAGE_BPS = 0;

type Body = {
  wallet?: unknown;
  poolId?: unknown;
  lpAmount?: unknown;
  slippageBps?: unknown;
};

/** Prépare un retrait CPMM : le serveur relit tout via RPC/SDK, le navigateur ne fournit que l'intention. */
export async function POST(request: Request) {
  const parsed = await readJsonBounded<Body>(request);
  if (!parsed.ok) return apiError(parsed.error, parsed.status, "validation");
  const body = parsed.value;
  if (typeof body.wallet !== "string" || typeof body.poolId !== "string") {
    return apiError("wallet et poolId sont requis.", 400, "validation");
  }
  const slippageBps = typeof body.slippageBps === "number" ? Math.round(body.slippageBps) : 100;
  if (!Number.isFinite(slippageBps) || slippageBps < MIN_SLIPPAGE_BPS || slippageBps > MAX_SLIPPAGE_BPS) {
    return apiError("Slippage hors limites (0–10 %).", 400, "validation");
  }
  if (body.lpAmount !== undefined && (typeof body.lpAmount !== "string" || !/^\d+$/.test(body.lpAmount))) {
    return apiError("lpAmount invalide.", 400, "validation");
  }

  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc) return apiError("SOLANA_RPC_URL non configuré.", 500, "config");

  let wallet: PublicKey;
  let poolId: PublicKey;
  try {
    wallet = new PublicKey(body.wallet);
    poolId = new PublicKey(body.poolId);
  } catch {
    return apiError("Adresse Solana invalide.", 400, "validation");
  }

  try {
    const sdk = await import("@raydium-io/raydium-sdk-v2");
    const { getAccount, getMint } = await import("@solana/spl-token");
    const { Transaction } = await import("@solana/web3.js");
    const cluster = clusterFromRpcUrl(rpc) ?? "mainnet";
    const connection = new Connection(rpc, "confirmed");
    const raydium = await sdk.Raydium.load({ connection, cluster, owner: wallet, disableLoadToken: true });

    const { poolInfo, poolKeys, rpcData } = await raydium.cpmm.getPoolInfoFromRpc(poolId.toBase58());
    const lpMintPub = new PublicKey(poolInfo.lpMint.address);
    const userLp = getAssociatedTokenAddressSync(lpMintPub, wallet);
    let account: Awaited<ReturnType<typeof getAccount>>;
    try {
      account = await getAccount(connection, userLp, "confirmed");
    } catch {
      return apiError(
        "Aucun compte de LP pour ce wallet sur ce pool : seules les LP détenues par le wallet connecté peuvent être retirées.",
        400,
        "validation",
      );
    }
    const lpMintInfo = await getMint(connection, lpMintPub, "confirmed");
    const fullLpAmount = new BN(account.amount.toString());

    // Montant : intention du client bornée par le solde réel lu on-chain.
    const requested = body.lpAmount ? new BN(body.lpAmount as string) : fullLpAmount;
    if (requested.isZero() || requested.gt(fullLpAmount)) {
      return apiError("Montant LP supérieur au solde réel ou nul.", 400, "validation");
    }
    // Pré-server : le SDK aura besoin du nom de mint pour les frais de transfert.
    if (poolInfo.mintA.programId !== undefined && poolInfo.mintB.programId !== undefined) {
      // rien à faire : getPoolInfoFromRpc a déjà relu les programmes
    } else {
      return apiError("Programmes de mint inconnus du pool.", 502, "provider");
    }

    const slippage = new sdk.Percent(new BN(10_000 - slippageBps), new BN(10_000));
    const { transaction } = await raydium.cpmm.withdrawLiquidity({
      poolInfo,
      poolKeys,
      lpAmount: requested,
      slippage,
      txVersion: sdk.TxVersion.LEGACY,
      feePayer: wallet,
    });
    const list = Array.isArray(transaction) ? transaction : [transaction];
    if (list.length !== 1) {
      return apiError("Le retrait doit produire une transaction unique.", 502, "provider");
    }
    const tx = list[0];
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    if (!tx.recentBlockhash) tx.recentBlockhash = blockhash;
    if (!tx.feePayer) tx.feePayer = wallet;

    // Montants minimaux décodés depuis l'instruction produite (aucune confiance
    // dans un retour frontend) pour la validation côté hook.
    const withdrawIx = tx.instructions.find(
      (i: { programId: PublicKey; data: Buffer }) =>
        i.programId.toBase58() === poolInfo.programId && i.data[0] === 183,
    );
    if (!withdrawIx || withdrawIx.data.length !== 32) {
      return apiError("Instruction de retrait inattendue dans la transaction préparée.", 502, "provider");
    }
    const readU64 = (offset: number) => new BN(Uint8Array.from(withdrawIx.data.subarray(offset, offset + 8)), "le");
    const amountMinA = readU64(16);
    const amountMinB = readU64(24);

    return NextResponse.json({
      cluster,
      poolId: poolId.toBase58(),
      cpmmProgramId: poolInfo.programId,
      lpMint: lpMintPub.toBase58(),
      lpDecimals: lpMintInfo.decimals,
      walletLpBalance: fullLpAmount.toString(),
      lpAmount: requested.toString(),
      amountMinA: amountMinA.toString(),
      amountMinB: amountMinB.toString(),
      slippageBps,
      userLpAccount: userLp.toBase58(),
      mintA: poolInfo.mintA.address,
      mintB: poolInfo.mintB.address,
      vaultA: poolKeys.vault.A,
      vaultB: poolKeys.vault.B,
      authority: poolKeys.authority,
      // Comptes utilisateur réellement placés dans l'instruction withdraw par le
      // SDK (ATA locale ou compte WSOL temporaire) — lus depuis la tx produite,
      // jamais devinés côté navigateur.
      userVaultA: withdrawIx.keys[4].pubkey.toBase58(),
      userVaultB: withdrawIx.keys[5].pubkey.toBase58(),
      reserves: { base: rpcData.baseReserve.toString(), quote: rpcData.quoteReserve.toString(), lp: rpcData.lpAmount.toString() },
      setupTransactions: [],
      transaction: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
    });
  } catch (error) {
    // Détail SDK conservé côté serveur (jamais reflété au client).
    const detail = error instanceof Error ? error.message : String(error);
    const extra =
      error && typeof error === "object"
        ? JSON.stringify({ name: (error as { name?: unknown }).name, keys: Object.keys(error) })
        : "";
    console.warn("[withdraw/prepare]", `${detail.slice(0, 300)} ${extra.slice(0, 300)}`);
    return apiError("Préparation du retrait impossible.", 502, "provider");
  }
}
