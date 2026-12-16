import {
  VersionedTransaction,
  type Connection,
  type Keypair,
  type Transaction,
} from "@solana/web3.js";

export type SimulationReport = {
  ok: boolean;
  unitsConsumed?: number;
  error?: string;
  logs: string[];
};

/**
 * Simule la transaction AVANT signature wallet.
 *
 * API moderne uniquement : l'ancien overload déprécié
 * `simulateTransaction(tx, signers, includeAccounts)` appelle
 * `transaction.sign(...signers)` dès que le tableau est défini — avec `[]`
 * il lève « No signers » avant tout appel RPC (bug corrigé ici).
 * On convertit donc en VersionedTransaction en conservant les signatures
 * partielles déjà présentes (ex. clé du mint), puis on simule avec
 * `sigVerify: false` + `replaceRecentBlockhash: true` : la signature du
 * payeur n'est pas encore requise et ne fausse pas le résultat.
 */
export async function simulateTransaction(
  connection: Connection,
  transaction: Transaction,
): Promise<SimulationReport> {
  try {
    const versioned = new VersionedTransaction(transaction.compileMessage());
    for (const entry of transaction.signatures) {
      if (!entry.signature) continue;
      const index = versioned.message.staticAccountKeys.findIndex((key) => key.equals(entry.publicKey));
      if (index >= 0) versioned.signatures[index] = new Uint8Array(entry.signature);
    }
    const result = await connection.simulateTransaction(versioned, {
      sigVerify: false,
      replaceRecentBlockhash: true,
    });
    const value = result.value;
    return {
      ok: value.err === null,
      unitsConsumed: value.unitsConsumed ?? undefined,
      error: value.err ? JSON.stringify(value.err).slice(0, 300) : undefined,
      logs: value.logs ?? [],
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message.slice(0, 300) : "Simulation impossible.",
      logs: [],
    };
  }
}

/**
 * Rafraîchit le `recentBlockhash` juste avant la demande de signature wallet.
 * Contexte : notre simulation remplace le blockhash côté RPC (toujours verte),
 * mais Phantom simule la transaction TELLE QUELLE avec son propre nœud — un
 * blockhash vieilli entre le build (après upload) et l'ouverture de Phantom
 * fait échouer SA simulation (« Échec de la simulation ») alors que la nôtre
 * passe. Rafraîchir au dernier moment réduit la fenêtre à quelques secondes.
 * Les signataires déjà présents (clé du mint, signature partielle du builder)
 * sont re-signés pour le nouveau message ; sans signataire local, aucun
 * changement de signature n'a lieu (flux wallet seul, ex. pool préparé serveur).
 */
export async function refreshTransactionBlockhash(
  connection: Connection,
  transaction: Transaction,
  signers: Keypair[] = [],
): Promise<void> {
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  transaction.recentBlockhash = blockhash;
  if (signers.length > 0) {
    transaction.partialSign(...signers);
  }
}

export function formatSimulation(report: SimulationReport): string {
  if (!report.ok) {
    return `Simulation échouée : ${report.error ?? "erreur inconnue"}`;
  }
  return `Simulation OK${report.unitsConsumed ? ` · ${report.unitsConsumed.toLocaleString("fr-FR")} unités de calcul` : ""}`;
}
