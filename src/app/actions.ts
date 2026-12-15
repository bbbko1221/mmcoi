"use server";

import {
  appendLocalData,
  claimLocalData,
  readLocalData,
  readWatchlist,
  removeLocalData,
  saveWatchlist,
  updateLocalData,
  type EntryKind,
  type LocalData,
} from "@/lib/localData";
import { sanitizeHistoryEntry, sanitizeHistoryUpdate } from "@/lib/validation";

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

export async function updateLocalDataAction(
  kind: EntryKind,
  key: string,
  patch: Record<string, unknown>,
): Promise<LocalData> {
  if (kind !== "tokens" && kind !== "pools") throw new Error("Type d'entrée inconnu.");
  if (typeof key !== "string" || !key || key.length > 200) throw new Error("Clé invalide.");
  return updateLocalData(kind, key, sanitizeHistoryUpdate(kind, patch));
}

/**
 * Réconcilie les entrées restées "submitted" (confirmation interrompue) avec l'état on-chain.
 * Tokens : un mint lisible prouve la création. Pools : seul le statut de signature fait foi.
 * Un RPC en panne laisse le statut inchangé ; une signature inconnue du nœud passe en "unknown".
 */
export async function reconcileSubmittedAction(): Promise<LocalData> {
  const rpc = process.env.SOLANA_RPC_URL;
  let data = await readLocalData();
  if (!rpc) return data;

  const submitted = [
    ...data.createdTokens
      .filter((item) => item.status === "submitted" && typeof item.txId === "string")
      .map((item) => ({ kind: "tokens" as EntryKind, key: String(item.tokenAddress ?? item.txId), txId: item.txId as string, mint: String(item.tokenAddress ?? "") })),
    ...data.createdPools
      .filter((item) => item.status === "submitted" && typeof item.txId === "string")
      .map((item) => ({ kind: "pools" as EntryKind, key: String(item.txId), txId: item.txId as string, mint: "" })),
  ];
  if (submitted.length === 0) return data;

  const { Connection, PublicKey } = await import("@solana/web3.js");
  const { getMint } = await import("@solana/spl-token");
  const connection = new Connection(rpc, "confirmed");
  const nowIso = new Date().toISOString();

  for (const item of submitted) {
    try {
      const { value } = await connection.getSignatureStatuses([item.txId], {
        searchTransactionHistory: true,
      });
      const status = value[0];
      if (status?.err) {
        data = await updateLocalData(item.kind, item.key, { status: "failed", statusCheckedAt: nowIso });
        continue;
      }
      if (status && (status.confirmationStatus === "confirmed" || status.confirmationStatus === "finalized" || status.confirmations === null)) {
        data = await updateLocalData(item.kind, item.key, {
          status: "confirmed",
          confirmedAt: nowIso,
          statusCheckedAt: nowIso,
          slot: status.slot,
        });
        continue;
      }
      if (item.kind === "tokens" && item.mint) {
        try {
          await getMint(connection, new PublicKey(item.mint), "confirmed");
          data = await updateLocalData(item.kind, item.key, {
            status: "confirmed",
            confirmedAt: nowIso,
            statusCheckedAt: nowIso,
          });
          continue;
        } catch {
          // Mint illisible : on tranche ci-dessous avec le statut de signature (null → unknown).
        }
      }
      data = await updateLocalData(item.kind, item.key, { status: "unknown", statusCheckedAt: nowIso });
    } catch {
      // RPC en panne : statut conservé tel quel.
    }
  }
  return data;
}
