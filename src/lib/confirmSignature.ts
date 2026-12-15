import type { Connection, SignatureStatus } from "@solana/web3.js";

export type ConfirmOptions = {
  timeoutMs?: number;
  /** Injectables pour des tests déterministes (défauts réels en production). */
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
};

function isRateLimited(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /429|too many requests|rate limit|-32429|-32005/i.test(message);
}

/**
 * Confirmation par polling de `getSignatureStatuses` uniquement.
 * (Pas de `confirmTransaction` : il ouvre une souscription WebSocket indisponible
 * derrière le proxy HTTP.) Les erreurs 429 sont rejouées avec backoff borné.
 */
export async function confirmSignature(
  connection: Connection,
  signature: string,
  options: ConfirmOptions = {},
): Promise<SignatureStatus> {
  const timeoutMs = options.timeoutMs ?? 90_000;
  const now = options.now ?? (() => Date.now());
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));

  const deadline = now() + timeoutMs;
  let delay = 800;
  let lastRateLimit: string | null = null;

  while (now() < deadline) {
    try {
      const { value } = await connection.getSignatureStatuses([signature], {
        searchTransactionHistory: false,
      });
      lastRateLimit = null;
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
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("Transaction rejetée")) throw error;
      if (!isRateLimited(error)) throw error;
      lastRateLimit = error instanceof Error ? error.message : String(error);
    }

    const remaining = deadline - now();
    if (remaining <= 0) break;
    await sleep(Math.min(delay, remaining));
    delay = Math.min(Math.round(delay * 1.4), 4_000);
  }

  throw new Error(
    "Confirmation non obtenue dans le délai imparti" +
      (lastRateLimit ? ` (dernier rate-limit RPC : ${lastRateLimit.slice(0, 120)})` : "") +
      `. Vérifiez la transaction dans l'explorateur avant de relancer. Signature : ${signature}`,
  );
}
