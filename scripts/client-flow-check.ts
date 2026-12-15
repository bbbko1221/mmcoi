/**
 * Vérifie le comportement client sans navigateur :
 * 1. `new Connection("/api/rpc")` échoue (bug historique).
 * 2. `rpcEndpoint()` renvoie une URL absolue acceptée par web3.js.
 * 3. `confirmSignature` n'utilise que getSignatureStatuses (pas de WebSocket ni getBlockHeight).
 */
import { Connection } from "@solana/web3.js";

import { rpcEndpoint } from "../src/lib/clientRpc";
import { confirmSignature } from "../src/lib/confirmSignature";

function assert(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

async function main() {
  // 1. Le bug.
  let threw = false;
  try {
    new Connection("/api/rpc", "confirmed");
  } catch {
    threw = true;
  }
  assert(threw, "web3.js devrait refuser une URL relative (bug attendu).");
  console.log("1. URL relative refusée par web3.js : confirmé");

  // 2. Le correctif.
  (globalThis as unknown as { window?: unknown }).window = {
    location: { origin: "http://127.0.0.1:3000" },
  };
  const endpoint = rpcEndpoint();
  assert(/^http:\/\/127\.0\.0\.1:3000\/api\/rpc$/.test(endpoint), `URL inattendue: ${endpoint}`);
  const connection = new Connection(endpoint, "confirmed");
  assert(connection.rpcEndpoint === endpoint, "Connection n'a pas retenu l'endpoint.");
  console.log(`2. rpcEndpoint() = ${endpoint} · Connection construite : OK`);
  delete (globalThis as unknown as { window?: unknown }).window;

  // 3. Confirmation par polling uniquement.
  const calls: string[] = [];
  let polls = 0;
  const fake = {
    async getSignatureStatuses() {
      calls.push("getSignatureStatuses");
      polls += 1;
      if (polls < 2) return { context: { slot: 1 }, value: [null] };
      return {
        context: { slot: 1 },
        value: [{ slot: 1, confirmations: 1, err: null, confirmationStatus: "confirmed" }],
      };
    },
  };
  const status = await confirmSignature(fake as unknown as Connection, "sig", { timeoutMs: 5_000 });
  assert(status.confirmationStatus === "confirmed", "Statut de confirmation inattendu.");
  assert(calls.every((call) => call === "getSignatureStatuses"), "Appel inattendu pendant la confirmation.");
  assert(polls === 2, `Nombre de polls inattendu: ${polls}`);
  console.log(`3. confirmSignature : ${polls} polls getSignatureStatuses, aucun autre appel : OK`);

  // 4. Erreur on-chain correctement propagée.
  const failing = {
    async getSignatureStatuses() {
      return {
        context: { slot: 1 },
        value: [{ slot: 1, confirmations: 1, err: { InstructionError: [0, "Custom"] }, confirmationStatus: "confirmed" }],
      };
    },
  };
  let failed = false;
  try {
    await confirmSignature(failing as unknown as Connection, "sig", { timeoutMs: 5_000 });
  } catch {
    failed = true;
  }
  assert(failed, "Une transaction en erreur doit lever.");
  console.log("4. Erreur on-chain propagée : OK");

  console.log("\n✅ Flux client validé (URL RPC + confirmation par polling).");
}

main().catch((error) => {
  console.error("❌ Échec:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
