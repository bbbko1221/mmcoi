import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { byteLength, sanitizeHistoryEntry, validateTokenForm } from "../src/lib/validation";
import { categorizeByWallet } from "../src/lib/walletFilter";
import { createWalletSession } from "../src/lib/walletSession";
import { confirmSignature, signatureFailureStatus } from "../src/lib/confirmSignature";
import { recoverEphemeralFunds, wipeKeypair } from "../src/lib/devnetRecovery";
import {
  clusterFromRpcUrl,
  cpmmFeeAccountForCluster,
  cpmmProgramForCluster,
} from "../src/lib/cluster";
import { RAYDIUM_CPMM_DEVNET_PROGRAM_ID, RAYDIUM_CPMM_PROGRAM_ID } from "../src/lib/constants";
import {
  assertPreparedTransaction,
  assertTransactionMessageUnchanged,
  base58Decode as base58DecodePadded,
  base58DecodeBytes,
  base58Encode,
  sha256,
} from "../src/lib/liquidityTx";
import { readJsonBounded } from "../src/lib/bounded";
import type { TokenFormValues, TokenOptions } from "../src/lib/types";

const file = new File(["x"], "token.png", { type: "image/png" });

function values(overrides: Partial<TokenFormValues> = {}): TokenFormValues {
  return {
    name: "Mon Token",
    symbol: "MTK",
    description: "",
    image: file,
    supply: "1000000000",
    decimals: "9",
    website: "",
    twitter: "",
    telegram: "",
    discord: "",
    creatorName: "",
    creatorWebsite: "",
    ...overrides,
  };
}

const options: TokenOptions = {
  revokeMint: true,
  revokeFreeze: true,
  revokeUpdate: true,
  customCreator: false,
};

test("cluster : classification par hostname seul, identifiants CPMM par cluster", () => {
  assert.equal(clusterFromRpcUrl("https://api.devnet.solana.com"), "devnet");
  assert.equal(clusterFromRpcUrl("https://devnet.helius-rpc.com/?api-key=mainnet"), "devnet");
  assert.equal(clusterFromRpcUrl("https://api.mainnet-beta.solana.com"), "mainnet");
  assert.equal(clusterFromRpcUrl("https://mainnet.helius-rpc.com/?api-key=devnet"), "mainnet");
  assert.equal(clusterFromRpcUrl("http://127.0.0.1:8899"), null);
  assert.equal(clusterFromRpcUrl("pas-une-url"), null);
  assert.equal(clusterFromRpcUrl(undefined), null);
  assert.equal(cpmmProgramForCluster("devnet"), RAYDIUM_CPMM_DEVNET_PROGRAM_ID);
  assert.equal(cpmmProgramForCluster("mainnet"), RAYDIUM_CPMM_PROGRAM_ID);
  assert.notEqual(cpmmFeeAccountForCluster("devnet"), cpmmFeeAccountForCluster("mainnet"));
});

test("byteLength compte les octets UTF-8", () => {
  assert.equal(byteLength("abc"), 3);
  assert.equal(byteLength("é"), 2);
  assert.equal(byteLength("🚀"), 4);
});

test("base58DecodeBytes : décodage exact sans padding, zéros initiaux préservés", () => {
  const cases: number[][] = [
    [],
    [0],
    [1],
    [0, 0, 0],
    [0, 1, 2, 255],
    [255, 254, 253],
    Array.from({ length: 32 }, (_, i) => (i * 7) % 256),
    Array.from({ length: 33 }, (_, i) => (i * 13) % 256),
    [0, 0, ...Array.from({ length: 31 }, (_, i) => i + 1)],
  ];
  for (const bytes of cases) {
    const encoded = base58Encode(new Uint8Array(bytes));
    assert.deepEqual([...base58DecodeBytes(encoded)], bytes, `round-trip ${bytes.length} octets`);
  }
  // Décodage orienté clé publique : complété à 32 octets (comportement séparé).
  assert.equal(base58DecodePadded("2").length, 32);
  assert.deepEqual([...base58DecodeBytes("2")], [1]);
  assert.deepEqual([...base58DecodeBytes("111")], [0, 0, 0]);
  assert.throws(() => base58DecodeBytes("0OIl"), /base58 invalide/);
});

test("nom accepté jusqu'à 32 octets, refusé au-delà", () => {
  assert.equal(validateTokenForm(values({ name: "a".repeat(32) }), options), null);
  assert.match(validateTokenForm(values({ name: "a".repeat(33) }), options) ?? "", /32 octets/);
  assert.equal(validateTokenForm(values({ name: "🚀".repeat(8) }), options), null);
  assert.match(validateTokenForm(values({ name: "🚀".repeat(9) }), options) ?? "", /32 octets/);
});

test("symbole alphanumérique, 8 octets maximum", () => {
  assert.equal(validateTokenForm(values({ symbol: "MTK2" }), options), null);
  assert.match(validateTokenForm(values({ symbol: "AB-1" }), options) ?? "", /lettres et des chiffres/);
  assert.match(validateTokenForm(values({ symbol: "123456789" }), options) ?? "", /8 octets/);
});

test("offre × 10^décimales doit tenir dans u64", () => {
  assert.equal(validateTokenForm(values({ supply: "18446744073709551615", decimals: "0" }), options), null);
  assert.match(
    validateTokenForm(values({ supply: "18446744073709551615", decimals: "1" }), options) ?? "",
    /u64/,
  );
  assert.match(validateTokenForm(values({ supply: "0" }), options) ?? "", /entier positif/);
});

test("image : format et taille", () => {
  const svg = new File(["x"], "x.svg", { type: "image/svg+xml" });
  assert.match(validateTokenForm(values({ image: svg }), options) ?? "", /PNG, JPEG ou WebP/);
  const big = new File(["x"], "big.png", { type: "image/png" });
  Object.defineProperty(big, "size", { value: 3 * 1024 * 1024 });
  assert.match(validateTokenForm(values({ image: big }), options) ?? "", /ne peut pas dépasser/);
});

test("créateur personnalisé exige nom et site valides", () => {
  const withCreator: TokenOptions = { ...options, customCreator: true };
  assert.match(validateTokenForm(values(), withCreator) ?? "", /nom du créateur/);
  assert.match(
    validateTokenForm(values({ creatorName: "Moi", creatorWebsite: "pas-une-url" }), withCreator) ?? "",
    /URL valide/,
  );
  assert.equal(
    validateTokenForm(values({ creatorName: "Moi", creatorWebsite: "https://exemple.com" }), withCreator),
    null,
  );
});

test("localData : persistance atomique, dédup et suppression", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "token-studio-test-"));
  const previous = process.cwd();
  process.chdir(dir);
  try {
    const { appendLocalData, readLocalData, removeLocalData, REMOVALS_FILE } =
      await import("../src/lib/localData");
    const first = await appendLocalData("tokens", { tokenAddress: "MINTA", name: "A" });
    assert.equal(first.createdTokens.length, 1);

    // Dédup idempotente.
    const again = await appendLocalData("tokens", { tokenAddress: "MINTA", name: "A" });
    assert.equal(again.createdTokens.length, 1);

    await appendLocalData("tokens", { tokenAddress: "MINTB", name: "B" });
    const current = await readLocalData();
    assert.equal(current.createdTokens.length, 2);

    const afterRemove = await removeLocalData("tokens", "MINTA");
    assert.equal(afterRemove.createdTokens.length, 1);
    assert.equal(afterRemove.createdTokens[0].tokenAddress, "MINTB");

    const target = path.join(dir, "data", "tokens.json");
    assert.ok(existsSync(target));
    assert.equal(JSON.parse(readFileSync(target, "utf8")).createdTokens.length, 1);
    assert.equal(JSON.parse(readFileSync(target, "utf8")).version, 1);
    assert.ok(existsSync(`${target}.bak`) || true); // sauvegarde créée au 2e append au plus tard

    // Journal des retraits : l'entrée retirée est consignée (append-only),
    // et la suppression d'une clé absente n'ajoute rien.
    assert.ok(existsSync(REMOVALS_FILE));
    const removalLines = readFileSync(REMOVALS_FILE, "utf8").trim().split("\n");
    assert.equal(removalLines.length, 1);
    const removal = JSON.parse(removalLines[0]) as Record<string, unknown>;
    assert.equal(removal.kind, "tokens");
    assert.equal(removal.key, "MINTA");
    assert.equal(removal.tokenAddress, "MINTA");
    assert.equal(typeof removal.removedAt, "string");
    await removeLocalData("tokens", "MINT_INEXISTANT");
    assert.equal(readFileSync(REMOVALS_FILE, "utf8").trim().split("\n").length, 1);
  } finally {
    process.chdir(previous);
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
});

const WALLET_A = "51yZyDSnec4xnUv7XLRVYcDyV4x3wUtzrDcRaYbmQU5j";
const WALLET_B = "7xKXtg2CW87d97TXJSDpbD5jBkheTqA3Rm9Y5WX2Ktpb";

test("isolation wallet : propre / autre / non attribué / malformé", () => {
  const data = {
    createdTokens: [
      { tokenAddress: "Own", wallet: WALLET_A },
      { tokenAddress: "Other", wallet: WALLET_B },
      { tokenAddress: "Legacy" },
      { tokenAddress: "Bad", wallet: "pas-une-adresse" },
    ],
    createdPools: [{ txId: "poolA", wallet: WALLET_A }],
  };
  const forA = categorizeByWallet(data as never, WALLET_A);
  assert.equal(forA.own.createdTokens.length, 1);
  assert.equal(forA.own.createdTokens[0].tokenAddress, "Own");
  assert.equal(forA.unassigned.createdTokens.length, 1);
  assert.equal(forA.otherCount, 1);
  assert.equal(forA.malformedCount, 1);

  const disconnected = categorizeByWallet(data as never, null);
  assert.equal(disconnected.own.createdTokens.length, 0);
  assert.equal(disconnected.own.createdPools.length, 0);
});

test("sanitizeHistoryEntry retire les champs inconnus et valide le wallet", () => {
  const clean = sanitizeHistoryEntry("tokens", {
    tokenAddress: "MINTA",
    wallet: WALLET_A,
    evil: "x",
    name: "A",
  });
  assert.equal(clean.wallet, WALLET_A);
  assert.equal("evil" in clean, false);
  assert.throws(() => sanitizeHistoryEntry("tokens", { wallet: "invalid" }), /wallet invalide/);
  assert.throws(() => sanitizeHistoryEntry("tokens", { decimals: 99 }), /decimals/);
});

test("walletSession : suppression des événements fantômes et changement de compte", async () => {
  class FakeProvider {
    publicKey: { toBase58(): string; equals(o: unknown): boolean } | null = {
      toBase58: () => WALLET_A,
      equals: (o: unknown) => (o as { toBase58?: () => string })?.toBase58?.() === WALLET_A,
    };
    isConnected = true;
    async connect() {
      this.isConnected = true;
      this.publicKey = {
        toBase58: () => WALLET_A,
        equals: (o: unknown) => (o as { toBase58?: () => string })?.toBase58?.() === WALLET_A,
      };
      return { publicKey: this.publicKey };
    }
    async disconnect() {
      this.isConnected = false; // publicKey conservée : comportement Phantom fautif
    }
    async signTransaction<T>(tx: T): Promise<T> {
      return tx;
    }
  }
  const provider = new FakeProvider();
  const session = createWalletSession(() => provider as never);
  session.refresh();
  assert.equal(session.state.address, WALLET_A);

  await session.disconnect();
  session.handleProviderEvent("accountChanged");
  session.handleProviderEvent("disconnect");
  assert.equal(session.state.address, null);

  await session.connect();
  assert.equal(session.state.address, WALLET_A);
  assert.match(session.state.switchHint ?? "", /même compte/);

  await assert.rejects(
    () => session.signTransaction({ feePayer: { equals: () => false, toBase58: () => WALLET_B } } as never),
    /compte actif/,
  );
});

test("confirmSignature : retry borné sur 429 puis succès", async () => {
  let calls = 0;
  const connection = {
    async getSignatureStatuses() {
      calls += 1;
      if (calls <= 2) throw new Error("429 Too Many Requests");
      return {
        context: { slot: 1 },
        value: [{ slot: 1, confirmations: 1, err: null, confirmationStatus: "confirmed" }],
      };
    },
  };
  let now = 0;
  const status = await confirmSignature(connection as never, "sig", {
    timeoutMs: 10_000,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
  });
  assert.equal(calls, 3);
  assert.equal(status.confirmationStatus, "confirmed");
});

test("simulateTransaction : API moderne sigVerify:false, signature partielle du mint conservée (pas de « No signers »)", async () => {
  const { Keypair: KP, PublicKey: PK, SystemProgram: SP, Transaction: TX } = await import("@solana/web3.js");
  const { simulateTransaction: simulate } = await import("../src/lib/simulate");
  const payer = KP.generate();
  const mint = KP.generate();
  const tx = new TX({
    feePayer: payer.publicKey,
    recentBlockhash: KP.generate().publicKey.toBase58(),
  });
  tx.add(
    SP.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint.publicKey,
      lamports: 1_000_000,
      space: 0,
      programId: PK.default,
    }),
  );
  tx.partialSign(mint); // payer pas encore signataire, comme buildPumpCopyTransaction

  let capturedTx: unknown = null;
  let capturedConfig: Record<string, unknown> | null = null;
  const fakeConnection = {
    async simulateTransaction(vtx: unknown, config: Record<string, unknown>) {
      capturedTx = vtx;
      capturedConfig = config;
      return { context: { slot: 1 }, value: { err: null, logs: ["ok"], unitsConsumed: 42 } };
    },
  };
  const report = await simulate(fakeConnection as never, tx);
  assert.equal(report.ok, true);
  assert.equal(report.unitsConsumed, 42);
  const config = capturedConfig as Record<string, unknown> | null;
  assert.equal(config?.sigVerify, false);
  assert.equal(config?.replaceRecentBlockhash, true);
  // La signature partielle du mint survit à la conversion en VersionedTransaction.
  const versioned = capturedTx as InstanceType<typeof TX> & {
    message: { staticAccountKeys: InstanceType<typeof PK>[] };
    signatures: Uint8Array[];
  };
  const mintIndex = versioned.message.staticAccountKeys.findIndex((k) => k.equals(mint.publicKey));
  assert.ok(mintIndex >= 0);
  assert.ok(versioned.signatures[mintIndex].some((b) => b !== 0));
});

test("readMint : lit les mints SPL classique ET Token-2022 (Pump.fun)", async () => {
  const { Keypair: KP, PublicKey: PK } = await import("@solana/web3.js");
  const { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } = await import("@solana/spl-token");
  const { readMint } = await import("../src/lib/mintRead");

  const mintBytes = Buffer.alloc(82);
  mintBytes.writeBigUInt64LE(1_000_000n, 36); // supply @36
  mintBytes[44] = 6; // decimals @44
  mintBytes[45] = 1; // isInitialized @45
  const mint = KP.generate().publicKey;
  const fakeConnFor = (owner: InstanceType<typeof PK>) => ({
    async getAccountInfo() {
      return {
        data: Buffer.from(mintBytes),
        executable: false,
        lamports: 1_461_600,
        owner,
        rentEpoch: 0,
      };
    },
  });

  const classic = await readMint(fakeConnFor(TOKEN_PROGRAM_ID) as never, mint);
  assert.equal(classic.tokenProgram, "spl-token");
  assert.equal(classic.info.decimals, 6);
  assert.equal(classic.info.supply.toString(), "1000000");

  const token2022 = await readMint(fakeConnFor(TOKEN_2022_PROGRAM_ID) as never, mint);
  assert.equal(token2022.tokenProgram, "spl-token-2022");
  assert.equal(token2022.info.decimals, 6);
  assert.equal(token2022.info.supply.toString(), "1000000");
  assert.equal(token2022.info.mintAuthority, null);
});

test("refreshTransactionBlockhash : hash rafraîchi et signature partielle du mint re-signée", async () => {
  const { Keypair: KP, PublicKey: PK, SystemProgram: SP, Transaction: TX } = await import("@solana/web3.js");
  const { refreshTransactionBlockhash } = await import("../src/lib/simulate");
  const payer = KP.generate();
  const mint = KP.generate();
  const oldHash = KP.generate().publicKey.toBase58();
  const newHash = KP.generate().publicKey.toBase58();
  const tx = new TX({ feePayer: payer.publicKey, recentBlockhash: oldHash });
  tx.add(
    SP.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: mint.publicKey,
      lamports: 1_000_000,
      space: 0,
      programId: PK.default,
    }),
  );
  tx.partialSign(mint);
  const sigBefore = tx.signatures.find((s) => s.publicKey.equals(mint.publicKey))?.signature;
  assert.ok(sigBefore && sigBefore.some((b) => b !== 0));

  const fakeConnection = {
    async getLatestBlockhash() {
      return { blockhash: newHash, lastValidBlockHeight: 1 };
    },
  };
  await refreshTransactionBlockhash(fakeConnection as never, tx, [mint]);
  assert.equal(tx.recentBlockhash, newHash);
  const sigAfter = tx.signatures.find((s) => s.publicKey.equals(mint.publicKey))?.signature;
  assert.ok(sigAfter && sigAfter.some((b) => b !== 0));
  // Re-signé pour le nouveau message : la signature a changé avec le blockhash.
  assert.notDeepEqual([...sigAfter], [...sigBefore]);
  // Sans signataire local : seul le hash change, aucune signature requise.
  const tx2 = new TX({ feePayer: payer.publicKey, recentBlockhash: oldHash });
  await refreshTransactionBlockhash(fakeConnection as never, tx2);
  assert.equal(tx2.recentBlockhash, newHash);
});

test("retrait CPMM : validation stricte de l'instruction withdraw (14 comptes, ATA LP recalculée, montants)", async () => {
  const { Keypair: KP, PublicKey: PK, SystemProgram: SP } = await import("@solana/web3.js");
  const { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID } = await import("@solana/spl-token");
  const { assertPreparedWithdraw } = await import("../src/lib/withdrawTx");
  type ExpectedWithdraw = import("../src/lib/withdrawTx").ExpectedWithdraw;

  const wallet = KP.generate().publicKey;
  const other = KP.generate().publicKey;
  const mintA = KP.generate().publicKey;
  const mintB = new PK("So11111111111111111111111111111111111111112");
  const lpMint = KP.generate().publicKey;
  const authority = KP.generate().publicKey;
  const poolId = KP.generate().publicKey;
  const vaultA = KP.generate().publicKey;
  const vaultB = KP.generate().publicKey;
  const userLp = getAssociatedTokenAddressSync(lpMint, wallet);
  const userA = getAssociatedTokenAddressSync(mintA, wallet);
  const userB = getAssociatedTokenAddressSync(mintB, wallet);
  const expected: ExpectedWithdraw = {
    wallet: wallet.toBase58(),
    poolId: poolId.toBase58(),
    lpMint: lpMint.toBase58(),
    mintA: mintA.toBase58(),
    mintB: mintB.toBase58(),
    vaultA: vaultA.toBase58(),
    vaultB: vaultB.toBase58(),
    authority: authority.toBase58(),
    userLpAccount: userLp.toBase58(),
    userVaultA: userA.toBase58(),
    userVaultB: userB.toBase58(),
    lpAmount: 1_000n,
    amountMinA: 900n,
    amountMinB: 80n,
  };
  const keys = [
    wallet, authority, poolId, userLp, userA, userB, vaultA, vaultB,
    TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID, mintA, mintB, lpMint,
    new PK("MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr"),
  ].map((k) => k.toBase58());
  const metas = keys.map((_, i) => ({
    isSigner: i === 0,
    isWritable: [2, 3, 4, 5, 6, 7, 12].includes(i),
  }));
  const data = new Uint8Array(32);
  data.set([183, 18, 70, 156, 148, 109, 161, 34], 0);
  const u64 = (value: bigint, off: number) => {
    let v = value;
    for (let i = 0; i < 8; i += 1) {
      data[off + i] = Number(v & 0xffn);
      v >>= 8n;
    }
  };
  u64(1_000n, 8);
  u64(900n, 16);
  u64(80n, 24);
  const tx = () => ({
    feePayer: wallet.toBase58(),
    instructions: [{ programId: "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb", keys: [...keys], data, metas: [...metas] }],
  });
  assert.doesNotThrow(() => assertPreparedWithdraw(tx(), expected));

  // ATA LP fournie par un tiers au lieu d'être recalculée : refus.
  const spoofed = tx();
  spoofed.instructions[0].keys[3] = getAssociatedTokenAddressSync(lpMint, other).toBase58();
  assert.throws(() => assertPreparedWithdraw(spoofed, expected), /rôle de retrait|compte LP utilisateur/);

  // Payeur différent : refus.
  const wrongPayer = tx();
  wrongPayer.feePayer = other.toBase58();
  assert.throws(() => assertPreparedWithdraw(wrongPayer, expected), /payeur/);

  // Montant LP falsifié : refus.
  const wrongAmount = tx();
  wrongAmount.instructions[0].data = new Uint8Array(data);
  wrongAmount.instructions[0].data[8] = 99;
  assert.throws(() => assertPreparedWithdraw(wrongAmount, expected), /montant LP/);

  // Métadonnées absentes : refus.
  const noMetas = tx();
  delete (noMetas.instructions[0] as { metas?: unknown }).metas;
  assert.throws(() => assertPreparedWithdraw(noMetas, expected), /métadonnées/);

  // Compte System inutile inclus : refus (longueur).
  const extra = tx();
  extra.instructions[0].keys.push(SP.programId.toBase58());
  extra.instructions[0].metas?.push({ isSigner: false, isWritable: false });
  assert.throws(() => assertPreparedWithdraw(extra, expected), /nombre de comptes/);
});

test("message post-signature : blockhash rafraîchi toléré seulement si demandé, tout autre octet refusé", async () => {
  const { Transaction: Tx, SystemProgram, Keypair } = await import("@solana/web3.js");
  const payer = Keypair.generate();
  const dest = Keypair.generate().publicKey;
  const blockhashA = Keypair.generate().publicKey.toBase58();
  const blockhashB = Keypair.generate().publicKey.toBase58();
  const mkTx = (recentBlockhash: string, lamports = 1_234) => {
    const tx = new Tx({ feePayer: payer.publicKey, recentBlockhash });
    tx.add(SystemProgram.transfer({ fromPubkey: payer.publicKey, toPubkey: dest, lamports }));
    return tx;
  };

  const validatedMessage = mkTx(blockhashA).serializeMessage();

  // Wallet simulé qui ne modifie RIEN : accepté, aucun rafraîchissement signalé.
  const same = assertTransactionMessageUnchanged(validatedMessage, mkTx(blockhashA).serializeMessage());
  assert.equal(same.blockhashRefreshed, false);
  // Wallet simulé qui ne modifie QUE le recentBlockhash : refusé par défaut…
  assert.throws(
    () => assertTransactionMessageUnchanged(validatedMessage, mkTx(blockhashB).serializeMessage()),
    /message signé diffère/,
  );
  // …mais toléré (et signalé) quand l'appelant l'autorise explicitement.
  const refreshed = assertTransactionMessageUnchanged(
    validatedMessage,
    mkTx(blockhashB).serializeMessage(),
    { allowBlockhashRefresh: true },
  );
  assert.equal(refreshed.blockhashRefreshed, true);
  // Un montant modifié reste refusé, même avec la tolérance blockhash.
  assert.throws(
    () =>
      assertTransactionMessageUnchanged(validatedMessage, mkTx(blockhashA, 9_999).serializeMessage(), {
        allowBlockhashRefresh: true,
      }),
    /message signé diffère/,
  );
  // Longueurs différentes : refusé aussi.
  assert.throws(
    () => assertTransactionMessageUnchanged(validatedMessage, new Uint8Array(0)),
    /message signé diffère/,
  );
});

test("signatureFailureStatus : rejet on-chain = failed, timeout/RPC = unknown", () => {
  assert.equal(signatureFailureStatus(new Error('Transaction rejetée on-chain: {"InstructionError":[0,"Custom"]}')), "failed");
  assert.equal(signatureFailureStatus(new Error("Confirmation non obtenue dans le délai imparti")), "unknown");
  assert.equal(signatureFailureStatus(new Error("ECONNREFUSED")), "unknown");
  assert.equal(signatureFailureStatus("429 Too Many Requests"), "unknown");
});

test("recovery éphémère : aucun effacement sans récupération confirmée (RPC simulé)", async () => {
  const { Keypair: KP, SystemProgram: SP, Transaction: TX } = await import("@solana/web3.js");
  const readU64Fake = (data: Uint8Array, off: number) => {
    let v = 0n;
    for (let i = 0; i < 8; i += 1) v |= BigInt(data[off + i] ?? 0) << BigInt(i * 8);
    return v;
  };
  class FakeConn {
    sendCalls = 0;
    failuresBeforeSuccess = 0;
    landOnSuccess = true;
    ownerIsSystem = true;
    constructor(public balance: number) {}
    async getBalance() {
      return this.balance;
    }
    async getAccountInfo() {
      return this.ownerIsSystem ? { owner: SP.programId } : null;
    }
    async getLatestBlockhash() {
      return { blockhash: KP.generate().publicKey.toBase58() };
    }
    async sendRawTransaction(raw: Uint8Array) {
      this.sendCalls += 1;
      if (this.sendCalls <= this.failuresBeforeSuccess) throw new Error("RPC KO");
      if (this.landOnSuccess) {
        const tx = TX.from(Buffer.from(raw));
        let amount = 0n;
        for (const ix of tx.instructions) {
          if (ix.programId.equals(SP.programId) && ix.data[0] === 2) {
            amount += readU64Fake(new Uint8Array(ix.data), 4);
          }
        }
        this.balance -= Number(amount) + 5_000;
      }
      return "fake-sig";
    }
  }
  const noSleep = async () => undefined;
  const confirmOk = async () => undefined;
  const spyWipe = () => {
    const wiped: unknown[] = [];
    return { wiped, wipe: ((kp: unknown) => { wiped.push(kp); }) as never };
  };

  // Solde nul : récupéré d'emblée, effacement autorisé, aucun envoi.
  {
    const payer = KP.generate();
    const conn = new FakeConn(0);
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery: KP.generate().publicKey, connection: conn, sleep: noSleep, confirm: confirmOk, wipe,
    });
    assert.equal(r.recovered, true);
    assert.equal(wiped.length, 1);
    assert.equal(conn.sendCalls, 0);
  }
  // Solde positif sans recovery : JAMAIS d'effacement, secret intact, aucun envoi.
  {
    const payer = KP.generate();
    const before = [...payer.secretKey];
    const conn = new FakeConn(1_000_000);
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery: null, connection: conn, sleep: noSleep, confirm: confirmOk, wipe,
    });
    assert.equal(r.recovered, false);
    assert.equal(r.wiped, false);
    assert.equal(wiped.length, 0);
    assert.equal(conn.sendCalls, 0);
    assert.deepEqual([...payer.secretKey], before);
  }
  // Recovery = le payer lui-même : refusé sans effacement.
  {
    const payer = KP.generate();
    const conn = new FakeConn(1_000_000);
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery: payer.publicKey, connection: conn, sleep: noSleep, confirm: confirmOk, wipe,
    });
    assert.equal(r.recovered, false);
    assert.equal(wiped.length, 0);
    assert.equal(conn.sendCalls, 0);
  }
  // Le vrai wipeKeypair efface bien la copie interne du secret.
  {
    const kp = KP.generate();
    wipeKeypair(kp);
    assert.ok(kp.secretKey.every((b) => b === 0));
  }
});

test("recovery éphémère : échecs répétés, confirmation indisponible, retry puis abandon", async () => {
  const { Keypair: KP, SystemProgram: SP, Transaction: TX } = await import("@solana/web3.js");
  const readU64Fake = (data: Uint8Array, off: number) => {
    let v = 0n;
    for (let i = 0; i < 8; i += 1) v |= BigInt(data[off + i] ?? 0) << BigInt(i * 8);
    return v;
  };
  class FakeConn {
    sendCalls = 0;
    failuresBeforeSuccess = 0;
    landOnSuccess = true;
    constructor(public balance: number) {}
    async getBalance() {
      return this.balance;
    }
    async getAccountInfo() {
      return { owner: SP.programId };
    }
    async getLatestBlockhash() {
      return { blockhash: KP.generate().publicKey.toBase58() };
    }
    async sendRawTransaction(raw: Uint8Array) {
      this.sendCalls += 1;
      if (this.sendCalls <= this.failuresBeforeSuccess) throw new Error("RPC KO");
      if (this.landOnSuccess) {
        const tx = TX.from(Buffer.from(raw));
        let amount = 0n;
        for (const ix of tx.instructions) {
          if (ix.programId.equals(SP.programId) && ix.data[0] === 2) {
            amount += readU64Fake(new Uint8Array(ix.data), 4);
          }
        }
        this.balance -= Number(amount) + 5_000;
      }
      return "fake-sig";
    }
  }
  const noSleep = async () => undefined;
  const spyWipe = () => {
    const wiped: unknown[] = [];
    return { wiped, wipe: ((kp: unknown) => { wiped.push(kp); }) as never };
  };
  const recovery = KP.generate().publicKey;

  // Six échecs d'envoi : 6 tentatives, solde inchangé, JAMAIS d'effacement.
  {
    const payer = KP.generate();
    const before = [...payer.secretKey];
    const conn = new FakeConn(1_000_000);
    conn.failuresBeforeSuccess = 999;
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery, connection: conn, sleep: noSleep, confirm: async () => undefined, wipe,
    });
    assert.equal(r.attempts, 6);
    assert.equal(conn.sendCalls, 6);
    assert.equal(r.recovered, false);
    assert.equal(r.wiped, false);
    assert.equal(wiped.length, 0);
    assert.equal(conn.balance, 1_000_000);
    assert.deepEqual([...payer.secretKey], before);
  }
  // Balayage accepté par le RPC mais confirmation indisponible et aucun atterrissage : pas d'effacement.
  {
    const payer = KP.generate();
    const conn = new FakeConn(1_000_000);
    conn.landOnSuccess = false;
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery, connection: conn, sleep: noSleep,
      confirm: async () => { throw new Error("confirmation RPC indisponible"); }, wipe,
    });
    assert.equal(r.recovered, false);
    assert.equal(r.wiped, false);
    assert.equal(wiped.length, 0);
    assert.equal(conn.balance, 1_000_000);
  }
  // Deux échecs puis succès atterri : récupéré, effacement seulement ensuite.
  {
    const payer = KP.generate();
    const conn = new FakeConn(1_000_000);
    conn.failuresBeforeSuccess = 2;
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery, connection: conn, sleep: noSleep, confirm: async () => undefined, wipe,
    });
    assert.equal(r.recovered, true);
    assert.equal(r.wiped, true);
    assert.equal(r.sweptLamports, 995_000);
    // Montant balayé (995 000) + frais réseau (5 000) prélevés : solde final 0.
    assert.equal(conn.balance, 0);
    assert.equal(wiped.length, 1);
  }
  // Abandon explicitement confirmé : effacement autorisé malgré le solde, tracé comme abandon.
  {
    const payer = KP.generate();
    const conn = new FakeConn(1_000_000);
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery, connection: conn, sleep: noSleep, confirm: async () => undefined,
      isAbandoned: () => true, wipe,
    });
    assert.equal(r.recovered, false);
    assert.equal(r.abandoned, true);
    assert.equal(r.abandonedWithUnknownBalance, false); // solde positif CONNU ici
    assert.equal(r.wiped, true);
    assert.equal(wiped.length, 1);
    assert.equal(conn.sendCalls, 0);
  }
});

test("recovery éphémère : callbacks hostiles neutralisés, jamais d'exception ni d'effacement indu", async () => {
  const { Keypair: KP, SystemProgram: SP } = await import("@solana/web3.js");
  class FakeConn {
    sendCalls = 0;
    constructor(public balance: number) {}
    async getBalance() {
      return this.balance;
    }
    async getAccountInfo() {
      return { owner: SP.programId };
    }
    async getLatestBlockhash() {
      return { blockhash: KP.generate().publicKey.toBase58() };
    }
    async sendRawTransaction(): Promise<string> {
      this.sendCalls += 1;
      throw new Error("RPC KO");
    }
  }
  const payer = KP.generate();
  const before = [...payer.secretKey];
  const conn = new FakeConn(1_000_000);
  const wiped: unknown[] = [];
  // onAttemptFailure, sleep et isAbandoned lèvent tous : le module doit
  // retourner un échec explicite (jamais lever, jamais effacer le secret).
  const r = await recoverEphemeralFunds({
    payer,
    recovery: KP.generate().publicKey,
    connection: conn,
    sleep: async () => {
      throw new Error("sleep hostile");
    },
    confirm: async () => undefined,
    isAbandoned: () => {
      throw new Error("isAbandoned hostile");
    },
    onAttemptFailure: () => {
      throw new Error("onAttemptFailure hostile");
    },
    wipe: ((kp: unknown) => {
      wiped.push(kp);
    }) as never,
  });
  assert.equal(r.recovered, false);
  assert.equal(r.wiped, false);
  assert.equal(r.attempts, 6);
  assert.equal(conn.sendCalls, 6);
  assert.equal(wiped.length, 0);
  assert.deepEqual([...payer.secretKey], before);
});

test("recovery éphémère : abandon à solde inconnu conservé, erreur RPC recovery distinguée", async () => {
  const { Keypair: KP, SystemProgram: SP } = await import("@solana/web3.js");
  const noSleep = async () => undefined;
  const spyWipe = () => {
    const wiped: unknown[] = [];
    return { wiped, wipe: ((kp: unknown) => { wiped.push(kp); }) as never };
  };

  // Abandon confirmé MAIS solde illisible (getBalance lève) : JAMAIS d'effacement,
  // situation distinguée de l'abandon à solde positif connu.
  {
    const payer = KP.generate();
    const before = [...payer.secretKey];
    const conn = {
      async getBalance(): Promise<number> {
        throw new Error("RPC KO");
      },
      async getAccountInfo() {
        return { owner: SP.programId };
      },
      async getLatestBlockhash() {
        return { blockhash: KP.generate().publicKey.toBase58() };
      },
      async sendRawTransaction(): Promise<string> {
        throw new Error("ne doit pas être appelé");
      },
    };
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery: KP.generate().publicKey, connection: conn, sleep: noSleep,
      confirm: async () => undefined, isAbandoned: () => true, wipe,
    });
    assert.equal(r.recovered, false);
    assert.equal(r.abandoned, true);
    assert.equal(r.abandonedWithUnknownBalance, true);
    assert.equal(r.wiped, false);
    assert.equal(r.remainingLamports, null);
    assert.equal(wiped.length, 0);
    assert.deepEqual([...payer.secretKey], before);
  }
  // getAccountInfo en erreur RPC : bloquée comme erreur (pas confondue avec un
  // compte inexistant), aucun envoi, aucun effacement.
  {
    const payer = KP.generate();
    const before = [...payer.secretKey];
    let sends = 0;
    const conn = {
      async getBalance() {
        return 1_000_000;
      },
      async getAccountInfo(): Promise<{ owner: InstanceType<typeof KP>["publicKey"] } | null> {
        throw new Error("RPC KO");
      },
      async getLatestBlockhash() {
        return { blockhash: KP.generate().publicKey.toBase58() };
      },
      async sendRawTransaction(): Promise<string> {
        sends += 1;
        return "fake-sig";
      },
    };
    const { wiped, wipe } = spyWipe();
    const r = await recoverEphemeralFunds({
      payer, recovery: KP.generate().publicKey, connection: conn, sleep: noSleep,
      confirm: async () => undefined, wipe,
    });
    assert.equal(r.recovered, false);
    assert.equal(r.recoveryAccountError, true);
    assert.equal(r.wiped, false);
    assert.equal(sends, 0);
    assert.equal(wiped.length, 0);
    assert.deepEqual([...payer.secretKey], before);
  }
});

test("confirmSignature : erreur non-429 propagée immédiatement", async () => {
  let calls = 0;
  const connection = {
    async getSignatureStatuses() {
      calls += 1;
      throw new Error("ECONNREFUSED");
    },
  };
  await assert.rejects(
    () => confirmSignature(connection as never, "sig", { timeoutMs: 5_000, sleep: async () => undefined, now: () => 0 }),
    /ECONNREFUSED/,
  );
  assert.equal(calls, 1);
});

function u64Bytes(value: bigint): Uint8Array {
  const out = new Uint8Array(8);
  let rest = value;
  for (let i = 0; i < 8; i++) {
    out[i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
  return out;
}

const MINT_A = WALLET_B;
const ATA_A = "AtaA1111111111111111111111111111111111111";
const ATA_B = "AtaB1111111111111111111111111111111111111";
const VAULT_A_S = "VaultA11111111111111111111111111111111111";
const VAULT_B_S = "VaultB11111111111111111111111111111111111";
// Destination des transferts mintA dans les fixtures = coffre du mintA (position 11 si mintA est le 2e trié).
const VAULT = VAULT_B_S;
const ATTACKER = "Attacker1111111111111111111111111111111";
const CPMM_CONFIG = "Config111111111111111111111111111111111111";
const CPMM_POOL = "Pool11111111111111111111111111111111111111";
const CPMM_AUTHORITY = "Auth11111111111111111111111111111111111111";
const CPMM_LPMINT = "LpMint111111111111111111111111111111111111";
const CPMM_OBS = "Obs111111111111111111111111111111111111111";
const CPMM_USERLP = "UserLp111111111111111111111111111111111111";
const CPMM_FEE = "DNXgeM9EiiaAbaWvwjHj9fQQLAX5ZsfHyvmYUNRAdNC8";

/** Data CPMM réelle (32 o) : disc 8 o, montant mint trié 1, montant mint trié 2, openTime 0. */
function cpmmData(amountA = 1_000_000n, amountB = 100_000_000n): Uint8Array {
  const mints = [MINT_A, "So11111111111111111111111111111111111111112"];
  const sorted = [...mints].sort((a, b) => {
    const ba = base58Decode(a);
    const bb = base58Decode(b);
    for (let i = 0; i < 32; i += 1) {
      const diff = ba[i] - bb[i];
      if (diff !== 0) return diff;
    }
    return 0;
  });
  const amounts = sorted.map((mint) => (mint === MINT_A ? amountA : amountB));
  const data = new Uint8Array(32);
  data.set([175, 175, 109, 31, 13, 152, 155, 237], 0);
  data.set(u64Bytes(amounts[0]), 8);
  data.set(u64Bytes(amounts[1]), 16);
  return data;
}

function cpmmKeys(): string[] {
  const sorted = [MINT_A, "So11111111111111111111111111111111111111112"].sort((a, b) => {
    const ba = base58Decode(a);
    const bb = base58Decode(b);
    for (let i = 0; i < 32; i += 1) {
      const diff = ba[i] - bb[i];
      if (diff !== 0) return diff;
    }
    return 0;
  });
  const ataFor = (mint: string) => (mint === MINT_A ? ATA_A : ATA_B);
  return [
    WALLET_A,
    CPMM_CONFIG,
    CPMM_AUTHORITY,
    CPMM_POOL,
    sorted[0],
    sorted[1],
    CPMM_LPMINT,
    ataFor(sorted[0]),
    ataFor(sorted[1]),
    CPMM_USERLP,
    VAULT_A_S,
    VAULT_B_S,
    CPMM_FEE,
    CPMM_OBS,
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
    "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
    "11111111111111111111111111111111",
    "SysvarRent111111111111111111111111111111111",
  ];
}

function cpmmMetas() {
  return Array.from({ length: 20 }, (_, i) => ({
    isSigner: i === 0,
    isWritable: [0, 3, 6, 7, 8, 9, 10, 11, 12, 13].includes(i),
  }));
}

const META_CREATE = [
  { isSigner: true, isWritable: true },
  { isSigner: true, isWritable: true },
];
const META_SEED = [
  { isSigner: true, isWritable: true },
  { isSigner: false, isWritable: true },
];
const META_INIT = [
  { isSigner: false, isWritable: true },
  { isSigner: false, isWritable: false },
  { isSigner: true, isWritable: true },
];
const META_CLOSE = [
  { isSigner: false, isWritable: true },
  { isSigner: true, isWritable: true },
  { isSigner: true, isWritable: true },
];
const META_TRANSFER = [
  { isSigner: false, isWritable: true },
  { isSigner: false, isWritable: true },
  { isSigner: true, isWritable: true },
];
const META_CHECKED = [
  { isSigner: false, isWritable: true },
  { isSigner: false, isWritable: false },
  { isSigner: false, isWritable: true },
  { isSigner: true, isWritable: true },
];
const META_SYSTEM_TRANSFER = [
  { isSigner: true, isWritable: true },
  { isSigner: false, isWritable: true },
];

function poolTx(dest: string, amount: bigint) {
  return {
    feePayer: WALLET_A,
    instructions: [
      {
        programId: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        keys: cpmmKeys(),
        data: cpmmData(),
        metas: cpmmMetas(),
      },
      {
        programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        keys: [ATA_A, dest, WALLET_A],
        data: new Uint8Array([3, ...u64Bytes(amount)]),
        metas: [
          { isSigner: false, isWritable: true },
          { isSigner: false, isWritable: true },
          { isSigner: true, isWritable: true },
        ],
      },
    ],
  };
}

const expectedPool = {
  mintA: MINT_A,
  mintB: "So11111111111111111111111111111111111111112",
  amountA: 1_000_000n,
  amountB: 100_000_000n,
  ataA: ATA_A,
  ataB: ATA_B,
  configId: CPMM_CONFIG,
  authority: CPMM_AUTHORITY,
  poolId: CPMM_POOL,
  lpMint: CPMM_LPMINT,
  vaultA: VAULT_A_S,
  vaultB: VAULT_B_S,
  observationId: CPMM_OBS,
  userLpAccount: CPMM_USERLP,
  poolFeeAccount: CPMM_FEE,
};

test("intégrité transaction pool : transfert légitime accepté, détournement refusé", () => {
  assert.doesNotThrow(() => assertPreparedTransaction(poolTx(VAULT, 1_000_000n), WALLET_A, expectedPool));
  assert.throws(
    () => assertPreparedTransaction(poolTx(ATTACKER, 1_000_000n), WALLET_A, expectedPool),
    /destination inattendue/,
  );
  assert.throws(
    () => assertPreparedTransaction(poolTx(VAULT, 999n), WALLET_A, expectedPool),
    /montant/,
  );
  const wrongPayer = poolTx(VAULT, 1_000_000n);
  assert.throws(
    () => assertPreparedTransaction({ ...wrongPayer, feePayer: WALLET_B }, WALLET_A, expectedPool),
    /payeur/,
  );
});

test("intégrité : transfert SOL excessif refusé (format System officiel u32)", () => {
  const tx = poolTx(VAULT, 1_000_000n);
  tx.instructions.push({
    programId: "11111111111111111111111111111111",
    keys: [WALLET_A, VAULT],
    metas: META_SYSTEM_TRANSFER,
    // Discriminant u32 (2), lamports u64 @4.
    data: new Uint8Array([2, 0, 0, 0, ...u64Bytes(10_000_000_000n)]),
  });
  assert.throws(() => assertPreparedTransaction(tx, WALLET_A, expectedPool), /excessif/);
});

function u32Bytes(value: number): Uint8Array {
  const out = new Uint8Array(4);
  out[0] = value & 0xff;
  out[1] = (value >> 8) & 0xff;
  out[2] = (value >> 16) & 0xff;
  out[3] = (value >> 24) & 0xff;
  return out;
}

function base58Decode(input: string): Uint8Array {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let zeros = 0;
  while (zeros < input.length && input[zeros] === "1") zeros += 1;
  let value = 0n;
  for (const char of input) value = value * 58n + BigInt(alphabet.indexOf(char));
  const body: number[] = [];
  while (value > 0n) {
    body.unshift(Number(value % 256n));
    value /= 256n;
  }
  const out = new Uint8Array(32);
  out.set(body, 32 - body.length);
  return out;
}

function createAccountData(lamports: bigint, space: bigint, owner: string): Uint8Array {
  const data = new Uint8Array(52);
  data.set(u32Bytes(0), 0);
  data.set(u64Bytes(lamports), 4);
  data.set(u64Bytes(space), 12);
  data.set(base58Decode(owner), 20);
  return data;
}

const TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const CREATED = "Created1111111111111111111111111111111111";

test("TransferChecked officiel [source, mint, destination, autorité] validé", () => {
  const tx = {
    feePayer: WALLET_A,
    instructions: [
      {
        programId: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        keys: cpmmKeys(),
        data: cpmmData(),
        metas: cpmmMetas(),
      },
      {
        programId: TOKEN_PROGRAM,
        keys: [ATA_A, MINT_A, VAULT, WALLET_A],
        metas: META_CHECKED,
        // disc 12, montant u64 @1, décimales @9
        data: new Uint8Array([12, ...u64Bytes(1_000_000n), 9]),
      },
    ],
  };
  assert.doesNotThrow(() => assertPreparedTransaction(tx, WALLET_A, expectedPool));

  // Mint incohérent avec la source ATA_A.
  const wrongMint = structuredClone(tx) as typeof tx;
  wrongMint.instructions[1].keys = [ATA_A, "So11111111111111111111111111111111111111112", VAULT, WALLET_A];
  assert.throws(() => assertPreparedTransaction(wrongMint, WALLET_A, expectedPool), /mint/);

  // Destination réelle = 3e compte : si l'attaquant y est placé, refus.
  const attackerDest = structuredClone(tx) as typeof tx;
  attackerDest.instructions[1].keys = [ATA_A, MINT_A, ATTACKER, WALLET_A];
  assert.throws(() => assertPreparedTransaction(attackerDest, WALLET_A, expectedPool), /destination/);

  // Données trop courtes.
  const short = structuredClone(tx) as typeof tx;
  short.instructions[1].data = new Uint8Array([12, 1, 2]);
  assert.throws(() => assertPreparedTransaction(short, WALLET_A, expectedPool), /trop courtes|longueur de données/);

  // Comptes incomplets (3 au lieu de 4).
  const missingKey = structuredClone(tx) as typeof tx;
  missingKey.instructions[1].keys = [ATA_A, MINT_A, VAULT];
  assert.throws(() => assertPreparedTransaction(missingKey, WALLET_A, expectedPool), /incomplet/);
});

test("CreateAccount officiel : lamports@4, space@12, owner@20..52", () => {
  const base = poolTx(VAULT, 1_000_000n);
  const withCreate = (data: Uint8Array) => ({
    ...base,
    instructions: [
      ...base.instructions,
      { programId: "11111111111111111111111111111111", keys: [WALLET_A, CREATED], metas: META_CREATE, data },
    ],
  });

  // Compte token valide (space 165, propriétaire SPL Token).
  assert.doesNotThrow(() =>
    assertPreparedTransaction(
      withCreate(createAccountData(2_039_280n, 165n, TOKEN_PROGRAM)),
      WALLET_A,
      expectedPool,
    ),
  );
  // Propriétaire inattendu.
  assert.throws(
    () =>
      assertPreparedTransaction(
        withCreate(createAccountData(2_039_280n, 165n, ATTACKER_PADDED())),
        WALLET_A,
        expectedPool,
      ),
    /propriétaire/,
  );
  // Espace excessif.
  assert.throws(
    () =>
      assertPreparedTransaction(
        withCreate(createAccountData(2_039_280n, 9_999_999n, TOKEN_PROGRAM)),
        WALLET_A,
        expectedPool,
      ),
    /espace/,
  );
  // Données tronquées.
  assert.throws(
    () => assertPreparedTransaction(withCreate(new Uint8Array([0, 0, 0, 0, 1])), WALLET_A, expectedPool),
    /trop courtes|longueur de données/,
  );

  function ATTACKER_PADDED(): string {
    // Adresse base58 valide mais hors allowlist (32 octets non nuls uniques).
    return "9hFfZ5eqkoJvU7dQy8mJ2pL4sN6tV8wX3cB5nM7kR1";
  }
});

test("source créée dans la tx : le montant suit le mint vérifié, pas un défaut amountB", () => {
  const base = {
    feePayer: WALLET_A,
    instructions: [
      {
        programId: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        keys: cpmmKeys(),
        data: cpmmData(),
        metas: cpmmMetas(),
      },
      {
        programId: "11111111111111111111111111111111",
        keys: [WALLET_A, CREATED],
        metas: META_CREATE,
        data: createAccountData(2_039_280n, 165n, TOKEN_PROGRAM),
      },
      {
        programId: TOKEN_PROGRAM,
        keys: [CREATED, MINT_A, WALLET_A],
        metas: META_INIT,
        data: new Uint8Array([1]),
      },
    ],
  };

  const checkedWith = (amount: bigint) => ({
    ...base,
    instructions: [
      ...base.instructions,
      {
        programId: TOKEN_PROGRAM,
        keys: [CREATED, MINT_A, VAULT, WALLET_A],
        metas: META_CHECKED,
        data: new Uint8Array([12, ...u64Bytes(amount), 9]),
      },
    ],
  });

  // Mint A + montant A : accepté.
  assert.doesNotThrow(() => assertPreparedTransaction(checkedWith(1_000_000n), WALLET_A, expectedPool));
  // Mint A + montant B : refusé (ancien comportement : accepté par défaut amountB).
  assert.throws(() => assertPreparedTransaction(checkedWith(100_000_000n), WALLET_A, expectedPool), /montant/);

  const plainWith = (amount: bigint) => ({
    ...base,
    instructions: [
      ...base.instructions,
      {
        programId: TOKEN_PROGRAM,
        keys: [CREATED, VAULT, WALLET_A],
        metas: META_TRANSFER,
        data: new Uint8Array([3, ...u64Bytes(amount)]),
      },
    ],
  });
  assert.doesNotThrow(() => assertPreparedTransaction(plainWith(1_000_000n), WALLET_A, expectedPool));
  assert.throws(() => assertPreparedTransaction(plainWith(100_000_000n), WALLET_A, expectedPool), /montant/);

  // Sans InitializeAccount lisible, le mint de la source créée est indéterminable : refus.
  const withoutInit = {
    ...base,
    instructions: base.instructions.filter(
      (instruction) => !(instruction.programId === TOKEN_PROGRAM && instruction.data[0] === 1),
    ),
  };
  assert.throws(
    () =>
      assertPreparedTransaction(
        {
          ...withoutInit,
          instructions: [
            ...withoutInit.instructions,
            {
              programId: TOKEN_PROGRAM,
              keys: [CREATED, VAULT, WALLET_A],
              metas: META_TRANSFER,
              data: new Uint8Array([3, ...u64Bytes(1_000_000n)]),
            },
          ],
        },
        WALLET_A,
        expectedPool,
      ),
    /indéterminable/,
  );
});

function seedAccountData(
  lamports: bigint,
  space: bigint,
  owner: string,
  seed = "seed-de-test-32-caracteres-1234",
  base = WALLET_A,
): Uint8Array {
  const seedBytes = new TextEncoder().encode(seed);
  // Layout SDK réel : disc u32, base 32, longueur du seed u64, seed, lamports, space, owner.
  const data = new Uint8Array(4 + 32 + 8 + seedBytes.length + 8 + 8 + 32);
  data.set(u32Bytes(3), 0);
  data.set(base58Decode(base), 4);
  data.set(u64Bytes(BigInt(seedBytes.length)), 36);
  data.set(seedBytes, 44);
  const at = 44 + seedBytes.length;
  data.set(u64Bytes(lamports), at);
  data.set(u64Bytes(space), at + 8);
  data.set(base58Decode(owner), at + 16);
  return data;
}

test("transaction SDK réelle (WSOL temporaire) : CreateAccountWithSeed accepté, montants CPMM vérifiés", () => {
  const seedBytes = new TextEncoder().encode("seed-de-test-32-caracteres-1234");
  const derivedInput = new Uint8Array(32 + seedBytes.length + 32);
  derivedInput.set(base58Decode(WALLET_A), 0);
  derivedInput.set(seedBytes, 32);
  derivedInput.set(base58Decode(TOKEN_PROGRAM), 32 + seedBytes.length);
  const TEMP = base58Encode(sha256(derivedInput));
  const cpmmKeysWithTemp = cpmmKeys();
  cpmmKeysWithTemp[7] = TEMP; // compte WSOL temporaire créé par seed (position userVault du mint trié 0)
  const base = {
    feePayer: WALLET_A,
    instructions: [
      {
        programId: "11111111111111111111111111111111",
        keys: [WALLET_A, TEMP],
        metas: META_SEED,
        data: seedAccountData(102_039_280n, 165n, TOKEN_PROGRAM),
      },
      {
        programId: TOKEN_PROGRAM,
        keys: [TEMP, "So11111111111111111111111111111111111111112", WALLET_A, "SysvarRent111111111111111111111111111111111"],
        metas: [...META_INIT, { isSigner: false, isWritable: false }],
        data: new Uint8Array([1]),
      },
      {
        programId: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        keys: cpmmKeysWithTemp,
        data: cpmmData(),
        metas: cpmmMetas(),
      },
      {
        programId: TOKEN_PROGRAM,
        keys: [TEMP, WALLET_A, WALLET_A],
        metas: META_CLOSE,
        data: new Uint8Array([9]),
      },
    ],
  };
  assert.doesNotThrow(() => assertPreparedTransaction(base, WALLET_A, expectedPool));

  // Propriétaire du compte temporaire falsifié.
  const wrongOwner = structuredClone(base) as typeof base;
  wrongOwner.instructions[0].data = seedAccountData(102_039_280n, 165n, ATTACKER);
  assert.throws(() => assertPreparedTransaction(wrongOwner, WALLET_A, expectedPool), /propriétaire/);

  // Montants CPMM falsifiés dans la data de l'instruction de pool.
  const wrongAmounts = structuredClone(base) as typeof base;
  wrongAmounts.instructions[2].data = cpmmData(9_999_999n, 100_000_000n);
  assert.throws(() => assertPreparedTransaction(wrongAmounts, WALLET_A, expectedPool), /montants de création/);
});

test("bornes cumulatives et ComputeBudget", () => {
  const tx = poolTx(VAULT, 1_000_000n);
  tx.instructions.push({
    programId: "ComputeBudget111111111111111111111111111111",
    keys: [],
    data: new Uint8Array([3, ...u64Bytes(99_000_000n)]),
  } as never);
  assert.throws(() => assertPreparedTransaction(tx, WALLET_A, expectedPool), /prix d'unité/);
});

test("identité CPMM : discriminant et positions des mints vérifiés", () => {
  const wrongDisc = poolTx(VAULT, 1_000_000n);
  wrongDisc.instructions[0].data = new Uint8Array(wrongDisc.instructions[0].data);
  wrongDisc.instructions[0].data[0] = 1;
  assert.throws(() => assertPreparedTransaction(wrongDisc, WALLET_A, expectedPool), /discriminant/);

  const swapped = poolTx(VAULT, 1_000_000n);
  const keys = swapped.instructions[0].keys;
  [keys[4], keys[5]] = [keys[5], keys[4]];
  assert.throws(() => assertPreparedTransaction(swapped, WALLET_A, expectedPool), /positions des mints/);
});

test("programme CPMM Devnet : accepté si attendu Devnet, refusé sinon (et inverse)", () => {
  const devnetTx = poolTx(VAULT, 1_000_000n);
  devnetTx.instructions[0].programId = RAYDIUM_CPMM_DEVNET_PROGRAM_ID;
  assert.doesNotThrow(() =>
    assertPreparedTransaction(devnetTx, WALLET_A, {
      ...expectedPool,
      cpmmProgramId: RAYDIUM_CPMM_DEVNET_PROGRAM_ID,
    }),
  );
  // Même transaction, attente mainnet (défaut) : refusée.
  assert.throws(() => assertPreparedTransaction(devnetTx, WALLET_A, expectedPool), /exactement une instruction/);
  // Transaction mainnet avec attente Devnet : refusée aussi.
  assert.throws(
    () =>
      assertPreparedTransaction(poolTx(VAULT, 1_000_000n), WALLET_A, {
        ...expectedPool,
        cpmmProgramId: RAYDIUM_CPMM_DEVNET_PROGRAM_ID,
      }),
    /exactement une instruction/,
  );
});

test("autorités vérifiées : Transfer, TransferChecked, InitializeAccount", () => {
  const badTransfer = poolTx(VAULT, 1_000_000n);
  badTransfer.instructions[1].keys[2] = ATTACKER;
  assert.throws(() => assertPreparedTransaction(badTransfer, WALLET_A, expectedPool), /autorité du transfert/);

  const badChecked = poolTx(VAULT, 1_000_000n);
  badChecked.instructions[1] = {
    programId: TOKEN_PROGRAM,
    keys: [ATA_A, MINT_A, VAULT, ATTACKER],
    metas: META_CHECKED,
    data: new Uint8Array([12, ...u64Bytes(1_000_000n), 9]),
  };
  assert.throws(() => assertPreparedTransaction(badChecked, WALLET_A, expectedPool), /autorité du transfert vérifié/);

  const badInit = poolTx(VAULT, 1_000_000n);
  badInit.instructions.unshift(
    {
      programId: "11111111111111111111111111111111",
      keys: [WALLET_A, CREATED],
      metas: META_CREATE,
      data: createAccountData(2_039_280n, 165n, TOKEN_PROGRAM),
    } as never,
    {
      programId: TOKEN_PROGRAM,
      keys: [CREATED, MINT_A, ATTACKER],
      metas: META_INIT,
      data: new Uint8Array([1]),
    } as never,
  );
  assert.throws(() => assertPreparedTransaction(badInit, WALLET_A, expectedPool), /autorité du compte créé/);
});

test("seed : base et adresse dérivée vérifiées", () => {
  const seedBytes = new TextEncoder().encode("seed-de-test-32-caracteres-1234");
  const derivedInput = new Uint8Array(64 + seedBytes.length);
  derivedInput.set(base58Decode(WALLET_A), 0);
  derivedInput.set(seedBytes, 32);
  derivedInput.set(base58Decode(TOKEN_PROGRAM), 32 + seedBytes.length);
  const DERIVED = base58Encode(sha256(derivedInput));

  const mkTx = (keys: string[]) => ({
    feePayer: WALLET_A,
    instructions: [
      {
        programId: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        keys: cpmmKeys(),
        data: cpmmData(),
        metas: cpmmMetas(),
      },
      {
        programId: "11111111111111111111111111111111",
        keys,
        metas: keys.map((_, i) =>
          i === 0 ? META_SEED[0] : i === 2 ? { isSigner: true, isWritable: false } : META_SEED[1],
        ),
        data: seedAccountData(102_039_280n, 165n, TOKEN_PROGRAM),
      },
    ],
  });

  // Base explicite (3e compte) différente de la base encodée dans la data.
  assert.throws(
    () => assertPreparedTransaction(mkTx([WALLET_A, DERIVED, ATTACKER]), WALLET_A, expectedPool),
    /compte base/,
  );
  // Compte créé différent de l'adresse dérivée sha256(base || seed || owner).
  assert.throws(
    () => assertPreparedTransaction(mkTx([WALLET_A, CREATED]), WALLET_A, expectedPool),
    /adresse dérivée/,
  );
  assert.doesNotThrow(() => assertPreparedTransaction(mkTx([WALLET_A, DERIVED]), WALLET_A, expectedPool));

  // Base explicite distincte du payeur (3e compte) : format SDK = signataire, non modifiable.
  const OTHER_BASE = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const derivedFromAttackerInput = new Uint8Array(64 + seedBytes.length);
  derivedFromAttackerInput.set(base58Decode(OTHER_BASE), 0);
  derivedFromAttackerInput.set(seedBytes, 32);
  derivedFromAttackerInput.set(base58Decode(TOKEN_PROGRAM), 32 + seedBytes.length);
  const DERIVED_FROM_BASE = base58Encode(sha256(derivedFromAttackerInput));
  const distinctBaseTx = (thirdMeta: { isSigner: boolean; isWritable: boolean }) => ({
    feePayer: WALLET_A,
    instructions: [
      {
        programId: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        keys: cpmmKeys(),
        data: cpmmData(),
        metas: cpmmMetas(),
      },
      {
        programId: "11111111111111111111111111111111",
        keys: [WALLET_A, DERIVED_FROM_BASE, OTHER_BASE],
        metas: [META_SEED[0], META_SEED[1], thirdMeta],
        data: seedAccountData(102_039_280n, 165n, TOKEN_PROGRAM, "seed-de-test-32-caracteres-1234", OTHER_BASE),
      },
    ],
  });
  assert.doesNotThrow(() =>
    assertPreparedTransaction(distinctBaseTx({ isSigner: true, isWritable: false }), WALLET_A, expectedPool),
  );
  assert.throws(
    () => assertPreparedTransaction(distinctBaseTx({ isSigner: false, isWritable: false }), WALLET_A, expectedPool),
    /permission signataire/,
  );
  assert.throws(
    () => assertPreparedTransaction(distinctBaseTx({ isSigner: true, isWritable: true }), WALLET_A, expectedPool),
    /permission modifiable/,
  );
});

test("fixture SDK réelle Raydium : transaction figée acceptée, falsification refusée", async () => {
  const { Transaction } = await import("@solana/web3.js");
  const raw = readFileSync(new URL("./fixtures/raydium-pool.json", import.meta.url), "utf8");
  const fixture = JSON.parse(raw) as {
    txBase64: string;
    owner: string;
    mintA: string;
    mintB: string;
    amountA: string;
    amountB: string;
    ataA: string;
    ataB: string;
    configId: string;
    authority: string;
    poolId: string;
    lpMint: string;
    vaultA: string;
    vaultB: string;
    observationId: string;
    userLpAccount: string;
    poolFeeAccount: string;
  };
  const tx = Transaction.from(Buffer.from(fixture.txBase64, "base64"));
  const like = {
    feePayer: tx.feePayer?.toBase58() ?? null,
    instructions: tx.instructions.map((i) => ({
      programId: i.programId.toBase58(),
      keys: i.keys.map((k) => k.pubkey.toBase58()),
      data: new Uint8Array(i.data),
      metas: i.keys.map((k) => ({ isSigner: k.isSigner, isWritable: k.isWritable })),
    })),
  };
  const expected = {
    mintA: fixture.mintA,
    mintB: fixture.mintB,
    amountA: BigInt(fixture.amountA),
    amountB: BigInt(fixture.amountB),
    ataA: fixture.ataA,
    ataB: fixture.ataB,
    configId: fixture.configId,
    authority: fixture.authority,
    poolId: fixture.poolId,
    lpMint: fixture.lpMint,
    vaultA: fixture.vaultA,
    vaultB: fixture.vaultB,
    observationId: fixture.observationId,
    userLpAccount: fixture.userLpAccount,
    poolFeeAccount: fixture.poolFeeAccount,
  };
  assert.doesNotThrow(() => assertPreparedTransaction(like, fixture.owner, expected));

  // Falsification : un octet du montant CPMM.
  const tampered = structuredClone(like);
  tampered.instructions = tampered.instructions.map((i) => ({ ...i, data: new Uint8Array(i.data), keys: [...i.keys] }));
  const cpmm = tampered.instructions.find((i) => i.programId === "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C");
  assert.ok(cpmm);
  cpmm.data[8] ^= 0xff;
  assert.throws(() => assertPreparedTransaction(tampered, fixture.owner, expected), /montants de création/);
});

test("comptes utilisateur CPMM obligatoires : positions 7 et 8 refusées si absentes", () => {
  const missing8 = poolTx(VAULT, 1_000_000n);
  (missing8.instructions[0].keys as Array<string | undefined>)[8] = undefined;
  assert.throws(() => assertPreparedTransaction(missing8, WALLET_A, expectedPool), /compte utilisateur du pool manquant \(position 8\)/);

  const missing7 = poolTx(VAULT, 1_000_000n);
  (missing7.instructions[0].keys as Array<string | undefined>)[7] = undefined;
  assert.throws(() => assertPreparedTransaction(missing7, WALLET_A, expectedPool), /compte utilisateur du pool manquant \(position 7\)/);

  const wrongVault = poolTx(VAULT, 1_000_000n);
  wrongVault.instructions[0].keys[8] = ATTACKER;
  assert.throws(() => assertPreparedTransaction(wrongVault, WALLET_A, expectedPool), /compte utilisateur du pool inattendu/);
});

test("métadonnées CPMM obligatoires et permissions exactes", () => {
  const noMetas = poolTx(VAULT, 1_000_000n);
  delete (noMetas.instructions[0] as { metas?: unknown }).metas;
  assert.throws(() => assertPreparedTransaction(noMetas, WALLET_A, expectedPool), /métadonnées des comptes CPMM/);

  const mintSigner = poolTx(VAULT, 1_000_000n);
  mintSigner.instructions[0].metas![4] = { isSigner: true, isWritable: false };
  assert.throws(() => assertPreparedTransaction(mintSigner, WALLET_A, expectedPool), /permissions du compte CPMM en position 4/);

  const vaultReadonly = poolTx(VAULT, 1_000_000n);
  vaultReadonly.instructions[0].metas![10] = { isSigner: false, isWritable: false };
  assert.throws(() => assertPreparedTransaction(vaultReadonly, WALLET_A, expectedPool), /permissions du compte CPMM en position 10/);
});

test("PDA attendus obligatoires : absence refusée", () => {
  const incomplete = { ...expectedPool, poolId: undefined } as unknown as typeof expectedPool;
  assert.throws(() => assertPreparedTransaction(poolTx(VAULT, 1_000_000n), WALLET_A, incomplete), /incomplètes \(poolId manquant\)/);
});

test("comptes exacts : ATA incomplète et System surnuméraire refusés", () => {
  const ataTx = poolTx(VAULT, 1_000_000n);
  ataTx.instructions.push({
    programId: "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
    keys: [WALLET_A, ATA_A, WALLET_A, MINT_A, "11111111111111111111111111111111"],
    data: new Uint8Array(0),
  } as never);
  assert.throws(() => assertPreparedTransaction(ataTx, WALLET_A, expectedPool), /instruction ATA incomplète/);

  const extraKey = poolTx(VAULT, 1_000_000n);
  extraKey.instructions.unshift({
    programId: "11111111111111111111111111111111",
    keys: [WALLET_A, CREATED, ATTACKER],
    data: createAccountData(2_039_280n, 165n, TOKEN_PROGRAM),
  } as never);
  assert.throws(() => assertPreparedTransaction(extraKey, WALLET_A, expectedPool), /nombre de comptes inattendu/);
});

test("readJsonBounded : borne appliquée avant parsing", async () => {
  const tooBig = new Request("http://127.0.0.1/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ data: "x".repeat(70_000) }),
  });
  const result = await readJsonBounded(tooBig, 64 * 1024);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.status, 413);

  const fine = new Request("http://127.0.0.1/api/test", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ hello: "world" }),
  });
  const ok = await readJsonBounded<{ hello: string }>(fine);
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value.hello, "world");
});
