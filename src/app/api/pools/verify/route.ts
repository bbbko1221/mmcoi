import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";

import { readJsonBounded } from "@/lib/bounded";
import { clusterFromRpcUrl, cpmmProgramForCluster } from "@/lib/cluster";
import { RAYDIUM_CPMM_DEVNET_PROGRAM_ID } from "@/lib/constants";
import { findCreatePoolInstruction, type DecodedInstructionLike } from "@/lib/poolVerify";

export const runtime = "nodejs";

const KNOWN_PROGRAMS: Record<string, string> = {
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C": "Raydium CPMM",
  [RAYDIUM_CPMM_DEVNET_PROGRAM_ID]: "Raydium CPMM Devnet",
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo": "Meteora DLMM",
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA": "Pump.fun AMM",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "Pump.fun",
};

/** Vérifie qu'une signature appartient au wallet et identifie précisément une création de pool. */
export async function POST(request: Request) {
  const parsed = await readJsonBounded<{ wallet?: unknown; signature?: unknown }>(request);
  if (!parsed.ok) {
    return NextResponse.json(
      { verified: false, error: parsed.error, code: "validation" },
      { status: parsed.status },
    );
  }
  const body = parsed.value;
  if (typeof body.wallet !== "string" || typeof body.signature !== "string") {
    return NextResponse.json(
      { verified: false, error: "Paramètres invalides.", code: "validation" },
      { status: 400 },
    );
  }
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(body.wallet);
  } catch {
    return NextResponse.json(
      { verified: false, error: "Wallet invalide.", code: "validation" },
      { status: 400 },
    );
  }

  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc) {
    return NextResponse.json(
      { verified: false, error: "SOLANA_RPC_URL non configuré.", code: "config" },
      { status: 500 },
    );
  }

  try {
    const connection = new Connection(rpc, "confirmed");
    const transaction = await connection.getParsedTransaction(body.signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (!transaction) {
      return NextResponse.json(
        { verified: false, error: "Transaction introuvable.", code: "provider" },
        { status: 404 },
      );
    }
    if (transaction.meta?.err) {
      return NextResponse.json(
        { verified: false, error: "La transaction a échoué on-chain.", code: "provider" },
        { status: 400 },
      );
    }

    // Le signataire est recherché explicitement (pas supposé en première position).
    const signerEntry = transaction.transaction.message.accountKeys.find(
      (key) => key.pubkey.equals(wallet) && key.signer,
    );
    if (!signerEntry) {
      return NextResponse.json(
        { verified: false, error: "Signature non signée par ce wallet.", code: "auth" },
        { status: 403 },
      );
    }

    const { message } = transaction.transaction;
    const invited = message.instructions
      .map((instruction) => KNOWN_PROGRAMS[instruction.programId.toBase58()])
      .filter((value): value is string => !!value);

    const identified = findCreatePoolInstruction(
      message.instructions as DecodedInstructionLike[],
      cpmmProgramForCluster(clusterFromRpcUrl(rpc) ?? "mainnet"),
    );
    if (!identified) {
      return NextResponse.json(
        {
          verified: false,
          error:
            invited.length > 0
              ? "Interaction avec un programme connu détectée, mais aucune création de pool identifiée."
              : "Aucune instruction de pool connue dans cette transaction.",
          code: "validation",
        },
        { status: 400 },
      );
    }

    return NextResponse.json({
      verified: true,
      signature: body.signature,
      operation: "raydium_create_pool",
      programs: [...new Set(invited)],
      mints: identified.mints,
      slot: transaction.slot,
      blockTime: transaction.blockTime,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Vérification impossible.";
    const invalid = /invalid|signature/i.test(message);
    // Ne jamais refléter le message SDK brut au client.
    return NextResponse.json(
      {
        verified: false,
        error: invalid ? "Signature invalide." : "Vérification impossible.",
        code: invalid ? "validation" : "provider",
      },
      { status: invalid ? 400 : 502 },
    );
  }
}
