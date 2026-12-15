import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";

export const runtime = "nodejs";

const KNOWN_PROGRAMS: Record<string, string> = {
  "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C": "Raydium CPMM",
  "LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo": "Meteora DLMM",
  "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA": "Pump.fun AMM",
  "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P": "Pump.fun",
};

/** Vérifie qu'une signature appartient au wallet et identifie le programme de pool. */
export async function POST(request: Request) {
  let body: { wallet?: unknown; signature?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }
  if (typeof body.wallet !== "string" || typeof body.signature !== "string") {
    return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  }
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(body.wallet);
  } catch {
    return NextResponse.json({ error: "Wallet invalide." }, { status: 400 });
  }

  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc) return NextResponse.json({ error: "SOLANA_RPC_URL non configuré." }, { status: 500 });

  try {
    const connection = new Connection(rpc, "confirmed");
    const transaction = await connection.getParsedTransaction(body.signature, {
      commitment: "confirmed",
      maxSupportedTransactionVersion: 0,
    });
    if (!transaction) return NextResponse.json({ verified: false, error: "Transaction introuvable." }, { status: 404 });
    if (transaction.meta?.err) {
      return NextResponse.json({ verified: false, error: "La transaction a échoué on-chain." }, { status: 400 });
    }

    const signer = transaction.transaction.message.accountKeys[0]?.pubkey;
    if (!signer?.equals(wallet)) {
      return NextResponse.json({ verified: false, error: "Signature non signée par ce wallet." }, { status: 403 });
    }

    const { message } = transaction.transaction;
    const invited = message.instructions
      .map((instruction) => KNOWN_PROGRAMS[instruction.programId.toBase58()])
      .filter((value): value is string => !!value);

    if (invited.length === 0) {
      return NextResponse.json(
        { verified: false, error: "Aucune instruction de pool connue dans cette transaction." },
        { status: 400 },
      );
    }

    return NextResponse.json({
      verified: true,
      signature: body.signature,
      programs: [...new Set(invited)],
      slot: transaction.slot,
      blockTime: transaction.blockTime,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Vérification impossible.";
    const invalid = /invalid|signature/i.test(message);
    return NextResponse.json(
      { verified: false, error: message },
      { status: invalid ? 400 : 502 },
    );
  }
}
