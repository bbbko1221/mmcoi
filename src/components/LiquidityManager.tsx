"use client";

import { useEffect, useState } from "react";

import { useSolanaWallet } from "@/hooks/useSolanaWallet";
import { useUserData } from "@/hooks/useUserData";
import { rpcEndpoint } from "@/lib/clientRpc";
import { confirmSignature } from "@/lib/confirmSignature";
import { formatSimulation, simulateTransaction } from "@/lib/simulate";

type PoolPosition = Record<string, unknown> & { txId?: string; dex?: string };

const DEX = [
  { id: "raydium", label: "Raydium CPMM", url: "https://raydium.io/portfolio/?position_tab=standard" },
  { id: "meteora", label: "Meteora DLMM", url: "https://app.meteora.ag/dlmm" },
  { id: "pumpfun", label: "Pump.fun", url: "https://pump.fun/" },
] as const;

import { WSOL_MINT } from "@/lib/constants";

const WSOL = WSOL_MINT;
const LAMPORTS_PER_SOL = 1_000_000_000;

export function LiquidityManager() {
  const [tab, setTab] = useState<"create" | "track">("create");
  const [mintA, setMintA] = useState("");
  const [amountA, setAmountA] = useState("");
  const [amountB, setAmountB] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [signature, setSignature] = useState("");
  const [solUsd, setSolUsd] = useState<number | null>(null);
  const [poolFeeLamports, setPoolFeeLamports] = useState(150_000_000);
  const wallet = useSolanaWallet();
  const userData = useUserData(wallet.address);

  useEffect(() => {
    fetch("/api/sol-price")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { solUsd?: number } | null) => setSolUsd(data?.solUsd ?? null))
      .catch(() => undefined);
  }, []);

  async function createPool() {
    setNotice(null);
    if (!wallet.address) {
      setNotice("Connectez votre wallet.");
      return;
    }
    let mintPub: { toBase58(): string };
    try {
      const { PublicKey } = await import("@solana/web3.js");
      mintPub = new PublicKey(mintA.trim());
    } catch {
      setNotice("Adresse du mint A invalide.");
      return;
    }
    if (!/^\d+$/.test(amountA.trim()) || BigInt(amountA.trim()) <= 0n) {
      setNotice("Montant token invalide.");
      return;
    }
    if (!/^\d+$/.test(amountB.trim()) || BigInt(amountB.trim()) <= 0n) {
      setNotice("Montant SOL invalide.");
      return;
    }

    const createFee = poolFeeLamports;
    const solNeeded = (Number(amountB) + createFee) / LAMPORTS_PER_SOL;
    if (
      !window.confirm(
        `Créer un pool Raydium CPMM ?\n\n` +
          `Token déposé : ${amountA} unités brutes de ${mintPub.toBase58()}\n` +
          `SOL déposé : ${(Number(amountB) / LAMPORTS_PER_SOL).toFixed(4)} SOL\n` +
          `Frais de création du pool : ${(createFee / LAMPORTS_PER_SOL).toFixed(4)} SOL\n` +
          `Total SOL estimé : ${solNeeded.toFixed(4)} SOL\n\n` +
          `Aucun frais de service n'est ajouté par l'application.`,
      )
    ) {
      return;
    }

    setBusy(true);
    try {
      const { Connection, PublicKey, Transaction } = await import("@solana/web3.js");
      const connection = new Connection(rpcEndpoint(), "confirmed");
      const request = {
        wallet: wallet.address,
        mintA: mintPub.toBase58(),
        mintB: WSOL,
        amountA: amountA.trim(),
        amountB: amountB.trim(),
      };

      const send = async (encoded: string): Promise<string> => {
        const transaction = Transaction.from(Buffer.from(encoded, "base64"));
        if (!transaction.feePayer?.equals(new PublicKey(wallet.address as string))) {
          throw new Error("Transaction refusée : le payeur ne correspond pas au wallet connecté.");
        }
        const allowed = new Set([
          "CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C",
          "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
          "ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL",
          "ComputeBudget111111111111111111111111111111",
          "11111111111111111111111111111111",
          "SysvarRent111111111111111111111111111111111",
        ]);
        const foreign = transaction.instructions.find(
          (instruction) => !allowed.has(instruction.programId.toBase58()),
        );
        if (foreign) {
          throw new Error(
            `Transaction refusée : programme inattendu ${foreign.programId.toBase58()}.`,
          );
        }
        const simulation = await simulateTransaction(connection, transaction);
        if (!simulation.ok) throw new Error(formatSimulation(simulation));
        const signed = await wallet.signTransaction(transaction);
        const signature = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 5 });
        await confirmSignature(connection, signature);
        return signature;
      };

      let response = await fetch("/api/pools/raydium/prepare", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(request),
      });
      let payload = await response.json();

      // Étape 1 : le compte token (ATA) doit exister. On le crée puis on relance.
      if (payload?.needsAta && typeof payload.setupTransaction === "string") {
        setNotice("Création du compte token (ATA)…");
        await send(payload.setupTransaction);
        response = await fetch("/api/pools/raydium/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(request),
        });
        payload = await response.json();
      }

      if (!response.ok || !Array.isArray(payload.transactions)) {
        throw new Error(payload.error ?? "Préparation impossible.");
      }
      if (typeof payload.createPoolFee === "string") {
        setPoolFeeLamports(Number(payload.createPoolFee) || 0);
      }

      const sent: string[] = [];
      for (const encoded of payload.transactions as string[]) {
        sent.push(await send(encoded));
      }

      const primary = sent[sent.length - 1];
      setSignature(primary);
      setNotice(`Pool Raydium CPMM créé · ${sent.length} transaction(s).`);
      try {
        await userData.appendPool({
          txId: primary,
          dex: "raydium-cpmm",
          mintA: mintPub.toBase58(),
          mintB: WSOL,
          amountA,
          amountB,
          signatures: sent,
          createdAt: new Date().toISOString(),
        });
      } catch {
        setNotice(`Pool créé (${primary}), historique local non écrit.`);
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Création du pool impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function verifyAndRecord() {
    if (!wallet.address || !signature.trim()) {
      setNotice("Connectez le wallet et saisissez une signature.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const response = await fetch("/api/pools/verify", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wallet: wallet.address, signature: signature.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.verified) throw new Error(result.error ?? "Vérification échouée.");
      setSignature("");
      setNotice(`Pool vérifié · ${(result.programs as string[]).join(", ") || "programme inconnu"}`);
      try {
        await userData.appendPool({
          txId: result.signature,
          dex: "verified",
          programs: result.programs,
          verifiedAt: new Date().toISOString(),
        });
      } catch {
        setNotice("Pool vérifié, mais l'historique local n'a pas pu être écrit.");
      }
      return;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Vérification impossible.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card-surface rounded-2xl p-6">
      <div className="flex flex-wrap gap-2">
        {DEX.map((item) => (
          <a
            key={item.id}
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className="rounded-lg border border-line px-3 py-1.5 text-xs text-muted transition hover:border-accent-strong hover:text-ink"
          >
            {item.label} ↗
          </a>
        ))}
        <span className="ml-auto rounded-lg border border-line px-3 py-1.5 text-xs text-muted">
          SOL {solUsd ? `$${solUsd.toFixed(2)}` : "—"}
        </span>
      </div>

      <div className="mt-5 flex gap-1">
        {(["create", "track"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={`rounded-lg px-3 py-1.5 text-xs ${
              tab === value ? "bg-surface-2 text-accent" : "text-muted hover:text-ink"
            }`}
          >
            {value === "create" ? "Créer un pool" : "Suivre / vérifier"}
          </button>
        ))}
      </div>

      {tab === "create" ? (
        <div className="mt-5 rounded-xl border border-line bg-canvas/40 p-4">
          <h3 className="text-sm font-semibold">Nouveau pool Raydium CPMM (token / SOL)</h3>
          <p className="mt-1 text-xs text-muted">
            Aucun marché OpenBook requis. Les transactions sont construites côté serveur, signées
            dans votre wallet, puis envoyées. Seuls les frais réseau et le dépôt initial sont payés.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">Mint du token (mint A)</span>
              <input
                className="field-base font-mono text-xs"
                value={mintA}
                onChange={(e) => setMintA(e.target.value.trim())}
                placeholder="Adresse du mint"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="text-xs text-muted">Montant token (unités brutes)</span>
              <input
                className="field-base font-mono text-xs"
                inputMode="numeric"
                value={amountA}
                onChange={(e) => setAmountA(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="1000000000"
              />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="text-xs text-muted">Montant SOL (lamports)</span>
              <input
                className="field-base font-mono text-xs"
                inputMode="numeric"
                value={amountB}
                onChange={(e) => setAmountB(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="100000000"
              />
              <span className="text-[11px] text-muted">
                = {(Number(amountB || 0) / LAMPORTS_PER_SOL).toFixed(4)} SOL
                {solUsd ? ` ≈ $${((Number(amountB || 0) / LAMPORTS_PER_SOL) * solUsd).toFixed(2)}` : ""}
              </span>
            </label>
          </div>
          <p className="mt-3 text-[11px] text-muted">
            Frais de création du pool : {(poolFeeLamports / LAMPORTS_PER_SOL).toFixed(4)} SOL
            {solUsd ? ` (≈ $${((poolFeeLamports / LAMPORTS_PER_SOL) * solUsd).toFixed(2)})` : ""} · aucun
            frais de service.
          </p>
          <button type="button" className="btn-primary mt-4 w-full" disabled={busy} onClick={() => void createPool()}>
            {busy ? "Création du pool…" : "Créer le pool"}
          </button>
        </div>
      ) : (
        <div className="mt-5 rounded-xl border border-line bg-canvas/40 p-4">
          <h3 className="text-sm font-semibold">Enregistrer un pool existant</h3>
          <p className="mt-1 text-xs text-muted">
            Le serveur vérifie le signataire et le programme on-chain avant l&apos;enregistrement.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              className="field-base font-mono text-xs"
              value={signature}
              onChange={(e) => setSignature(e.target.value)}
              placeholder="Signature de transaction Solana"
            />
            <button type="button" className="btn-primary flex-none" disabled={busy} onClick={() => void verifyAndRecord()}>
              {busy ? "Vérification…" : "Vérifier"}
            </button>
          </div>
        </div>
      )}

      {notice ? <p className="mt-4 text-xs text-accent">{notice}</p> : null}

      <p className="mt-4 rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 text-[11px] leading-relaxed text-amber-200">
        Après la création d&apos;un pool, verrouillez la liquidité (LP Lock) avant toute promotion :
        sans verrouillage, les jetons LP restent dans votre wallet et le pool est retirable.
        {" "}
        <a
          href="https://raydium.io/liquidity/lock/"
          target="_blank"
          rel="noreferrer"
          className="underline"
        >
          Ouvrir Raydium LP Lock ↗
        </a>
      </p>

      <div className="mt-6 grid gap-3">
        {userData.data.createdPools.length === 0 ? (
          <p className="text-sm text-muted">Aucun pool enregistré.</p>
        ) : null}
        {userData.data.createdPools.map((pool, index) => (
          <article key={String(pool.txId ?? index)} className="rounded-xl border border-line bg-canvas/40 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold">{String(pool.dex ?? "pool")}</p>
                <p className="mt-1 text-[11px]">
                  {String(pool.lpLocked) === "true" ? (
                    <span className="rounded bg-accent/15 px-1.5 py-0.5 text-accent">LP verrouillée</span>
                  ) : (
                    <span className="rounded bg-danger/15 px-1.5 py-0.5 text-danger">LP non verrouillée</span>
                  )}
                </p>
                <p className="break-all font-mono text-[11px] text-muted">{String(pool.txId ?? "")}</p>
              </div>
              <a
                href={`https://solscan.io/tx/${String(pool.txId ?? "")}`}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost text-xs"
              >
                Solscan ↗
              </a>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
