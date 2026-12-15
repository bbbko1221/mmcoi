"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicKey, Transaction } from "@solana/web3.js";

/**
 * Fournisseur injecté minimal (Phantom / wallets compatibles).
 * Nous évitons une dépendance supplémentaire au wallet-adapter UI pour garder
 * l'implémentation lisible. L'interface est volontairement narrow.
 */
export type InjectedWallet = {
  isPhantom?: boolean;
  publicKey?: PublicKey | null;
  isConnected?: boolean;
  connect(options?: { onlyIfTrusted?: boolean }): Promise<{ publicKey: PublicKey }>;
  disconnect(): Promise<void>;
  signTransaction<T extends Transaction>(transaction: T): Promise<T>;
  on?(event: string, handler: () => void): void;
  off?(event: string, handler: () => void): void;
};

type WalletWindow = Window & {
  phantom?: { solana?: InjectedWallet };
  solana?: InjectedWallet;
};

function getProvider(): InjectedWallet | null {
  if (typeof window === "undefined") return null;
  const w = window as WalletWindow;
  return w.phantom?.solana ?? w.solana ?? null;
}

export function useSolanaWallet() {
  const [address, setAddress] = useState<string | null>(null);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [switchHint, setSwitchHint] = useState<string | null>(null);
  // Adresse du dernier wallet déconnecté, pour détecter une reconnexion au même compte.
  const lastDisconnected = useRef<string | null>(null);
  // Après une déconnexion volontaire, ignore les événements fantômes du provider :
  // certains wallets gardent `publicKey` en mémoire et ré-hydratent l'adresse.
  const suppressed = useRef(false);

  const refresh = useCallback(() => {
    if (suppressed.current) return null;
    const provider = getProvider();
    const key = provider?.publicKey ?? null;
    const connected = key !== null && provider?.isConnected !== false;
    setAddress(connected ? key.toBase58() : null);
    return connected ? key : null;
  }, []);

  useEffect(() => {
    refresh();
    const provider = getProvider();
    if (!provider?.on) return;
    const events = ["connect", "disconnect", "accountChanged"];
    const handler = (event: string) => () => {
      // Seul un "connect" lève la suppression (reconnexion depuis l'extension ou le bouton).
      if (event === "connect") suppressed.current = false;
      refresh();
    };
    const handlers = events.map((event) => ({ event, fn: handler(event) }));
    for (const { event, fn } of handlers) provider.on?.(event, fn);
    return () => {
      for (const { event, fn } of handlers) provider.off?.(event, fn);
    };
  }, [refresh]);

  const connect = useCallback(async () => {
    setError(null);
    const provider = getProvider();
    if (!provider) {
      setError("Aucun wallet Solana détecté. Installez Phantom ou un wallet compatible.");
      return null;
    }
    setConnecting(true);
    try {
      suppressed.current = false;
      const result = await provider.connect();
      const key = refresh() ?? result.publicKey;
      setAddress(key.toBase58());
      if (lastDisconnected.current && lastDisconnected.current === key.toBase58()) {
        setSwitchHint(
          "Phantom a reconnecté le même compte : le site reste autorisé. Pour utiliser un autre wallet, " +
            "ouvrez Phantom → Paramètres → Sites connectés, retirez ce site, puis reconnectez-vous.",
        );
      } else {
        setSwitchHint(null);
      }
      lastDisconnected.current = null;
      return key;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Connexion refusée.");
      return null;
    } finally {
      setConnecting(false);
    }
  }, [refresh]);

  const disconnect = useCallback(async () => {
    suppressed.current = true;
    lastDisconnected.current = address;
    setAddress(null);
    setError(null);
    setSwitchHint(null);
    const provider = getProvider();
    try {
      await provider?.disconnect();
    } catch {
      // L'état local reste déconnecté même si le wallet refuse la commande.
    }
  }, [address]);

  const signTransaction = useCallback(async <T extends Transaction>(transaction: T): Promise<T> => {
    if (suppressed.current) throw new Error("Wallet déconnecté : reconnectez-le.");
    const provider = getProvider();
    if (!provider) throw new Error("Wallet non connecté.");
    const current = provider.publicKey ?? null;
    if (!current) throw new Error("Wallet déconnecté : reconnectez-le.");
    if (transaction.feePayer && !transaction.feePayer.equals(current)) {
      throw new Error(
        "Le compte actif du wallet a changé depuis la préparation de la transaction. Reconnectez-vous et recommencez.",
      );
    }
    return provider.signTransaction(transaction);
  }, []);

  return {
    address,
    connecting,
    error,
    switchHint,
    connect,
    disconnect,
    signTransaction,
    provider: getProvider(),
  };
}
