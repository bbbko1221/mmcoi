/** Lecture bornée d'un flux : annule dès que la limite est dépassée, sans tout bufferiser. */
export async function readBounded(
  body: ReadableStream<Uint8Array> | null,
  maxBytes: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if (!body) return new Uint8Array(0);
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total) as Uint8Array<ArrayBuffer>;
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

export type JsonReadResult<T> =
  | { ok: true; value: T }
  | { ok: false; status: number; error: string };

/** Lit un corps JSON avec plafond réel (streaming), avant tout parsing applicatif. */
export async function readJsonBounded<T = unknown>(
  request: Request,
  maxBytes = 64 * 1024,
): Promise<JsonReadResult<T>> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { ok: false, status: 413, error: "Corps trop volumineux." };
  }
  const bytes = await readBounded(request.body, maxBytes);
  if (bytes === null) return { ok: false, status: 413, error: "Corps trop volumineux." };
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) as T };
  } catch {
    return { ok: false, status: 400, error: "Corps JSON invalide." };
  }
}
