"use client";

import { useEffect, useState } from "react";

/** Prix SOL/USD via le proxy serveur (cache + repli gérés côté serveur). */
export function useSolPrice(): number | null {
  const [solUsd, setSolUsd] = useState<number | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/sol-price")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { solUsd?: number } | null) => {
        if (!cancelled) setSolUsd(data?.solUsd ?? null);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  return solUsd;
}
