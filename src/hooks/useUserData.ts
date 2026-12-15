"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { appendLocalDataAction, loadLocalDataAction, removeLocalDataAction } from "@/app/actions";
import type { LocalData } from "@/lib/localData";

const EMPTY: LocalData = { createdTokens: [], createdPools: [] };

/** Historique local dans ./data/tokens.json, filtré par wallet connecté. */
export function useUserData(wallet?: string | null) {
  const [all, setAll] = useState<LocalData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLocalDataAction()
      .then((value) => {
        if (!cancelled) {
          setAll(value);
          setError(null);
        }
      })
      .catch((cause) => {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "Historique illisible.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const data = useMemo<LocalData>(() => {
    if (!wallet) return all;
    return {
      createdTokens: all.createdTokens.filter((item) => !item.wallet || item.wallet === wallet),
      createdPools: all.createdPools.filter((item) => !item.wallet || item.wallet === wallet),
    };
  }, [all, wallet]);

  const appendToken = useCallback(
    async (entry: Record<string, unknown>) => {
      const next = await appendLocalDataAction("tokens", { ...entry, wallet: wallet ?? undefined });
      setAll(next);
    },
    [wallet],
  );

  const appendPool = useCallback(
    async (entry: Record<string, unknown>) => {
      const next = await appendLocalDataAction("pools", { ...entry, wallet: wallet ?? undefined });
      setAll(next);
    },
    [wallet],
  );

  const removeToken = useCallback(async (key: string) => {
    setAll(await removeLocalDataAction("tokens", key));
  }, []);

  const removePool = useCallback(async (key: string) => {
    setAll(await removeLocalDataAction("pools", key));
  }, []);

  return { data, all, loading, error, appendToken, appendPool, removeToken, removePool };
}
