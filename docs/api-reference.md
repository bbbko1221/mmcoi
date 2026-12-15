# Référence API

13 routes + 5 Server Actions. Erreurs uniformes : `{ error, code }` (sauf `/api/upload`
qui conserve `{ status, message }` pour compatibilité client).

| Méthode | Route | Rôle | Codes notables |
|---|---|---|---|
| GET | `/api/config` | Réseau + limite d'image | 200 |
| GET | `/api/health` | Santé sondée (statuts healthy/degraded/unavailable/not_configured/unknown, `checkedAt`) | 200 |
| GET | `/api/sol-price` | Prix SOL/USD (cache 60 s) | 200, 502 |
| GET | `/api/trending?category=` | Tokens tendance (DexScreener/Pump.fun/custom) | 200, 400, 502 |
| POST | `/api/rpc` | Proxy JSON-RPC (allowlist, corps ≤ 64 Ko, réponse ≤ 512 Ko) | 400, 405, 413, 500, 502 |
| POST | `/api/upload` | Image + métadonnées → Pinata (corps borné avant parsing) | 400, 413, 503 |
| GET | `/api/files/[...path]` | Fichiers locaux stockés | 200, 404 |
| GET | `/api/import-image?url=` | Import d'image (allowlist, lecture bornée) | 400, 413, 415, 502 |
| GET | `/api/xfeed/feed` | Flux gratuit DexScreener ou RSS | 200, 502 |
| GET | `/api/xfeed/token` | WebSocket personnel (jeton exposé seulement si opt-in) | 200, 404 |
| POST | `/api/pools/raydium/prepare` | Construit la tx de pool CPMM (+ étape ATA) | 400, 500, 502 |
| POST | `/api/pools/verify` | Vérifie signature + programme de pool on-chain | 200, 400, 403, 404 |
| GET | `/api/tokens/status?mint=` | Décimales/offre/autorités d'un mint | 200, 400, 502 |

## Server Actions (`src/app/actions.ts`)

- `loadLocalDataAction()` — lit `./data/tokens.json`.
- `appendLocalDataAction(kind, entry)` — valide (liste blanche) puis ajoute sans doublon.
- `claimLocalDataAction(kind, key, wallet)` — attribue une entrée héritée au wallet courant.
- `removeLocalDataAction(kind, key)` — retire une entrée.
- `loadWatchlistAction()` / `saveWatchlistAction(accounts)` — comptes suivis validés.

## Méthodes RPC proxyfiées

`getBalance`, `getLatestBlockhash`, `getSignatureStatuses`, `getTransaction`,
`getAccountInfo`, `getMultipleAccounts`, `getTokenSupply`, `getTokenAccountBalance`,
`getMinimumBalanceForRentExemption`, `getBlockHeight`, `getSlot`, `getHealth`, `sendTransaction`.
