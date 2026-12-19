import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  COMPUTE_BUDGET_PROGRAM_ID,
  RAYDIUM_CPMM_DEVNET_PROGRAM_ID,
  RAYDIUM_CPMM_PROGRAM_ID,
  SYSTEM_PROGRAM_ID,
  TOKEN_PROGRAM_ID_BASE58,
} from "./constants";

/** Programmes CPMM connus : déploiements mainnet et Devnet du même programme. */
export const CPMM_PROGRAM_IDS = new Set([RAYDIUM_CPMM_PROGRAM_ID, RAYDIUM_CPMM_DEVNET_PROGRAM_ID]);

export const ALLOWED_POOL_PROGRAMS = new Set([
  RAYDIUM_CPMM_PROGRAM_ID,
  RAYDIUM_CPMM_DEVNET_PROGRAM_ID,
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
  /** Métadonnées d'origine quand disponibles (transfert depuis la transaction désérialisée). */
  metas?: Array<{ isSigner: boolean; isWritable: boolean }>;
};

export type PreparedTransactionLike = {
  feePayer: string | null;
  instructions: PreparedInstructionLike[];
};

export type ExpectedPool = {
  /** "pool" (défaut) : création complète. "setup" : seule la création d'ATA est autorisée. */
  kind?: "pool" | "setup";
  /** Programme CPMM attendu (mainnet par défaut ; Devnet si la préparation le dit). */
  cpmmProgramId?: string;
  mintA: string;
  mintB: string;
  amountA: bigint;
  amountB: bigint;
  ataA?: string;
  ataB?: string;
  /** Comptes CPMM attendus (calculés par le client via PDA), vérifiés par position quand fournis. */
  configId?: string;
  authority?: string;
  poolId?: string;
  lpMint?: string;
  vaultA?: string;
  vaultB?: string;
  observationId?: string;
  userLpAccount?: string;
  poolFeeAccount?: string;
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

/**
 * Décodage Base58 générique de données binaires : restitue EXACTEMENT les octets
 * décodés (zéros initiaux inclus), sans aucun padding. À utiliser pour les
 * données d'instruction (longueurs arbitraires), jamais pour tronquer/padder.
 */
export function base58DecodeBytes(input: string): Uint8Array {
  let zeros = 0;
  while (zeros < input.length && input[zeros] === "1") zeros += 1;
  let value = 0n;
  for (const char of input) {
    const digit = BASE58_ALPHABET.indexOf(char);
    if (digit < 0) throw new Error(`Caractère base58 invalide: ${char}`);
    value = value * 58n + BigInt(digit);
  }
  const body: number[] = [];
  while (value > 0n) {
    body.unshift(Number(value % 256n));
    value /= 256n;
  }
  const out = new Uint8Array(zeros + body.length);
  out.set(body, zeros);
  return out;
}

/**
 * Décodage Base58 orienté clés publiques : complète à gauche jusqu'à 32 octets
 * (les clés Solana en font toujours 32 ; une clé courte encodée perd ses zéros
 * initiaux si on ne padde pas). Ne pas utiliser pour des données d'instruction.
 */
export function base58Decode(input: string): Uint8Array {
  const bytes = base58DecodeBytes(input);
  if (bytes.length >= 32) return bytes;
  const out = new Uint8Array(32);
  out.set(bytes, 32 - bytes.length);
  return out;
}

/**
 * Offset du recentBlockhash dans un message legacy compilé :
 * header (3 o) + shortvec(nombre de clés) + clés (32 o chacune).
 * Le nombre de clés est lu dans le shortvec sérialisé (le header ne compte pas
 * les comptes non-signataires modifiables).
 */
function blockhashOffset(message: Uint8Array): number {
  if (message.length < 4) throw new Error("Transaction refusée : message trop court.");
  let offset = 3;
  let shift = 0;
  let count = 0;
  let byte = 0;
  do {
    if (offset >= message.length || shift > 21) throw new Error("Transaction refusée : message malformé.");
    byte = message[offset];
    offset += 1;
    count |= (byte & 0x7f) << shift;
    shift += 7;
  } while (byte & 0x80);
  return offset + 32 * count;
}

export type MessageComparison = {
  /** Seul le recentBlockhash diffère (wallet qui rafraîchit avant signature). */
  blockhashRefreshed: boolean;
};

/**
 * Identité du message sérialisé (`Transaction.serializeMessage()`) avant/après
 * signature wallet : compare INTÉGRALEMENT les octets du message (en-tête,
 * comptes et permissions encodées, `recentBlockhash`, instructions) — les
 * signatures ne sont pas incluses dans `serializeMessage()`, ce qui est
 * exactement ce que le contrôle post-signature doit garantir.
 *
 * Option `allowBlockhashRefresh` (parcours navigateur uniquement) : certains
 * wallets recompilent la transaction au moment de signer et peuvent y mettre un
 * `recentBlockhash` plus frais. Ce champ ne porte ni compte, ni instruction, ni
 * montant : il n'autorise donc QUE cette différence, et la signale dans le
 * résultat. Tout autre octet différent reste refusé.
 */
export function assertTransactionMessageUnchanged(
  validatedMessage: Uint8Array,
  signedMessage: Uint8Array,
  options: { allowBlockhashRefresh?: boolean } = {},
): MessageComparison {
  const fail = (): never => {
    throw new Error("Transaction refusée : le message signé diffère du message validé.");
  };
  if (validatedMessage.length !== signedMessage.length) fail();
  const offset = blockhashOffset(validatedMessage);
  if (offset + 32 > validatedMessage.length) fail();
  const blockhashRefreshed =
    validatedMessage.subarray(offset, offset + 32).some((byte, i) => byte !== signedMessage[offset + i]);
  if (blockhashRefreshed && !options.allowBlockhashRefresh) fail();
  for (let i = 0; i < validatedMessage.length; i += 1) {
    if (i >= offset && i < offset + 32) continue; // déjà contrôlé ci-dessus
    if (validatedMessage[i] !== signedMessage[i]) fail();
  }
  return { blockhashRefreshed };
}

function compareBase58(a: string, b: string): number {
  const ba = base58Decode(a);
  const bb = base58Decode(b);
  const len = Math.max(ba.length, bb.length);
  for (let i = 0; i < len; i += 1) {
    const diff = (ba[i] ?? 0) - (bb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

const RENT_BUFFER = 30_000_000n;
const MAX_ACCOUNT_SPACE = 10_240n;

/** Discriminant Anchor `initialize` du programme CPMM Raydium (confirmé dans le SDK). */
export const CPMM_CREATE_POOL_DISCRIMINATOR = [175, 175, 109, 31, 13, 152, 155, 237] as const;

const SHA256_K = [
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

/** SHA-256 synchrone (navigateur + Node), nécessaire à la dérivation CreateAccountWithSeed. */
export function sha256(bytes: Uint8Array): Uint8Array {
  const bitLength = BigInt(bytes.length) * 8n;
  const paddedLength = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLength);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setBigUint64(paddedLength - 8, bitLength, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

  for (let block = 0; block < paddedLength; block += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = view.getUint32(block + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let i = 0; i < 64; i += 1) {
      const s1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + s1 + ch + SHA256_K[i] + w[i]) | 0;
      const s0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (s0 + maj) | 0;
      h = g; g = f; f = e; e = (d + temp1) | 0;
      d = c; c = b; b = a; a = (temp1 + temp2) | 0;
    }
    h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
    h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
  }

  const out = new Uint8Array(32);
  const outView = new DataView(out.buffer);
  [h0, h1, h2, h3, h4, h5, h6, h7].forEach((value, index) => outView.setUint32(index * 4, value >>> 0, false));
  return out;
}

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
    if (instruction.data.length === 0 && instruction.programId !== ASSOCIATED_TOKEN_PROGRAM_ID) {
      throw new Error("Transaction refusée : instruction sans données.");
    }
  }

  const cpmmProgramId = expected?.cpmmProgramId ?? RAYDIUM_CPMM_PROGRAM_ID;
  if (!CPMM_PROGRAM_IDS.has(cpmmProgramId)) {
    throw new Error("Transaction refusée : programme de pool attendu inconnu.");
  }
  const allCpmm = transaction.instructions.filter((i) => CPMM_PROGRAM_IDS.has(i.programId));
  const cpmm = transaction.instructions.filter((i) => i.programId === cpmmProgramId);
  const isSetup = expected?.kind === "setup";
  if (!expected || isSetup) {
    if (allCpmm.length > 0) throw new Error("Transaction refusée : instruction de pool inattendue.");
  } else {
    // Contrat strict du mode pool : toutes les attentes PDA sont obligatoires.
    const required: Array<[string, string | undefined]> = [
      ["configId", expected.configId],
      ["authority", expected.authority],
      ["poolId", expected.poolId],
      ["lpMint", expected.lpMint],
      ["vaultA", expected.vaultA],
      ["vaultB", expected.vaultB],
      ["observationId", expected.observationId],
      ["userLpAccount", expected.userLpAccount],
      ["poolFeeAccount", expected.poolFeeAccount],
    ];
    for (const [field, value] of required) {
      if (!value) {
        throw new Error(`Transaction refusée : attentes CPMM incomplètes (${field} manquant).`);
      }
    }
    if (cpmm.length !== 1 || allCpmm.length !== 1) {
      throw new Error("Transaction refusée : exactement une instruction de création de pool est attendue.");
    }
    const cpmmKeys = cpmm[0].keys;
    // Les mints doivent occuper les positions 4 et 5 (ordre trié par octets), pas seulement être présents.
    const sortedMints = [expected.mintA, expected.mintB].sort(compareBase58);
    if (cpmmKeys[4] !== sortedMints[0] || cpmmKeys[5] !== sortedMints[1]) {
      throw new Error("Transaction refusée : positions des mints du pool inattendues.");
    }
    // Rôles exacts des comptes CPMM (positions du SDK 0.2.88-alpha, voir docs/security.md).
    if (cpmmKeys.length !== 20) {
      throw new Error("Transaction refusée : nombre de comptes CPMM inattendu.");
    }
    const roleChecks: Array<[number, string | undefined, string]> = [
      [0, wallet, "payeur"],
      [1, expected.configId, "configuration"],
      [2, expected.authority, "autorité du programme"],
      [3, expected.poolId, "compte du pool"],
      [6, expected.lpMint, "mint LP"],
      [9, expected.userLpAccount, "compte LP utilisateur"],
      [10, expected.vaultA, "coffre du premier mint"],
      [11, expected.vaultB, "coffre du second mint"],
      [12, expected.poolFeeAccount, "compte de frais de création"],
      [13, expected.observationId, "compte d'observation"],
      [14, TOKEN_PROGRAM_ID_BASE58, "programme du premier mint"],
      [15, TOKEN_PROGRAM_ID_BASE58, "programme du second mint"],
      [16, TOKEN_PROGRAM_ID_BASE58, "programme des tokens"],
      [17, ASSOCIATED_TOKEN_PROGRAM_ID, "programme ATA"],
      [18, SYSTEM_PROGRAM_ID, "programme System"],
      [19, "SysvarRent111111111111111111111111111111111", "compte Rent"],
    ];
    for (const [index, wanted, label] of roleChecks) {
      if (wanted !== undefined && cpmmKeys[index] !== wanted) {
        throw new Error(`Transaction refusée : rôle « ${label} » incohérent (position ${index}).`);
      }
    }
    // Métadonnées obligatoires sur l'instruction CPMM (fournies par le hook depuis la tx désérialisée).
    const cpmmMetas = cpmm[0].metas;
    if (!cpmmMetas || cpmmMetas.length !== cpmmKeys.length) {
      throw new Error("Transaction refusée : métadonnées des comptes CPMM manquantes ou incomplètes.");
    }
    const expectedSigners = [true, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, false];
    const expectedWritable = [true, false, false, true, false, false, true, true, true, true, true, true, true, true, false, false, false, false, false, false];
    for (let i = 0; i < cpmmKeys.length; i += 1) {
      if (cpmmMetas[i]?.isSigner !== expectedSigners[i] || cpmmMetas[i]?.isWritable !== expectedWritable[i]) {
        throw new Error(`Transaction refusée : permissions du compte CPMM en position ${i} inattendues.`);
      }
    }
    // Discriminant officiel de l'instruction de création (initialize) du programme CPMM.
    requireLength(cpmm[0].data, 8, "CPMM createPool");
    for (let i = 0; i < 8; i += 1) {
      if (cpmm[0].data[i] !== CPMM_CREATE_POOL_DISCRIMINATOR[i]) {
        throw new Error("Transaction refusée : discriminant de l'instruction de création du pool inattendu.");
      }
    }
    // Montants CPMM (data SDK actuelle : disc 8 octets, puis montant minttrié 1, montant mintrié 2, openTime).
    if (cpmm[0].data.length !== 32) {
      throw new Error("Transaction refusée : longueur de données CPMM inattendue.");
    }
    const expectedAmounts = sortedMints.map((mint) => (mint === expected.mintA ? expected.amountA : expected.amountB));
    if (readU64(cpmm[0].data, 8) !== expectedAmounts[0] || readU64(cpmm[0].data, 16) !== expectedAmounts[1]) {
      throw new Error("Transaction refusée : montants de création du pool incohérents avec la demande.");
    }
    // openTime : la route de préparation passe toujours startTime = 0 (ouverture immédiate).
    if (readU64(cpmm[0].data, 24) !== 0n) {
      throw new Error("Transaction refusée : heure d'ouverture du pool inattendue.");
    }
  }

  const created = new Set<string>();
  for (const instruction of transaction.instructions) {
    if (instruction.programId === SYSTEM_PROGRAM_ID && instruction.data.length >= 4 && instruction.keys[1]) {
      const disc = readU32(instruction.data, 0);
      // CreateAccount (0) et CreateAccountWithSeed (3) créent le compte en keys[1].
      if (disc === 0 || disc === 3) created.add(instruction.keys[1]);
    }
    if (
      instruction.programId === ASSOCIATED_TOKEN_PROGRAM_ID &&
      (instruction.data[0] === 0 || instruction.data[0] === 1) &&
      instruction.keys[1]
    ) {
      created.add(instruction.keys[1]);
    }
  }
  const cpmmKeyList = cpmm[0]?.keys ?? [];
  // Destinations légitimes d'un transfert : les deux coffres du pool (positions 10/11) ou un compte créé dans la tx.
  const isVaultDest = (key: string) =>
    key === cpmmKeyList[10] || key === cpmmKeyList[11] || created.has(key);
  const isKnownSource = (key: string) =>
    key === expected?.ataA || key === expected?.ataB || created.has(key);

  // Mint associé à chaque compte créé dans la tx :
  // - InitializeAccount (Token disc 1) : [compte, mint, autorité, ...]
  // - création ATA : [payeur, ata, propriétaire, mint, ...]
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
      if (
        instruction.programId === ASSOCIATED_TOKEN_PROGRAM_ID &&
        instruction.keys[1] &&
        instruction.keys[3]
      ) {
        createdMint.set(instruction.keys[1], instruction.keys[3]);
      }
    }
  }

  // Comptes utilisateur du pool (positions 7 et 8) : ATA attendue ou compte créé pour ce mint.
  if (expected && cpmm[0]) {
    const sorted = [expected.mintA, expected.mintB].sort(compareBase58);
    const expectedVaults = sorted.map((mint) =>
      mint === expected.mintA ? expected.ataA : expected.ataB,
    );
    for (const [offset, vaultIdx] of [
      [7, 0],
      [8, 1],
    ] as const) {
      const key = cpmm[0].keys[offset];
      // Comptes utilisateur obligatoires de l'instruction initialize : absence = refus, jamais un passage silencieux.
      if (!key) {
        throw new Error(`Transaction refusée : compte utilisateur du pool manquant (position ${offset}).`);
      }
      const mint = sorted[vaultIdx];
      const ata = expectedVaults[vaultIdx];
      if (key !== ata && createdMint.get(key) !== mint) {
        throw new Error("Transaction refusée : compte utilisateur du pool inattendu.");
      }
    }
  }

  /** Montant autorisé pour une source créée : dérivé de son mint, jamais par défaut. */
  function allowedAmountsFor(source: string, verifiedMint?: string): bigint[] {
    if (!expected) return [];
    if (source === expected.ataA) return [expected.amountA];
    if (source === expected.ataB) return [expected.amountB];
    const mint = verifiedMint ?? createdMint.get(source);
    if (mint === expected.mintA) return [expected.amountA];
    if (mint === expected.mintB) return [expected.amountB];
    throw new Error("Transaction refusée : mint de la source créée indéterminable.");
  }

  /**
   * Vérifie les permissions signer/writable présentes sur une instruction.
   * Métadonnées obligatoires pour toute instruction contrôlée (System, Token, ATA).
   */
  function checkMetas(
    instruction: PreparedInstructionLike,
    expectations: Array<{ signer?: boolean; writable?: boolean }>,
  ): void {
    // Métadonnées obligatoires : le hook les extrait toujours de la tx désérialisée.
    if (!instruction.metas) {
      throw new Error("Transaction refusée : métadonnées de comptes manquantes.");
    }
    if (instruction.metas.length !== instruction.keys.length) {
      throw new Error("Transaction refusée : métadonnées de comptes incomplètes.");
    }
    expectations.forEach((want, index) => {
      const meta = instruction.metas?.[index];
      if (!meta) return;
      if (want.signer !== undefined && meta.isSigner !== want.signer) {
        throw new Error(`Transaction refusée : permission signataire inattendue (compte ${index}).`);
      }
      if (want.writable !== undefined && meta.isWritable !== want.writable) {
        throw new Error(`Transaction refusée : permission modifiable inattendue (compte ${index}).`);
      }
    });
  }

  // Plafond cumulatif de SOL sortant via le System Program (anti-drain multi-instructions).
  let systemOut = 0n;
  const systemCap = isSetup ? 10_000_000n : expected ? expected.amountB + 100_000_000n : 10_000_000n;
  // Cumul des transferts token par mint vérifié (anti-double-drain par instructions répétées).
  const transferSums = new Map<string, bigint>();
  const addSystemOut = (lamports: bigint) => {
    systemOut += lamports;
    if (systemOut > systemCap) {
      throw new Error("Transaction refusée : total SOL sortant excessif.");
    }
  };

  for (const instruction of transaction.instructions) {
    if (instruction.programId === COMPUTE_BUDGET_PROGRAM_ID) {
      if (instruction.keys.length !== 0) {
        throw new Error("Transaction refusée : instruction ComputeBudget avec des comptes inattendus.");
      }
      const disc = instruction.data[0];
      if (disc === 2) {
        // SetComputeUnitLimit : unités u32 @1 (données exactement 5 octets).
        if (instruction.data.length !== 5) throw new Error("Transaction refusée : données ComputeBudget inattendues.");
        if (readU32(instruction.data, 1) > 1_400_000) {
          throw new Error("Transaction refusée : limite d'unités de calcul excessive.");
        }
      } else if (disc === 3) {
        // SetComputeUnitPrice : micro-lamports par unité u64 @1 (données exactement 9 octets).
        if (instruction.data.length !== 9) throw new Error("Transaction refusée : données ComputeBudget inattendues.");
        if (readU64(instruction.data, 1) > 2_000_000n) {
          throw new Error("Transaction refusée : prix d'unité de calcul excessif.");
        }
      } else {
        throw new Error("Transaction refusée : instruction ComputeBudget non autorisée.");
      }
      continue;
    }

    if (instruction.programId === TOKEN_PROGRAM_ID_BASE58) {
      if (!expected || isSetup) {
        throw new Error("Transaction refusée : instruction Token inattendue dans la préparation.");
      }
      const disc = instruction.data[0];

      if (disc === 3) {
        // Transfer : [source, destination, autorité], montant u64 @1 (données exactement 9 octets).
        if (instruction.data.length !== 9) throw new Error("Transaction refusée : longueur de données Transfer inattendue.");
        if (instruction.keys.length !== 3) throw new Error("Transaction refusée : Transfer incomplet.");
        const [source, dest] = instruction.keys;
        if (instruction.keys[2] !== wallet) {
          throw new Error("Transaction refusée : autorité du transfert différente du wallet.");
        }
        checkMetas(instruction, [{ writable: true }, { writable: true }, { signer: true }]);
        if (!isKnownSource(source) || !isVaultDest(dest)) {
          throw new Error("Transaction refusée : transfert token vers une destination inattendue.");
        }
        const amount = readU64(instruction.data, 1);
        // Montant dérivé du mint de la source (ATA connue ou InitializeAccount de la tx).
        if (!allowedAmountsFor(source).includes(amount)) {
          throw new Error("Transaction refusée : montant du transfert token inattendu.");
        }
        const sourceMint =
          source === expected.ataA ? expected.mintA : source === expected.ataB ? expected.mintB : createdMint.get(source);
        // Destination : le coffre du mint de la source uniquement (positions 10/11 selon le tri).
        const sortedForDest = [expected.mintA, expected.mintB].sort(compareBase58);
        const wantedDest = sourceMint === sortedForDest[0] ? cpmmKeyList[10] : cpmmKeyList[11];
        if (sourceMint && dest !== wantedDest) {
          throw new Error("Transaction refusée : transfert token vers le mauvais coffre.");
        }
        if (sourceMint) transferSums.set(sourceMint, (transferSums.get(sourceMint) ?? 0n) + amount);
      } else if (disc === 12) {
        // TransferChecked : [source, mint, destination, autorité], montant u64 @1, décimales @9 (exactement 10 octets).
        if (instruction.data.length !== 10) throw new Error("Transaction refusée : longueur de données TransferChecked inattendue.");
        if (instruction.keys.length !== 4) throw new Error("Transaction refusée : TransferChecked incomplet.");
        const [source, mint, dest] = instruction.keys;
        if (instruction.keys[3] !== wallet) {
          throw new Error("Transaction refusée : autorité du transfert vérifié différente du wallet.");
        }
        checkMetas(instruction, [
          { writable: true },
          { writable: false },
          { writable: true },
          { signer: true },
        ]);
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
        const sortedForDest = [expected.mintA, expected.mintB].sort(compareBase58);
        const wantedDest = mint === sortedForDest[0] ? cpmmKeyList[10] : cpmmKeyList[11];
        if (dest !== wantedDest) {
          throw new Error("Transaction refusée : transfert vérifié vers le mauvais coffre.");
        }
        transferSums.set(mint, (transferSums.get(mint) ?? 0n) + amount);
      } else if (disc === 1 || disc === 9) {
        // InitializeAccount (3-4 comptes, rent optionnel) / CloseAccount (exactement 3 comptes).
        if (instruction.data.length !== 1) {
          throw new Error("Transaction refusée : longueur de données Token inattendue.");
        }
        if (disc === 1) {
          if (instruction.keys.length < 3 || instruction.keys.length > 4) {
            throw new Error("Transaction refusée : InitializeAccount incomplet.");
          }
          if (instruction.keys.length === 4 && instruction.keys[3] !== "SysvarRent111111111111111111111111111111111") {
            throw new Error("Transaction refusée : compte Rent inattendu dans InitializeAccount.");
          }
          checkMetas(instruction, [{ writable: true }, {}, { signer: true }]);
        } else {
          if (instruction.keys.length !== 3) {
            throw new Error("Transaction refusée : CloseAccount incomplet.");
          }
          checkMetas(instruction, [{ writable: true }, { writable: true }, { signer: true }]);
        }
        // InitializeAccount / CloseAccount : uniquement sur un compte créé dans la tx ;
        // CloseAccount doit reverser au wallet, InitializeAccount doit avoir le wallet comme autorité.
        if (!instruction.keys[0] || !created.has(instruction.keys[0])) {
          throw new Error("Transaction refusée : instruction Token non autorisée.");
        }
        if (disc === 1 && instruction.keys[2] !== wallet) {
          throw new Error("Transaction refusée : autorité du compte créé différente du wallet.");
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
      // Le compte source/financeur de toute instruction System contrôlée est le wallet.
      if (instruction.keys[0] !== wallet) {
        throw new Error("Transaction refusée : compte source System différent du wallet.");
      }
      const allowedOwners = new Set([
        TOKEN_PROGRAM_ID_BASE58,
        ASSOCIATED_TOKEN_PROGRAM_ID,
        SYSTEM_PROGRAM_ID,
      ]);
      if (disc === 0 || disc === 3) {
        if (disc === 0 && instruction.keys.length !== 2) {
          throw new Error("Transaction refusée : CreateAccount avec un nombre de comptes inattendu.");
        }
        if (disc === 3 && (instruction.keys.length < 2 || instruction.keys.length > 3)) {
          throw new Error("Transaction refusée : CreateAccountWithSeed avec un nombre de comptes inattendu.");
        }
        // Permissions (format SDK web3.js) :
        // - CreateAccount : payeur et nouveau compte signataires et modifiables.
        // - CreateAccountWithSeed : payeur signataire/modifiable, nouveau compte
        //   modifiable ; le 3e compte (base explicite, distincte du payeur) est
        //   signataire et NON modifiable. Si la base égale le payeur, seul le
        //   statut de signataire est exigé (le SDK omet alors ce compte).
        const seedMetas: Array<{ signer?: boolean; writable?: boolean }> =
          disc === 0
            ? [{ signer: true, writable: true }, { signer: true, writable: true }]
            : [{ signer: true, writable: true }, { writable: true }];
        if (disc === 3 && instruction.keys.length === 3) {
          seedMetas.push(
            instruction.keys[2] === instruction.keys[0]
              ? { signer: true }
              : { signer: true, writable: false },
          );
        }
        checkMetas(instruction, seedMetas);
        // CreateAccount (0) : lamports u64 @4, space u64 @12, owner @20..52.
        // CreateAccountWithSeed (3) : disc u32, base 32 @4, longueur du seed u64 @36,
        // seed, lamports/space/owner ensuite (offsets dynamiques).
        let lamports: bigint;
        let space: bigint;
        let owner: string;
        if (disc === 0) {
          if (instruction.data.length !== 52) throw new Error("Transaction refusée : longueur de données CreateAccount inattendue.");
          lamports = readU64(instruction.data, 4);
          space = readU64(instruction.data, 12);
          owner = base58Encode(instruction.data.subarray(20, 52));
        } else {
          // Layout réel du SDK : disc u32, base 32 @4, longueur du seed u64 @36,
          // seed, lamports u64, space u64, owner 32 (total 92 + len(seed)).
          requireLength(instruction.data, 44, "CreateAccountWithSeed");
          const seedLengthBig = readU64(instruction.data, 36);
          if (seedLengthBig > 256n) {
            throw new Error("Transaction refusée : seed de création de compte excessif.");
          }
          const seedLength = Number(seedLengthBig);
          const lamportsAt = 44 + seedLength;
          if (instruction.data.length !== lamportsAt + 48) {
            throw new Error("Transaction refusée : longueur de données CreateAccountWithSeed inattendue.");
          }
          lamports = readU64(instruction.data, lamportsAt);
          space = readU64(instruction.data, lamportsAt + 8);
          owner = base58Encode(instruction.data.subarray(lamportsAt + 16, lamportsAt + 48));
          if (!allowedOwners.has(owner)) {
            throw new Error("Transaction refusée : propriétaire de compte créé inattendu.");
          }

          // Cohérence base : le champ base encodé doit égaler le compte base de l'instruction
          // (keys[2] si présent, sinon le payeur keys[0]).
          const baseBytes = instruction.data.subarray(4, 36);
          const effectiveBase = instruction.keys[2] ?? instruction.keys[0];
          if (!effectiveBase || base58Encode(baseBytes) !== effectiveBase) {
            throw new Error("Transaction refusée : compte base du seed incohérent avec l'instruction.");
          }
          // Adresse dérivée : sha256(base || seed || owner) doit égaler le compte créé keys[1].
          const seedBytes = instruction.data.subarray(44, lamportsAt);
          const ownerBytes = instruction.data.subarray(lamportsAt + 16, lamportsAt + 48);
          const derivationInput = new Uint8Array(baseBytes.length + seedBytes.length + ownerBytes.length);
          derivationInput.set(baseBytes, 0);
          derivationInput.set(seedBytes, baseBytes.length);
          derivationInput.set(ownerBytes, baseBytes.length + seedBytes.length);
          const derived = base58Encode(sha256(derivationInput));
          if (!instruction.keys[1] || derived !== instruction.keys[1]) {
            throw new Error("Transaction refusée : adresse dérivée du seed incohérente avec le compte créé.");
          }
        }
        if (!allowedOwners.has(owner)) {
          throw new Error("Transaction refusée : propriétaire de compte créé inattendu.");
        }
        if (space > MAX_ACCOUNT_SPACE) {
          throw new Error("Transaction refusée : espace de compte créé excessif.");
        }
        if (expected && lamports > expected.amountB + RENT_BUFFER + 10_000_000n) {
          throw new Error("Transaction refusée : lamports créés excessifs.");
        }
        if (!expected && lamports > 10_000_000n) {
          throw new Error("Transaction refusée : lamports créés excessifs en préparation.");
        }
        addSystemOut(lamports);
      } else if (disc === 2) {
        // Transfer : lamports u64 @4 (données exactement 12 octets, 2 comptes).
        if (instruction.keys.length !== 2) throw new Error("Transaction refusée : transfert System incomplet.");
        checkMetas(instruction, [{ signer: true, writable: true }, { writable: true }]);
        if (instruction.data.length !== 12) throw new Error("Transaction refusée : longueur de données Transfer System inattendue.");
        if (!expected || isSetup) throw new Error("Transaction refusée : transfert SOL inattendu en préparation.");
        const dest = instruction.keys[1];
        const lamports = readU64(instruction.data, 4);
        if (!dest || !isVaultDest(dest)) {
          throw new Error("Transaction refusée : transfert SOL vers une destination inattendue.");
        }
        if (lamports > expected.amountB + RENT_BUFFER) {
          throw new Error("Transaction refusée : montant SOL transféré excessif.");
        }
        addSystemOut(lamports);
      } else {
        throw new Error("Transaction refusée : instruction System non autorisée.");
      }
      continue;
    }

    if (instruction.programId === ASSOCIATED_TOKEN_PROGRAM_ID) {
      // Comptes ATA : [payeur, ata, propriétaire, mint, programme System, programme Token] — exactement 6.
      if (instruction.keys.length !== 6) {
        throw new Error("Transaction refusée : instruction ATA incomplète.");
      }
      checkMetas(instruction, [
        { signer: true, writable: true },
        { writable: true },
        { signer: false },
      ]);
      // Comptes ATA : [payeur, ata, propriétaire, mint, programme System, programme Token, ...]
      if (instruction.data.length !== 0) {
        throw new Error("Transaction refusée : données ATA inattendues.");
      }
      const [payer, ata, ownerKey, mintKey] = instruction.keys;
      if (payer !== wallet || ownerKey !== wallet) {
        throw new Error("Transaction refusée : payeur/propriétaire ATA différent du wallet.");
      }
      if (instruction.keys[4] !== undefined && instruction.keys[4] !== SYSTEM_PROGRAM_ID) {
        throw new Error("Transaction refusée : programme System absent de la création ATA.");
      }
      if (instruction.keys[5] !== undefined && instruction.keys[5] !== TOKEN_PROGRAM_ID_BASE58) {
        throw new Error("Transaction refusée : programme Token inattendu dans la création ATA.");
      }
      if (expected) {
        const wantedAta = mintKey === expected.mintA ? expected.ataA : mintKey === expected.mintB ? expected.ataB : undefined;
        if (!wantedAta || ata !== wantedAta) {
          throw new Error("Transaction refusée : couple ATA/mint incohérent.");
        }
      } else if (!ata || !mintKey) {
        throw new Error("Transaction refusée : création ATA incomplète.");
      }
    }
  }

  // Cumuls par mint : tout transfert présent doit totaliser exactement le montant demandé pour ce mint.
  if (expected) {
    for (const [mint, total] of transferSums) {
      const wanted = mint === expected.mintA ? expected.amountA : expected.amountB;
      if (total !== wanted) {
        throw new Error("Transaction refusée : total des transferts incohérent avec le montant demandé.");
      }
    }
  }
}
