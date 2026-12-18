import {
  ArrowLeftRight,
  Compass,
  FlaskConical,
  LayoutDashboard,
  Radio,
  Settings,
  Sparkles,
} from "lucide-react";

export type NavItem = {
  label: string;
  href: string;
  icon: typeof Compass;
  match?: string[];
};

/** Navigation principale (routes existantes conservées, nouvelles routes en complément). */
export const NAV: NavItem[] = [
  { label: "Accueil", href: "/", icon: Sparkles },
  { label: "Studio", href: "/create", icon: FlaskConical, match: ["/create-token"] },
  { label: "Explorer", href: "/explore", icon: Compass },
  { label: "Drops", href: "/drops", icon: Radio, match: ["/x-feed"] },
  { label: "Liquidité", href: "/create-liquidity-pool", icon: ArrowLeftRight, match: ["/create-liquidity-pool"] },
  { label: "Console", href: "/dashboard", icon: LayoutDashboard, match: ["/portfolio"] },
  { label: "Réglages", href: "/settings", icon: Settings, match: ["/dev"] },
];

export const FOOTER_LINKS: Array<{ label: string; href: string }> = [
  { label: "Studio", href: "/create" },
  { label: "Explorer", href: "/explore" },
  { label: "Drops", href: "/drops" },
  { label: "Console", href: "/dashboard" },
  { label: "Réglages", href: "/settings" },
  { label: "Diagnostics opérateur", href: "/dev" },
];


