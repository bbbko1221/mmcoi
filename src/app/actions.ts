"use server";

import {
  appendLocalData,
  claimLocalData,
  readLocalData,
  readWatchlist,
  removeLocalData,
  saveWatchlist,
  type EntryKind,
  type LocalData,
} from "@/lib/localData";
import { sanitizeHistoryEntry } from "@/lib/validation";

export async function loadLocalDataAction(): Promise<LocalData> {
  return readLocalData();
}

export async function appendLocalDataAction(
  kind: EntryKind,
  entry: Record<string, unknown>,
): Promise<LocalData> {
  if (kind !== "tokens" && kind !== "pools") throw new Error("Type d'entrée inconnu.");
  return appendLocalData(kind, sanitizeHistoryEntry(kind, entry));
}

export async function claimLocalDataAction(kind: EntryKind, key: string, wallet: string): Promise<LocalData> {
  if (kind !== "tokens" && kind !== "pools") throw new Error("Type d'entrée inconnu.");
  if (typeof key !== "string" || key.length > 200) throw new Error("Clé invalide.");
  if (typeof wallet !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(wallet)) {
    throw new Error("Adresse de wallet invalide.");
  }
  return claimLocalData(kind, key, wallet);
}

export async function loadWatchlistAction(): Promise<string[]> {
  return (await readWatchlist()).accounts;
}

export async function saveWatchlistAction(accounts: string[]): Promise<string[]> {
  if (!Array.isArray(accounts)) throw new Error("Liste invalide.");
  return (await saveWatchlist(accounts)).accounts;
}

export async function removeLocalDataAction(kind: EntryKind, key: string): Promise<LocalData> {
  if (kind !== "tokens" && kind !== "pools") throw new Error("Type d'entrée inconnu.");
  if (typeof key !== "string" || key.length > 200) throw new Error("Clé invalide.");
  return removeLocalData(kind, key);
}
