import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, getMint, type Mint } from "@solana/spl-token";
import type { Connection, PublicKey } from "@solana/web3.js";

export type MintRead = {
  info: Mint;
  tokenProgram: "spl-token" | "spl-token-2022";
};

/**
 * Lit un mint quel que soit son programme (SPL classique ou Token-2022).
 * Pump.fun crée ses tokens sous Token-2022 : `getMint()` par défaut, qui ne
 * vise que le programme classique, lève alors « InvalidAccountOwner » et la
 * lecture échouait (« Lecture du mint impossible »). On essaie le classique
 * d'abord, puis Token-2022 ; si les deux échouent, l'erreur classique est
 * propagée (compte absent ou illisible sur les deux programmes).
 */
export async function readMint(connection: Connection, mint: PublicKey): Promise<MintRead> {
  try {
    return {
      info: await getMint(connection, mint, "confirmed", TOKEN_PROGRAM_ID),
      tokenProgram: "spl-token",
    };
  } catch (classicError) {
    try {
      return {
        info: await getMint(connection, mint, "confirmed", TOKEN_2022_PROGRAM_ID),
        tokenProgram: "spl-token-2022",
      };
    } catch {
      throw classicError;
    }
  }
}
