import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  RAYDIUM_CPMM_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID_BASE58,
} from "./constants";

export const ALLOWED_POOL_PROGRAMS = new Set([
  RAYDIUM_CPMM_PROGRAM_ID,
  TOKEN_PROGRAM_ID_BASE58,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  "SysvarRent111111111111111111111111111111111",
]);

export const LAMPORTS_PER_SOL = 1_000_000_000;

/** Validation pure des montants (entiers bruts, BigInt : aucune perte de précision). */
export function validatePoolAmounts(amountA: string, amountB: string): string | null {
  if (!/^\d+$/.test(amountA.trim()) || BigInt(amountA.trim()) <= 0n) {
    return "Montant token invalide.";
  }
  if (!/^\d+$/.test(amountB.trim()) || BigInt(amountB.trim()) <= 0n) {
    return "Montant SOL invalide.";
  }
  return null;
}

export function buildPoolConfirmMessage(params: {
  mintA: string;
  amountA: string;
  amountB: string;
  createFeeLamports: number;
}): string {
  const sol = Number(BigInt(params.amountB)) / LAMPORTS_PER_SOL;
  const fee = params.createFeeLamports / LAMPORTS_PER_SOL;
  return (
    `Créer un pool Raydium CPMM ?\n\n` +
    `Token déposé : ${params.amountA} unités brutes de ${params.mintA}\n` +
    `SOL déposé : ${sol.toFixed(4)} SOL\n` +
    `Frais de création du pool : ${fee.toFixed(4)} SOL\n` +
    `Total SOL estimé : ${(sol + fee).toFixed(4)} SOL\n\n` +
    `Aucun frais de service n'est ajouté par l'application.`
  );
}

/**
 * Vérifie une transaction préparée côté serveur avant signature :
 * payeur = wallet connecté, et seuls les programmes attendus sont présents.
 * (Limite connue : ne vérifie pas les comptes/montants des instructions — voir docs/audit.)
 */
export function assertPreparedTransaction(params: {
  feePayer: string | null;
  wallet: string;
  programIds: string[];
}): void {
  if (!params.feePayer || params.feePayer !== params.wallet) {
    throw new Error("Transaction refusée : le payeur ne correspond pas au wallet connecté.");
  }
  const foreign = params.programIds.find((id) => !ALLOWED_POOL_PROGRAMS.has(id));
  if (foreign) {
    throw new Error(`Transaction refusée : programme inattendu ${foreign}.`);
  }
}
