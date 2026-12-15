import assert from "node:assert/strict";
import { test } from "node:test";

import { POST as rpcPost } from "../src/app/api/rpc/route";
import { POST as preparePost } from "../src/app/api/pools/raydium/prepare/route";
import { POST as verifyPost } from "../src/app/api/pools/verify/route";
import { GET as trendingGet } from "../src/app/api/trending/route";
import { POST as uploadPost } from "../src/app/api/upload/route";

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
