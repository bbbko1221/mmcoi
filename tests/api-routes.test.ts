import assert from "node:assert/strict";
import { test } from "node:test";

import { POST as rpcPost } from "../src/app/api/rpc/route";
import { POST as preparePost } from "../src/app/api/pools/raydium/prepare/route";
import { POST as verifyPost } from "../src/app/api/pools/verify/route";
import { findCreatePoolInstruction } from "../src/lib/poolVerify";
import { base58Encode } from "../src/lib/liquidityTx";
import { GET as trendingGet } from "../src/app/api/trending/route";
import { POST as uploadPost } from "../src/app/api/upload/route";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

function jsonRequest(url: string, body: unknown): Request {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

test("rpc : méthode hors allowlist refusée en {error, code}", async () => {
  process.env.SOLANA_RPC_URL = "https://rpc.example.test";
  const response = await rpcPost(
    jsonRequest("http://127.0.0.1/api/rpc", { jsonrpc: "2.0", id: 1, method: "requestAirdrop", params: [] }),
  );
  assert.equal(response.status, 400);
  const body = (await response.json()) as { error: string; code: string };
  assert.equal(body.code, "validation");
  assert.match(body.error, /non autorisée/);
});

test("rpc : simulateTransaction autorisée et transmise au fournisseur", async () => {
  process.env.SOLANA_RPC_URL = "https://rpc.example.test";
  const originalFetch = globalThis.fetch;
  let seenMethod = "";
  globalThis.fetch = (async (_url: unknown, init?: { body?: unknown }) => {
    const body = JSON.parse(String(init?.body ?? "{}")) as { id?: number; method?: string };
    seenMethod = body.method ?? "";
    return new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: body.id ?? null,
        result: { context: { slot: 1 }, value: { err: null, logs: [], unitsConsumed: 42 } },
      }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    const response = await rpcPost(
      jsonRequest("http://127.0.0.1/api/rpc", {
        jsonrpc: "2.0",
        id: 7,
        method: "simulateTransaction",
        params: ["base64tx", { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true }],
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(seenMethod, "simulateTransaction");
    const body = (await response.json()) as { result: { value: { unitsConsumed: number } } };
    assert.equal(body.result.value.unitsConsumed, 42);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("rpc : corps > 64 Ko refusé avant parsing", async () => {
  const big = JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getHealth", params: ["x".repeat(70_000)] });
  const response = await rpcPost(jsonRequest("http://127.0.0.1/api/rpc", big));
  assert.equal(response.status, 413);
});

test("rpc : réponse amont trop volumineuse refusée proprement (pas tronquée)", async () => {
  process.env.SOLANA_RPC_URL = "https://rpc.example.test";
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response("x".repeat(600 * 1024), { status: 200 })) as typeof fetch;
  try {
    const response = await rpcPost(
      jsonRequest("http://127.0.0.1/api/rpc", { jsonrpc: "2.0", id: 1, method: "getHealth" }),
    );
    assert.equal(response.status, 502);
    const body = (await response.json()) as { error: string; code: string };
    assert.equal(body.code, "provider");
    assert.match(body.error, /trop volumineuse/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("prepare/verify : JSON invalide et corps trop grand bornés", async () => {
  const invalid = await preparePost(jsonRequest("http://127.0.0.1/api/pools/raydium/prepare", "{not json"));
  assert.equal(invalid.status, 400);

  const big = JSON.stringify({ wallet: "x".repeat(70_000) });
  const tooBig = await preparePost(jsonRequest("http://127.0.0.1/api/pools/raydium/prepare", big));
  assert.equal(tooBig.status, 413);

  const verifyInvalid = await verifyPost(jsonRequest("http://127.0.0.1/api/pools/verify", "{not json"));
  assert.equal(verifyInvalid.status, 400);
  const verifyBody = (await verifyInvalid.json()) as { verified: boolean; code: string };
  assert.equal(verifyBody.verified, false);
  assert.equal(verifyBody.code, "validation");
});

test("trending : catégorie invalide refusée sans appel amont", async () => {
  const response = await trendingGet(new Request("http://127.0.0.1/api/trending?category=..%2fetc"));
  assert.equal(response.status, 400);
  const body = (await response.json()) as { code: string };
  assert.equal(body.code, "validation");
});

test("verify : identification CPMM depuis des données Base58 (format getParsedTransaction)", () => {
  const disc = new Uint8Array([175, 175, 109, 31, 13, 152, 155, 237]);
  const payload = new Uint8Array(32);
  payload.set(disc, 0);
  const mint0 = "So11111111111111111111111111111111111111112";
  const mint1 = "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263";
  const accounts = Array.from({ length: 20 }, (_, i) => ({
    toBase58: () => (i === 4 ? mint0 : i === 5 ? mint1 : `Acct${i}1111111111111111111111111111111`),
  }));
  const programId = { toBase58: () => "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C" };

  // Données encodées base58, comme les retourne getParsedTransaction.
  const found = findCreatePoolInstruction([
    { programId, data: base58Encode(payload), accounts },
  ]);
  assert.deepEqual(found?.mints, [mint0, mint1]);

  // Comptes incomplets : refus.
  assert.equal(findCreatePoolInstruction([{ programId, data: base58Encode(payload), accounts: accounts.slice(0, 19) }]), null);
  // Mint invalide en position 4.
  const badMint = accounts.map((a, i) => (i === 4 ? { toBase58: () => "pas-une-cle" } : a));
  assert.equal(findCreatePoolInstruction([{ programId, data: base58Encode(payload), accounts: badMint }]), null);
  // Base58 malformé.
  assert.equal(findCreatePoolInstruction([{ programId, data: "!!!not-base58!!!", accounts }]), null);
  // Mauvais discriminant.
  const wrongDisc = new Uint8Array(payload);
  wrongDisc[0] = 1;
  assert.equal(findCreatePoolInstruction([{ programId, data: base58Encode(wrongDisc), accounts }]), null);
  // Longueur exacte exigée (32 octets) : discriminant seul ou payload trop long refusés.
  assert.equal(findCreatePoolInstruction([{ programId, data: base58Encode(disc), accounts }]), null);
  const tooLong = new Uint8Array(33);
  tooLong.set(payload, 0);
  assert.equal(findCreatePoolInstruction([{ programId, data: base58Encode(tooLong), accounts }]), null);
  assert.equal(findCreatePoolInstruction([{ programId, data: payload.subarray(0, 31), accounts }]), null);

  // Programme Devnet : identifié seulement si le cluster Devnet est demandé.
  const devnetProgramId = { toBase58: () => "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb" };
  const devnetIx = { programId: devnetProgramId, data: base58Encode(payload), accounts };
  assert.deepEqual(
    findCreatePoolInstruction([devnetIx], "DRaycpLY18LhpbydsBWbVJtxpNv9oXPgjRSfpF2bWpYb")?.mints,
    [mint0, mint1],
  );
  assert.equal(findCreatePoolInstruction([devnetIx]), null);
});

test("verify (POST) : parcours complet avec RPC simulé (succès, échec, non-signataire, CPMM malformé)", async () => {
  process.env.SOLANA_RPC_URL = "https://rpc.example.test";
  const wallet = Keypair.generate().publicKey;
  const mint0 = new PublicKey("So11111111111111111111111111111111111111112");
  const mint1 = new PublicKey("DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263");
  const accounts = Array.from({ length: 20 }, (_, i) =>
    i === 4 ? mint0 : i === 5 ? mint1 : Keypair.generate().publicKey,
  );
  const disc = [175, 175, 109, 31, 13, 152, 155, 237];
  const payload32 = new Uint8Array(32);
  payload32.set(disc, 0);

  const mkTx = (opts: { err?: unknown; signer?: boolean; data?: string; accts?: PublicKey[] } = {}) =>
    ({
      slot: 123,
      blockTime: 456,
      meta: { err: opts.err ?? null },
      transaction: {
        message: {
          accountKeys: [{ pubkey: wallet, signer: opts.signer ?? true, writable: true }],
          instructions: [
            {
              programId: new PublicKey("CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C"),
              data: opts.data ?? base58Encode(payload32),
              accounts: opts.accts ?? accounts,
            },
          ],
        },
      },
    }) as never;

  const original = Connection.prototype.getParsedTransaction;
  let nextTx: unknown = null;
  Connection.prototype.getParsedTransaction = (async () => nextTx) as never;
  try {
    const call = () =>
      verifyPost(
        jsonRequest("http://127.0.0.1/api/pools/verify", {
          wallet: wallet.toBase58(),
          signature: "signature-simulee",
        }),
      );

    // Transaction réussie, signée par le wallet, instruction CPMM valide (data base58, 32 o, 20 comptes).
    nextTx = mkTx();
    const ok = await call();
    assert.equal(ok.status, 200);
    const okBody = (await ok.json()) as { verified: boolean; operation: string; mints: string[] };
    assert.equal(okBody.verified, true);
    assert.equal(okBody.operation, "raydium_create_pool");
    assert.deepEqual(okBody.mints, [mint0.toBase58(), mint1.toBase58()]);

    // Transaction échouée on-chain.
    nextTx = mkTx({ err: { InstructionError: [0, "Custom"] } });
    const failed = await call();
    assert.equal(failed.status, 400);
    assert.equal(((await failed.json()) as { verified: boolean }).verified, false);

    // Wallet présent mais non signataire.
    nextTx = mkTx({ signer: false });
    const notSigner = await call();
    assert.equal(notSigner.status, 403);
    assert.equal(((await notSigner.json()) as { verified: boolean }).verified, false);

    // Instruction CPMM malformée : discriminant seul (8 octets au lieu de 32).
    nextTx = mkTx({ data: base58Encode(new Uint8Array(disc)) });
    const malformed = await call();
    assert.equal(malformed.status, 400);
    assert.equal(((await malformed.json()) as { verified: boolean }).verified, false);

    // Instruction CPMM malformée : 19 comptes au lieu de 20.
    nextTx = mkTx({ accts: accounts.slice(0, 19) });
    const incomplete = await call();
    assert.equal(incomplete.status, 400);
    assert.equal(((await incomplete.json()) as { verified: boolean }).verified, false);

    // Transaction introuvable.
    nextTx = null;
    const missing = await call();
    assert.equal(missing.status, 404);
    assert.equal(((await missing.json()) as { verified: boolean }).verified, false);
  } finally {
    Connection.prototype.getParsedTransaction = original;
  }
});

test("upload : corps multipart au-delà du plafond refusé (413)", async () => {
  const form = new FormData();
  form.set("tokenName", "Big");
  form.set("tokenSymbol", "BIG");
  form.set("tokenDecimals", "9");
  form.set("tokenSupply", "1");
  form.set(
    "tokenImage",
    new File([new Uint8Array(4 * 1024 * 1024)], "big.png", { type: "image/png" }),
  );
  const request = new Request("http://127.0.0.1/api/upload", { method: "POST", body: form });
  const response = await uploadPost(request);
  assert.equal(response.status, 413);
});
