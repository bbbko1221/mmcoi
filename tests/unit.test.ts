import assert from "node:assert/strict";
import { mkdtempSync, rmSync, readFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { byteLength, validateTokenForm } from "../src/lib/validation";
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
  } finally {
    process.chdir(previous);
    rmSync(dir, { recursive: true, force: true });
  }
});
