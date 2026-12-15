import { PublicKey } from "@solana/web3.js";

import { base58DecodeBytes } from "./liquidityTx";

export const CPMM_PROGRAM_ID = "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C";
export const CPMM_CREATE_POOL_DISCRIMINATOR = [175, 175, 109, 31, 13, 152, 155, 237] as const;
/** Longueur exacte des données `initialize` du SDK actuel (disc 8 + 2×u64 + openTime u64). */
export const CPMM_CREATE_POOL_DATA_LENGTH = 32;

export type DecodedInstructionLike = {
  programId: { toBase58(): string };
  /** PartiallyDecodedInstruction : chaîne base58. Uint8Array accepté pour les tests. */
  data?: Uint8Array | string;
  accounts?: Array<{ toBase58(): string }>;
};

function decodeInstructionData(data: Uint8Array | string | undefined): Uint8Array | null {
  if (!data) return null;
  if (typeof data === "string") {
    try {
      // Décodage générique exact : aucun padding (contrairement aux clés publiques).
      return base58DecodeBytes(data);
    } catch {
      return null;
    }
  }
  return data;
}

/**
 * Identifie une création de pool CPMM dans des instructions au format
 * `getParsedTransaction` (data base58, accounts en PublicKey) pour le programme
 * du cluster visé (mainnet par défaut, Devnet via `cpmmProgramId`).
 * Exige : exactement 32 octets de données, discriminant `initialize`,
 * exactement 20 comptes, mints valides en positions 4/5.
 */
export function findCreatePoolInstruction(
  instructions: DecodedInstructionLike[],
  cpmmProgramId: string = CPMM_PROGRAM_ID,
): { mints: [string, string] } | null {
  for (const instruction of instructions) {
    if (instruction.programId.toBase58() !== cpmmProgramId) continue;
    const bytes = decodeInstructionData(instruction.data);
    if (!bytes || bytes.length !== CPMM_CREATE_POOL_DATA_LENGTH) continue;
    if (!CPMM_CREATE_POOL_DISCRIMINATOR.every((byte, index) => bytes[index] === byte)) continue;

    const accounts = instruction.accounts ?? [];
    if (accounts.length !== 20) return null;
    const mint0 = accounts[4]?.toBase58();
    const mint1 = accounts[5]?.toBase58();
    if (!mint0 || !mint1) return null;
    try {
      new PublicKey(mint0);
      new PublicKey(mint1);
    } catch {
      return null;
    }
    return { mints: [mint0, mint1] };
  }
  return null;
}
