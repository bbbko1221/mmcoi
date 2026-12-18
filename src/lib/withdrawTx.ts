import {
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PublicKey } from "@solana/web3.js";

import { CPMM_PROGRAM_IDS } from "./liquidityTx";

/** Discriminant Anchor `withdraw` du programme CPMM Raydium (SDK épinglé). */
export const CPMM_WITHDRAW_DISCRIMINATOR = [183, 18, 70, 156, 148, 109, 161, 34] as const;
export const CPMM_WITHDRAW_DATA_LENGTH = 8 + 8 + 8 + 8; // disc + lpAmount + amountMinA + amountMinB
export const CPMM_WITHDRAW_ACCOUNT_COUNT = 14;

/** ExpectedWithdraw : valeurs issues du RPC/SDK serveur, JAMAIS du navigateur. */
export type ExpectedWithdraw = {
  wallet: string;
  poolId: string;
  poolFeeAccount?: string;
  lpMint: string;
  mintA: string;
  mintB: string;
  vaultA: string;
  vaultB: string;
  authority: string;
  userLpAccount: string;
  userVaultA: string;
  userVaultB: string;
  /** Solde LP réel lu on-chain (unités brutes). */
  lpAmount: bigint;
  /** Bornes hautes calculées par le SDK pour cette LP (slippage appliqué). */
  amountMinA: bigint;
  amountMinB: bigint;
};

/**
 * Validation stricte d'une transaction de retrait CPMM préparée côté serveur.
 * Contrat dédié : on ne réutilise pas aveuglément celui de la création de pool.
 * Vérifie : payeur/signataire, programme CPMM connu, instruction de retrait unique,
 * discriminant et longueur exacts, rôles et permissions des 14 comptes, ATA LP
 * recalculée, montants (lpAmount + minimaux) égaux à ceux calculés par le serveur.
 */
export function assertPreparedWithdraw(
  transaction: {
    feePayer: string | null;
    instructions: Array<{
      programId: string;
      keys: string[];
      data: Uint8Array;
      metas?: Array<{ isSigner: boolean; isWritable: boolean }>;
    }>;
  },
  expected: ExpectedWithdraw,
): void {
  if (transaction.feePayer !== expected.wallet) {
    throw new Error("Transaction refusée : le payeur ne correspond pas au wallet connecté.");
  }
  if (transaction.instructions.length === 0 || transaction.instructions.length > 24) {
    throw new Error("Transaction refusée : nombre d'instructions invalide.");
  }
  const withdraws = transaction.instructions.filter(
    (i) => CPMM_PROGRAM_IDS.has(i.programId) && i.data[0] === CPMM_WITHDRAW_DISCRIMINATOR[0],
  );
  if (withdraws.length !== 1) {
    throw new Error("Transaction refusée : exactement une instruction de retrait CPMM est attendue.");
  }
  const ix = withdraws[0];
  if (!CPMM_PROGRAM_IDS.has(ix.programId)) {
    throw new Error("Transaction refusée : programme de pool inattendu.");
  }
  if (ix.data.length !== CPMM_WITHDRAW_DATA_LENGTH) {
    throw new Error("Transaction refusée : longueur de données de retrait inattendue.");
  }
  for (let i = 0; i < CPMM_WITHDRAW_DISCRIMINATOR.length; i += 1) {
    if (ix.data[i] !== CPMM_WITHDRAW_DISCRIMINATOR[i]) {
      throw new Error("Transaction refusée : discriminant de retrait CPMM inattendu.");
    }
  }
  if (ix.keys.length !== CPMM_WITHDRAW_ACCOUNT_COUNT) {
    throw new Error("Transaction refusée : nombre de comptes de retrait inattendu.");
  }
  if (!ix.metas || ix.metas.length !== ix.keys.length) {
    throw new Error("Transaction refusée : métadonnées des comptes de retrait manquantes ou incomplètes.");
  }

  // Rôles officiels (makeWithdrawCpmmInInstruction, SDK épinglé) — position,
  // clé attendue et permissions (isSigner / isWritable).
  const roles: Array<{ key: string; signer: boolean; writable: boolean }> = [
    { key: expected.wallet, signer: true, writable: false },
    { key: expected.authority, signer: false, writable: false },
    { key: expected.poolId, signer: false, writable: true },
    { key: expected.userLpAccount, signer: false, writable: true },
    { key: expected.userVaultA, signer: false, writable: true },
    { key: expected.userVaultB, signer: false, writable: true },
    { key: expected.vaultA, signer: false, writable: true },
    { key: expected.vaultB, signer: false, writable: true },
    { key: TOKEN_PROGRAM_ID.toBase58(), signer: false, writable: false },
    { key: TOKEN_2022_PROGRAM_ID.toBase58(), signer: false, writable: false },
    { key: expected.mintA, signer: false, writable: false },
    { key: expected.mintB, signer: false, writable: false },
    { key: expected.lpMint, signer: false, writable: true },
    { key: "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", signer: false, writable: false },
  ];
  roles.forEach((role, index) => {
    if (ix.keys[index] !== role.key) {
      throw new Error(`Transaction refusée : rôle de retrait incohérent (position ${index}).`);
    }
    const meta = ix.metas?.[index];
    if (!meta || meta.isSigner !== role.signer || meta.isWritable !== role.writable) {
      throw new Error(`Transaction refusée : permission de retrait inattendue (compte ${index}).`);
    }
  });

  // ATA LP : recalculée depuis le wallet et le LP mint du pool, jamais acceptée
  // telle quelle du frontend (déjà contrôlée par la position 3, redite ici
  // explicitement comme invariant).
  const recomputedLp = getAssociatedTokenAddressSync(
    new PublicKey(expected.lpMint),
    new PublicKey(expected.wallet),
  ).toBase58();
  if (recomputedLp !== expected.userLpAccount || ix.keys[3] !== recomputedLp) {
    throw new Error("Transaction refusée : compte LP utilisateur non recalculé depuis le wallet.");
  }

  const readU64 = (offset: number): bigint => {
    let value = 0n;
    for (let i = 0; i < 8; i += 1) value |= BigInt(ix.data[offset + i] ?? 0) << BigInt(i * 8);
    return value;
  };
  if (readU64(8) !== expected.lpAmount) {
    throw new Error("Transaction refusée : montant LP de retrait incohérent avec le solde on-chain.");
  }
  if (readU64(16) !== expected.amountMinA || readU64(24) !== expected.amountMinB) {
    throw new Error("Transaction refusée : montants minimaux de retrait incohérents avec le serveur.");
  }
}
