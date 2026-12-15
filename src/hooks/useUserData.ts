"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import {
  appendLocalDataAction,
  claimLocalDataAction,
  loadLocalDataAction,
  reconcileSubmittedAction,
  removeLocalDataAction,
  updateLocalDataAction,
} from "@/app/actions";
import type { LocalData } from "@/lib/localData";
import { categorizeByWallet } from "@/lib/walletFilter";

const EMPTY: LocalData = { createdTokens: [], createdPools: [] };

/** Historique local dans ./data/tokens.json, filtré par wallet connecté. */
export function useUserData(wallet?: string | null) {
  const [all, setAll] = useState<LocalData>(EMPTY);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    loadLocalDataAction()
      .then(async (value) => {
        if (cancelled) return;
        setAll(value);
        setError(null);
        const hasSubmitted =
          value.createdTokens.some((item) => item.status === "submitted") ||
          value.createdPools.some((item) => item.status === "submitted");
        if (hasSubmitted) {
          try {
            const reconciled = await reconcileSubmittedAction();
            if (!cancelled) setAll(reconciled);
          } catch {
            // Réconciliation optionnelle : l'historique chargé reste affiché tel quel.
          }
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

  const buckets = useMemo(() => categorizeByWallet(all, wallet ?? null), [all, wallet]);
  const data = buckets.own;
  const unassigned = buckets.unassigned;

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

  const updateToken = useCallback(async (key: string, patch: Record<string, unknown>) => {
    setAll(await updateLocalDataAction("tokens", key, patch));
  }, []);

  const updatePool = useCallback(async (key: string, patch: Record<string, unknown>) => {
    setAll(await updateLocalDataAction("pools", key, patch));
  }, []);

  const removeToken = useCallback(async (key: string) => {
    setAll(await removeLocalDataAction("tokens", key));
  }, []);

  const removePool = useCallback(async (key: string) => {
    setAll(await removeLocalDataAction("pools", key));
  }, []);

  const claimToken = useCallback(
    async (key: string) => {
      if (!wallet) throw new Error("Connectez votre wallet pour attribuer cette entrée.");
      setAll(await claimLocalDataAction("tokens", key, wallet));
    },
    [wallet],
  );

  const claimPool = useCallback(
    async (key: string) => {
      if (!wallet) throw new Error("Connectez votre wallet pour attribuer cette entrée.");
      setAll(await claimLocalDataAction("pools", key, wallet));
    },
    [wallet],
  );

  return {
    data,
    all,
    unassigned,
    otherCount: buckets.otherCount,
    malformedCount: buckets.malformedCount,
    loading,
    error,
    appendToken,
    appendPool,
    updateToken,
    updatePool,
    removeToken,
    removePool,
    claimToken,
    claimPool,
  };
}
