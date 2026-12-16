import { mkdir, appendFile, copyFile, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

import { sanitizeHistoryEntry, sanitizeHistoryUpdate, statusRank } from "./validation";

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
/** Journal append-only des retraits d'historique (preuve locale, jamais réécrit). */
export const REMOVALS_FILE = path.join(DIR, "removals.jsonl");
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
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`Fichier ${FILE} illisible (racine inattendue). Restaurez ${BACKUP_FILE} ou corrigez le fichier.`);
  }
  if (!("createdTokens" in data) && !("createdPools" in data)) {
    throw new Error(`Fichier ${FILE} illisible (schéma inattendu). Restaurez ${BACKUP_FILE} ou corrigez le fichier.`);
  }
  for (const key of ["createdTokens", "createdPools"] as const) {
    if (data[key] !== undefined && !Array.isArray(data[key])) {
      throw new Error(`Fichier ${FILE} illisible (${key} n'est pas un tableau).`);
    }
  }
  return {
    createdTokens: parseEntries(data.createdTokens, "createdTokens"),
    createdPools: parseEntries(data.createdPools, "createdPools"),
  };
}

function parseEntries(value: unknown, label: string): Array<Record<string, unknown>> {
  if (value === undefined) return [];
  const entries = value as unknown[];
  if (entries.length > MAX_ENTRIES) {
    throw new Error(`Fichier ${FILE} illisible (${label} dépasse ${MAX_ENTRIES} entrées).`);
  }
  const seen = new Set<string>();
  entries.forEach((item, index) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`Fichier ${FILE} illisible (${label}[${index}] n'est pas un objet).`);
    }
    const record = item as Record<string, unknown>;
    if (record.tokenAddress !== undefined && typeof record.tokenAddress !== "string") {
      throw new Error(`Fichier ${FILE} illisible (${label}[${index}].tokenAddress).`);
    }
    if (record.txId !== undefined && typeof record.txId !== "string") {
      throw new Error(`Fichier ${FILE} illisible (${label}[${index}].txId).`);
    }
    const key = String(record.tokenAddress ?? record.txId ?? "");
    if (label === "createdTokens" && key) {
      if (seen.has(key)) throw new Error(`Fichier ${FILE} illisible (token en double: ${key}).`);
      seen.add(key);
    }
    if (label === "createdPools") {
      if (!record.txId) throw new Error(`Fichier ${FILE} illisible (pool sans txId à l'index ${index}).`);
      if (seen.has(key)) throw new Error(`Fichier ${FILE} illisible (pool en double: ${key}).`);
      seen.add(key);
    }
  });
  return entries as Array<Record<string, unknown>>;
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

/**
 * Supprime une entrée d'historique par clé exacte (tokenAddress ou txId), côté
 * LOCAL uniquement — aucune action on-chain. Chaque entrée effectivement
 * retirée est d'abord consignée dans removals.jsonl (append-only) : si le
 * journal ne peut pas être écrit, la suppression est abortée plutôt que de
 * devenir intraçable. Retirer une clé absente ne journalise rien.
 */
export async function removeLocalData(kind: EntryKind, key: string): Promise<LocalData> {
  if (!key) throw new Error("Clé manquante.");
  return serialize(async () => {
    const current = await readLocalData();
    const list = kind === "tokens" ? current.createdTokens : current.createdPools;
    const removed = list.filter((item) =>
      kind === "tokens"
        ? String(item.tokenAddress ?? item.txId ?? "") === key
        : String(item.txId ?? "") === key,
    );
    if (removed.length > 0) {
      await mkdir(DIR, { recursive: true });
      const lines = removed.map((item) => {
        const summary: Record<string, unknown> = {
          removedAt: new Date().toISOString(),
          kind,
          key,
        };
        for (const field of ["wallet", "tokenAddress", "txId", "name", "symbol", "dex", "status"] as const) {
          const value = item[field];
          if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
            summary[field] = value;
          }
        }
        return `${JSON.stringify(summary)}\n`;
      });
      await appendFile(REMOVALS_FILE, lines.join(""), "utf8");
    }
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

/**
 * Met à jour une entrée existante de façon idempotente et monotone :
 * - le statut ne régresse jamais (submitted < unknown < confirmed|failed) ;
 * - signatures/programs sont fusionnés en union dédupliquée ;
 * - confirmedAt/verifiedAt ne sont écrits qu'une fois ;
 * - aucun changement effectif → aucune écriture.
 */
export async function updateLocalData(
  kind: EntryKind,
  key: string,
  patch: Record<string, unknown>,
): Promise<LocalData> {
  if (!key || key.length > 200) throw new Error("Clé invalide.");
  const clean = sanitizeHistoryUpdate(kind, patch);
  return serialize(async () => {
    const current = await readLocalData();
    const list = (kind === "tokens" ? current.createdTokens : current.createdPools) as Array<Record<string, unknown>>;
    const entry = list.find(
      (item) =>
        String(item.tokenAddress ?? item.txId ?? "") === key || String(item.txId ?? "") === key,
    );
    if (!entry) throw new Error("Entrée introuvable.");

    let changed = false;
    const apply = (field: string, value: unknown, onlyIfAbsent = false) => {
      if (value === undefined) return;
      if (onlyIfAbsent && entry[field] !== undefined) return;
      if (JSON.stringify(entry[field]) !== JSON.stringify(value)) {
        entry[field] = value;
        changed = true;
      }
    };

    if (typeof clean.status === "string") {
      if (statusRank(clean.status) > statusRank(entry.status)) {
        entry.status = clean.status;
        changed = true;
      }
    }
    apply("confirmedAt", clean.confirmedAt, true);
    apply("verifiedAt", clean.verifiedAt, true);
    apply("slot", clean.slot, true);
    apply("statusCheckedAt", clean.statusCheckedAt);
    for (const field of ["signatures", "programs"] as const) {
      const incoming = clean[field];
      if (Array.isArray(incoming)) {
        const existing = Array.isArray(entry[field]) ? (entry[field] as string[]) : [];
        const merged = [...new Set([...existing, ...(incoming as string[])])].slice(0, 10);
        apply(field, merged);
      }
    }

    if (!changed) return current;
    await writeAtomic(current);
    return current;
  });
}
