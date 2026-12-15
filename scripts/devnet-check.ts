/**
 * Test Devnet de bout en bout : construit la transaction avec LE MÊME code que l'UI,
 * la signe avec un wallet éphémère financé par le faucet, l'envoie et vérifie la chaîne.
 *
 *   cp .env.example .env.local
 *   # SOLANA_RPC_URL=https://api.devnet.solana.com
 *   npm run test:devnet
 *
 * Aucune clé privée réelle n'est requise : le wallet est généré pour le test.
 */
import "./load-env";

import {
  ACCOUNT_SIZE,
  TOKEN_PROGRAM_ID,
  getAccount,
  getMint,
} from "@solana/spl-token";
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey } from "@solana/web3.js";

import { buildCreateTokenTransaction } from "../src/lib/token";
import { confirmSignature } from "../src/lib/confirmSignature";
import type { TokenFormValues, TokenOptions } from "../src/lib/types";

void ACCOUNT_SIZE; // garde la dépendance explicite aux helpers SPL utilisés par l'UI

function requireEnv(name: string, fallback?: string): string {
  const value = process.env[name]?.trim() || fallback;
  if (!value) throw new Error(`${name} doit être défini dans .env.local`);
  return value;
}

async function main() {
  const buildOnly = process.argv.includes("--build-only");
  const rpcUrl = requireEnv("SOLANA_RPC_URL", "https://api.devnet.solana.com");

  const looksLikeMainnet = /mainnet/i.test(rpcUrl);
  if (looksLikeMainnet && process.env.ALLOW_MAINNET_TEST !== "true") {
    throw new Error(
      "SOLANA_RPC_URL pointe vers Mainnet. Ce script envoie une vraie transaction. " +
        "Utilisez un RPC Devnet, ou définissez ALLOW_MAINNET_TEST=true si vous êtes certain.",
    );
  }

  const connection = new Connection(rpcUrl, "confirmed");

  const version = await connection.getVersion();
  console.log(`RPC OK · ${rpcUrl} · solana-core ${version["solana-core"]}`);

  const secretJson = process.env.TEST_SECRET_KEY_JSON?.trim();
  const payer = secretJson
    ? Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secretJson)))
    : Keypair.generate();

  if (!buildOnly) {
    let balance = await connection.getBalance(payer.publicKey);
    if (balance < LAMPORTS_PER_SOL) {
      try {
        const airdropSignature = await connection.requestAirdrop(payer.publicKey, 2 * LAMPORTS_PER_SOL);
        const latest = await connection.getLatestBlockhash("confirmed");
        await connection.confirmTransaction(
          { signature: airdropSignature, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight },
          "confirmed",
        );
        balance = await connection.getBalance(payer.publicKey);
      } catch (error) {
        throw new Error(
          "Airdrop RPC indisponible (Devnet a fermé le faucet RPC). " +
            "Obtenez du SOL sur https://faucet.solana.com puis définissez TEST_SECRET_KEY_JSON " +
            `avec le tableau de 64 octets de votre clé. Détail: ${error instanceof Error ? error.message : error}`,
        );
      }
    }
    console.log(`Wallet de test : ${payer.publicKey.toBase58()} · ${balance / LAMPORTS_PER_SOL} SOL`);
    if (balance < LAMPORTS_PER_SOL) throw new Error("Solde insuffisant pour le test.");
  } else {
    console.log(`Wallet de test (non financé, mode build-only) : ${payer.publicKey.toBase58()}`);
  }

  const values: TokenFormValues = {
    name: "Studio Test Token",
    symbol: "STT",
    description: "Token de vérification généré par le test Devnet.",
    image: null,
    supply: "1000000000",
    decimals: "9",
    website: "",
    twitter: "",
    telegram: "",
    discord: "",
    creatorName: "",
    creatorWebsite: "",
  };
  const options: TokenOptions = {
    revokeMint: true,
    revokeFreeze: true,
    revokeUpdate: true,
    customCreator: false,
  };

  const built = await buildCreateTokenTransaction({
    connection,
    payer: payer.publicKey,
    values,
    options,
    metadataUri: process.env.TEST_METADATA_URI ?? "https://example.invalid/token.json",
  });

  console.log(`Instructions : ${built.transaction.instructions.length}`);
  built.transaction.instructions.forEach((instruction, index) => {
    console.log(`  ${index + 1}. ${instruction.programId.toBase58()} · ${instruction.data.length} octets`);
  });

  if (!built.transaction.recentBlockhash || !built.transaction.feePayer) {
    throw new Error("Transaction incomplète : blockhash ou fee payer manquant.");
  }
  const metadataInstruction = built.transaction.instructions.find((instruction) =>
    instruction.programId.equals(new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s")),
  );
  if (!metadataInstruction) throw new Error("Instruction de métadonnées Metaplex absente.");
  if (options.revokeMint) {
    const hasMintRevoke = built.transaction.instructions.some(
      (instruction) => instruction.data[0] === 6 && (instruction.data.length === 3 || instruction.data.length === 35),
    );
    if (!hasMintRevoke) throw new Error("Révocation de l'autorité de mint absente.");
  }

  if (buildOnly) {
    console.log("\n✅ Transaction construite et validée structuralement (non envoyée).");
    return;
  }

  built.transaction.partialSign(payer);
  const signature = await connection.sendRawTransaction(built.transaction.serialize(), {
    skipPreflight: false,
    maxRetries: 5,
  });
  // Polling de statut uniquement (pas de WebSocket requis).
  await confirmSignature(connection, signature);

  const mintPublicKey = new PublicKey(built.mintAddress);
  const mint = await getMint(connection, mintPublicKey, "confirmed", TOKEN_PROGRAM_ID);
  const supplyCheck = mint.supply === BigInt(values.supply) * 10n ** BigInt(mint.decimals);
  const authoritiesCheck = mint.mintAuthority === null && mint.freezeAuthority === null;

  console.log(`\nSignature : ${signature}`);
  console.log(`Mint      : ${built.mintAddress}`);
  console.log(`Explorateur : https://explorer.solana.com/tx/${signature}?cluster=devnet`);
  console.log(`Décimales : ${mint.decimals} (attendu ${values.decimals})`);
  console.log(`Offre     : ${mint.supply.toString()} (cohérent: ${supplyCheck})`);
  console.log(`Autorités révoquées : ${authoritiesCheck}`);
  console.log("Frais : réseau Solana uniquement (aucun frais de service)");

  // Le ATA du payer doit contenir l'offre frappée.
  const { getAssociatedTokenAddress } = await import("@solana/spl-token");
  const ata = await getAssociatedTokenAddress(mintPublicKey, payer.publicKey);
  const tokenAccount = await getAccount(connection, ata, "confirmed", TOKEN_PROGRAM_ID);
  console.log(`ATA solde : ${tokenAccount.amount.toString()} (cohérent: ${tokenAccount.amount === mint.supply})`);

  if (!supplyCheck || !authoritiesCheck || tokenAccount.amount !== mint.supply) {
    throw new Error("Vérification on-chain échouée.");
  }
  console.log("\n✅ Devnet OK : la transaction générée est valide.");
}

main().catch((error) => {
  console.error("❌ Test Devnet échoué :", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
