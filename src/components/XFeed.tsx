"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { loadWatchlistAction, saveWatchlistAction } from "@/app/actions";
import { useSolanaWallet } from "@/hooks/useSolanaWallet";
import { useUserData } from "@/hooks/useUserData";
import { rpcEndpoint } from "@/lib/clientRpc";
import { confirmSignature } from "@/lib/confirmSignature";
import { formatSimulation, refreshTransactionBlockhash, simulateTransaction } from "@/lib/simulate";

type Tweet = {
  id?: string;
  text: string;
  username: string;
  avatar?: string | null;
  created_at?: string;
  url?: string | null;
  images: string[];
};

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function normalizeTweet(raw: Record<string, unknown>): Tweet {
  const username =
    (raw.username as string) ||
    ((raw.author as Record<string, unknown> | undefined)?.username as string) ||
    "unknown";
  const text =
    (raw.full_text as string) ||
    ((raw.note_tweet as Record<string, unknown> | undefined)?.text as string) ||
    ((raw.retweeted_status as Record<string, unknown> | undefined)?.full_text as string) ||
    (raw.text as string) ||
    (raw.content as string) ||
    "";
  const images = Array.isArray(raw.entities)
    ? (raw.entities as Array<Record<string, unknown>>)
        .filter((entity) => entity.type === "photo" && typeof entity.url === "string")
        .map((entity) => entity.url as string)
    : [];
  return {
    id: raw.id as string | undefined,
    text,
    username,
    avatar:
      (raw.profile_image_url_https as string) ||
      (raw.profile_image_url as string) ||
      ((raw.author as Record<string, unknown> | undefined)?.profile_image_url_https as string) ||
      null,
    created_at: (raw.created_at as string) || undefined,
    url: raw.id ? `https://x.com/${username}/status/${raw.id}` : null,
    images,
  };
}

export function XFeed() {
  const [wsUrl, setWsUrl] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [provider, setProvider] = useState<string>("dexscreener");
  const [configError, setConfigError] = useState<string | null>(null);
  const [tweets, setTweets] = useState<Tweet[]>([]);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [selected, setSelected] = useState<Tweet | null>(null);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [watchlist, setWatchlist] = useState<string[]>([]);
  const [newAccount, setNewAccount] = useState("");
  const keys = useRef(new Map<number, CryptoKey>());
  const pausedRef = useRef(false);
  const pending = useRef<Tweet[]>([]);
  const socket = useRef<WebSocket | null>(null);
  const wallet = useSolanaWallet();
  const userData = useUserData(wallet.address);

  useEffect(() => {
    loadWatchlistAction().then(setWatchlist).catch(() => undefined);
  }, []);

  // Source gratuite par défaut : DexScreener ou RSS. Aucune clé, aucun paiement.
  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const response = await fetch("/api/xfeed/feed");
        const data = await response.json();
        if (!response.ok || !active) return;
        setTweets(data.items ?? []);
        setProvider(data.provider ?? "dexscreener");
        setError(null);
      } catch {
        if (active) setError("Flux gratuit indisponible.");
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 60_000);

    // Un WebSocket personnel, si configuré, remplace la source gratuite.
    fetch("/api/xfeed/token")
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("non configuré"))))
      .then((data: { url: string; token: string | null }) => {
        if (!active) return;
        if (typeof window !== "undefined" && !window.isSecureContext) {
          setError("Le WebSocket chiffré exige un contexte sécurisé (127.0.0.1 ou HTTPS).");
          return;
        }
        window.clearInterval(timer);
        setProvider("websocket");
        setWsUrl(data.url);
        setToken(data.token);
      })
      .catch(() => undefined);

    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, []);

  const visibleTweets = useMemo(() => {
    if (watchlist.length === 0) return tweets;
    const handles = watchlist.map((item) => item.toLowerCase().replace(/^@/, ""));
    return tweets.filter((tweet) => {
      const name = tweet.username.toLowerCase().replace(/^@/, "");
      return handles.some((handle) => name === handle || name === `@${handle}`);
    });
  }, [tweets, watchlist]);

  async function addAccount() {
    const value = newAccount.trim().replace(/^@/, "");
    if (!value) return;
    const next = [...new Set([...watchlist, value])];
    setWatchlist(next);
    setNewAccount("");
    await saveWatchlistAction(next).catch(() => undefined);
  }

  async function removeAccount(value: string) {
    const next = watchlist.filter((item) => item !== value);
    setWatchlist(next);
    await saveWatchlistAction(next).catch(() => undefined);
  }

  const handleEvent = useCallback((type: string, data: unknown) => {
    if (!["initial-tweets", "initial_tweets", "tweets", "tweet"].includes(type)) return;
    const payload = (data as { data?: unknown; payload?: unknown } | null)?.data ??
      (data as { payload?: unknown } | null)?.payload ?? data;
    const raw = (Array.isArray(payload) ? payload : [payload]).filter(
      (item): item is Record<string, unknown> => !!item && typeof item === "object",
    );
    const normalized = raw.map(normalizeTweet);
    if (type.startsWith("initial")) {
      setTweets(normalized.slice(0, 50));
      return;
    }
    if (pausedRef.current) {
      for (const tweet of normalized) {
        if (tweet.id && !pending.current.some((item) => item.id === tweet.id)) pending.current.push(tweet);
      }
      return;
    }
    setTweets((current) => {
      const next = [...normalized];
      for (const tweet of current) {
        if (!tweet.id || !next.some((item) => item.id === tweet.id)) next.push(tweet);
      }
      return next.slice(0, 50);
    });
  }, []);

  useEffect(() => {
    if (!wsUrl) return;
    const url = token ? `${wsUrl}${wsUrl.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}` : wsUrl;
    const ws = new WebSocket(url);
    ws.binaryType = "arraybuffer";
    socket.current = ws;

    ws.onopen = () => {
      setConnected(true);
      setError(null);
    };
    ws.onclose = () => setConnected(false);
    ws.onerror = () => setError("Connexion WebSocket impossible.");

    ws.onmessage = async (event) => {
      try {
        if (event.data instanceof ArrayBuffer) {
          const frame = new Uint8Array(event.data);
          if (frame.length < 29) return;
          const keyId = frame[0];
          const iv = frame.slice(1, 13);
          const body = frame.slice(13, frame.length - 16);
          const key = keys.current.get(keyId);
          if (!key) return;
          const ivBuffer = new ArrayBuffer(iv.byteLength);
          new Uint8Array(ivBuffer).set(iv);
          const bodyBuffer = new ArrayBuffer(body.byteLength);
          new Uint8Array(bodyBuffer).set(body);
          const plain = await crypto.subtle.decrypt(
            { name: "AES-GCM", iv: ivBuffer, tagLength: 128 },
            key,
            bodyBuffer,
          );
          const message = JSON.parse(new TextDecoder().decode(new Uint8Array(plain))) as { t: string; d: unknown };
          handleEvent(message.t, message.d);
          return;
        }
        const message = JSON.parse(String(event.data)) as { t: string; d?: Record<string, unknown> };
        if (message.t.startsWith("crypto:") && message.d?.key_id !== undefined && message.d?.key_b64) {
          const raw = decodeBase64(String(message.d.key_b64));
          const key = await crypto.subtle.importKey("raw", raw, { name: "AES-GCM", length: 256 }, false, [
            "encrypt",
            "decrypt",
          ]);
          keys.current.set(Number(message.d.key_id), key);
          return;
        }
        if (message.t === "error" || message.t === "auth_error") {
          setError("Authentification du flux refusée.");
        }
      } catch {
        // Trame invalide : ignorée, le flux continue.
      }
    };

    const ping = window.setInterval(() => {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ c: "system", t: "ping", d: {} }));
      }
    }, 30_000);

    return () => {
      window.clearInterval(ping);
      ws.close();
      socket.current = null;
    };
  }, [wsUrl, token, handleEvent]);

  async function createFromTweet() {
    if (busyRef.current) return;
    if (!selected || !wallet.address) {
      setNotice("Connectez votre wallet et sélectionnez un tweet.");
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setNotice(null);
    try {
      const imageUrl = selected.images[0] ?? selected.avatar;
      let file: File | null = null;
      if (imageUrl) {
        const response = await fetch(`/api/import-image?url=${encodeURIComponent(imageUrl)}`);
        if (response.ok) {
          const blob = await response.blob();
          file = new File([blob], "tweet-image.png", { type: blob.type });
        }
      }
      const form = new FormData();
      const safeName = (name || selected.username).slice(0, 32);
      const safeSymbol = (symbol || selected.username.slice(0, 8)).toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
      if (!safeSymbol) throw new Error("Symbole impossible à dériver du pseudo.");
      form.set("tokenName", safeName);
      form.set("tokenSymbol", safeSymbol);
      form.set("tokenDecimals", "6");
      form.set("tokenSupply", "1000000000");
      form.set("tokenDescription", selected.text.slice(0, 400));
      form.set("twitter", selected.url ?? "");
      if (file) form.set("tokenImage", file);
      else throw new Error("Impossible d'importer l'image du tweet.");

      const uploadResponse = await fetch("/api/upload", { method: "POST", body: form });
      const upload = await uploadResponse.json();
      if (!uploadResponse.ok || upload.status !== 1 || !upload.uri) {
        throw new Error(upload.message ?? "Échec de l'upload.");
      }

      const { Connection, PublicKey } = await import("@solana/web3.js");
      const { buildCreateTokenTransaction } = await import("@/lib/token");
      const connection = new Connection(rpcEndpoint(), "confirmed");
      const built = await buildCreateTokenTransaction({
        connection,
        payer: new PublicKey(wallet.address),
        values: {
          name: safeName,
          symbol: safeSymbol,
          description: selected.text.slice(0, 400),
          image: file,
          supply: "1000000000",
          decimals: "6",
          website: "",
          twitter: selected.url ?? "",
          telegram: "",
          discord: "",
          creatorName: "",
          creatorWebsite: "",
        },
        options: { revokeMint: false, revokeFreeze: false, revokeUpdate: false, customCreator: false },
        metadataUri: upload.uri,
      });
      const simulation = await simulateTransaction(connection, built.transaction);
      if (!simulation.ok) throw new Error(formatSimulation(simulation));
      await refreshTransactionBlockhash(connection, built.transaction, built.signers);
      const signed = await wallet.signTransaction(built.transaction);
      const signature = await connection.sendRawTransaction(signed.serialize(), { maxRetries: 5 });

      let historyError: string | null = null;
      try {
        await userData.appendToken({
          tokenAddress: built.mintAddress,
          txId: signature,
          name: safeName,
          symbol: safeSymbol,
          source: "x-feed",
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

      setSelected(null);
      setNotice(historyError ?? `Token créé : ${built.mintAddress}`);
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : "Échec de la création.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  return (
    <section className="card-surface rounded-2xl p-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold">X Tracker · flux en direct</h2>
          <p className="text-xs text-muted">
            {configError ?? (connected ? "Connecté" : error ?? "Connexion…")} · {tweets.length} tweets
          </p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => {
              pausedRef.current = !pausedRef.current;
              setPaused(pausedRef.current);
              if (!pausedRef.current && pending.current.length > 0) {
                const queued = pending.current;
                pending.current = [];
                setTweets((current) => [...queued.reverse(), ...current].slice(0, 50));
              }
            }}
          >
            {paused ? "Reprendre" : "Pause"}
          </button>
          <button
            type="button"
            className="btn-ghost text-xs"
            onClick={() => window.open(`${window.location.pathname}?popout=true`, "xfeed_popout", "width=420,height=700,scrollbars=yes,resizable=yes")}
          >
            Popout ↗
          </button>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2 text-[11px] text-muted">
        <span className="rounded border border-line px-2 py-1">
          Source gratuite : {provider === "rss" ? "RSS" : provider === "websocket" ? "WebSocket personnel" : "DexScreener"}
        </span>
        <span className="rounded border border-line px-2 py-1">Aucune clé requise</span>
        <span className="rounded border border-line px-2 py-1">{visibleTweets.length} publications</span>
      </div>

      <div className="mt-4 rounded-xl border border-line bg-canvas/40 p-4">
        <p className="text-xs font-semibold">Comptes suivis</p>
        <p className="mt-1 text-[11px] text-muted">
          Filtre le flux sur ces pseudos. Laissez vide pour tout afficher.
        </p>
        <div className="mt-3 flex gap-2">
          <input
            className="field-base text-xs"
            value={newAccount}
            onChange={(event) => setNewAccount(event.target.value)}
            placeholder="pseudo X (sans @)"
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                void addAccount();
              }
            }}
          />
          <button type="button" className="btn-ghost flex-none text-xs" onClick={() => void addAccount()}>
            Suivre
          </button>
        </div>
        {watchlist.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {watchlist.map((account) => (
              <button
                key={account}
                type="button"
                className="rounded-full border border-accent/40 bg-accent/10 px-2 py-1 text-[11px] text-accent"
                onClick={() => void removeAccount(account)}
                title="Retirer"
              >
                @{account} ×
              </button>
            ))}
          </div>
        ) : null}
      </div>

      {configError || (visibleTweets.length === 0 && error) ? (
        <p className="mt-4 rounded-lg border border-line bg-canvas/40 p-4 text-sm text-muted">
          {configError ?? error}
        </p>
      ) : (
        <div className="mt-4 grid max-h-[620px] gap-3 overflow-y-auto pr-1">
          {visibleTweets.length === 0 ? (
            <p className="text-sm text-muted">
              {watchlist.length ? "Aucune publication pour ces comptes." : "En attente du flux…"}
            </p>
          ) : null}
          {visibleTweets.map((tweet, index) => (
            <article key={tweet.id ?? `${tweet.username}-${index}`} className="rounded-xl border border-line bg-canvas/40 p-4">
              <div className="flex items-center gap-3">
                {tweet.avatar ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={tweet.avatar} alt="" width={36} height={36} loading="lazy" decoding="async" className="size-9 rounded-full object-cover" />
                ) : (
                  <div className="flex size-9 items-center justify-center rounded-full border border-line bg-surface-2 text-xs font-bold text-accent">
                    {tweet.username.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold">@{tweet.username}</p>
                  <p className="text-[11px] text-muted">{tweet.created_at ?? ""}</p>
                </div>
                {tweet.url ? (
                  <a href={tweet.url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-accent">↗</a>
                ) : null}
              </div>
              <p className="mt-3 whitespace-pre-wrap text-sm">{tweet.text}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" className="btn-ghost text-xs" onClick={() => { setSelected(tweet); setName(tweet.username); setSymbol(tweet.username.slice(0, 8).toUpperCase()); }}>
                  Créer un token
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {selected ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="dialog" aria-modal="true">
          <div className="card-surface w-full max-w-md rounded-2xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-accent">Créer depuis @{selected.username}</h3>
              <button type="button" className="btn-ghost px-2 py-1" onClick={() => setSelected(null)}>×</button>
            </div>
            <div className="mt-4 grid gap-3">
              <input className="field-base" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom du token" />
              <input className="field-base font-mono uppercase" value={symbol} onChange={(e) => setSymbol(e.target.value.toUpperCase())} placeholder="SYMB" />
            </div>
            <button type="button" className="btn-primary mt-5 w-full" disabled={busy} onClick={() => void createFromTweet()}>
              {busy ? "Création…" : "Créer le token"}
            </button>
            {notice ? <p className="mt-3 text-xs text-danger">{notice}</p> : null}
          </div>
        </div>
      ) : null}
      {notice && !selected ? <p className="mt-4 text-xs text-accent">{notice}</p> : null}
    </section>
  );
}
