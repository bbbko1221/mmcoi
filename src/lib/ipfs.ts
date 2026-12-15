/** Pinning IPFS : Pinata (JWT) ou endpoint générique compatible. Aucun secret côté client. */

const PINATA_FILE_URL = "https://api.pinata.cloud/pinning/pinFileToIPFS";
const PINATA_JSON_URL = "https://api.pinata.cloud/pinning/pinJSONToIPFS";

export type PinResult = { cid: string; uri: string };

function gateway(): string {
  return (process.env.PINATA_GATEWAY ?? "https://gateway.pinata.cloud").replace(/\/$/, "");
}

export function pinataEnabled(): boolean {
  if (process.env.PINATA_JWT?.trim()) return true;
  return Boolean(process.env.PINATA_API_KEY?.trim() && process.env.PINATA_API_SECRET?.trim());
}

function authHeaders(): Record<string, string> {
  const jwt = process.env.PINATA_JWT?.trim();
  if (jwt) return { authorization: `Bearer ${jwt}` };
  const key = process.env.PINATA_API_KEY?.trim();
  const secret = process.env.PINATA_API_SECRET?.trim();
  if (key && secret) return { pinata_api_key: key, pinata_secret_api_key: secret };
  return {};
}

async function readCid(response: Response): Promise<string> {
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Pinata HTTP ${response.status}: ${body.slice(0, 200)}`);
  }
  const data = (await response.json()) as { IpfsHash?: unknown; cid?: unknown };
  const cid = typeof data.IpfsHash === "string" ? data.IpfsHash : data.cid;
  if (typeof cid !== "string" || !cid) throw new Error("Réponse Pinata sans CID.");
  return cid;
}

export async function pinFile(
  bytes: Uint8Array,
  filename: string,
  contentType: string,
): Promise<PinResult> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(bytes)], { type: contentType }), filename);
  form.append(
    "pinataMetadata",
    JSON.stringify({ name: `token-studio-${filename}`, keyvalues: { app: "token-studio-local" } }),
  );

  const response = await fetch(PINATA_FILE_URL, {
    method: "POST",
    headers: authHeaders(),
    body: form,
    signal: AbortSignal.timeout(60_000),
  });
  const cid = await readCid(response);
  return { cid, uri: `${gateway()}/ipfs/${cid}` };
}

export async function pinJson(metadata: Record<string, unknown>, name: string): Promise<PinResult> {
  const response = await fetch(PINATA_JSON_URL, {
    method: "POST",
    headers: { "content-type": "application/json", ...authHeaders() },
    body: JSON.stringify({
      pinataContent: metadata,
      pinataMetadata: { name: `token-studio-${name}.json`, keyvalues: { app: "token-studio-local" } },
    }),
    signal: AbortSignal.timeout(60_000),
  });
  const cid = await readCid(response);
  return { cid, uri: `${gateway()}/ipfs/${cid}` };
}
