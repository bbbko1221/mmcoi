"use client";

import { useEffect, useRef, useState } from "react";

import { useSolanaWallet } from "@/hooks/useSolanaWallet";
import { useUserData } from "@/hooks/useUserData";
import { rpcEndpoint } from "@/lib/clientRpc";
import { confirmSignature } from "@/lib/confirmSignature";
import { formatSimulation, refreshTransactionBlockhash, simulateTransaction } from "@/lib/simulate";

const LAMPORTS_PER_SOL = 1_000_000_000;

type TrendingToken = {
  mint: string;
  name: string;
  symbol: string;
  description?: string;
  image_uri?: string;
  metadata_uri?: string;
  twitter?: string | null;
  telegram?: string | null;
  website?: string | null;
  discord?: string | null;
  coin_link?: string;
  usd_market_cap?: number;
  volume_24h?: number;
  price_usd?: number;
  holder_count?: number;
};

const CATEGORIES = ["trending", "all", "new", "top"] as const;

function money(value?: number): string {
  if (!Number.isFinite(value)) return "—";
  const n = value as number;
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  return `$${n.toFixed(2)}`;
}

export function TrendingBoard() {
  const [category, setCategory] = useState<string>("trending");
  const [tokens, setTokens] = useState<TrendingToken[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [selected, setSelected] = useState<TrendingToken | null>(null);
  const [devBuy, setDevBuy] = useState("0.05");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const wallet = useSolanaWallet();
  const userData = useUserData(wallet.address);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(null);
    (async () => {
      try {
        const response = await fetch(`/api/trending?category=${encodeURIComponent(category)}`);
        const data = response.ok ? await response.json() : null;
        if (!cancelled) {
          if (!response.ok || !Array.isArray(data)) {
            setTokens([]);
            setLoadError("Le flux trending est indisponible.");
          } else {
            setTokens(data);
          }
        }
      } catch {
        if (!cancelled) {
          setTokens([]);
          setLoadError("Le flux trending est indisponible.");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [category]);

  async function copyToken() {
    if (!selected || busyRef.current) return;
    setNotice(null);
    if (!wallet.address) {
      setNotice("Connectez votre wallet pour copier ce token.");
      return;
    }
    const sol = Number(devBuy);
    if (!Number.isFinite(sol) || sol < 0.05) {
      setNotice("Le dev buy minimum est de 0,05 SOL.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    try {
      // DexScreener ne fournit pas de metadata_uri : on publie nous-mêmes les métadonnées
      // du token copié (image importée depuis une source autorisée, puis Pinata).
      // On publie toujours nos propres métadonnées : cela garantit l'image et tous
      // les liens externes (Twitter, Telegram, site, Discord), même si le token source
      // expose déjà une URI.
      let metadataUri: string | undefined;
      {
        setNotice("Publication des métadonnées…");
        let image: File | null = null;
        const imageUrl = selected.image_uri;
        if (imageUrl?.startsWith("https://")) {
          try {
            const response = await fetch(
              `/api/import-image?url=${encodeURIComponent(imageUrl)}`,
            );
            if (response.ok) {
              const blob = await response.blob();
              image = new File([blob], "trending-token.png", { type: blob.type });
            }
          } catch {
            // PNG neutre de substitution ci-dessous.
          }
        }
        if (!image) {
          const bytes = Uint8Array.from(
            atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg=="),
            (char) => char.charCodeAt(0),
          );
          image = new File([bytes], "placeholder.png", { type: "image/png" });
        }
        const form = new FormData();
        form.set("tokenName", selected.name.slice(0, 32));
        form.set("tokenSymbol", selected.symbol.replace(/[^A-Za-z0-9]/g, "").slice(0, 8) || "TOKEN");
        form.set("tokenDecimals", "6");
        form.set("tokenSupply", "1000000000");
        form.set("tokenDescription", `Copie indépendante de ${selected.name} (${selected.mint}).`);
        if (selected.twitter) form.set("twitter", selected.twitter);
        if (selected.telegram) form.set("telegram", selected.telegram);
        if (selected.website) form.set("website", selected.website);
        if (selected.discord) form.set("discord", selected.discord);
        form.set("tokenImage", image);

        const uploadResponse = await fetch("/api/upload", { method: "POST", body: form });
        const upload = await uploadResponse.json();
        if (!uploadResponse.ok || upload.status !== 1 || !upload.uri) {
          throw new Error(upload.message ?? "Impossible de publier les métadonnées.");
        }
        metadataUri = upload.uri;
      }

      const { Connection, PublicKey } = await import("@solana/web3.js");
      const { buildPumpCopyTransaction } = await import("@/lib/pump");
      const connection = new Connection(rpcEndpoint(), "confirmed");
      const built = await buildPumpCopyTransaction({
        connection,
        payer: new PublicKey(wallet.address),
        name: selected.name.slice(0, 32),
        symbol: selected.symbol.replace(/[^A-Za-z0-9]/g, "").slice(0, 8) || "TOKEN",
        uri: metadataUri ?? "",
        devBuyLamports: Math.round(sol * LAMPORTS_PER_SOL),
        slippageBps: 100,
      });
      const simulation = await simulateTransaction(connection, built.transaction);
      if (!simulation.ok) throw new Error(formatSimulation(simulation));
      await refreshTransactionBlockhash(connection, built.transaction, built.signers);
      const signed = await wallet.signTransaction(built.transaction);
      const signature = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        maxRetries: 5,
      });

      // Historique avant confirmation : un timeout ne laisse plus de token orphelin.
      let historyError: string | null = null;
      try {
        await userData.appendToken({
          tokenAddress: built.mintAddress,
          txId: signature,
          name: selected.name,
          symbol: selected.symbol,
          isPumpfun: true,
          status: "submitted",
        });
      } catch {
        historyError = `Token créé (${built.mintAddress}), historique local non écrit.`;
      }

      try {
        const confirmation = await confirmSignature(connection, signature);
        await userData
          .updateToken(built.mintAddress, {
            status: "confirmed",
            confirmedAt: new Date().toISOString(),
            slot: confirmation.slot,
          })
          .catch(() => undefined);
      } catch (confirmError) {
        const message = confirmError instanceof Error ? confirmError.message : "";
        await userData
          .updateToken(built.mintAddress, {
            status: message.startsWith("Transaction rejetée") ? "failed" : "unknown",
            statusCheckedAt: new Date().toISOString(),
          })
          .catch(() => undefined);
        throw confirmError;
      }

      const noticeText = `Token copié : ${built.mintAddress} · tx ${signature} · min. reçu ${built.tokenAmount} (attendu ${built.expectedTokenAmount}, slippage 1 %)`;
      setSelected(null);
      setNotice(historyError ?? noticeText);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Échec de la copie.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="card-surface rounded-2xl p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">Copier les coins tendances</h2>
          <p className="text-xs text-muted">Source : flux public trending, avec repli Pump.fun.</p>
        </div>
        <div className="flex flex-wrap gap-1">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={`rounded-lg border px-3 py-1 text-xs capitalize ${
                c === category ? "border-accent-strong bg-accent/10 text-accent" : "border-line text-muted"
              }`}
            >
              {c}
            </button>
          ))}
        </div>
      </div>

      {loading ? <p className="text-sm text-muted">Chargement…</p> : null}
      {!loading && loadError ? (
        <p role="alert" className="text-sm text-danger">
          {loadError}
        </p>
      ) : null}
      {!loading && !loadError && tokens.length === 0 ? (
        <p className="text-sm text-muted">Aucun token disponible pour cette catégorie.</p>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {tokens.slice(0, 30).map((token) => (
          <article key={token.mint} className="rounded-xl border border-line bg-canvas/40 p-4">
            <div className="flex items-center gap-3">
              {token.image_uri ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={token.image_uri} alt="" width={40} height={40} loading="lazy" decoding="async" className="size-10 rounded-lg object-cover" />
              ) : (
                <div className="flex size-10 items-center justify-center rounded-lg border border-line bg-surface-2 text-xs font-bold text-accent">
                  {token.symbol.slice(0, 2).toUpperCase()}
                </div>
              )}
              <div className="min-w-0">
                <p className="truncate font-semibold">{token.name}</p>
                <p className="font-mono text-xs text-accent">${token.symbol}</p>
              </div>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-xs">
              <div><dt className="text-muted">Cap.</dt><dd className="font-mono">{money(token.usd_market_cap)}</dd></div>
              <div><dt className="text-muted">Volume 24 h</dt><dd className="font-mono">{money(token.volume_24h)}</dd></div>
              <div><dt className="text-muted">Détenteurs</dt><dd className="font-mono">{token.holder_count ?? "—"}</dd></div>
              <div><dt className="text-muted">Prix</dt><dd className="font-mono">{token.price_usd ? `$${token.price_usd}` : "—"}</dd></div>
            </dl>
            {(token.twitter || token.website || token.telegram || token.discord) ? (
              <div className="mt-2 flex flex-wrap gap-2 text-[11px]">
                {token.twitter?.startsWith("https://") ? <a className="text-accent hover:underline" href={token.twitter} target="_blank" rel="noreferrer">Twitter ↗</a> : null}
                {token.website?.startsWith("https://") ? <a className="text-accent hover:underline" href={token.website} target="_blank" rel="noreferrer">Site ↗</a> : null}
                {token.telegram?.startsWith("https://") ? <a className="text-accent hover:underline" href={token.telegram} target="_blank" rel="noreferrer">Telegram ↗</a> : null}
                {token.discord?.startsWith("https://") ? <a className="text-accent hover:underline" href={token.discord} target="_blank" rel="noreferrer">Discord ↗</a> : null}
              </div>
            ) : null}
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                className="btn-primary flex-1 text-xs"
                onClick={() => setSelected(token)}
              >
                Copier
              </button>
              {token.coin_link?.startsWith("https://") ? (
                <a href={token.coin_link} target="_blank" rel="noreferrer" className="btn-ghost text-xs">
                  Pump.fun ↗
                </a>
              ) : null}
            </div>
          </article>
        ))}
      </div>

      {selected ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="card-surface w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-accent">Copier {selected.name}</h3>
              <button type="button" className="btn-ghost px-2 py-1" onClick={() => setSelected(null)}>×</button>
            </div>
            <p className="mt-4 text-xs text-muted">Dev buy (SOL)</p>
            <input
              className="field-base mt-1 font-mono"
              inputMode="decimal"
              value={devBuy}
              onChange={(e) => setDevBuy(e.target.value.replace(/[^0-9.]/g, ""))}
            />
            <p className="mt-2 text-[11px] text-muted">
              Minimum 0,05 SOL · frais réseau Solana uniquement, aucun frais de service.
            </p>
            <button type="button" className="btn-primary mt-5 w-full" disabled={busy} onClick={() => void copyToken()}>
              {busy ? "Création…" : "Créer le token copié"}
            </button>
            {notice ? <p className="mt-3 text-xs text-danger">{notice}</p> : null}
          </div>
        </div>
      ) : null}

      {notice && !selected ? <p className="mt-4 text-xs text-accent">{notice}</p> : null}
      <p className="mt-5 text-[11px] text-muted">
        La copie crée un nouveau token Pump.fun avec le nom, le symbole et l&apos;URI du token choisi ;
        elle ne transfère aucun actif du token original.
      </p>
    </section>
  );
}
