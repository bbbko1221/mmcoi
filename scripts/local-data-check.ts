import { existsSync, readFileSync, writeFileSync } from "node:fs";

import { appendLocalData, readLocalData, readWatchlist, saveWatchlist } from "../src/lib/localData";

async function main() {
  const before = await readLocalData();
  const baseline = { tokens: before.createdTokens.length, pools: before.createdPools.length };

  const afterToken = await appendLocalData("tokens", {
    tokenAddress: "TESTMINT111",
    name: "Test Token",
    symbol: "TST",
    txId: "TESTSIG",
  });
  const afterPool = await appendLocalData("pools", { txId: "POOLSIG", dex: "raydium-cpmm" });

  const exists = existsSync("./data/tokens.json");
  const raw = exists ? JSON.parse(readFileSync("./data/tokens.json", "utf8")) : null;

  console.log(`fichier data/tokens.json : ${exists ? "présent" : "absent"}`);
  console.log(`tokens=${afterToken.createdTokens.length} pools=${afterPool.createdPools.length}`);
  console.log(`JSON lisible : ${raw ? "oui" : "non"}`);
  console.log(`historique préservé (append, pas remplacement) : ${afterToken.createdTokens.length === baseline.tokens + 1}`);

  if (!exists || !raw) throw new Error("Fichier absent ou illisible.");
  if (afterToken.createdTokens.length !== baseline.tokens + 1) {
    throw new Error("Append invalide : l'historique ne doit pas être remplacé.");
  }
  if (afterPool.createdPools.length !== baseline.pools + 1) {
    throw new Error("Append pools invalide.");
  }

  const watchBefore = await readWatchlist();
  const watchAfter = await saveWatchlist([...watchBefore.accounts, "test_compte"]);
  if (!watchAfter.accounts.includes("test_compte")) throw new Error("Watchlist non persistée.");
  await saveWatchlist(watchBefore.accounts);

  // Le test ne laisse aucune trace dans l'historique réel.
  const final = await readLocalData();
  writeFileSync(
    "./data/tokens.json",
    JSON.stringify(
      {
        createdTokens: final.createdTokens.filter((item) => item.tokenAddress !== "TESTMINT111"),
        createdPools: final.createdPools.filter((item) => item.txId !== "POOLSIG"),
      },
      null,
      2,
    ),
    "utf8",
  );

  console.log("✅ Persistance locale ./data/tokens.json validée (append atomique + watchlist, état restauré).");
}

main().catch((error) => {
  console.error("❌ Échec:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
