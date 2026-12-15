import { mkdir, copyFile, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { sanitizeHistoryEntry } from "./validation";

export type LocalToken = Record<string, unknown> & { tokenAddress?: string; txId?: string; wallet?: string };
export type LocalPool = Record<string, unknown> & { txId?: string; wallet?: string };
export type LocalData = { createdTokens: LocalToken[]; createdPools: LocalPool[] };
export type EntryKind = "tokens" | "pools";
export type Watchlist = { accounts: string[] };

const DIR = path.join(process.cwd(), "data");
export const SCHEMA_VERSION = 1;

const FILE = path.join(DIR, "tokens.json");
const BACKUP_FILE = `${FILE}.bak`;
const WATCH_FILE = path.join(DIR, "watchlist.json");
const MAX_ENTRIES = 1000;

// Sérialise les lectures/écritures dans un même processus Next.
let queue: Promise<unknown> = Promise.resolve();
function serialize<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task, task);
  queue = result.catch(() => undefined);
  return result;
}

function empty(): LocalData {
  return { createdTokens: [], createdPools: [] };
}

function asEntries(value: unknown): Array<Record<string, unknown>> {
  if (!Array.isArray(value)) return [];
  return value
    .filter((item): item is Record<string, unknown> => !!item && typeof item === "object" && !Array.isArray(item))
    .slice(-MAX_ENTRIES);
}

/**
 * Lit ./data/tokens.json (schéma v1, lecture v0 tolérée).
 * - fichier absent → structure vide
 * - fichier vide ou JSON invalide → erreur explicite (jamais d'écrasement masquant une corruption)
 */
export async function readLocalData(): Promise<LocalData> {
  let raw: string;
  try {
    raw = await readFile(FILE, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty();
    throw error;
  }
  if (!raw.trim()) {
    throw new Error(
      `Fichier ${FILE} vide ou tronqué. Restaurez ${BACKUP_FILE} ou déplacez le fichier avant de continuer.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`Fichier ${FILE} illisible (JSON invalide). Corrigez-le ou restaurez ${BACKUP_FILE}.`);
  }
  const data = parsed as Partial<LocalData> & { version?: unknown };
  if (typeof data.version === "number" && data.version > SCHEMA_VERSION) {
    throw new Error(`Version de schéma non prise en charge: ${data.version}.`);
  }
  if (!("createdTokens" in data) && !("createdPools" in data)) {
    throw new Error(`Fichier ${FILE} illisible (schéma inattendu). Restaurez ${BACKUP_FILE} ou corrigez le fichier.`);
  }
  return { createdTokens: asEntries(data.createdTokens), createdPools: asEntries(data.createdPools) };
}

async function writeAtomic(data: LocalData): Promise<void> {
  const { randomUUID } = await import("node:crypto");
  await mkdir(DIR, { recursive: true });
  // Sauvegarde de la dernière version valide avant remplacement.
  await copyFile(FILE, BACKUP_FILE).catch((error) => {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  });
  const tmp = `${FILE}.${randomUUID()}.tmp`;
  const payload = JSON.stringify({ version: SCHEMA_VERSION, ...data }, null, 2);
  await writeFile(tmp, payload, "utf8");
  await rename(tmp, FILE);
}

/** Ajoute une entrée sans jamais réécrire l'historique existant (lecture puis ajout côté serveur). */
export async function appendLocalData(kind: EntryKind, entry: Record<string, unknown>): Promise<LocalData> {
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new Error("Entrée invalide.");
  }
  if (Buffer.byteLength(JSON.stringify(entry), "utf8") > 8 * 1024) {
    throw new Error("Entrée trop volumineuse.");
  }
  const clean = sanitizeHistoryEntry(kind, entry);
  return serialize(async () => {
    const current = await readLocalData();
    const key = String(kind === "tokens" ? clean.tokenAddress ?? clean.txId ?? "" : clean.txId ?? "");
    const list = kind === "tokens" ? current.createdTokens : current.createdPools;
    if (key && list.some((item) => String(kind === "tokens" ? item.tokenAddress ?? item.txId ?? "" : item.txId ?? "") === key)) {
      return current; // idempotent : un retry ne duplique pas l'historique
    }
    if (kind === "tokens") {
      current.createdTokens = [...list as typeof current.createdTokens, clean as LocalToken].slice(-MAX_ENTRIES);
    } else {
      current.createdPools = [...list as typeof current.createdPools, clean as LocalPool].slice(-MAX_ENTRIES);
    }
    await writeAtomic(current);
    return current;
  });
}

/** Attribue explicitement une entrée héritée (sans wallet) au wallet courant. */
export async function claimLocalData(kind: EntryKind, key: string, wallet: string): Promise<LocalData> {
  if (!key) throw new Error("Clé manquante.");
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) throw new Error("Adresse de wallet invalide.");
  return serialize(async () => {
    const current = await readLocalData();
    const list = kind === "tokens" ? current.createdTokens : current.createdPools;
    const entry = list.find(
      (item) => String((kind === "tokens" ? item.tokenAddress ?? item.txId ?? "" : item.txId ?? "")) === key,
    );
    if (!entry) throw new Error("Entrée introuvable.");
    if (entry.wallet) throw new Error("Entrée déjà attribuée à un wallet.");
    entry.wallet = wallet;
    await writeAtomic(current);
    return current;
  });
}

export async function readWatchlist(): Promise<Watchlist> {
  try {
    const raw = await readFile(WATCH_FILE, "utf8");
    const parsed = JSON.parse(raw) as Partial<Watchlist>;
    return {
      accounts: Array.isArray(parsed.accounts)
        ? parsed.accounts.filter((item): item is string => typeof item === "string").slice(0, 100)
        : [],
    };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { accounts: [] };
    throw error;
  }
}

export async function saveWatchlist(accounts: string[]): Promise<Watchlist> {
  if (!Array.isArray(accounts)) throw new Error("Liste invalide.");
  const clean = [...new Set(
    accounts
      .filter((item): item is string => typeof item === "string")
      .map((item) => item.trim().replace(/^@/, ""))
      .filter((item) => /^[A-Za-z0-9_]{1,15}$/.test(item)),
  )].slice(0, 100);
  return serialize(async () => {
    await mkdir(DIR, { recursive: true });
    const { randomUUID } = await import("node:crypto");
    const tmp = `${WATCH_FILE}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify({ accounts: clean }, null, 2), "utf8");
    await rename(tmp, WATCH_FILE);
    return { accounts: clean };
  });
}

/** Supprime une entrée d'historique par clé (tokenAddress ou txId). */
export async function removeLocalData(kind: EntryKind, key: string): Promise<LocalData> {
  if (!key) throw new Error("Clé manquante.");
  return serialize(async () => {
    const current = await readLocalData();
    if (kind === "tokens") {
      current.createdTokens = current.createdTokens.filter(
        (item) => String(item.tokenAddress ?? item.txId ?? "") !== key,
      );
    } else {
      current.createdPools = current.createdPools.filter((item) => String(item.txId ?? "") !== key);
    }
    await writeAtomic(current);
    return current;
  });
}
