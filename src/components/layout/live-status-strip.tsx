"use client";

import { useEffect, useState } from "react";

import type { HealthSnapshot } from "@/types/ui-contracts";

type StripState = {
  cluster: "mainnet" | "devnet" | "inconnu";
  rpcOk: boolean | null;
  pinataOk: boolean | null;
  latencyMs: number | null;
};

/**
 * Bandeau de statut sobre : cluster actif, RPC et IPFS.
 * Les valeurs viennent uniquement de /api/health (aucune donnée factice).
 */
export function LiveStatusStrip({ compact = false }: { compact?: boolean }) {
  const [state, setState] = useState<StripState>({
    cluster: "inconnu",
    rpcOk: null,
    pinataOk: null,
    latencyMs: null,
  });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const started = performance.now();
      try {
        const response = await fetch("/api/health", { cache: "no-store" });
        const latency = Math.round(performance.now() - started);
        if (!response.ok) throw new Error("health indisponible");
        const data = (await response.json()) as HealthSnapshot;
        if (cancelled) return;
        setState({
          cluster: data.rpc?.cluster === "devnet" ? "devnet" : data.rpc?.cluster === "mainnet" ? "mainnet" : "inconnu",
          rpcOk: data.rpc?.ok ?? null,
          pinataOk: data.pinata?.ok ?? null,
          latencyMs: typeof data.rpc?.latencyMs === "number" ? data.rpc.latencyMs : latency,
        });
      } catch {
        if (!cancelled) {
          setState({ cluster: "inconnu", rpcOk: false, pinataOk: null, latencyMs: null });
        }
      }
    };
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, []);

  const dot = (value: boolean | null) =>
    value === null ? "bg-subtle" : value ? "bg-positive" : "bg-danger";

  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-1.5 font-mono text-[10px] uppercase tracking-[0.18em] text-subtle ${compact ? "" : "sm:gap-x-6"}`}>
      <span className="inline-flex items-center gap-1.5">
        <span className={`size-1.5 rounded-full ${state.cluster === "devnet" ? "bg-warning" : state.cluster === "mainnet" ? "bg-positive" : "bg-subtle"}`} />
        {state.cluster === "inconnu" ? "cluster ?" : state.cluster}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <span className={`size-1.5 rounded-full ${dot(state.rpcOk)}`} />
        rpc {state.rpcOk === null ? "…" : state.rpcOk ? "online" : "offline"}
      </span>
      {state.latencyMs !== null ? <span className="tnum">{state.latencyMs} ms</span> : null}
      {!compact ? (
        <span className="inline-flex items-center gap-1.5">
          <span className={`size-1.5 rounded-full ${dot(state.pinataOk)}`} />
          ipfs {state.pinataOk === null ? "config" : state.pinataOk ? "prêt" : "absent"}
        </span>
      ) : null}
      <span className="inline-flex items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-accent" />
        local privé
      </span>
    </div>
  );
}
