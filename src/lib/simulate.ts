import { PublicKey } from "@solana/web3.js";
import type { Connection, Transaction } from "@solana/web3.js";

export type SimulationReport = {
  ok: boolean;
  unitsConsumed?: number;
  error?: string;
  logs: string[];
};

/**
 * Simule la transaction AVANT signature wallet.
 * `sigVerify: false` + `replaceRecentBlockhash: true` permettent de simuler
 * une transaction partiellement signée (mint) sans la signature du payer.
 */
export async function simulateTransaction(
  connection: Connection,
  transaction: Transaction,
): Promise<SimulationReport> {
  try {
    const result = await connection.simulateTransaction(transaction, [], false);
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

export function formatSimulation(report: SimulationReport): string {
  if (!report.ok) {
    return `Simulation échouée : ${report.error ?? "erreur inconnue"}`;
  }
  return `Simulation OK${report.unitsConsumed ? ` · ${report.unitsConsumed.toLocaleString("fr-FR")} unités de calcul` : ""}`;
}
