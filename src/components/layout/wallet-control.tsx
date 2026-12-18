"use client";

import { LogOut, Wallet } from "lucide-react";

import { useSolanaWallet } from "@/hooks/useSolanaWallet";

function short(value: string): string {
  return `${value.slice(0, 4)}…${value.slice(-4)}`;
}

/** Contrôle wallet compact du shell : connexion / adresse / déconnexion explicite. */
export function WalletControl() {
  const wallet = useSolanaWallet();

  if (wallet.address) {
    return (
      <div className="flex items-center gap-2">
        <span className="hidden items-center gap-2 rounded-full border border-line bg-accent/5 px-3 py-1.5 font-mono text-[11px] text-accent sm:inline-flex">
          <Wallet className="size-3.5" aria-hidden="true" />
          {short(wallet.address)}
        </span>
        <button
          type="button"
          onClick={() => void wallet.disconnect()}
          title="Déconnecter le wallet"
          aria-label="Déconnecter le wallet"
          className="inline-flex size-9 items-center justify-center rounded-full border border-line text-muted transition hover:border-accent/40 hover:text-ink focus-visible:outline-2 focus-visible:outline-accent"
        >
          <LogOut className="size-3.5" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void wallet.connect()}
        disabled={wallet.connecting}
        className="inline-flex items-center gap-2 rounded-full border border-accent/40 bg-accent/10 px-4 py-1.5 text-xs font-semibold tracking-wide text-accent transition hover:bg-accent/15 hover:text-accent-strong focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60"
      >
        <Wallet className="size-3.5" aria-hidden="true" />
        {wallet.connecting ? "Connexion…" : "Connecter"}
      </button>
      {wallet.error ? <span className="max-w-56 text-right text-[10px] text-danger">{wallet.error}</span> : null}
    </div>
  );
}
