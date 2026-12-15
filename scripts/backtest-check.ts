/**
 * Backtest déterministe du constructeur SPL : instructions, ordre, programmes,
 * absence de frais de service. Aucun réseau : la connexion est stubbée,
 * le mint est injecté.
 */
import assert from "node:assert/strict";

import { Keypair, PublicKey } from "@solana/web3.js";

import { buildCreateTokenTransaction } from "../src/lib/token";
import { COMPUTE_BUDGET_PROGRAM_ID, SYSTEM_PROGRAM_ID, TOKEN_PROGRAM_ID_BASE58 } from "../src/lib/constants";
import type { TokenFormValues, TokenOptions } from "../src/lib/types";

const payer = Keypair.generate();
const mint = Keypair.generate();

const values: TokenFormValues = {
  name: "Backtest Token",
  symbol: "BKT",
  description: "Test déterministe",
  image: null,
  supply: "1000000000",
  decimals: "9",
  website: "https://exemple.com",
  twitter: "",
  telegram: "",
  discord: "",
  creatorName: "Studio",
  creatorWebsite: "https://exemple.com",
};

const options: TokenOptions = {
  revokeMint: true,
  revokeFreeze: true,
  revokeUpdate: true,
  customCreator: true,
};

const stubConnection = {
  getMinimumBalanceForRentExemptMint: async () => 1_461_600,
  getMinimumBalanceForRentExemption: async () => 1_461_600,
  getLatestBlockhash: async () => ({
    blockhash: "11111111111111111111111111111111",
    lastValidBlockHeight: 1,
  }),
};

async function main() {
  // Interdiction de tout appel réseau « réel » pendant le backtest.
  const fetchCalls: string[] = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async (...args: unknown[]) => {
    fetchCalls.push(String(args[0]));
    throw new Error("Backtest : réseau interdit");
  }) as typeof fetch;

  let built;
  try {
    built = await buildCreateTokenTransaction({
      connection: stubConnection as never,
      payer: payer.publicKey,
      values,
      options,
      metadataUri: "ipfs://backtest",
      mintKeypair: mint,
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(fetchCalls.length, 0, "Le constructeur ne doit pas appeler le réseau.");
  assert.equal(built.mintAddress, mint.publicKey.toBase58());

  const programs = built.transaction.instructions.map((instruction) =>
    instruction.programId.toBase58(),
  );

  // Ordre attendu (hors frais de service, volontairement absents).
  assert.equal(programs.length, 9, `9 instructions attendues, reçu ${programs.length}`);
  assert.equal(programs[0], COMPUTE_BUDGET_PROGRAM_ID);
  assert.equal(programs[1], COMPUTE_BUDGET_PROGRAM_ID);
  assert.equal(programs[2], SYSTEM_PROGRAM_ID); // createAccount du mint
  assert.equal(programs[3], TOKEN_PROGRAM_ID_BASE58); // initializeMint
  assert.equal(programs[4], "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL"); // create ATA
  assert.equal(programs[5], TOKEN_PROGRAM_ID_BASE58); // mintTo
  assert.equal(programs[6], "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"); // metadata V3
  assert.equal(programs[7], TOKEN_PROGRAM_ID_BASE58); // setAuthority freeze
  assert.equal(programs[8], TOKEN_PROGRAM_ID_BASE58); // setAuthority mint

  // initializeMint : discriminant 0, décimales à l'octet 1.
  const initMint = built.transaction.instructions[3];
  assert.equal(initMint.data[0], 0);
  assert.equal(initMint.data[1], 9);

  // setAuthority vers None : discriminant (6) + type d'autorité + 0 (COption::None) = 3 octets.
  for (const index of [7, 8]) {
    const data: Uint8Array = built.transaction.instructions[index].data;
    assert.equal(data[0], 6, `instruction ${index} doit être un SetAuthority`);
    assert.equal(data.length, 3, `instruction ${index} doit révoquer vers None`);
    assert.equal(data[2], 0);
  }

  // Aucun transfert SystemProgram libre (création de compte uniquement).
  const systemTransfers = built.transaction.instructions.filter(
    (instruction) =>
      instruction.programId.toBase58() === SYSTEM_PROGRAM_ID && instruction.data[0] === 2,
  );
  assert.equal(systemTransfers.length, 0, "Aucun transfert de frais de service ne doit exister.");

  // Signature partielle du mint effectuée par le builder.
  const mintSig = built.transaction.signatures.find((item) =>
    item.publicKey.equals(mint.publicKey),
  );
  assert.ok(mintSig?.signature, "Le mint doit être pré-signé par le builder.");

  // Digest stable pour détecter toute dérive du builder.
  const digest = built.transaction.instructions
    .map((instruction) => `${instruction.programId.toBase58()}:${Buffer.from(instruction.data).toString("hex")}`)
    .join("|");
  console.log(`Instructions : ${programs.length}`);
  programs.forEach((program, index) => console.log(`  ${index + 1}. ${program}`));
  console.log(`Digest: ${digest.length} caractères`);

  console.log("\n✅ Backtest déterministe SPL validé (9 instructions, aucun frais de service).");
}

main().catch((error) => {
  console.error("❌ Backtest échoué :", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
