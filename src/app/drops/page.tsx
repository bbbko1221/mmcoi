"use client";

import { useState } from "react";
import { Radio, TrendingUp } from "lucide-react";

import { PageHeader } from "@/components/layout/page-header";
import { SiteShell } from "@/components/layout/site-shell";
import { TrendingBoard } from "@/components/TrendingBoard";
import { XFeed } from "@/components/XFeed";

type Tab = "trending" | "xfeed";

export default function DropsPage() {
  const [tab, setTab] = useState<Tab>("trending");

  const tabs: Array<{ id: Tab; label: string; icon: typeof Radio }> = [
    { id: "trending", label: "Radar Trending", icon: TrendingUp },
    { id: "xfeed", label: "Flux X", icon: Radio },
  ];

  return (
    <SiteShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <PageHeader
          eyebrow="Drops & News"
          title="Radar des flux"
          description="Connecteurs publics existants : tendances de marché et flux X gratuit, rafraîchis à la demande."
        />
        <div role="tablist" aria-label="Flux" className="mt-6 flex gap-1 border-b border-line">
          {tabs.map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                role="tab"
                aria-selected={active}
                type="button"
                onClick={() => setTab(item.id)}
                className={`relative -mb-px flex items-center gap-2 border-b px-4 py-2.5 text-sm transition ${
                  active
                    ? "border-accent text-accent"
                    : "border-transparent text-muted hover:text-ink"
                }`}
              >
                <Icon className="size-4" strokeWidth={1.5} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </div>
        <div className="mt-6">
          {tab === "trending" ? <TrendingBoard /> : <XFeed />}
        </div>
      </main>
    </SiteShell>
  );
}
