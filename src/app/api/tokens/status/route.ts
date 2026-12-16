import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";

import { apiError } from "@/lib/errors";
import { readMint } from "@/lib/mintRead";

export const runtime = "nodejs";

/** État on-chain d'un mint : décimales, offre, autorités. Lecture seule. */
export async function GET(request: Request) {
  const mint = new URL(request.url).searchParams.get("mint") ?? "";
  try {
    new PublicKey(mint);
  } catch {
    return apiError("Mint invalide.", 400, "validation");
  }
  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc) return apiError("RPC non configuré.", 500, "config");

  try {
    const connection = new Connection(rpc, "confirmed");
    // Pump.fun émet sous Token-2022 : readMint essaie les deux programmes.
    const { info, tokenProgram } = await readMint(connection, new PublicKey(mint));
    return NextResponse.json({
      mint,
      decimals: info.decimals,
      supply: info.supply.toString(),
      mintAuthority: info.mintAuthority?.toBase58() ?? null,
      freezeAuthority: info.freezeAuthority?.toBase58() ?? null,
      tokenProgram,
    });
  } catch {
    return apiError("Lecture du mint impossible.", 502, "provider");
  }
}
