/**
 * Protocole de validation Devnet reproductible du parcours pool Raydium CPMM :
 * préparation → simulation → signature → envoi → confirmation → vérification
 * indépendante → historique local. Chaque étape publie une ligne JSONL
 * {step, status: PASS|FAIL|BLOCKED, ...détails publics} ; le processus sort
 * en code 1 dès qu'une étape n'est pas PASS.
 *
 * Garde-fous (audit sécurité) :
 * - DEVNET_RPC_URL dédiée exigée (aucun repli sur SOLANA_RPC_URL) ; hostname
 *   Devnet ET genesis hash Devnet vérifiés — sinon BLOCKED, rien n'est envoyé.
 * - DEVNET_RECOVERY_ADDRESS (clé PUBLIQUE) exigée avant tout financement :
 *   le reliquat SOL du wallet éphémère est balayé vers cette adresse avant
 *   que la keypair soit effacée (procédure d'arrêt, voir plus bas).
 * - Keypair éphémères générées en mémoire : aucun secret existant, aucun
 *   secret imprimé (l'URL RPC complète n'est jamais journalisée).
 * - Un seul airdrop borné (2 SOL) ; montants pool fixes et plafonnés ;
 *   mintB verrouillé sur WSOL ; createPoolFee plafonné.
 * - Historique écrit dans un répertoire temporaire (cwd isolé) : le vrai
 *   ./data/tokens.json est haché avant/après et doit rester inchangé.
 *
 * Cycle de vie des keypairs et procédure d'arrêt (module testé
 * src/lib/devnetRecovery.ts) :
 * - payer : générée après les gardes cluster/recovery. La keypair n'est JAMAIS
 *   effacée tant que le solde n'est ni récupéré (balayage confirmé, solde relu
 *   nul ou ≤ frais de base) ni explicitement abandonné. Si le balayage échoue
 *   (RPC KO, transaction rejetée, confirmation indisponible), le processus
 *   RESTE EN VIE avec retries périodiques — sortir détruirait la seule clé
 *   permettant la récupération. Le `finally` ne l'efface jamais lui-même.
 * - mintKeypair : générée juste avant la création du mint, effacée dès sa
 *   confirmation (aucun usage ultérieur, aucun fonds sur ce compte).
 * - Signaux : pendant le run, le 1er SIGINT/SIGTERM demande l'arrêt propre.
 *   Pendant la recovery, le 1er signal arme un abandon explicite (avertissement
 *   + fenêtre de 10 s), le 2e signal dans la fenêtre CONFIRME l'abandon :
 *   seul ce geste distinct autorise l'effacement avec un solde positif, tracé
 *   comme abandon dans le rapport final. Un kill dur reste hors procédure
 *   (la mémoire du processus est perdue) — d'où la recovery obligatoire
 *   AVANT tout financement.
 * - Aucun nettoyage on-chain des comptes créés (mint, ATA, pool) : seuls les
 *   lamports libres du compte système du payer sont récupérés.
 *
 * Usage :
 *   # dans .env.local : DEVNET_RPC_URL=... et DEVNET_RECOVERY_ADDRESS=<pubkey Devnet>
 *   npm run test:devnet-pool
 *   npm run test:devnet-pool -- --wait-for-funding
 *     (si le faucet est fermé : le script affiche le wallet éphémère public et
 *      attend jusqu'à 15 min un financement Devnet manuel, ex. depuis Phantom)
 */
import "./load-env";

import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { getAssociatedTokenAddressSync } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, Transaction } from "@solana/web3.js";

import { clusterFromRpcUrl, cpmmProgramForCluster } from "../src/lib/cluster";
import { confirmSignature, signatureFailureStatus } from "../src/lib/confirmSignature";
import {
  recoverEphemeralFunds,
  wipeKeypair,
  type CleanupResult,
} from "../src/lib/devnetRecovery";
import { WSOL_MINT } from "../src/lib/constants";
import {
  assertPreparedTransaction,
  assertTransactionMessageUnchanged,
  validatePoolAmounts,
  type ExpectedPool,
} from "../src/lib/liquidityTx";
import { simulateTransaction } from "../src/lib/simulate";
import { buildCreateTokenTransaction } from "../src/lib/token";

const DEVNET_GENESIS_HASH = "EtWTRABZaYq6iMfeYKouRu166VU2xqa1wcaWoxPkrZBG"; // vérifié via api.devnet.solana.com
const AIRDROP_LAMPORTS = 2_000_000_000;
const MIN_BALANCE_LAMPORTS = 500_000_000;
const MAX_CREATE_FEE_LAMPORTS = 200_000_000;
const BALANCE_BUFFER_LAMPORTS = 50_000_000;
/** Plafond structurel System du mode pool (amountB + 100M, voir liquidityTx) : marge exigée en plus. */
const SYSTEM_OUT_HEADROOM_LAMPORTS = 100_000_000;
/** Porte de solde avant un envoi de setup ATA (plafond setup 10M + frais). */
const SETUP_MIN_BALANCE_LAMPORTS = 11_000_000;
/** Pause entre deux cycles de recovery quand le processus est maintenu en vie. */
const RECOVERY_RETRY_MS = 30_000;
const AMOUNT_A_RAW = "100000000"; // 100 tokens (mint éphémère : supply 1000, 6 décimales)
const AMOUNT_B_LAMPORTS = "10000000"; // 0,01 SOL

const STEP_SETUP = "0-setup";
const STEP_PREPARATION = "1-preparation";
const STEP_SIMULATION = "2-simulation";
const STEP_SIGNATURE = "3-signature";
const STEP_ENVOI = "4-envoi";
const STEP_CONFIRMATION = "5-confirmation";
const STEP_VERIFICATION = "6-verification";
const STEP_HISTORIQUE = "7-historique";
const ALL_STEPS = [
  STEP_SETUP,
  STEP_PREPARATION,
  STEP_SIMULATION,
  STEP_SIGNATURE,
  STEP_ENVOI,
  STEP_CONFIRMATION,
  STEP_VERIFICATION,
  STEP_HISTORIQUE,
] as const;
type Step = (typeof ALL_STEPS)[number];
type StepStatus = "PASS" | "FAIL" | "BLOCKED" | "WAITING";
const WAIT_FOR_FUNDING = process.argv.includes("--wait-for-funding");
const FUNDING_WAIT_MS = 15 * 60_000;
const FUNDING_WALLET_FILE = path.join(tmpdir(), "token-studio-devnet-pool-wallet.txt");

class StepFailure extends Error {
  constructor(
    readonly step: Step,
    readonly status: Exclude<StepStatus, "PASS" | "WAITING">,
    readonly detail: Record<string, unknown>,
  ) {
    super(`${step}: ${status}`);
  }
}

function report(step: string, status: StepStatus, detail: Record<string, unknown> = {}): void {
  console.log(JSON.stringify({ step, status, ...detail }));
}

/** Retire toute query string (clés API) et borne le message avant journalisation. */
function safeError(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.replace(/\?[^\s"']*/g, "?…").slice(0, 300);
}

function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

async function sha256File(filePath: string): Promise<string | null> {
  try {
    return sha256Hex(await readFile(filePath));
  } catch {
    return null;
  }
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function toLike(tx: Transaction) {
  return {
    feePayer: tx.feePayer?.toBase58() ?? null,
    instructions: tx.instructions.map((i) => ({
      programId: i.programId.toBase58(),
      keys: i.keys.map((k) => k.pubkey.toBase58()),
      data: new Uint8Array(i.data),
      metas: i.keys.map((k) => ({ isSigner: k.isSigner, isWritable: k.isWritable })),
    })),
  };
}

async function main(): Promise<void> {
  const repoCwd = process.cwd();
  const realTokensPath = path.join(repoCwd, "data", "tokens.json");
  const realDataHashBefore = await sha256File(realTokensPath);
  let tmpDir: string | null = null;
  let currentStep: Step = STEP_SETUP;
  const reported = new Set<string>();

  // Références relevées AVANT le try : le filet de sortie (recovery + wipe)
  // doit pouvoir les atteindre sur tous les chemins, y compris les échecs.
  let connection: Connection | null = null;
  let payerRef: Keypair | null = null;
  let mintRef: Keypair | null = null;
  let recovery: PublicKey | null = null;
  let funded = false;
  let cleanupDone = false;
  let cleanupResult: CleanupResult = {
    recovered: true,
    wiped: false,
    abandoned: false,
    abandonedWithUnknownBalance: false,
    recoveryAccountError: false,
    remainingLamports: 0,
    sweptLamports: 0,
    signature: null,
    attempts: 0,
  };
  let abortRequested = false;
  // Machine à signaux : phase "run" = 1er signal -> arrêt propre demandé ;
  // phase "recovery-hold" = 1er signal arme l'abandon (fenêtre 10 s, avertissement
  // explicite), 2e signal dans la fenêtre = abandon CONFIRMÉ (seul cas où la
  // keypair est effacée avec un solde positif, tracé comme tel).
  let phase: "run" | "recovery-hold" = "run";
  let abandonArmedAt: number | null = null;
  let abandonConfirmed = false;

  const onSignal = () => {
    const now = Date.now();
    if (phase === "recovery-hold") {
      if (abandonArmedAt !== null && now - abandonArmedAt <= 10_000) {
        abandonConfirmed = true;
        report("recovery", "BLOCKED", {
          reason:
            "ABANDON CONFIRMÉ par second signal : la keypair sera effacée avec le solde restant, définitivement inaccessible",
          remainingLamports: cleanupResult.remainingLamports,
        });
      } else {
        abandonArmedAt = now;
        report("recovery", "WAITING", {
          warning:
            "Abandon armé : renvoyez SIGINT/SIGTERM sous 10 secondes pour CONFIRMER l'abandon (effacement de la keypair avec solde positif). Sans confirmation, le processus reste en vie et réessaie la recovery.",
          remainingLamports: cleanupResult.remainingLamports,
        });
      }
      return;
    }
    if (!abortRequested) {
      abortRequested = true;
      report("recovery", "WAITING", { reason: "signal reçu : arrêt propre demandé (recovery puis sortie)" });
    }
  };
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  /**
   * Procédure d'arrêt unique, adossée au module testé `recoverEphemeralFunds` :
   * tant que le reliquat n'est ni récupéré (solde confirmé nul après balayage)
   * ni abandonné explicitement (double signal confirmé en fenêtre), la keypair
   * payer n'est JAMAIS effacée et le processus reste en vie avec des retries
   * périodiques — sortir détruirait la seule clé permettant la récupération.
   */
  const finalizeCleanup = async (reason: string): Promise<CleanupResult> => {
    if (cleanupDone) return cleanupResult;
    if (!payerRef || !connection) {
      cleanupDone = true;
      cleanupResult = {
        recovered: true,
        wiped: false,
        abandoned: false,
        abandonedWithUnknownBalance: false,
        recoveryAccountError: false,
        remainingLamports: 0,
        sweptLamports: 0,
        signature: null,
        attempts: 0,
      };
      return cleanupResult;
    }
    const payer = payerRef;
    const wallet = payer.publicKey.toBase58();
    phase = "recovery-hold";
    const runOnce = () =>
      recoverEphemeralFunds({
        payer,
        recovery,
        connection: connection!,
        sleep,
        isAbandoned: () => abandonConfirmed,
        onAttemptFailure: ({ attempt, error, balanceLamports }) =>
          report("recovery", "BLOCKED", { wallet, attempt, reason: safeError(error), balanceLamports }),
      });
    // Toute exception inattendue pendant la recovery est un ÉCHEC de recovery,
    // jamais une autorisation de sortie : elle est journalisée, la keypair est
    // conservée, et la boucle maintient le processus en vie avec retries.
    let result: CleanupResult = { ...cleanupResult, recovered: false, wiped: false, abandoned: false };
    for (;;) {
      try {
        result = await runOnce();
      } catch (error) {
        report("recovery", "BLOCKED", {
          wallet,
          reason: `exception inattendue pendant la recovery (traitée comme échec, retry à venir) : ${safeError(error)}`,
          remainingLamports: result.remainingLamports,
        });
        result = { ...result, recovered: false, wiped: false, abandoned: false };
      }
      cleanupResult = result;
      if (result.recovered || result.wiped) break;
      report("recovery", "WAITING", {
        wallet,
        reason,
        remainingLamports: result.remainingLamports,
        abandonedWithUnknownBalance: result.abandonedWithUnknownBalance,
        recoveryAccountError: result.recoveryAccountError,
        ...(result.abandonedWithUnknownBalance
          ? {
              warning:
                "ABANDON CONFIRMÉ MAIS SOLDE INCONNU (RPC illisible) : la keypair reste CONSERVÉE tant que le solde n'est pas relu — aucun effacement dans cet état, perte potentielle non quantifiable",
            }
          : {}),
        detail:
          "keypair CONSERVÉE (jamais effacée avec un solde positif non récupéré) — processus maintenu en vie, nouvelle tentative dans 30 s. SIGINT: armer l'abandon; 2e SIGINT sous 10 s: abandon confirmé explicite.",
      });
      // L'attente elle-même est protégée : son échec éventuel est un échec de
      // recovery (journalisé, retry immédiat), jamais une sortie de boucle.
      try {
        await sleep(RECOVERY_RETRY_MS);
      } catch (error) {
        report("recovery", "BLOCKED", {
          wallet,
          reason: `attente de retry échouée (traitée comme échec de recovery, retry immédiat) : ${safeError(error)}`,
          remainingLamports: result.remainingLamports,
        });
      }
    }
    if (result.abandoned) {
      report("recovery", "BLOCKED", {
        wallet,
        reason:
          "abandon confirmé par l'opérateur à SOLDE POSITIF CONNU : keypair effacée, solde restant définitivement inaccessible (un abandon à solde inconnu n'efface jamais et maintient le processus en vie)",
        remainingLamports: result.remainingLamports,
        abandonedWithUnknownBalance: result.abandonedWithUnknownBalance,
      });
    } else {
      report("recovery", "PASS", {
        wallet,
        reason,
        sweptLamports: result.sweptLamports,
        signature: result.signature,
        finalBalanceLamports: result.remainingLamports,
      });
    }
    cleanupDone = true;
    cleanupResult = result;
    return result;
  };

  const failRest = (fromStep: Step, reason: string) => {
    for (const step of ALL_STEPS.slice(ALL_STEPS.indexOf(fromStep))) {
      if (!reported.has(step)) {
        report(step, "BLOCKED", { reason });
        reported.add(step);
      }
    }
  };

  try {
    // ---------- 0-setup : gardes cluster/recovery, financement, mint éphémère ----------
    const rpcUrl = process.env.DEVNET_RPC_URL?.trim();
    if (!rpcUrl) {
      throw new StepFailure(STEP_SETUP, "BLOCKED", {
        reason: "DEVNET_RPC_URL non définie (variable dédiée exigée, aucun repli sur SOLANA_RPC_URL)",
      });
    }
    if (clusterFromRpcUrl(rpcUrl) !== "devnet") {
      throw new StepFailure(STEP_SETUP, "BLOCKED", {
        reason: "hostname RPC non classé Devnet — refus fail-closed",
      });
    }
    const rawRecovery = process.env.DEVNET_RECOVERY_ADDRESS?.trim();
    if (!rawRecovery) {
      throw new StepFailure(STEP_SETUP, "BLOCKED", {
        reason:
          "DEVNET_RECOVERY_ADDRESS requise avant tout financement (clé publique de récupération du reliquat)",
      });
    }
    try {
      recovery = new PublicKey(rawRecovery);
    } catch {
      throw new StepFailure(STEP_SETUP, "BLOCKED", { reason: "DEVNET_RECOVERY_ADDRESS invalide" });
    }
    // Les handlers prepare/verify lisent SOLANA_RPC_URL côté serveur : on l'aligne
    // explicitement sur le RPC Devnet validé (jamais l'inverse).
    process.env.SOLANA_RPC_URL = rpcUrl;
    const rpcHost = new URL(rpcUrl).hostname;
    connection = new Connection(rpcUrl, "confirmed");
    const genesisHash = await connection.getGenesisHash();
    if (genesisHash !== DEVNET_GENESIS_HASH) {
      throw new StepFailure(STEP_SETUP, "BLOCKED", {
        reason: "genesis hash différent du Devnet épinglé",
        genesisHash,
      });
    }

    const payer = Keypair.generate();
    payerRef = payer;
    if (recovery.equals(payer.publicKey)) {
      throw new StepFailure(STEP_SETUP, "BLOCKED", {
        reason: "l'adresse de recovery est le wallet éphémère lui-même (collision) — relancer",
      });
    }
    let balance = await connection.getBalance(payer.publicKey);
    if (balance < MIN_BALANCE_LAMPORTS) {
      let airdropError: unknown = null;
      try {
        const airdropSig = await connection.requestAirdrop(payer.publicKey, AIRDROP_LAMPORTS);
        await confirmSignature(connection, airdropSig, { timeoutMs: 60_000 });
      } catch (error) {
        airdropError = error;
      }
      // Relecture systématique : un airdrop peut avoir atterri malgré l'erreur remontée.
      balance = await connection.getBalance(payer.publicKey).catch(() => balance);
      if (balance < MIN_BALANCE_LAMPORTS && WAIT_FOR_FUNDING) {
        // Financement manuel opérateur : seule l'adresse PUBLIQUE est écrite
        // (fichier tmp relais pour l'humain), la keypair reste en mémoire.
        funded = true; // des fonds peuvent arriver : recovery obligatoire dès maintenant
        await writeFile(FUNDING_WALLET_FILE, payer.publicKey.toBase58(), "utf8").catch(() => undefined);
        report(STEP_SETUP, "WAITING", {
          wallet: payer.publicKey.toBase58(),
          reason:
            "faucet Devnet indisponible — envoyez ≥ 0,5 SOL Devnet à ce wallet éphémère (ex. Phantom) ; reprise automatique, reliquat balayé vers recovery à la sortie",
          airdropError: safeError(airdropError),
          waitMinutes: FUNDING_WAIT_MS / 60_000,
        });
        const deadline = Date.now() + FUNDING_WAIT_MS;
        while (Date.now() < deadline && balance < MIN_BALANCE_LAMPORTS && !abortRequested) {
          await sleep(5_000);
          balance = await connection.getBalance(payer.publicKey).catch(() => balance);
        }
        // Relecture finale : un financement arrivé entre le dernier poll et l'échéance compte.
        balance = await connection.getBalance(payer.publicKey).catch(() => balance);
      }
      if (balance < MIN_BALANCE_LAMPORTS) {
        throw new StepFailure(STEP_SETUP, "BLOCKED", {
          wallet: payer.publicKey.toBase58(),
          reason: abortRequested
            ? "arrêt demandé avant financement complet"
            : `airdrop unique échoué et financement manuel absent : ${safeError(airdropError)}`,
          balanceLamports: balance,
        });
      }
    }
    funded = true;
    // Le seuil est franchi : le fichier relais n'a plus lieu d'exister.
    await rm(FUNDING_WALLET_FILE, { force: true }).catch(() => undefined);

    const amountProblem = validatePoolAmounts(AMOUNT_A_RAW, AMOUNT_B_LAMPORTS);
    if (amountProblem) {
      throw new StepFailure(STEP_SETUP, "FAIL", { wallet: payer.publicKey.toBase58(), reason: amountProblem });
    }

    // Mint éphémère : keypair générée à la dernière minute, effacée après confirmation.
    const mintKeypair = Keypair.generate();
    mintRef = mintKeypair;
    const built = await buildCreateTokenTransaction({
      connection,
      payer: payer.publicKey,
      values: {
        name: "Devnet Pool E2E",
        symbol: "DPE2E",
        description: "Mint éphémère du protocole de validation Devnet (abandonné après le run).",
        image: null,
        supply: "1000",
        decimals: "6",
        website: "",
        twitter: "",
        telegram: "",
        discord: "",
        creatorName: "",
        creatorWebsite: "",
      },
      options: { revokeMint: true, revokeFreeze: true, revokeUpdate: true, customCreator: false },
      metadataUri: "https://example.invalid/devnet-pool-e2e.json",
      mintKeypair,
    });
    const mintSim = await simulateTransaction(connection, built.transaction);
    if (!mintSim.ok) {
      throw new StepFailure(STEP_SETUP, "FAIL", {
        wallet: payer.publicKey.toBase58(),
        reason: `simulation de création du mint échouée : ${mintSim.error ?? "erreur inconnue"}`,
      });
    }
    built.transaction.partialSign(payer);
    const mintSig = await connection.sendRawTransaction(built.transaction.serialize(), {
      skipPreflight: false,
      maxRetries: 5,
    });
    await confirmSignature(connection, mintSig);
    const mintPub = new PublicKey(built.mintAddress);
    wipeKeypair(mintKeypair); // plus aucun usage après confirmation
    mintRef = null;
    report(STEP_SETUP, "PASS", {
      rpcHost,
      genesisHash,
      wallet: payer.publicKey.toBase58(),
      mint: built.mintAddress,
      mintSignature: mintSig,
      balanceLamports: await connection.getBalance(payer.publicKey),
    });
    reported.add(STEP_SETUP);

    // ---------- Isolation historique : dynamic import APRÈS chdir ----------
    tmpDir = await mkdtemp(path.join(tmpdir(), "token-studio-devnet-pool-"));
    process.chdir(tmpDir);
    const { appendLocalData, readLocalData, updateLocalData } = await import("../src/lib/localData");

    // Handlers importés maintenant (cwd temporaire : les alias @/ sont résolus
    // par tsx depuis le tsconfig du dépôt via le chemin du script appelant).
    const { POST: preparePost } = await import("../src/app/api/pools/raydium/prepare/route");
    const { POST: verifyPost } = await import("../src/app/api/pools/verify/route");

    const walletBase58 = payer.publicKey.toBase58();
    const baseExpected: ExpectedPool = {
      mintA: mintPub.toBase58(),
      mintB: WSOL_MINT,
      amountA: BigInt(AMOUNT_A_RAW),
      amountB: BigInt(AMOUNT_B_LAMPORTS),
      ataA: getAssociatedTokenAddressSync(mintPub, payer.publicKey).toBase58(),
      ataB: getAssociatedTokenAddressSync(new PublicKey(WSOL_MINT), payer.publicKey).toBase58(),
    };

    /** Envoi validé sans lignes d'étapes (transaction de setup ATA uniquement). */
    const sendValidatedQuiet = async (encoded: string, expected: ExpectedPool): Promise<string> => {
      const tx = Transaction.from(Buffer.from(encoded, "base64"));
      assertPreparedTransaction(toLike(tx), walletBase58, expected);
      const sim = await simulateTransaction(connection!, tx);
      if (!sim.ok) throw new Error(`simulation setup échouée : ${sim.error ?? "erreur inconnue"}`);
      const setupBalance = await connection!.getBalance(payer.publicKey).catch(() => 0);
      if (setupBalance < SETUP_MIN_BALANCE_LAMPORTS) {
        throw new StepFailure(STEP_PREPARATION, "BLOCKED", {
          reason: "solde insuffisant avant envoi du setup ATA",
          balanceLamports: setupBalance,
          requiredLamports: SETUP_MIN_BALANCE_LAMPORTS,
        });
      }
      const validatedMessage = tx.serializeMessage();
      tx.partialSign(payer);
      assertPreparedTransaction(toLike(tx), walletBase58, expected);
      assertTransactionMessageUnchanged(validatedMessage, tx.serializeMessage());
      const sig = await connection!.sendRawTransaction(tx.serialize(), {
        skipPreflight: false,
        maxRetries: 5,
      });
      await confirmSignature(connection!, sig);
      return sig;
    };

    const callPrepare = async () => {
      const response = await preparePost(
        new Request("http://127.0.0.1/api/pools/raydium/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            wallet: walletBase58,
            mintA: mintPub.toBase58(),
            mintB: WSOL_MINT,
            amountA: AMOUNT_A_RAW,
            amountB: AMOUNT_B_LAMPORTS,
          }),
        }),
      );
      return { status: response.status, payload: (await response.json()) as Record<string, any> };
    };

    // ---------- 1-preparation ----------
    currentStep = STEP_PREPARATION;
    let { status: prepareStatus, payload } = await callPrepare();
    let setupIterations = 0;
    while (payload?.needsAta && typeof payload.setupTransaction === "string" && setupIterations < 2) {
      setupIterations += 1;
      await sendValidatedQuiet(payload.setupTransaction, { ...baseExpected, kind: "setup" });
      ({ status: prepareStatus, payload } = await callPrepare());
    }
    if (prepareStatus !== 200 || !Array.isArray(payload?.transactions) || payload.transactions.length === 0) {
      throw new StepFailure(STEP_PREPARATION, "FAIL", {
        reason: `préparation refusée (HTTP ${prepareStatus}) : ${String(payload?.error ?? "réponse inattendue")}`,
      });
    }
    if (payload.transactions.length !== 1) {
      throw new StepFailure(STEP_PREPARATION, "FAIL", {
        reason: `protocole strict : 1 transaction attendue, ${payload.transactions.length} reçues`,
      });
    }
    const cpmmProgramId = String(payload.cpmmProgramId ?? "");
    if (cpmmProgramId !== cpmmProgramForCluster("devnet")) {
      throw new StepFailure(STEP_PREPARATION, "FAIL", {
        reason: "cpmmProgramId de la préparation différent du programme CPMM Devnet épinglé",
        cpmmProgramId,
      });
    }
    const createPoolFee = Number(payload.createPoolFee);
    if (!Number.isSafeInteger(createPoolFee) || createPoolFee <= 0 || createPoolFee > MAX_CREATE_FEE_LAMPORTS) {
      throw new StepFailure(STEP_PREPARATION, "FAIL", {
        reason: "createPoolFee absent ou au-delà du plafond du protocole",
        createPoolFee: String(payload.createPoolFee ?? ""),
      });
    }
    if (!payload.feeConfigId) {
      throw new StepFailure(STEP_PREPARATION, "FAIL", { reason: "feeConfigId absent de la préparation" });
    }
    const balanceBeforePool = await connection.getBalance(payer.publicKey);
    // Exigence dérivée du plafond structurel : sorties System ≤ amountB + 100M,
    // plus createPoolFee, plus tampon frais réseau/priorité.
    const requiredBalance =
      Number(AMOUNT_B_LAMPORTS) + SYSTEM_OUT_HEADROOM_LAMPORTS + createPoolFee + BALANCE_BUFFER_LAMPORTS;
    if (balanceBeforePool < requiredBalance) {
      throw new StepFailure(STEP_PREPARATION, "BLOCKED", {
        reason: "solde insuffisant pour amountB + marge System + createPoolFee + tampon",
        balanceLamports: balanceBeforePool,
        requiredLamports: requiredBalance,
      });
    }

    // Comptes CPMM attendus (PDA sous le programme Devnet) — miroir du hook client.
    const programPub = new PublicKey(cpmmProgramId);
    const sortedMints = [mintPub, new PublicKey(WSOL_MINT)].sort((a, b) => {
      const ba = a.toBuffer();
      const bb = b.toBuffer();
      for (let i = 0; i < 32; i += 1) {
        const diff = ba[i] - bb[i];
        if (diff !== 0) return diff;
      }
      return 0;
    });
    const configPub = new PublicKey(String(payload.feeConfigId));
    const findPda = (seeds: (Uint8Array | string)[]) =>
      PublicKey.findProgramAddressSync(
        seeds.map((seed) => (typeof seed === "string" ? Buffer.from(seed, "utf8") : Buffer.from(seed))),
        programPub,
      )[0];
    const authority = findPda(["vault_and_lp_mint_auth_seed"]);
    const poolId = findPda([
      Buffer.from("pool", "utf8"),
      configPub.toBuffer(),
      sortedMints[0].toBuffer(),
      sortedMints[1].toBuffer(),
    ]);
    const lpMint = findPda([Buffer.from("pool_lp_mint", "utf8"), poolId.toBuffer()]);
    const vaultOf = (mint: PublicKey) =>
      findPda([Buffer.from("pool_vault", "utf8"), poolId.toBuffer(), mint.toBuffer()]);
    const observationId = findPda([Buffer.from("observation", "utf8"), poolId.toBuffer()]);
    const expectedPool: ExpectedPool = {
      ...baseExpected,
      kind: "pool",
      cpmmProgramId,
      configId: configPub.toBase58(),
      authority: authority.toBase58(),
      poolId: poolId.toBase58(),
      lpMint: lpMint.toBase58(),
      vaultA: vaultOf(sortedMints[0]).toBase58(),
      vaultB: vaultOf(sortedMints[1]).toBase58(),
      observationId: observationId.toBase58(),
      userLpAccount: getAssociatedTokenAddressSync(lpMint, payer.publicKey).toBase58(),
      poolFeeAccount: String(payload.poolFeeAccount ?? ""),
    };

    const transaction = Transaction.from(Buffer.from(String(payload.transactions[0]), "base64"));
    try {
      assertPreparedTransaction(toLike(transaction), walletBase58, expectedPool);
    } catch (error) {
      throw new StepFailure(STEP_PREPARATION, "FAIL", {
        reason: `validation de la transaction préparée refusée : ${safeError(error)}`,
      });
    }
    report(STEP_PREPARATION, "PASS", {
      cluster: "devnet",
      cpmmProgramId,
      feeConfigId: configPub.toBase58(),
      poolConfigIndex: payload.poolConfigIndex ?? null,
      createPoolFeeLamports: createPoolFee,
      poolId: poolId.toBase58(),
      instructions: transaction.instructions.length,
      setupIterations,
    });
    reported.add(STEP_PREPARATION);

    // ---------- 2-simulation ----------
    currentStep = STEP_SIMULATION;
    const simulation = await simulateTransaction(connection, transaction);
    if (!simulation.ok) {
      throw new StepFailure(STEP_SIMULATION, "FAIL", {
        reason: `simulation RPC échouée : ${simulation.error ?? "erreur inconnue"}`,
      });
    }
    report(STEP_SIMULATION, "PASS", { unitsConsumed: simulation.unitsConsumed ?? null });
    reported.add(STEP_SIMULATION);
    // Relecture juste avant signature : le solde n'a pas dû bouger depuis la porte préparation.
    const balanceBeforeSign = await connection.getBalance(payer.publicKey).catch(() => 0);
    if (balanceBeforeSign < requiredBalance) {
      throw new StepFailure(STEP_SIMULATION, "BLOCKED", {
        reason: "solde devenu insuffisant avant signature",
        balanceLamports: balanceBeforeSign,
        requiredLamports: requiredBalance,
      });
    }

    // ---------- 3-signature ----------
    currentStep = STEP_SIGNATURE;
    const validatedMessage = transaction.serializeMessage();
    transaction.partialSign(payer);
    try {
      assertPreparedTransaction(toLike(transaction), walletBase58, expectedPool);
      assertTransactionMessageUnchanged(validatedMessage, transaction.serializeMessage());
    } catch (error) {
      throw new StepFailure(STEP_SIGNATURE, "FAIL", {
        reason: `transaction signée non conforme au message validé : ${safeError(error)}`,
      });
    }
    const payerSigned = transaction.signatures.some(
      (entry) => entry.publicKey.equals(payer.publicKey) && entry.signature !== null,
    );
    if (!payerSigned) {
      throw new StepFailure(STEP_SIGNATURE, "FAIL", { reason: "signature du payeur absente après partialSign" });
    }
    report(STEP_SIGNATURE, "PASS", { messageSha256: sha256Hex(validatedMessage) });
    reported.add(STEP_SIGNATURE);

    // ---------- 4-envoi ----------
    currentStep = STEP_ENVOI;
    const signature = await connection.sendRawTransaction(transaction.serialize(), {
      skipPreflight: false,
      maxRetries: 5,
    });
    let historyAppendError: string | null = null;
    try {
      await appendLocalData("pools", {
        txId: signature,
        wallet: walletBase58,
        dex: "raydium-cpmm",
        mintA: mintPub.toBase58(),
        mintB: WSOL_MINT,
        amountA: AMOUNT_A_RAW,
        amountB: AMOUNT_B_LAMPORTS,
        status: "submitted",
        createdAt: new Date().toISOString(),
      });
    } catch (error) {
      historyAppendError = safeError(error);
    }
    report(STEP_ENVOI, "PASS", {
      signature,
      explorer: `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
      ...(historyAppendError ? { historyAppendError } : {}),
    });
    reported.add(STEP_ENVOI);

    // ---------- 5-confirmation ----------
    currentStep = STEP_CONFIRMATION;
    let slot: number;
    try {
      const status = await confirmSignature(connection, signature);
      slot = status.slot;
    } catch (error) {
      const failureStatus = signatureFailureStatus(error);
      await updateLocalData("pools", signature, {
        status: failureStatus,
        statusCheckedAt: new Date().toISOString(),
      }).catch(() => undefined);
      throw new StepFailure(STEP_CONFIRMATION, failureStatus === "failed" ? "FAIL" : "BLOCKED", {
        signature,
        historyStatus: failureStatus,
        reason: safeError(error),
      });
    }
    await updateLocalData("pools", signature, {
      status: "confirmed",
      confirmedAt: new Date().toISOString(),
      slot,
    }).catch(() => undefined);
    report(STEP_CONFIRMATION, "PASS", { signature, slot });
    reported.add(STEP_CONFIRMATION);

    // ---------- 6-vérification indépendante ----------
    currentStep = STEP_VERIFICATION;
    const verifyResponse = await verifyPost(
      new Request("http://127.0.0.1/api/pools/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: walletBase58, signature }),
      }),
    );
    const verifyBody = (await verifyResponse.json()) as Record<string, any>;
    const mintsOk =
      Array.isArray(verifyBody.mints) &&
      verifyBody.mints.length === 2 &&
      new Set(verifyBody.mints).size === 2 &&
      verifyBody.mints.includes(mintPub.toBase58()) &&
      verifyBody.mints.includes(WSOL_MINT);
    if (verifyResponse.status === 200 && verifyBody.verified === true && mintsOk) {
      await updateLocalData("pools", signature, {
        status: "confirmed",
        verifiedAt: new Date().toISOString(),
        programs: Array.isArray(verifyBody.programs) ? verifyBody.programs : [],
      }).catch(() => undefined);
      report(STEP_VERIFICATION, "PASS", {
        signature,
        slot: verifyBody.slot ?? null,
        mints: verifyBody.mints,
        programs: verifyBody.programs ?? [],
      });
    } else {
      report(STEP_VERIFICATION, "FAIL", {
        signature,
        reason: `verify HTTP ${verifyResponse.status} : ${String(verifyBody.error ?? "vérification refusée")}`,
      });
    }
    reported.add(STEP_VERIFICATION);

    // ---------- 7-historique ----------
    currentStep = STEP_HISTORIQUE;
    const data = await readLocalData();
    const entry = data.createdPools.find((item) => item.txId === signature);
    const realDataHashAfter = await sha256File(realTokensPath);
    const entryOk =
      entry !== undefined &&
      entry.status === "confirmed" &&
      entry.slot === slot &&
      entry.mintA === mintPub.toBase58() &&
      entry.mintB === WSOL_MINT &&
      entry.amountA === AMOUNT_A_RAW &&
      entry.amountB === AMOUNT_B_LAMPORTS;
    const realUnchanged = realDataHashBefore === realDataHashAfter;
    if (!entryOk || !realUnchanged) {
      throw new StepFailure(STEP_HISTORIQUE, "FAIL", {
        signature,
        entryFound: entry !== undefined,
        entryStatus: entry?.status ?? null,
        historyAppendError,
        realDataUnchanged: realUnchanged,
      });
    }
    report(STEP_HISTORIQUE, "PASS", {
      signature,
      slot,
      poolId: poolId.toBase58(),
      isolatedDataDir: tmpDir,
      realDataUnchanged: true,
    });
    reported.add(STEP_HISTORIQUE);

    // ---------- Arrêt propre : recovery AVANT destruction de la keypair ----------
    const cleanup = await finalizeCleanup("succès des 7 étapes");
    const stepsPass =
      ALL_STEPS.every((step) => reported.has(step)) &&
      verifyResponse.status === 200 &&
      verifyBody.verified === true;
    if (!stepsPass || !cleanup.recovered) {
      report("overall", "FAIL", {
        tmpDir: tmpDir ?? undefined,
        cleanup,
        reason: !cleanup.recovered
          ? cleanup.abandoned
            ? "reliquat abandonné explicitement (double signal confirmé) : solde restant inaccessible"
            : "reliquat non récupéré"
          : "une étape n'est pas en PASS",
      });
      process.exitCode = 1;
      return;
    }
    report("overall", "PASS", { signature, poolId: poolId.toBase58(), slot, cleanup });
    if (tmpDir) await rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  } catch (error) {
    // Recovery AVANT tout rapport final : maintient le processus en vie (retries
    // périodiques, keypair conservée) tant que le reliquat n'est ni récupéré ni
    // explicitement abandonné par double signal confirmé.
    const cleanup = funded || payerRef ? await finalizeCleanup("échec du protocole") : cleanupResult;
    if (error instanceof StepFailure) {
      if (!reported.has(error.step)) {
        report(error.step, error.status, error.detail);
        reported.add(error.step);
      }
      failRest(error.step, "arrêt après échec d'une étape précédente");
    } else {
      report(currentStep, "FAIL", { reason: safeError(error) });
      reported.add(currentStep);
      failRest(currentStep, "arrêt après erreur inattendue");
    }
    report("overall", "FAIL", { tmpDir: tmpDir ?? undefined, cleanup });
    process.exitCode = 1;
  } finally {
    // Filet de sécurité AVANT le retrait des handlers : si un chemin a contourné
    // catch/succès, recovery complète (avec maintien en vie) d'abord.
    if (!cleanupDone && payerRef) {
      // Aucun catch ici non plus : finalizeCleanup ne lève pas (exceptions internes
      // converties en échecs de recovery avec maintien en vie). Si elle levait
      // malgré tout, l'exception se propagerait — jamais convertie en autorisation
      // de sortie silencieuse avec un solde positif.
      await finalizeCleanup("filet de sortie");
    }
    process.off("SIGINT", onSignal);
    process.off("SIGTERM", onSignal);
    // JAMAIS d'effacement inconditionnel de la keypair payer ici : elle n'est
    // effacée qu'intérieur de recoverEphemeralFunds, après récupération confirmée
    // du solde ou abandon explicitement confirmé. La keypair du mint, elle, ne
    // détient aucun fonds (compte mint, rente verrouillée) : effacement sûr.
    wipeKeypair(mintRef);
    await rm(FUNDING_WALLET_FILE, { force: true }).catch(() => undefined);
    process.chdir(repoCwd);
  }
}

void main();
