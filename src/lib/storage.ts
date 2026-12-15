import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

const DATA_ROOT = path.join(process.cwd(), ".data");
const ALLOWED_DIRS = new Set(["uploads", "metadata"]);

export async function storeLocal(
  kind: "uploads" | "metadata",
  extension: string,
  bytes: Buffer,
): Promise<string> {
  const directory = path.join(DATA_ROOT, kind);
  await mkdir(directory, { recursive: true });

  const safeExtension = extension.replace(/[^a-z0-9]/gi, "").slice(0, 8) || "bin";
  const filename = `${randomUUID()}.${safeExtension}`;
  await writeFile(path.join(directory, filename), bytes);

  return `/api/files/${kind}/${filename}`;
}

/** Résout un chemin de fichier stocké, en refusant toute traversée. */
export function resolveStoredPath(segments: string[]): string | null {
  if (segments.length !== 2) return null;
  const [kind, filename] = segments;
  if (!ALLOWED_DIRS.has(kind)) return null;
  if (!/^[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(filename)) return null;
  return path.join(DATA_ROOT, kind, filename);
}
