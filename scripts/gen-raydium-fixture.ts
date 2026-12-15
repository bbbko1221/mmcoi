import "./load-env";
import { writeFileSync } from "node:fs";

import { Connection, PublicKey } from "@solana/web3.js";

const WSOL = "So11111111111111111111111111111111111111112";

async function main() {
  const rpc = process.env.SOLANA_MAINNET_RPC_URL ?? process.env.SOLANA_RPC_URL ?? "";
  const owner = new PublicKey(process.env.RAYDIUM_OWNER ?? "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j");
  const mintA = process.env.RAYDIUM_MINT_A ?? "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const connection = new Connection(rpc, "confirmed");
  const sdk = await import("@raydium-io/raydium-sdk-v2");
  const { TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync } = await import("@solana/spl-token");
  const BN = (await import("bn.js")).default;
  const raydium = await sdk.Raydium.load({ connection, owner, disableLoadToken: true });
  const configs = await raydium.api.getCpmmConfigs();
  const { transaction } = await raydium.cpmm.createPool({
    programId: sdk.CREATE_CPMM_POOL_PROGRAM,
    poolFeeAccount: sdk.CREATE_CPMM_POOL_FEE_ACC,
    mintA: { address: mintA, decimals: 5, programId: TOKEN_PROGRAM_ID.toBase58() },
    mintB: { address: WSOL, decimals: 9, programId: TOKEN_PROGRAM_ID.toBase58() },
    mintAAmount: new BN("1000000"),
    mintBAmount: new BN("10000000"),
    startTime: new BN(0),
    feeConfig: configs[0],
    associatedOnly: true,
    checkCreateATAOwner: true,
    ownerInfo: { useSOLBalance: true, feePayer: owner },
    txVersion: sdk.TxVersion.LEGACY,
  });
  const tx = Array.isArray(transaction) ? transaction[0] : transaction;
  if (!tx.feePayer) tx.feePayer = owner;
  tx.recentBlockhash = (await connection.getLatestBlockhash("confirmed")).blockhash;

  const programPub = new PublicKey(sdk.CREATE_CPMM_POOL_PROGRAM);
  const sortedMints = [new PublicKey(mintA), new PublicKey(WSOL)].sort((a, b) => Buffer.compare(Buffer.from(a.toBuffer()), Buffer.from(b.toBuffer())));
  const configPub = new PublicKey(configs[0].id);
  const findPda = (seeds: (Uint8Array | string)[]) =>
    PublicKey.findProgramAddressSync(seeds.map((s) => (typeof s === "string" ? Buffer.from(s, "utf8") : Buffer.from(s))), programPub)[0];
  const authority = findPda(["vault_and_lp_mint_auth_seed"]);
  const poolId = findPda([Buffer.from("pool", "utf8"), configPub.toBuffer(), sortedMints[0].toBuffer(), sortedMints[1].toBuffer()]);
  const lpMint = findPda([Buffer.from("pool_lp_mint", "utf8"), poolId.toBuffer()]);
  const vaultOf = (mint: PublicKey) => findPda([Buffer.from("pool_vault", "utf8"), poolId.toBuffer(), mint.toBuffer()]);
  const observationId = findPda([Buffer.from("observation", "utf8"), poolId.toBuffer()]);

  const fixture = {
    description: "Transaction Raydium CPMM réelle produite par @raydium-io/raydium-sdk-v2 (non signée, non envoyée).",
    txBase64: Buffer.from(tx.serialize({ requireAllSignatures: false, verifySignatures: false })).toString("base64"),
    owner: owner.toBase58(),
    mintA,
    mintB: WSOL,
    amountA: "1000000",
    amountB: "10000000",
    ataA: getAssociatedTokenAddressSync(new PublicKey(mintA), owner).toBase58(),
    ataB: getAssociatedTokenAddressSync(new PublicKey(WSOL), owner).toBase58(),
    configId: configPub.toBase58(),
    authority: authority.toBase58(),
    poolId: poolId.toBase58(),
    lpMint: lpMint.toBase58(),
    vaultA: vaultOf(sortedMints[0]).toBase58(),
    vaultB: vaultOf(sortedMints[1]).toBase58(),
    observationId: observationId.toBase58(),
    userLpAccount: getAssociatedTokenAddressSync(lpMint, owner).toBase58(),
    poolFeeAccount: sdk.CREATE_CPMM_POOL_FEE_ACC.toBase58(),
  };
  writeFileSync("tests/fixtures/raydium-pool.json", JSON.stringify(fixture, null, 2) + "\n", "utf8");
  console.log(`fixture écrite: ${tx.instructions.length} instructions, ataA=${fixture.ataA}`);
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exitCode = 1; });
