import {
  AuthorityType,
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  createAssociatedTokenAccountInstruction,
  createInitializeMintInstruction,
  createMintToInstruction,
  createSetAuthorityInstruction,
  getAssociatedTokenAddress,
  getMinimumBalanceForRentExemptMint,
} from "@solana/spl-token";
import {
  ComputeBudgetProgram,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  type Connection,
} from "@solana/web3.js";
import { createCreateMetadataAccountV3Instruction } from "@metaplex-foundation/mpl-token-metadata";

import { METADATA_PROGRAM_ID, WSOL_MINT } from "@/lib/constants";

const METADATA_PROGRAM = new PublicKey(METADATA_PROGRAM_ID);

import type { BuildResult, TokenFormValues, TokenOptions } from "./types";

/**
 * Constantes observées dans l'artefact analysé (voir docs/analysis.md §5).
 * Elles sont explicitement configurables ici : aucune adresse ni clé n'est codée en dur côté client.
 */
export const COMPUTE = {
  unitLimit: 200_000,
  microLamportsPerCu: 375_000,
} as const;

export type BuildTokenParams = {
  connection: Connection;
  payer: PublicKey;
  values: TokenFormValues;
  options: TokenOptions;
  metadataUri: string;
  /** Keypair de mint injecté (tests déterministes / reprise d'une tentative). */
  mintKeypair?: Keypair;
};

export async function buildCreateTokenTransaction({
  connection,
  payer,
  values,
  options,
  metadataUri,
  mintKeypair,
}: BuildTokenParams): Promise<BuildResult> {
  const mint = mintKeypair ?? Keypair.generate();
  const decimals = Number(values.decimals);
  const supply = BigInt(values.supply) * 10n ** BigInt(decimals);

  const [metadataPda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM.toBuffer(), mint.publicKey.toBuffer()],
    METADATA_PROGRAM,
  );

  const associatedToken = await getAssociatedTokenAddress(mint.publicKey, payer);
  const mintRent = await getMinimumBalanceForRentExemptMint(connection);

  const transaction = new Transaction();
  transaction.add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: COMPUTE.unitLimit }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: COMPUTE.microLamportsPerCu }),
    // 1. Compte mint, programme SPL Token.
    SystemProgram.createAccount({
      fromPubkey: payer,
      newAccountPubkey: mint.publicKey,
      space: MINT_SIZE,
      lamports: mintRent,
      programId: TOKEN_PROGRAM_ID,
    }),
    // 2. Initialisation du mint (autorités : wallet, puis révocation conditionnelle).
    createInitializeMintInstruction(mint.publicKey, decimals, payer, payer, TOKEN_PROGRAM_ID),
    // 3. ATA du créateur.
    createAssociatedTokenAccountInstruction(payer, associatedToken, payer, mint.publicKey),
    // 4. Frappe de l'offre initiale.
    createMintToInstruction(mint.publicKey, associatedToken, payer, supply),
    // 5. Métadonnées Metaplex (le drapeau est lié à l'option choisie).
    createCreateMetadataAccountV3Instruction(
      {
        metadata: metadataPda,
        mint: mint.publicKey,
        mintAuthority: payer,
        payer,
        updateAuthority: payer,
      },
      {
        createMetadataAccountArgsV3: {
          data: {
            name: values.name.trim(),
            symbol: values.symbol.trim().toUpperCase(),
            uri: metadataUri,
            // Créateur vérifié on-chain quand l'option est activée (pas seulement dans le JSON).
            creators: options.customCreator
              ? [{ address: payer, verified: true, share: 100 }]
              : null,
            sellerFeeBasisPoints: 0,
            uses: null,
            collection: null,
          },
          isMutable: !options.revokeUpdate,
          collectionDetails: null,
        },
      },
    ),
  );

  // 6. Révocations : l'ordre mint/freeze suit l'ordre observé (freeze puis mint).
  if (options.revokeFreeze) {
    transaction.add(
      createSetAuthorityInstruction(mint.publicKey, payer, AuthorityType.FreezeAccount, null),
    );
  }
  if (options.revokeMint) {
    transaction.add(
      createSetAuthorityInstruction(mint.publicKey, payer, AuthorityType.MintTokens, null),
    );
  }

  // Aucun transfert de frais de service : seul le réseau Solana est payé.
  transaction.feePayer = payer;
  const { blockhash } = await connection.getLatestBlockhash("confirmed");
  transaction.recentBlockhash = blockhash;
  transaction.partialSign(mint);

  return {
    transaction,
    signers: [mint],
    mintAddress: mint.publicKey.toBase58(),
  };
}
