# Configuration — variables d'environnement

Toutes les variables vivent dans `.env.local` (jamais commité). Aucun secret n'est exposé au navigateur.

## Obligatoires pour fonctionner

| Variable | Rôle |
|---|---|
| `SOLANA_RPC_URL` | RPC Solana (ex. Helius devnet). Utilisé par le proxy serveur `/api/rpc`. |
| `PINATA_JWT` (ou `PINATA_API_KEY` + `PINATA_API_SECRET`) | Pinning IPFS. Sans lui, `/api/upload` refuse (503) sauf `ALLOW_LOCAL_METADATA=true`. |

## Facultatives

| Variable | Rôle |
|---|---|
| `SOLANA_MAINNET_RPC_URL` | RPC mainnet séparé (affichage / tests délibérés). |
| `RPC_API_KEY` | Header `x-api-key` ajouté par le proxy RPC. |
| `PINATA_GATEWAY` | Passerelle de lecture (défaut `gateway.pinata.cloud`). |
| `TRENDING_PROVIDER` | `dexscreener` (défaut) \| `pumpfun` \| `custom`. |
| `DEXSCREENER_QUERY` | Requête DexScreener (défaut `pumpfun`). |
| `PUMPFUN_API_BASE` / `PUMPFUN_API_KEY` | API directe Pump.fun (souvent bloquée par Cloudflare). |
| `TRENDING_URL` | Endpoint JSON si provider `custom`. |
| `XFEED_PROVIDER` | `dexscreener` (défaut, gratuit) \| `rss` \| `websocket`. |
| `XFEED_RSS_URL` | Flux RSS public si provider `rss`. |
| `XFEED_WS_URL` / `XFEED_WS_TOKEN` | WebSocket personnel optionnel. |
| `XFEED_ALLOW_CLIENT_TOKEN` | `true` uniquement si le jeton est un identifiant client court, lecture seule, révocable. |
| `MAX_IMAGE_BYTES` | Taille max d'image uploadée (défaut 2 Mio). |
| `ALLOW_LOCAL_METADATA` | Autorise des métadonnées locales inutilisables on-chain (tests locaux). |
| `IMAGE_FETCH_ALLOWLIST` | Hôtes d'images supplémentaires autorisés, séparés par des virgules. |

## Sécurité locale

| Variable | Rôle |
|---|---|
| `LOCAL_ACCESS_PASSWORD` | Mot de passe Basic Auth. **Obligatoire** si `ALLOW_REMOTE=true`. |
| `ALLOW_REMOTE` | `false` par défaut (loopback strict). `true` sans mot de passe → refus 503. |

## Tests

| Variable | Rôle |
|---|---|
| `TEST_SECRET_KEY_JSON` | Clé privée de test Devnet (tableau de 64 octets) — ne jamais la partager. |
| `TEST_METADATA_URI` | URI de métadonnées pour le script Devnet. |
| `ALLOW_MAINNET_TEST` | Confirmation explicite pour exécuter un test sur mainnet. |
| `PUMP_RPC_URL` / `RAYDIUM_*` | Surcharge des scripts de diagnostic. |

> Les clés Helius et Pinata ayant circulé en clair doivent être **révoquées et régénérées**.
