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

export type PreparedInstructionLike = {
  programId: string;
  keys: string[];
  data: Uint8Array;
};

export type PreparedTransactionLike = {
  feePayer: string | null;
  instructions: PreparedInstructionLike[];
};

export type ExpectedPool = {
  mintA: string;
  mintB: string;
  amountA: bigint;
  amountB: bigint;
  ataA?: string;
  ataB?: string;
};

const BASE58_ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

function base58Encode(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  let value = 0n;
  for (const byte of bytes) value = value * 256n + BigInt(byte);
  let encoded = "";
  while (value > 0n) {
    encoded = BASE58_ALPHABET[Number(value % 58n)] + encoded;
    value /= 58n;
  }
  return "1".repeat(zeros) + encoded;
}

function readU64(data: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let i = 0; i < 8; i += 1) {
    value |= BigInt(data[offset + i] ?? 0) << BigInt(i * 8);
  }
  return value;
}

const RENT_BUFFER = 30_000_000n;

/**
 * Validation d'intégrité d'une transaction préparée côté serveur, AVANT signature.
 *
 * Contrôles effectués :
 * - payeur == wallet connecté ;
 * - programmes ∈ allowlist CPMM/Token/ATA/ComputeBudget/System/Rent ;
 * - (mode pool) exactement 1 instruction CPMM contenant les deux mints attendus ;
 * - transferts SPL : source ∈ {ATA A, ATA B, compte créé dans la tx}, destination ∈
 *   {comptes de l'instruction CPMM, compte créé}, montant == montant attendu pour la source ;
 * - transferts System : destination ∈ {comptes CPMM, compte créé}, montant ≤ amountB + marge rent ;
 * - autres discriminants Token/System refusés.
 *
 * Limite résiduelle : les données internes de l'instruction CPMM (encodage SDK) ne sont pas
 * décodées champ par champ ; la simulation (`simulateTransaction`) reste appliquée en amont.
 * Sans `expected` (transaction de préparation ATA), tout transfert ou instruction CPMM est refusé.
 */
export function assertPreparedTransaction(
  transaction: PreparedTransactionLike,
  wallet: string,
  expected?: ExpectedPool,
): void {
  if (!transaction.feePayer || transaction.feePayer !== wallet) {
    throw new Error("Transaction refusée : le payeur ne correspond pas au wallet connecté.");
  }
  if (transaction.instructions.length === 0 || transaction.instructions.length > 24) {
    throw new Error("Transaction refusée : nombre d'instructions invalide.");
  }
  for (const instruction of transaction.instructions) {
    if (!ALLOWED_POOL_PROGRAMS.has(instruction.programId)) {
      throw new Error(`Transaction refusée : programme inattendu ${instruction.programId}.`);
    }
  }

  const cpmm = transaction.instructions.filter((i) => i.programId === RAYDIUM_CPMM_PROGRAM_ID);
  if (!expected) {
    if (cpmm.length > 0) throw new Error("Transaction refusée : instruction de pool inattendue.");
  } else {
    if (cpmm.length !== 1) {
      throw new Error("Transaction refusée : exactement une instruction de création de pool est attendue.");
    }
    const cpmmKeys = cpmm[0].keys;
    if (!cpmmKeys.includes(expected.mintA) || !cpmmKeys.includes(expected.mintB)) {
      throw new Error("Transaction refusée : les mints du pool ne correspondent pas à la demande.");
    }
  }

  const created = new Set<string>();
  for (const instruction of transaction.instructions) {
    if (instruction.programId === SYSTEM_PROGRAM_ID && instruction.data[0] === 0 && instruction.keys[1]) {
      created.add(instruction.keys[1]);
    }
  }
  const cpmmKeys = new Set(cpmm[0]?.keys ?? []);
  const isVaultDest = (key: string) => cpmmKeys.has(key) || created.has(key);
  const isKnownSource = (key: string) =>
    key === expected?.ataA || key === expected?.ataB || created.has(key);

  for (const instruction of transaction.instructions) {
    const disc = instruction.data[0];

    if (instruction.programId === TOKEN_PROGRAM_ID_BASE58) {
      if (!expected) {
        throw new Error("Transaction refusée : instruction Token inattendue dans la préparation.");
      }
      if (disc === 3 || disc === 12) {
        const [source, dest] = instruction.keys;
        if (!source || !dest || !isKnownSource(source) || !isVaultDest(dest)) {
          throw new Error("Transaction refusée : transfert token vers une destination inattendue.");
        }
        const amount = readU64(instruction.data, 1);
        const wanted = source === expected.ataA ? expected.amountA : expected.amountB;
        if (amount !== wanted) {
          throw new Error("Transaction refusée : montant du transfert token inattendu.");
        }
      } else if (disc === 1 || disc === 9) {
        // InitializeAccount / CloseAccount : uniquement sur un compte créé dans la tx.
        if (!instruction.keys[0] || !created.has(instruction.keys[0])) {
          throw new Error("Transaction refusée : instruction Token non autorisée.");
        }
      } else {
        throw new Error("Transaction refusée : instruction Token non autorisée.");
      }
      continue;
    }

    if (instruction.programId === SYSTEM_PROGRAM_ID) {
      if (disc === 0) {
        const lamports = readU64(instruction.data, 1);
        const owner = base58Encode(instruction.data.subarray(17, 49));
        const allowedOwners = new Set([
          TOKEN_PROGRAM_ID_BASE58,
          ASSOCIATED_TOKEN_PROGRAM_ID,
          SYSTEM_PROGRAM_ID,
        ]);
        if (!allowedOwners.has(owner)) {
          throw new Error("Transaction refusée : propriétaire de compte créé inattendu.");
        }
        if (expected && lamports > expected.amountB + RENT_BUFFER + 10_000_000n) {
          throw new Error("Transaction refusée : lamports créés excessifs.");
        }
      } else if (disc === 2) {
        if (!expected) throw new Error("Transaction refusée : transfert SOL inattendu en préparation.");
        const dest = instruction.keys[1];
        const lamports = readU64(instruction.data, 1);
        if (!dest || !isVaultDest(dest)) {
          throw new Error("Transaction refusée : transfert SOL vers une destination inattendue.");
        }
        if (lamports > expected.amountB + RENT_BUFFER) {
          throw new Error("Transaction refusée : montant SOL transféré excessif.");
        }
      } else {
        throw new Error("Transaction refusée : instruction System non autorisée.");
      }
      continue;
    }

    if (instruction.programId === ASSOCIATED_TOKEN_PROGRAM_ID) {
      // Création d'ATA : discrimine uniquement les comptes attendus quand fournis.
      if (expected && instruction.keys[1] && expected.ataA && instruction.keys[1] !== expected.ataA && instruction.keys[1] !== expected.ataB) {
        throw new Error("Transaction refusée : ATA inattendue.");
      }
    }
  }
}
