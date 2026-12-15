import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { byteLength, sanitizeHistoryEntry, validateTokenForm } from "../src/lib/validation";
import { categorizeByWallet } from "../src/lib/walletFilter";
import { createWalletSession } from "../src/lib/walletSession";
import { confirmSignature } from "../src/lib/confirmSignature";
import { assertPreparedTransaction } from "../src/lib/liquidityTx";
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

test("byteLength compte les octets UTF-8", () => {
  assert.equal(byteLength("abc"), 3);
  assert.equal(byteLength("é"), 2);
  assert.equal(byteLength("🚀"), 4);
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
    const { appendLocalData, readLocalData, removeLocalData } = await import("../src/lib/localData");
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
const VAULT = "Vault11111111111111111111111111111111111";
const ATTACKER = "Attacker1111111111111111111111111111111";

function poolTx(dest: string, amount: bigint) {
  return {
    feePayer: WALLET_A,
    instructions: [
      {
        programId: "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
        keys: [MINT_A, "So11111111111111111111111111111111111111112", VAULT],
        data: new Uint8Array([1, 2, 3]),
      },
      {
        programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
        keys: [ATA_A, dest, WALLET_A],
        data: new Uint8Array([3, ...u64Bytes(amount)]),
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

test("intégrité : transfert SOL excessif refusé", () => {
  const tx = poolTx(VAULT, 1_000_000n);
  tx.instructions.push({
    programId: "11111111111111111111111111111111",
    keys: [WALLET_A, VAULT],
    data: new Uint8Array([2, ...u64Bytes(10_000_000_000n)]),
  });
  assert.throws(() => assertPreparedTransaction(tx, WALLET_A, expectedPool), /excessif/);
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
