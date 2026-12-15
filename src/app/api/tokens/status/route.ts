import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";
import { getMint } from "@solana/spl-token";

export const runtime = "nodejs";

/** État on-chain d'un mint : décimales, offre, autorités. Lecture seule. */
export async function GET(request: Request) {
  const mint = new URL(request.url).searchParams.get("mint") ?? "";
  try {
    new PublicKey(mint);
  } catch {
    return NextResponse.json({ error: "Mint invalide." }, { status: 400 });
  }
  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc) return NextResponse.json({ error: "RPC non configuré." }, { status: 500 });

  try {
    const connection = new Connection(rpc, "confirmed");
    const info = await getMint(connection, new PublicKey(mint), "confirmed");
    return NextResponse.json({
      mint,
      decimals: info.decimals,
      supply: info.supply.toString(),
      mintAuthority: info.mintAuthority?.toBase58() ?? null,
      freezeAuthority: info.freezeAuthority?.toBase58() ?? null,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message.slice(0, 200) : "Lecture impossible." },
      { status: 502 },
    );
  }
}
