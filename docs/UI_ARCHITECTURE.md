# Architecture UI — refonte « Obsidian & Champagne Gold »

Document de cadrage de la refonte visuelle. Aucun changement de la logique métier,
cryptographique, transactionnelle, du middleware ou des routes API existantes.

## 1. Mapping fonction/API existante → page UI

| Fonction existante | Source (inchangée) | Page UI |
|---|---|---|
| Création token SPL + métadonnées + upload IPFS | `src/components/CreateTokenForm.tsx`, `/api/upload`, `src/lib/token.ts` | `/create` (studio), conservé sur `/create-token` |
| Copie Pump.fun + dev buy | `src/components/TrendingBoard.tsx`, `src/lib/pump.ts` | `/drops`, `/explore` |
| Flux X / trending | `/api/xfeed/feed`, `/api/trending` | `/drops`, `/explore` |
| Pools Raydium CPMM (création / vérification / retrait) | `src/components/LiquidityManager.tsx`, `/api/pools/raydium/prepare`, `/api/pools/verify`, `/api/pools/raydium/withdraw/prepare` | `/dashboard` (lien), `/token/[mint]` (onglet Liquidité), `/create-liquidity-pool` conservé |
| Historique local + wallet | `src/hooks/useUserData.ts`, `src/app/actions.ts`, `data/tokens.json` | `/dashboard`, `/explore`, `/token/[mint]` |
| Statut d'un mint | `/api/tokens/status` | `/token/[mint]` |
| Santé RPC / Pinata / connecteurs | `/api/health`, `/api/config` | `/settings`, bandeau `/` |
| Prix SOL | `/api/sol-price` | `/create`, `/deploy` |
| Proxy RPC navigateur | `/api/rpc` | tous les parcours wallet |

Routes existantes conservées : `/create-token`, `/portfolio`, `/x-feed`,
`/create-liquidity-pool`, `/dev`. Les nouvelles routes `/create`, `/explore`, `/drops`,
`/dashboard`, `/settings`, `/token/[mint]`, `/deploy` les complètent (aucune redirection
destructrice, aucune route supprimée).

## 2. Dépendances ajoutées

Compatibles React 19.1 / Next 15.5 / Tailwind v4 :

- `lucide-react` (icônes, trait fin)
- `motion` (animations, `motion/react`)
- `lightweight-charts` (TradingView, graphiques)
- `three`, `@react-three/fiber`, `@types/three` (pièce 3D)
- `@tanstack/react-virtual` (terminal dense virtualisé)

## 3. Contrats partagés

`src/types/ui-contracts.ts` : `Cluster`, `TokenRecord`, `PoolRecord`, `HealthSnapshot`,
`MintStatus`, `FeedItem`, `MarketItem`, `CommandItem`, `CoinFinish`, `CoinPreview`.

## 4. Design tokens

Tailwind v4 CSS-first (`@theme` dans `src/app/globals.css`, pas de `tailwind.config.js`).
Les noms existants (`canvas`, `surface`, `surface-2`, `line`, `ink`, `muted`, `accent`,
`accent-strong`, `danger`) sont conservés et remappés sur la palette obsidienne/or pour
que les composants existants héritent du thème sans réécriture de leur logique.

## 5. Garde-fous

- Aucun secret de `.env.local` lu par l'UI ; `/settings` n'affiche que des booléens de présence.
- Aucune donnée factice : les graphiques n'affichent que des points réellement observés
  en session (ou un état vide explicite).
- Indicateur de cluster Devnet/Mainnet dans le shell et les écrans de signature.
- `prefers-reduced-motion` respecté par les variants motion.
