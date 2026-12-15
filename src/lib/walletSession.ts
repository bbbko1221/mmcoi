/** Machine d'état wallet pure et testable (le hook React n'est qu'un miroir). */

export type WalletKeyLike = { toBase58(): string; equals(other: unknown): boolean };

export type InjectedWalletLike = {
  publicKey?: WalletKeyLike | null;
  isConnected?: boolean;
  connect(options?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: WalletKeyLike }>;
  disconnect(): Promise<void>;
  signTransaction<T>(transaction: T): Promise<T>;
  on?(event: string, handler: () => void): void;
  off?(event: string, handler: () => void): void;
};

export type WalletSessionState = {
  address: string | null;
  error: string | null;
  switchHint: string | null;
};

export const SWITCH_WALLET_HINT =
  "Phantom a reconnecté le même compte : le site reste autorisé. Pour utiliser un autre wallet, " +
  "ouvrez Phantom → Paramètres → Sites connectés, retirez ce site, puis reconnectez-vous.";

export function createWalletSession(getProvider: () => InjectedWalletLike | null) {
  let suppressed = false;
  let lastDisconnected: string | null = null;
  const state: WalletSessionState = { address: null, error: null, switchHint: null };

  function refresh(): WalletKeyLike | null {
    if (suppressed) return null;
    const provider = getProvider();
    const key = provider?.publicKey ?? null;
    const connected = key !== null && provider?.isConnected !== false;
    state.address = connected ? key.toBase58() : null;
    return connected ? key : null;
  }

  /** Seul un événement "connect" lève la suppression (comportement Phantom). */
  function handleProviderEvent(event: string): void {
    if (event === "connect") {
      suppressed = false;
    } else if (event === "disconnect") {
      // Déconnexion initiée dans l'extension : même traitement qu'un disconnect du site.
      if (state.address) lastDisconnected = state.address;
      suppressed = true;
    }
    refresh();
  }

  async function connect(): Promise<WalletKeyLike | null> {
    state.error = null;
    const provider = getProvider();
    if (!provider) {
      state.error = "Aucun wallet Solana détecté. Installez Phantom ou un wallet compatible.";
      return null;
    }
    try {
      suppressed = false;
      const result = await provider.connect();
      const key = refresh() ?? result.publicKey;
      state.address = key.toBase58();
      state.switchHint =
        lastDisconnected && lastDisconnected === key.toBase58() ? SWITCH_WALLET_HINT : null;
      lastDisconnected = null;
      return key;
    } catch (cause) {
      state.error = cause instanceof Error ? cause.message : "Connexion refusée.";
      suppressed = true;
      return null;
    }
  }

  async function disconnect(): Promise<void> {
    suppressed = true;
    lastDisconnected = state.address;
    state.address = null;
    state.error = null;
    state.switchHint = null;
    try {
      await getProvider()?.disconnect();
    } catch {
      // L'état local reste déconnecté même si le wallet refuse la commande.
    }
  }

  async function signTransaction<T extends { feePayer?: WalletKeyLike | null }>(
    transaction: T,
  ): Promise<T> {
    if (suppressed) throw new Error("Wallet déconnecté : reconnectez-le.");
    const provider = getProvider();
    if (!provider) throw new Error("Wallet non connecté.");
    const current = provider.publicKey ?? null;
    if (!current) throw new Error("Wallet déconnecté : reconnectez-le.");
    if (!transaction.feePayer) {
      throw new Error("Transaction refusée : payeur (feePayer) manquant, signature impossible à vérifier.");
    }
    if (!transaction.feePayer.equals(current)) {
      throw new Error(
        "Le compte actif du wallet a changé depuis la préparation de la transaction. Reconnectez-vous et recommencez.",
      );
    }
    return provider.signTransaction(transaction);
  }

  return { state, refresh, handleProviderEvent, connect, disconnect, signTransaction };
}

export type WalletSession = ReturnType<typeof createWalletSession>;
