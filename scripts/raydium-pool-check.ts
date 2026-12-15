/**
 * Vérifie la construction d'un pool Raydium CPMM (token/SOL) sans signature wallet ni envoi.
 * Usage : npm run test:raydium-pool
 * Variables : SOLANA_RPC_URL (mainnet de préférence), RAYDIUM_MINT_A, RAYDIUM_AMOUNT_A, RAYDIUM_AMOUNT_B
 */
import "./load-env";

import { Connection, PublicKey } from "@solana/web3.js";

const WSOL = "So11111111111111111111111111111111111111112";

async function main() {
  const rpc = process.env.SOLANA_RPC_URL ?? "https://api.mainnet-beta.solana.com";
  const mintA = process.env.RAYDIUM_MINT_A ?? "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const amountA = process.env.RAYDIUM_AMOUNT_A ?? "1000000";
  const amountB = process.env.RAYDIUM_AMOUNT_B ?? "100000000";
  const owner = new PublicKey(process.env.RAYDIUM_OWNER ?? "EGQEMjBbJt4kRPG2izPY4kPyDyC7dCJdeSBoH4cmS8WL");

  const connection = new Connection(rpc, "confirmed");
  const sdk = await import("@raydium-io/raydium-sdk-v2");
  const { TOKEN_PROGRAM_ID, getAssociatedTokenAddress, createAssociatedTokenAccountInstruction } = await import(
    "@solana/spl-token"
  );
  const { Transaction } = await import("@solana/web3.js");
  const BN = (await import("bn.js")).default;

  console.log(`RPC: ${rpc}`);

  const mintAPub = new PublicKey(mintA);
  const ata = await getAssociatedTokenAddress(mintAPub, owner);
  const ataInfo = await connection.getAccountInfo(ata);
  if (!ataInfo) {
    const setup = new Transaction().add(createAssociatedTokenAccountInstruction(owner, ata, owner, mintAPub));
    setup.feePayer = owner;
    setup.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;
    const bytes = setup.serialize({ requireAllSignatures: false, verifySignatures: false });
    console.log(`ATA manquant: ${ata.toBase58()}`);
    console.log(`Transaction de création ATA construite: ${bytes.length} octets`);
    console.log("✅ Étape 1 (ATA) validée. Créez/financez l'ATA puis relancez pour l'étape 2.");
    return;
  }

  const raydium = await sdk.Raydium.load({ connection, owner, disableLoadToken: true });

  const configs = await raydium.api.getCpmmConfigs();
  if (!configs.length) throw new Error("Aucune configuration CPMM.");
  const feeConfig = configs[0];

  const mints = await connection.getMultipleParsedAccounts([new PublicKey(mintA), new PublicKey(WSOL)]);
  const decimalsOf = (entry: unknown): number | null => {
    const decimals = (entry as { data?: { parsed?: { info?: { decimals?: unknown } } } })?.data?.parsed?.info?.decimals;
    return typeof decimals === "number" ? decimals : null;
  };
  const decimalsA = decimalsOf(mints.value[0]);
  const decimalsB = decimalsOf(mints.value[1]);
  if (decimalsA === null || decimalsB === null) throw new Error("Décimales introuvables.");

  const { transaction } = await raydium.cpmm.createPool({
    programId: sdk.CREATE_CPMM_POOL_PROGRAM,
    poolFeeAccount: sdk.CREATE_CPMM_POOL_FEE_ACC,
    mintA: { address: mintA, decimals: decimalsA, programId: TOKEN_PROGRAM_ID.toBase58() },
    mintB: { address: WSOL, decimals: decimalsB, programId: TOKEN_PROGRAM_ID.toBase58() },
    mintAAmount: new BN(amountA),
    mintBAmount: new BN(amountB),
    startTime: new BN(0),
    feeConfig,
    associatedOnly: true,
    checkCreateATAOwner: true,
    ownerInfo: { useSOLBalance: true, feePayer: owner },
    txVersion: sdk.TxVersion.LEGACY,
  });

  const list = Array.isArray(transaction) ? transaction : [transaction];
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  for (const tx of list) {
    if (!tx.recentBlockhash) tx.recentBlockhash = blockhash;
    if (!tx.feePayer) tx.feePayer = owner;
  }
  const first = list[0].serialize({ requireAllSignatures: false, verifySignatures: false });
  console.log(`Config CPMM #${feeConfig.index} · frais de création: ${feeConfig.createPoolFee}`);
  console.log(`Mint A: ${mintA} (${decimalsA} déc.) · Mint B: ${WSOL} (${decimalsB} déc.)`);
  console.log(`Transactions: ${list.length} · taille tx[0]: ${first.length} octets`);
  console.log("✅ Pool Raydium CPMM construit (non signé, non envoyé).");
}

main().catch((error) => {
  console.error("❌ Échec:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
