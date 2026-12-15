"use server";

import {
  appendLocalData,
  readLocalData,
  readWatchlist,
  removeLocalData,
  saveWatchlist,
  type EntryKind,
  type LocalData,
} from "@/lib/localData";

export async function loadLocalDataAction(): Promise<LocalData> {
  return readLocalData();
}

export async function appendLocalDataAction(
  kind: EntryKind,
  entry: Record<string, unknown>,
): Promise<LocalData> {
  if (kind !== "tokens" && kind !== "pools") throw new Error("Type d'entrée inconnu.");
  return appendLocalData(kind, entry);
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
