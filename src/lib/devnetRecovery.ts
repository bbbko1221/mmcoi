import { Keypair, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";

import { confirmSignature } from "./confirmSignature";

export type CleanupResult = {
  /** Solde confirmé nul ou ≤ frais de base après balayage. */
  recovered: boolean;
  /** La keypair a été effacée (recovered, ou abandon confirmé à solde connu). */
  wiped: boolean;
  /** L'opérateur a confirmé l'abandon (second signal en fenêtre). */
  abandoned: boolean;
  /**
   * Abandon confirmé ALORS que le solde est illisible (RPC KO) : situation
   * distincte de l'abandon à solde positif connu. Dans ce cas la keypair
   * n'est JAMAIS effacée (wiped:false) — l'appelant maintient le processus
   * en vie pour relire le solde ; l'abandon ne s'applique qu'une fois le
   * solde connu.
   */
  abandonedWithUnknownBalance: boolean;
  /** getAccountInfo a levé (erreur RPC), à distinguer d'un compte inexistant. */
  recoveryAccountError: boolean;
  remainingLamports: number | null;
  sweptLamports: number;
  signature: string | null;
  attempts: number;
};

export type RecoveryConnectionLike = {
  getBalance(pubkey: PublicKey): Promise<number>;
  getAccountInfo(pubkey: PublicKey): Promise<{ owner: PublicKey } | null>;
  getLatestBlockhash(commitment: "confirmed"): Promise<{ blockhash: string }>;
  sendRawTransaction(
    raw: Uint8Array,
    options?: { skipPreflight?: boolean; maxRetries?: number },
  ): Promise<string>;
};

/**
 * Efface la copie canonique interne du secret. Limite JS assumée : le getter
 * public de web3.js retourne une copie (y faire fill(0) serait sans effet sur
 * l'original) et les copies transitoires de partialSign ne sont pas effaçables.
 */
export function wipeKeypair(kp: Keypair | null): void {
  if (!kp) return;
  try {
    (kp as unknown as { _keypair?: { secretKey?: Uint8Array } })._keypair?.secretKey?.fill(0);
  } catch {
    // copie interne inaccessible : l'effacement reste best-effort
  }
  try {
    kp.secretKey.fill(0);
  } catch {
    // idem
  }
}

const defaultSleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Récupération du reliquat d'un wallet éphémère — procédure d'arrêt sûre.
 *
 * Invariant central : la keypair n'est JAMAIS effacée tant que le solde n'est
 * pas confirmé nul (ou ≤ frais de base) après un balayage confirmé. Si les
 * tentatives échouent (RPC KO, transaction rejetée, confirmation indisponible),
 * le résultat est `recovered:false, wiped:false` — l'appelant doit conserver
 * le processus vivant et réessayer (ou obtenir un abandon explicite confirmé,
 * auquel cas seulement `wiped:true` avec `abandoned:true`).
 *
 * Toutes les dépendances réseau sont injectables pour des tests déterministes
 * sans RPC (voir tests/unit.test.ts).
 */
export async function recoverEphemeralFunds(opts: {
  payer: Keypair;
  recovery: PublicKey | null;
  connection: RecoveryConnectionLike;
  maxAttempts?: number;
  feeLamports?: number;
  sleep?: (ms: number) => Promise<void>;
  confirm?: (signature: string) => Promise<unknown>;
  isAbandoned?: () => boolean;
  wipe?: (kp: Keypair) => void;
  onAttemptFailure?: (info: {
    attempt: number;
    error: unknown;
    balanceLamports: number | null;
  }) => void;
}): Promise<CleanupResult> {
  const fee = opts.feeLamports ?? 5_000;
  const maxAttempts = opts.maxAttempts ?? 6;
  const sleep = opts.sleep ?? defaultSleep;
  const wipe = opts.wipe ?? wipeKeypair;
  // Callbacks hostiles neutralisés : une exception d'un callback (onAttemptFailure,
  // isAbandoned, sleep, wipe injecté) ne doit jamais transformer un échec de
  // recovery en sortie de processus — le module ne lève pas, il retourne un
  // résultat d'échec explicite (recovered:false, wiped:false) que l'appelant
  // traite en maintenant le processus en vie.
  const safeAbandoned = (): boolean => {
    try {
      return !!opts.isAbandoned?.();
    } catch {
      return false;
    }
  };
  const safeNotify: NonNullable<typeof opts.onAttemptFailure> = (info) => {
    try {
      opts.onAttemptFailure?.(info);
    } catch {
      // journalisation secondaire : jamais bloquante
    }
  };
  const safeSleep = async (ms: number): Promise<void> => {
    try {
      await sleep(ms);
    } catch {
      // sommeil interrompu : la boucle de tentatives continue
    }
  };
  const tryWipe = (): boolean => {
    try {
      wipe(opts.payer);
      return true;
    } catch {
      return false;
    }
  };
  const confirm =
    opts.confirm ?? ((signature: string) => confirmSignature(opts.connection as never, signature, { timeoutMs: 60_000 }));

  const result: CleanupResult = {
    recovered: false,
    wiped: false,
    abandoned: false,
    abandonedWithUnknownBalance: false,
    recoveryAccountError: false,
    remainingLamports: null,
    sweptLamports: 0,
    signature: null,
    attempts: 0,
  };
  const readBalance = async (): Promise<number | null> => {
    try {
      return await opts.connection.getBalance(opts.payer.publicKey);
    } catch {
      return null;
    }
  };

  let balance = await readBalance();
  result.remainingLamports = balance;
  if (balance !== null && balance <= fee) {
    result.recovered = true;
    result.wiped = tryWipe();
    return result;
  }
  if (!opts.recovery) {
    return result; // jamais d'effacement sans récupération confirmée
  }
  // Erreur RPC ≠ compte inexistant : une erreur de lecture bloque la recovery
  // (propriétaire de la destination invérifiable), un compte absent est légitime
  // (le transfert System le créera).
  let recoveryInfo: { owner: PublicKey } | null = null;
  try {
    recoveryInfo = await opts.connection.getAccountInfo(opts.recovery);
  } catch {
    result.recoveryAccountError = true;
    return result;
  }
  if (
    opts.recovery.equals(opts.payer.publicKey) ||
    (recoveryInfo && !recoveryInfo.owner.equals(SystemProgram.programId))
  ) {
    return result;
  }

  while (result.attempts < maxAttempts && !safeAbandoned()) {
    result.attempts += 1;
    balance = await readBalance();
    result.remainingLamports = balance;
    if (balance !== null && balance <= fee) break;
    if (balance === null) {
      safeNotify({ attempt: result.attempts, error: new Error("RPC illisible"), balanceLamports: null });
      await safeSleep(5_000);
      continue;
    }
    try {
      const amount = balance - fee;
      const tx = new Transaction({
        feePayer: opts.payer.publicKey,
        recentBlockhash: (await opts.connection.getLatestBlockhash("confirmed")).blockhash,
      }).add(
        SystemProgram.transfer({
          fromPubkey: opts.payer.publicKey,
          toPubkey: opts.recovery,
          lamports: amount,
        }),
      );
      tx.partialSign(opts.payer);
      const sig = await opts.connection.sendRawTransaction(tx.serialize(), {
        skipPreflight: false,
        maxRetries: 5,
      });
      await confirm(sig);
      result.sweptLamports += amount;
      result.signature = sig;
      balance = await readBalance();
      result.remainingLamports = balance;
    } catch (error) {
      balance = await readBalance();
      result.remainingLamports = balance;
      safeNotify({ attempt: result.attempts, error, balanceLamports: balance });
      await safeSleep(5_000);
    }
  }

  balance = await readBalance();
  result.remainingLamports = balance;
  result.recovered = balance !== null && balance <= fee;
  result.abandoned = !result.recovered && safeAbandoned();
  if (result.recovered) {
    // Solde récupéré/confirmé nul : effacement autorisé.
    result.wiped = tryWipe();
  } else if (result.abandoned && balance === null) {
    // Abandon confirmé MAIS solde inconnu (RPC illisible) : jamais d'effacement
    // dans cet état. L'appelant maintient le processus en vie ; l'abandon ne
    // s'appliquera qu'une fois le solde relu et connu.
    result.abandonedWithUnknownBalance = true;
  } else if (result.abandoned) {
    // Abandon confirmé à solde positif CONNU : effacement autorisé et tracé.
    result.wiped = tryWipe();
  }
  return result;
}
