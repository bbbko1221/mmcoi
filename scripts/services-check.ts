/** Vérifie Helius (devnet/mainnet) et Pinata (pin fichier + JSON, gateway, puis unpin). */
import "./load-env";

import { Connection } from "@solana/web3.js";

import { pinataEnabled, pinFile, pinJson } from "../src/lib/ipfs";

const PNG_1PX = Uint8Array.from(
  Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==",
    "base64",
  ),
);

async function unpin(cid: string): Promise<string> {
  const jwt = process.env.PINATA_JWT?.trim();
  const key = process.env.PINATA_API_KEY?.trim();
  const secret = process.env.PINATA_API_SECRET?.trim();
  const headers: Record<string, string> = jwt
    ? { authorization: `Bearer ${jwt}` }
    : { pinata_api_key: key ?? "", pinata_secret_api_key: secret ?? "" };
  const response = await fetch(`https://api.pinata.cloud/pinning/unpin/${cid}`, {
    method: "DELETE",
    headers,
    signal: AbortSignal.timeout(30_000),
  });
  return `${response.status}`;
}

async function main() {
  // --- Helius ---
  for (const [label, url] of [
    ["devnet", process.env.SOLANA_RPC_URL],
    ["mainnet", process.env.SOLANA_MAINNET_RPC_URL],
  ] as const) {
    if (!url) {
      console.log(`${label}: non configuré`);
      continue;
    }
    try {
      const connection = new Connection(url, "confirmed");
      const version = await connection.getVersion();
      const slot = await connection.getSlot();
      console.log(`${label}: OK · solana-core ${version["solana-core"]} · slot ${slot}`);
    } catch (error) {
      console.log(`${label}: ÉCHEC · ${error instanceof Error ? error.message : error}`);
      process.exitCode = 1;
    }
  }

  // --- Pinata ---
  if (!pinataEnabled()) {
    console.log("pinata: non configuré (PINATA_JWT absent)");
    return;
  }

  const created: string[] = [];
  try {
    const image = await pinFile(PNG_1PX, "token-studio-check.png", "image/png");
    created.push(image.cid);
    console.log(`pinata fichier: OK · cid ${image.cid}`);

    const json = await pinJson(
      { name: "Token Studio Check", symbol: "TSC", image: image.uri },
      "token-studio-check",
    );
    created.push(json.cid);
    console.log(`pinata json: OK · cid ${json.cid}`);

    const gatewayResponse = await fetch(json.uri, { signal: AbortSignal.timeout(30_000) });
    const body = (await gatewayResponse.json()) as { name?: string };
    console.log(`gateway: HTTP ${gatewayResponse.status} · name=${body.name}`);
    if (!gatewayResponse.ok || body.name !== "Token Studio Check") {
      throw new Error("Contenu gateway inattendu.");
    }
    console.log("✅ Pinata validé (fichier + JSON + gateway).");
  } finally {
    for (const cid of created) {
      const status = await unpin(cid).catch(() => "n/a");
      console.log(`unpin ${cid}: HTTP ${status}`);
    }
  }
}

main().catch((error) => {
  console.error("❌ Échec:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
