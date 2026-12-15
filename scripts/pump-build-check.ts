/** Vérification structurelle du constructeur Pump.fun, sans signature wallet ni envoi. */
import "./load-env";
import { Keypair, Connection, LAMPORTS_PER_SOL } from "@solana/web3.js";

import { buildPumpCopyTransaction } from "../src/lib/pump";

async function main() {
  const rpc = process.env.PUMP_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const connection = new Connection(rpc, "confirmed");
  const payer = Keypair.generate().publicKey;

  const built = await buildPumpCopyTransaction({
    connection,
    payer,
    name: "Studio Copy Test",
    symbol: "SCT",
    uri: "https://example.invalid/token.json",
    devBuyLamports: Math.floor(0.05 * LAMPORTS_PER_SOL),
  });

  if (!built.transaction.recentBlockhash || !built.transaction.feePayer) {
    throw new Error("Transaction Pump.fun incomplète.");
  }
  if (built.transaction.instructions.length === 0) throw new Error("Aucune instruction Pump.fun.");
  const signedByMint = built.transaction.signatures.some(
    (item) => item.publicKey.toBase58() === built.mintAddress && item.signature !== null,
  );
  if (!signedByMint) throw new Error("Signature partielle du mint absente.");

  console.log(`RPC: ${rpc}`);
  console.log(`Mint: ${built.mintAddress}`);
  console.log(`Instructions: ${built.transaction.instructions.length}`);
  console.log(`Jetons estimés (dev buy): ${built.tokenAmount}`);
  console.log("✅ Constructeur Pump.fun validé structuralement (non envoyé).");
}

main().catch((error) => {
  console.error("❌ Échec:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
