"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PublicKey, Transaction } from "@solana/web3.js";

import { createWalletSession, type WalletSessionState } from "@/lib/walletSession";

/** Fournisseur injecté minimal (Phantom / wallets compatibles). */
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
  const sessionRef = useRef<ReturnType<typeof createWalletSession> | null>(null);
  if (!sessionRef.current) {
    sessionRef.current = createWalletSession(() => getProvider() as never);
  }
  const session = sessionRef.current;

  const [state, setState] = useState<WalletSessionState>(() => ({ ...session.state }));
  const [connecting, setConnecting] = useState(false);
  const sync = useCallback(() => setState({ ...session.state }), [session]);

  useEffect(() => {
    session.refresh();
    sync();
    const provider = getProvider();
    if (!provider?.on) return;
    const events = ["connect", "disconnect", "accountChanged"];
    const handlers = events.map((event) => ({
      event,
      fn: () => {
        session.handleProviderEvent(event);
        sync();
      },
    }));
    for (const { event, fn } of handlers) provider.on?.(event, fn);
    return () => {
      for (const { event, fn } of handlers) provider.off?.(event, fn);
    };
  }, [session, sync]);

  const connect = useCallback(async () => {
    setConnecting(true);
    try {
      return await session.connect();
    } finally {
      sync();
      setConnecting(false);
    }
  }, [session, sync]);

  const disconnect = useCallback(async () => {
    await session.disconnect();
    sync();
  }, [session, sync]);

  const signTransaction = useCallback(
    async <T extends Transaction>(transaction: T): Promise<T> => session.signTransaction(transaction),
    [session],
  );

  return {
    address: state.address,
    connecting,
    error: state.error,
    switchHint: state.switchHint,
    connect,
    disconnect,
    signTransaction,
    provider: getProvider(),
  };
}
