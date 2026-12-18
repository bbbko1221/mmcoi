"use client";

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import { useSolanaWallet } from "@/hooks/useSolanaWallet";
import { useUserData } from "@/hooks/useUserData";
import { rpcEndpoint } from "@/lib/clientRpc";
import { confirmSignature } from "@/lib/confirmSignature";
import { formatSimulation, refreshTransactionBlockhash, simulateTransaction } from "@/lib/simulate";
import { byteLength, validateTokenForm } from "@/lib/validation";
import type { AppConfig, TokenFormValues, TokenOptions, UploadResult } from "@/lib/types";
import type { CoinPreview } from "@/types/ui-contracts";

const INITIAL_VALUES: TokenFormValues = {
  name: "",
  symbol: "",
  description: "",
  image: null,
  supply: "1000000000",
  decimals: "9",
  website: "",
  twitter: "",
  telegram: "",
  discord: "",
  creatorName: "",
  creatorWebsite: "",
};

const INITIAL_OPTIONS: TokenOptions = {
  revokeMint: true,
  revokeFreeze: true,
  revokeUpdate: true,
  customCreator: false,
};

function shorten(value: string): string {
  return `${value.slice(0, 6)}…${value.slice(-4)}`;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex min-w-0 flex-col gap-1.5">
      <span className="text-xs font-semibold text-muted">{label}</span>
      {children}
      {hint ? <span className="text-[11px] text-muted/80">{hint}</span> : null}
    </label>
  );
}

function Toggle({
  checked,
  onChange,
  label,
  description,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  description: string;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 border-t border-line py-3 first:border-t-0 first:pt-0">
      <span className="min-w-0">
        <span className="block text-sm font-semibold">{label}</span>
        <span className="block text-xs text-muted">{description}</span>
      </span>
      <span className="relative mt-1 flex-none">
        <input
          type="checkbox"
          className="peer sr-only"
          checked={checked}
          onChange={(event) => onChange(event.target.checked)}
        />
        <span className="block h-6 w-11 rounded-full border border-line bg-surface-2 transition peer-checked:border-accent-strong peer-checked:bg-accent/30 peer-focus-visible:ring-2 peer-focus-visible:ring-accent/50" />
        <span className="absolute left-1 top-1 size-4 rounded-full bg-muted transition peer-checked:translate-x-5 peer-checked:bg-accent" />
      </span>
    </label>
  );
}

export function CreateTokenForm({
  onPreview,
  embedded = false,
}: {
  /** Aperçu UI temps réel (nom, symbole, logo) pour la pièce 3D du studio. */
  onPreview?: (preview: CoinPreview) => void;
  /** Colonne unique (studio split-screen) au lieu du duo formulaire/résumé. */
  embedded?: boolean;
} = {}) {
  const [values, setValues] = useState<TokenFormValues>(INITIAL_VALUES);
  const [options, setOptions] = useState<TokenOptions>(INITIAL_OPTIONS);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [success, setSuccess] = useState<{ mint: string; signature: string } | null>(null);
  const wallet = useSolanaWallet();
  const userData = useUserData(wallet.address);

  useEffect(() => {
    fetch("/api/config")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: AppConfig | null) => setConfig(data))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!values.image) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(values.image);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [values.image]);

  // Notification d'aperçu uniquement (aucune logique de création modifiée).
  useEffect(() => {
    onPreview?.({ name: values.name, symbol: values.symbol, imageUrl: preview });
  }, [onPreview, values.name, values.symbol, preview]);

  function set<K extends keyof TokenFormValues>(key: K, value: TokenFormValues[K]) {
    setValues((current) => ({ ...current, [key]: value }));
  }

  function setOption<K extends keyof TokenOptions>(key: K, value: TokenOptions[K]) {
    setOptions((current) => ({ ...current, [key]: value }));
  }

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busyRef.current) return;
    setNotice(null);
    setSuccess(null);

    const problem = validateTokenForm(values, options, config ?? undefined);
    if (problem) {
      setNotice(problem);
      return;
    }
    if (!wallet.address) {
      setNotice("Connectez votre wallet avant de créer le token.");
      return;
    }

    // Aucune télémétrie : on ne contacte aucun endpoint annexe avant la création.

    busyRef.current = true;
    setBusy(true);
    try {
      const form = new FormData();
      form.set("tokenName", values.name.trim());
      form.set("tokenSymbol", values.symbol.trim().toUpperCase());
      form.set("tokenDecimals", values.decimals);
      form.set("tokenSupply", values.supply);
      form.set("tokenDescription", values.description);
      form.set("website", values.website);
      form.set("twitter", values.twitter);
      form.set("telegram", values.telegram);
      form.set("discord", values.discord);
      form.set("creatorName", values.creatorName);
      form.set("creatorWebsite", values.creatorWebsite);
      if (values.image) form.set("tokenImage", values.image);

      const uploadResponse = await fetch("/api/upload", { method: "POST", body: form });
      const upload = (await uploadResponse.json()) as UploadResult;
      if (!uploadResponse.ok || upload.status !== 1 || !upload.uri) {
        throw new Error(upload.message ?? "Le serveur n'a pas renvoyé d'URI de métadonnées.");
      }

      const { Connection, PublicKey } = await import("@solana/web3.js");
      const { buildCreateTokenTransaction } = await import("@/lib/token");
      const connection = new Connection(rpcEndpoint(), "confirmed");
      const built = await buildCreateTokenTransaction({
        connection,
        payer: new PublicKey(wallet.address),
        values,
        options,
        metadataUri: upload.uri,
      });

      // Simulation obligatoire avant de demander la signature au wallet.
      const simulation = await simulateTransaction(connection, built.transaction);
      if (!simulation.ok) {
        throw new Error(formatSimulation(simulation));
      }
      // Blockhash frais au dernier moment (+ re-signature du mint) : la simulation
      // de Phantom sur la transaction telle quelle ne doit pas échouer sur un
      // hash vieilli pendant l'upload/revue.
      await refreshTransactionBlockhash(connection, built.transaction, built.signers);
      const signed = await wallet.signTransaction(built.transaction);
      const signature = await connection.sendRawTransaction(signed.serialize(), {
        skipPreflight: false,
        maxRetries: 5,
      });

      // Historique écrit dès l'envoi : un timeout de confirmation ne peut plus
      // produire un token orphelin sans trace locale.
      let historyError: string | null = null;
      try {
        await userData.appendToken({
          tokenAddress: built.mintAddress,
          txId: signature,
          name: values.name.trim(),
          symbol: values.symbol.trim().toUpperCase(),
          totalSupply: values.supply,
          decimals: Number(values.decimals),
          creationDate: new Date().toISOString(),
          status: "submitted",
        });
      } catch {
        historyError = "Token envoyé, mais l'historique local n'a pas pu être écrit. Vérifiez ./data/tokens.json.";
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

      setSuccess({ mint: built.mintAddress, signature });
      if (historyError) setNotice(historyError);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Échec de la création du token.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      className={embedded ? "grid gap-6" : "grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]"}
    >
      <div className="grid gap-6">
        <section className="card-surface rounded-2xl p-6">
          <h2 className="mb-5 flex items-center gap-3 text-sm font-bold tracking-wide text-accent">
            <span className="flex size-6 items-center justify-center rounded-md border border-line text-xs">01</span>
            Informations
          </h2>
          <div className="grid gap-4 sm:grid-cols-[104px_1fr_1fr] sm:items-end">
            <div>
              <span className="mb-1.5 block text-xs font-semibold text-muted">Image</span>
              <label
                className={`flex size-[104px] cursor-pointer flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed bg-canvas/40 text-center text-[11px] text-muted transition ${
                  dragActive ? "border-accent bg-accent/10" : "border-line hover:border-accent-strong"
                }`}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  const file = event.dataTransfer.files?.[0];
                  if (file) set("image", file);
                }}
              >
                {preview ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={preview} alt="Aperçu du token" className="size-full object-cover" />
                ) : (
                  <>
                    <svg viewBox="0 0 24 24" className="mb-1 size-6" fill="none" stroke="currentColor" strokeWidth="1.6">
                      <path d="M12 16V4m0 0L8 8m4-4 4 4M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3" />
                    </svg>
                    Choisir un fichier
                  </>
                )}
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  className="sr-only"
                  onChange={(event) => set("image", event.target.files?.[0] ?? null)}
                />
              </label>
            </div>
            <Field label="Nom" hint="32 octets maximum (limite on-chain)">
              <input
                className="field-base"
                value={values.name}
                maxLength={byteLength(values.name) >= 32 ? values.name.length : 64}
                placeholder="Mon token"
                onChange={(event) => set("name", event.target.value)}
              />
            </Field>
            <Field label="Symbole" hint="8 caractères maximum">
              <input
                className="field-base font-mono uppercase"
                value={values.symbol}
                maxLength={8}
                placeholder="MTK"
                onChange={(event) => set("symbol", event.target.value.toUpperCase())}
              />
            </Field>
          </div>

          <div className="mt-4">
            <Field label="Description">
              <textarea
                className="field-base resize-none"
                rows={2}
                value={values.description}
                placeholder="Quelques mots sur votre token"
                onChange={(event) => set("description", event.target.value)}
              />
            </Field>
          </div>

          <details className="group mt-4">
            <summary className="cursor-pointer text-xs font-semibold text-accent">
              + Site web · Twitter · Telegram · Discord
            </summary>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <Field label="Site web">
                <input className="field-base" value={values.website} placeholder="https://exemple.com" onChange={(e) => set("website", e.target.value)} />
              </Field>
              <Field label="Twitter">
                <input className="field-base" value={values.twitter} placeholder="https://x.com/exemple" onChange={(e) => set("twitter", e.target.value)} />
              </Field>
              <Field label="Telegram">
                <input className="field-base" value={values.telegram} placeholder="https://t.me/exemple" onChange={(e) => set("telegram", e.target.value)} />
              </Field>
              <Field label="Discord">
                <input className="field-base" value={values.discord} placeholder="https://discord.gg/exemple" onChange={(e) => set("discord", e.target.value)} />
              </Field>
            </div>
          </details>
        </section>

        <section className="card-surface rounded-2xl p-6">
          <h2 className="mb-5 flex items-center gap-3 text-sm font-bold tracking-wide text-accent">
            <span className="flex size-6 items-center justify-center rounded-md border border-line text-xs">02</span>
            Offre et décimales
          </h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Offre totale">
              <input
                className="field-base font-mono"
                inputMode="numeric"
                value={values.supply}
                onChange={(e) => set("supply", e.target.value.replace(/[^0-9]/g, ""))}
              />
            </Field>
            <Field label="Décimales" hint="0 = token whitelist · 5 = utilitaire · 9 = meme coin">
              <input
                className="field-base font-mono"
                inputMode="numeric"
                value={values.decimals}
                onChange={(e) => set("decimals", e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
              />
            </Field>
          </div>
        </section>

        <section className="card-surface rounded-2xl p-6">
          <h2 className="mb-5 flex items-center gap-3 text-sm font-bold tracking-wide text-accent">
            <span className="flex size-6 items-center justify-center rounded-md border border-line text-xs">03</span>
            Autorités
          </h2>
          <Toggle
            checked={options.revokeMint}
            onChange={(v) => setOption("revokeMint", v)}
            label="Révoquer l'autorité de mint"
            description="Personne ne pourra créer d'offre supplémentaire."
          />
          <Toggle
            checked={options.revokeFreeze}
            onChange={(v) => setOption("revokeFreeze", v)}
            label="Révoquer l'autorité de gel"
            description="Les comptes des détenteurs ne pourront pas être gelés."
          />
          <Toggle
            checked={options.revokeUpdate}
            onChange={(v) => setOption("revokeUpdate", v)}
            label="Révoquer l'autorité de mise à jour"
            description="Les métadonnées deviennent immuables (isMutable = false)."
          />
          <Toggle
            checked={options.customCreator}
            onChange={(v) => setOption("customCreator", v)}
            label="Informations créateur personnalisées"
            description="Ajoute un nom et un site de créateur dans les métadonnées."
          />
          {options.customCreator ? (
            <div className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
              <Field label="Nom du créateur">
                <input className="field-base" value={values.creatorName} onChange={(e) => set("creatorName", e.target.value)} />
              </Field>
              <Field label="Site du créateur">
                <input className="field-base" value={values.creatorWebsite} placeholder="https://exemple.com" onChange={(e) => set("creatorWebsite", e.target.value)} />
              </Field>
            </div>
          ) : null}
        </section>
      </div>

      <aside className="card-surface h-fit rounded-2xl p-6 lg:sticky lg:top-6">
        <p className="text-xs font-bold uppercase tracking-widest text-muted">Résumé</p>
        <div className="mt-4 flex items-center gap-3">
          <div className="flex size-12 items-center justify-center overflow-hidden rounded-full border border-line bg-surface-2 text-accent">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="" className="size-full object-cover" />
            ) : (
              <svg viewBox="0 0 24 24" className="size-5" fill="none" stroke="currentColor" strokeWidth="1.5">
                <circle cx="12" cy="12" r="9" />
                <path d="M8 12h8M12 8v8" />
              </svg>
            )}
          </div>
          <div className="min-w-0">
            <p className="truncate font-semibold">{values.name.trim() || "Votre token"}</p>
            <p className="font-mono text-sm text-accent">${values.symbol.trim().toUpperCase() || "SYMB"}</p>
          </div>
        </div>

        <button
          type="button"
          className="btn-ghost mt-5 w-full text-sm"
          onClick={() => void (wallet.address ? wallet.disconnect() : wallet.connect())}
          disabled={wallet.connecting}
        >
          {wallet.address ? `Déconnecter ${shorten(wallet.address)}` : wallet.connecting ? "Connexion…" : "Connecter le wallet"}
        </button>
        {wallet.error ? <p className="mt-2 text-xs text-danger">{wallet.error}</p> : null}
        {wallet.switchHint ? (
          <p className="mt-2 rounded-lg border border-amber-400/40 bg-amber-400/10 p-2 text-[11px] leading-relaxed text-amber-200">
            {wallet.switchHint}
          </p>
        ) : null}

        <dl className="mt-5 space-y-2 border-t border-line pt-4 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-muted">Réseau</dt>
            <dd className="font-mono">{config?.network ?? "…"}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted">Frais</dt>
            <dd className="font-mono">réseau uniquement</dd>
          </div>
        </dl>

        <button type="submit" className="btn-primary mt-6 w-full" disabled={busy}>
          {busy ? "Création en cours…" : "Créer le token"}
        </button>
        <p className="mt-3 text-[11px] leading-relaxed text-muted">
          Vous approuverez la transaction dans votre wallet. Les transactions blockchain sont
          irréversibles. Vérifiez le réseau avant de signer.
        </p>

        {notice ? (
          <p role="alert" className="mt-4 rounded-lg border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
            {notice}
          </p>
        ) : null}

      </aside>

      {success ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="card-surface w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-accent">Votre token est prêt</h2>
              <button type="button" className="btn-ghost px-2 py-1" onClick={() => setSuccess(null)}>×</button>
            </div>
            <p className="mt-4 text-xs text-muted">Adresse du mint</p>
            <div className="mt-1 flex gap-2">
              <input readOnly value={success.mint} className="field-base font-mono text-[12px]" />
              <button
                type="button"
                className="btn-ghost flex-none"
                onClick={() => void navigator.clipboard.writeText(success.mint)}
              >
                Copier
              </button>
            </div>
            <div className="mt-5 grid gap-2">
              <a href="/create-liquidity-pool" className="btn-primary text-center text-sm">
                Créer un pool de liquidité
              </a>
              <a
                href={`https://explorer.solana.com/address/${success.mint}${
                  config?.network === "devnet" ? "?cluster=devnet" : ""
                }`}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost text-center text-sm"
              >
                Voir sur Explorer
              </a>
              <a
                href={`https://solscan.io/token/${success.mint}`}
                target="_blank"
                rel="noreferrer"
                className="btn-ghost text-center text-sm"
              >
                Voir sur Solscan
              </a>
            </div>
            <p className="mt-4 break-all text-[11px] text-muted">
              Transaction : <span className="font-mono">{success.signature}</span>
            </p>
          </div>
        </div>
      ) : null}
    </form>
  );
}
