import type { Connection, SignatureStatus } from "@solana/web3.js";

/**
 * Confirmation par polling de `getSignatureStatuses` uniquement.
 * On n'utilise pas `connection.confirmTransaction` : sa stratégie blockhash ouvre une
 * souscription WebSocket (indisponible derrière le proxy HTTP) et interroge `getBlockHeight`.
 */
export async function confirmSignature(
  connection: Connection,
  signature: string,
  timeoutMs = 90_000,
): Promise<SignatureStatus> {
  const deadline = Date.now() + timeoutMs;
  let delay = 800;

  while (Date.now() < deadline) {
    const { value } = await connection.getSignatureStatuses([signature], {
      searchTransactionHistory: false,
    });
    const status = value[0];
    if (status) {
      if (status.err) {
        throw new Error(
          `Transaction rejetée on-chain: ${JSON.stringify(status.err).slice(0, 300)}`,
        );
      }
      if (
        status.confirmationStatus === "confirmed" ||
        status.confirmationStatus === "finalized" ||
        status.confirmations === null
      ) {
        return status;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(Math.round(delay * 1.4), 4_000);
  }

  throw new Error(
    "Confirmation non obtenue dans le délai imparti. Vérifiez la transaction dans l'explorateur avant de relancer.",
  );
}
