import { OnlinePumpSdk, PumpSdk, getBuyTokenAmountFromSolAmount } from "@pump-fun/pump-sdk";
import BN from "bn.js";
import { NATIVE_MINT } from "@solana/spl-token";
import { Keypair, PublicKey, Transaction, type Connection } from "@solana/web3.js";

export type PumpCopyParams = {
  connection: Connection;
  payer: PublicKey;
  name: string;
  symbol: string;
  uri: string;
  /** Montant du dev buy en lamports (0 = création sans achat). */
  devBuyLamports: number;
  /** Tolérance de slippage en points de base (100 = 1 %). Défaut 100. */
  slippageBps?: number;
  /** Keypair de mint injecté (tests déterministes). */
  mintKeypair?: Keypair;
};

export type PumpCopyResult = {
  transaction: Transaction;
  signers: Keypair[];
  mintAddress: string;
  /** Montant minimal reçu après slippage. */
  tokenAmount: string;
  /** Montant théorique sans slippage. */
  expectedTokenAmount: string;
};

/**
 * Création Pump.fun V2 + achat optionnel, puis signature partielle par la clé du mint.
 * Aucun transfert de frais de service n'est ajouté.
 */
export async function buildPumpCopyTransaction({
  connection,
  payer,
  name,
  symbol,
  uri,
  devBuyLamports,
  slippageBps = 100,
  mintKeypair,
}: PumpCopyParams): Promise<PumpCopyResult> {
  const mint = mintKeypair ?? Keypair.generate();
  const online = new OnlinePumpSdk(connection);
  const sdk = new PumpSdk();

  const global = await online.fetchGlobal();
  // Ne pas avaler cette erreur : sans feeConfig, le montant du dev buy serait calculé sur des hypothèses fausses.
  const feeConfig = await online.fetchFeeConfig();

  const expectedAmount = devBuyLamports > 0
    ? getBuyTokenAmountFromSolAmount({
        global,
        feeConfig,
        mintSupply: new BN(0),
        bondingCurve: null,
        amount: new BN(devBuyLamports),
        quoteMint: NATIVE_MINT,
      })
    : new BN(0);

  // Slippage : montant minimum accepté = attendu × (1 − slippageBps/10000).
  const clampedBps = Math.min(Math.max(Math.round(slippageBps), 0), 5_000);
  const amount = clampedBps > 0
    ? expectedAmount.mul(new BN(10_000 - clampedBps)).div(new BN(10_000))
    : expectedAmount;

  const instructions = devBuyLamports > 0
    ? await sdk.createV2AndBuyInstructions({
        global,
        mint: mint.publicKey,
        name,
        symbol,
        uri,
        creator: payer,
        user: payer,
        amount,
        solAmount: new BN(devBuyLamports),
        mayhemMode: false,
      })
    : [await sdk.createV2Instruction({ mint: mint.publicKey, name, symbol, uri, creator: payer, user: payer, mayhemMode: false })];

  // Aucun frais de service : seulement les frais réseau Solana.
  const transaction = new Transaction();
  transaction.add(...instructions);
  transaction.feePayer = payer;
  const { blockhash } = await connection.getLatestBlockhash("finalized");
  transaction.recentBlockhash = blockhash;
  transaction.partialSign(mint);

  return {
    transaction,
    signers: [mint],
    mintAddress: mint.publicKey.toBase58(),
    tokenAmount: amount.toString(),
    expectedTokenAmount: expectedAmount.toString(),
  };
}
