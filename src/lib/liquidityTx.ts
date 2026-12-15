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

export function base58Encode(bytes: Uint8Array): string {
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

function requireLength(data: Uint8Array, min: number, label: string): void {
  if (data.length < min) {
    throw new Error(`Transaction refusée : données ${label} trop courtes.`);
  }
}

function readU32(data: Uint8Array, offset: number): number {
  return (
    (data[offset] ?? 0) |
    ((data[offset + 1] ?? 0) << 8) |
    ((data[offset + 2] ?? 0) << 16) |
    ((data[offset + 3] ?? 0) << 24)
  ) >>> 0;
}

function readU64(data: Uint8Array, offset: number): bigint {
  let value = 0n;
  for (let i = 0; i < 8; i += 1) {
    value |= BigInt(data[offset + i] ?? 0) << BigInt(i * 8);
  }
  return value;
}

const RENT_BUFFER = 30_000_000n;
const MAX_ACCOUNT_SPACE = 10_240n;

/** Discriminant System Program : u32 little-endian (CreateAccount=0, Transfer=2). */
function systemDisc(instruction: PreparedInstructionLike): number {
  requireLength(instruction.data, 4, "System");
  return readU32(instruction.data, 0);
}

/**
 * Validation d-intégrité d-une transaction préparée côté serveur, AVANT signature.
 *
 * Formats officiels appliqués :
 * - System Program : discriminant u32 ; CreateAccount = lamports u64 @4, space u64 @12,
 *   owner 32 octets @20..52 ; Transfer = lamports u64 @4.
 * - SPL Token : discriminant u8 ; Transfer (3) = [source, destination, autorité] + montant u64 @1 ;
 *   TransferChecked (12) = [source, mint, destination, autorité] + montant u64 @1 + décimales @9.
 *
 * Contrôles : payeur == wallet ; programmes allowlistés ; (mode pool) exactement 1 instruction
 * CPMM contenant les deux mints attendus ; transferts token uniquement depuis les ATA attendues
 * (ou un compte créé dans la tx) vers les coffres du pool / compte créé, montant exact ;
 * TransferChecked vérifie en outre que le mint correspond à la source ; transferts SOL bornés.
 *
 * Limite résiduelle : les données internes de l-instruction CPMM (encodage SDK) ne sont pas
 * décodées champ par champ ; la simulation (`simulateTransaction`) reste appliquée en amont.
 * Sans `expected` (préparation ATA), tout transfert ou instruction CPMM est refusé.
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
    if (instruction.data.length === 0) {
      throw new Error("Transaction refusée : instruction sans données.");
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
    if (
      instruction.programId === SYSTEM_PROGRAM_ID &&
      instruction.data.length >= 4 &&
      readU32(instruction.data, 0) === 0 &&
      instruction.keys[1]
    ) {
      created.add(instruction.keys[1]);
    }
  }
  const cpmmKeys = new Set(cpmm[0]?.keys ?? []);
  const isVaultDest = (key: string) => cpmmKeys.has(key) || created.has(key);
  const isKnownSource = (key: string) =>
    key === expected?.ataA || key === expected?.ataB || created.has(key);

  // Mint associé à chaque compte créé dans la tx (via InitializeAccount : [compte, mint, autorité]).
  const createdMint = new Map<string, string>();
  if (expected) {
    for (const instruction of transaction.instructions) {
      if (
        instruction.programId === TOKEN_PROGRAM_ID_BASE58 &&
        instruction.data[0] === 1 &&
        instruction.keys[0] &&
        instruction.keys[1]
      ) {
        createdMint.set(instruction.keys[0], instruction.keys[1]);
      }
    }
  }

  /** Montants acceptés pour une source donnée, dérivés du mint vérifié (pas de défaut amountB). */
  function allowedAmountsFor(source: string, verifiedMint?: string): bigint[] {
    if (!expected) return [];
    if (source === expected.ataA) return [expected.amountA];
    if (source === expected.ataB) return [expected.amountB];
    const mint = verifiedMint ?? createdMint.get(source);
    if (mint === expected.mintA) return [expected.amountA];
    if (mint === expected.mintB) return [expected.amountB];
    if (mint) throw new Error("Transaction refusée : mint de la source créé inattendu.");
    return [expected.amountA, expected.amountB];
  }

  for (const instruction of transaction.instructions) {
    if (instruction.programId === TOKEN_PROGRAM_ID_BASE58) {
      if (!expected) {
        throw new Error("Transaction refusée : instruction Token inattendue dans la préparation.");
      }
      const disc = instruction.data[0];

      if (disc === 3) {
        // Transfer : [source, destination, autorité], montant u64 @1.
        requireLength(instruction.data, 9, "Transfer");
        if (instruction.keys.length < 3) throw new Error("Transaction refusée : Transfer incomplet.");
        const [source, dest] = instruction.keys;
        if (!isKnownSource(source) || !isVaultDest(dest)) {
          throw new Error("Transaction refusée : transfert token vers une destination inattendue.");
        }
        const amount = readU64(instruction.data, 1);
        // Montant dérivé du mint de la source (ATA connue ou InitializeAccount de la tx).
        if (!allowedAmountsFor(source).includes(amount)) {
          throw new Error("Transaction refusée : montant du transfert token inattendu.");
        }
      } else if (disc === 12) {
        // TransferChecked : [source, mint, destination, autorité], montant u64 @1, décimales @9.
        requireLength(instruction.data, 10, "TransferChecked");
        if (instruction.keys.length < 4) throw new Error("Transaction refusée : TransferChecked incomplet.");
        const [source, mint, dest] = instruction.keys;
        if (!isKnownSource(source) || !isVaultDest(dest)) {
          throw new Error("Transaction refusée : transfert token vers une destination inattendue.");
        }
        const wantedMint =
          source === expected.ataA
            ? expected.mintA
            : source === expected.ataB
              ? expected.mintB
              : null;
        if (wantedMint && mint !== wantedMint) {
          throw new Error("Transaction refusée : mint du transfert vérifié incohérent avec la source.");
        }
        if (!wantedMint && mint !== expected.mintA && mint !== expected.mintB) {
          throw new Error("Transaction refusée : mint du transfert vérifié inattendu.");
        }
        const amount = readU64(instruction.data, 1);
        // Montant associé au mint VÉRIFIÉ de l'instruction (pas à la source seule) :
        // une source créée pour mintA avec un montant de mintB est refusée.
        const wanted = mint === expected.mintA ? expected.amountA : expected.amountB;
        if (amount !== wanted) {
          throw new Error("Transaction refusée : montant du transfert token inattendu.");
        }
      } else if (disc === 1 || disc === 9) {
        // InitializeAccount / CloseAccount : uniquement sur un compte créé dans la tx ;
        // CloseAccount doit reverser au wallet.
        if (!instruction.keys[0] || !created.has(instruction.keys[0])) {
          throw new Error("Transaction refusée : instruction Token non autorisée.");
        }
        if (disc === 9 && instruction.keys[1] !== wallet) {
          throw new Error("Transaction refusée : fermeture de compte vers un tiers.");
        }
      } else {
        throw new Error("Transaction refusée : instruction Token non autorisée.");
      }
      continue;
    }

    if (instruction.programId === SYSTEM_PROGRAM_ID) {
      const disc = systemDisc(instruction);
      if (disc === 0) {
        // CreateAccount : lamports u64 @4, space u64 @12, owner @20..52.
        requireLength(instruction.data, 52, "CreateAccount");
        const lamports = readU64(instruction.data, 4);
        const space = readU64(instruction.data, 12);
        const owner = base58Encode(instruction.data.subarray(20, 52));
        const allowedOwners = new Set([
          TOKEN_PROGRAM_ID_BASE58,
          ASSOCIATED_TOKEN_PROGRAM_ID,
          SYSTEM_PROGRAM_ID,
        ]);
        if (!allowedOwners.has(owner)) {
          throw new Error("Transaction refusée : propriétaire de compte créé inattendu.");
        }
        if (space > MAX_ACCOUNT_SPACE) {
          throw new Error("Transaction refusée : espace de compte créé excessif.");
        }
        if (expected && lamports > expected.amountB + RENT_BUFFER + 10_000_000n) {
          throw new Error("Transaction refusée : lamports créés excessifs.");
        }
      } else if (disc === 2) {
        // Transfer : lamports u64 @4.
        requireLength(instruction.data, 12, "Transfer System");
        if (!expected) throw new Error("Transaction refusée : transfert SOL inattendu en préparation.");
        const dest = instruction.keys[1];
        const lamports = readU64(instruction.data, 4);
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
      if (
        expected &&
        instruction.keys[1] &&
        expected.ataA &&
        instruction.keys[1] !== expected.ataA &&
        instruction.keys[1] !== expected.ataB
      ) {
        throw new Error("Transaction refusée : ATA inattendue.");
      }
    }
  }
}
