/**
 * Persistance locale vérifiée dans un répertoire TEMPORAIRE isolé.
 * L'ancien comportement écrivait dans le vrai ./data/tokens.json puis le
 * restaurait par réécriture complète non atomique : une exécution concurrente
 * de l'app pendant la fenêtre pouvait perdre une entrée réelle (risque de
 * cohérence relevé par l'audit 5d4026a). Le cwd est donc basculé dans un tmp
 * AVANT l'import dynamique de localData (son répertoire est figé à l'import,
 * path.join(process.cwd(), "data")) — le fichier réel n'est jamais touché.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

async function main() {
  const repoCwd = process.cwd();
  const tmp = mkdtempSync(path.join(tmpdir(), "token-studio-localdata-check-"));
  try {
    process.chdir(tmp);
    const { appendLocalData, readLocalData, readWatchlist, saveWatchlist } =
      await import("../src/lib/localData");

    const before = await readLocalData();
    const baseline = { tokens: before.createdTokens.length, pools: before.createdPools.length };

    const afterToken = await appendLocalData("tokens", {
      tokenAddress: "TESTMINT111",
      name: "Test Token",
      symbol: "TST",
      txId: "TESTSIG",
    });
    const afterPool = await appendLocalData("pools", { txId: "POOLSIG", dex: "raydium-cpmm" });

    const isolatedFile = path.join(tmp, "data", "tokens.json");
    const exists = existsSync(isolatedFile);
    const raw = exists ? JSON.parse(readFileSync(isolatedFile, "utf8")) : null;

    console.log(`fichier isolé : ${isolatedFile} (${exists ? "présent" : "absent"})`);
    console.log(`tokens=${afterToken.createdTokens.length} pools=${afterPool.createdPools.length}`);
    console.log(`JSON lisible : ${raw ? "oui" : "non"}`);
    console.log(`historique préservé (append, pas remplacement) : ${afterToken.createdTokens.length === baseline.tokens + 1}`);

    if (!exists || !raw) throw new Error("Fichier isolé absent ou illisible.");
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

    console.log("✅ Persistance locale validée en isolement (append atomique + watchlist, ./data réel intact).");
  } finally {
    process.chdir(repoCwd);
    rmSync(tmp, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error("❌ Échec:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
