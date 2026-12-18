"use client";

import { useMemo } from "react";

import { CommandPalette } from "@/components/ui/command-palette";
import { NAV } from "@/components/layout/nav";
import type { CommandItem } from "@/types/ui-contracts";

/**
 * Palette de commandes globale (Cmd+K / Ctrl+K) : navigation réelle du shell
 * plus les routes historiques conservées. Aucune action destructive.
 */
export function CommandMenu() {
  const items = useMemo<CommandItem[]>(
    () => [
      ...NAV.map((entry) => ({
        id: `nav-${entry.href}`,
        label: entry.label,
        hint: entry.href,
        href: entry.href,
        keywords: ["navigation", "page", entry.href],
      })),
      {
        id: "legacy-portfolio",
        label: "Portefeuille (route historique)",
        hint: "/portfolio",
        href: "/portfolio",
        keywords: ["portfolio", "mes tokens"],
      },
      {
        id: "legacy-xfeed",
        label: "X Tracker (route historique)",
        hint: "/x-feed",
        href: "/x-feed",
        keywords: ["x", "feed", "twitter"],
      },
      {
        id: "legacy-create",
        label: "Créer un token (route historique)",
        hint: "/create-token",
        href: "/create-token",
        keywords: ["token", "spl", "créer"],
      },
    ],
    [],
  );

  return <CommandPalette items={items} placeholder="Aller à… (page, outil)" enableShortcut />;
}
