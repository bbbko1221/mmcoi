import { NextResponse } from "next/server";
import { Connection, PublicKey } from "@solana/web3.js";

export const runtime = "nodejs";

const WSOL = "So11111111111111111111111111111111111111112";

export type RaydiumPrepareBody = {
  wallet?: unknown;
  mintA?: unknown;
  mintB?: unknown;
  amountA?: unknown;
  amountB?: unknown;
  configIndex?: unknown;
};

function lamports(value: unknown): bigint | null {
  if (typeof value !== "string" && typeof value !== "number") return null;
  try {
    const parsed = BigInt(String(value).trim());
    return parsed > 0n ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Construit la (les) transaction(s) de création de pool Raydium CPMM côté serveur,
 * puis les renvoie sérialisées pour signature locale par le wallet.
 * Aucune clé privée ne quitte le navigateur.
 */
export async function POST(request: Request) {
  let body: RaydiumPrepareBody;
  try {
    body = (await request.json()) as RaydiumPrepareBody;
  } catch {
    return NextResponse.json({ error: "JSON invalide." }, { status: 400 });
  }

  if (typeof body.wallet !== "string" || typeof body.mintA !== "string") {
    return NextResponse.json({ error: "wallet et mintA sont requis." }, { status: 400 });
  }
  const mintB = typeof body.mintB === "string" && body.mintB ? body.mintB : WSOL;
  const amountA = lamports(body.amountA);
  const amountB = lamports(body.amountB);
  if (!amountA || !amountB) {
    return NextResponse.json({ error: "Montants invalides (entiers positifs attendus)." }, { status: 400 });
  }

  const rpc = process.env.SOLANA_RPC_URL;
  if (!rpc) return NextResponse.json({ error: "SOLANA_RPC_URL non configuré." }, { status: 500 });

  let wallet: PublicKey;
  let mintAPub: PublicKey;
  let mintBPub: PublicKey;
  try {
    wallet = new PublicKey(body.wallet);
    mintAPub = new PublicKey(body.mintA);
    mintBPub = new PublicKey(mintB);
  } catch {
    return NextResponse.json({ error: "Adresse Solana invalide." }, { status: 400 });
  }
  if (mintAPub.equals(mintBPub)) {
    return NextResponse.json({ error: "Les deux mints doivent être différents." }, { status: 400 });
  }

  try {
    const sdk = await import("@raydium-io/raydium-sdk-v2");
    const { TOKEN_PROGRAM_ID, getAssociatedTokenAddress, createAssociatedTokenAccountInstruction } = await import(
      "@solana/spl-token"
    );
    const { Transaction } = await import("@solana/web3.js");
    const BN = (await import("bn.js")).default;
    const connection = new Connection(rpc, "confirmed");

    // Le SDK Raydium exige un compte token (ATA) existant pour le mint déposé.
    const ata = await getAssociatedTokenAddress(mintAPub, wallet);
    const ataInfo = await connection.getAccountInfo(ata);
    if (!ataInfo) {
      const setup = new Transaction().add(
        createAssociatedTokenAccountInstruction(wallet, ata, wallet, mintAPub),
      );
      setup.feePayer = wallet;
      const { blockhash } = await connection.getLatestBlockhash("confirmed");
      setup.recentBlockhash = blockhash;
      return NextResponse.json({
        needsAta: true,
        ata: ata.toBase58(),
        setupTransaction: Buffer.from(
          setup.serialize({ requireAllSignatures: false, verifySignatures: false }),
        ).toString("base64"),
      });
    }
    const ataBalance = await connection.getTokenAccountBalance(ata);
    if (!ataBalance.value.amount || BigInt(ataBalance.value.amount) < amountA) {
      return NextResponse.json(
        {
          error:
            `Le compte token ${ata.toBase58()} existe mais contient ${ataBalance.value.amount} unités ; ` +
            `${amountA.toString()} sont nécessaires. Envoyez les tokens à cette adresse avant de créer le pool.`,
        },
        { status: 400 },
      );
    }

    const raydium = await sdk.Raydium.load({
      connection,
      owner: wallet,
      disableLoadToken: true,
    });

    const configs = await raydium.api.getCpmmConfigs();
    if (!configs.length) {
      return NextResponse.json({ error: "Aucune configuration CPMM disponible." }, { status: 502 });
    }
    const requested = typeof body.configIndex === "number" ? body.configIndex : 0;
    const feeConfig = configs.find((config) => config.index === requested) ?? configs[0];

    const accounts = await connection.getMultipleParsedAccounts([mintAPub, mintBPub]);
    const decimalsOf = (info: unknown): number | null => {
      const data = (info as { data?: unknown } | null)?.data;
      if (!data) return null;
      // Forme parsée : { parsed: { info: { decimals } }, program, space }
      const parsed = (data as { parsed?: { info?: { decimals?: unknown } } }).parsed;
      const decimals = parsed?.info?.decimals;
      return typeof decimals === "number" ? decimals : null;
    };
    const decimalsA = decimalsOf(accounts.value[0]);
    const decimalsB = decimalsOf(accounts.value[1]);
    if (decimalsA === null || decimalsB === null) {
      return NextResponse.json({ error: "Impossible de lire les décimales des mints." }, { status: 400 });
    }

    const { transaction } = await raydium.cpmm.createPool({
      programId: sdk.CREATE_CPMM_POOL_PROGRAM,
      poolFeeAccount: sdk.CREATE_CPMM_POOL_FEE_ACC,
      mintA: { address: mintAPub.toBase58(), decimals: decimalsA, programId: TOKEN_PROGRAM_ID.toBase58() },
      mintB: { address: mintBPub.toBase58(), decimals: decimalsB, programId: TOKEN_PROGRAM_ID.toBase58() },
      mintAAmount: new BN(amountA.toString()),
      mintBAmount: new BN(amountB.toString()),
      startTime: new BN(0),
      feeConfig,
      associatedOnly: true,
      checkCreateATAOwner: true,
      ownerInfo: { useSOLBalance: mintBPub.equals(new PublicKey(WSOL)), feePayer: wallet },
      txVersion: sdk.TxVersion.LEGACY,
    });

    const list = Array.isArray(transaction) ? transaction : [transaction];
    const { blockhash } = await connection.getLatestBlockhash("confirmed");
    const transactions = list.map((tx) => {
      if (!tx.recentBlockhash) tx.recentBlockhash = blockhash;
      if (!tx.feePayer) tx.feePayer = wallet;
      return Buffer.from(
        tx.serialize({ requireAllSignatures: false, verifySignatures: false }),
      ).toString("base64");
    });

    return NextResponse.json({
      poolConfigIndex: feeConfig.index,
      createPoolFee: feeConfig.createPoolFee,
      transactions,
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Préparation du pool impossible." },
      { status: 502 },
    );
  }
}
