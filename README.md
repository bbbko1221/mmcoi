# Token Studio — outil personnel local

Outil **privé**, exécuté sur votre machine, pour créer des tokens SPL sur Solana et copier des
tokens Pump.fun. Aucun frais de service, aucun compte distant, aucune télémétrie : seuls les
frais réseau Solana sont payés.

L'analyse technique d'origine (7 routes) reste disponible dans [`docs/analysis.md`](docs/analysis.md)
et le rapport de contrôle dans [`docs/verification.md`](docs/verification.md).

## Ce que fait l'outil

| Page | Fonction |
|---|---|
| `/create-token` | Création d'un token SPL : métadonnées Metaplex, offre, décimales, révocations d'autorités |
| `/` | Copie d'un token Pump.fun (nom, symbole, **image**, liens Twitter/Telegram/site/Discord, dev buy) |
| `/portfolio` | **Mes tokens** : historique filtré par wallet, vérification on-chain (décimales, offre, autorités), pools, explorer |
| `/x-feed` | Flux public **gratuit** (DexScreener ou RSS, sans clé), avatars de secours, **comptes suivis**, création d'un token depuis une publication |
| `/create-liquidity-pool` | Création réelle de pool **Raydium CPMM** (token/SOL), suivi et vérification on-chain |
| `/dev` | **Tableau de bord développeur** : santé des connecteurs, tous les outils et commandes de vérification |

## Différences avec la plateforme SaaS analysée

| Avant | Maintenant |
|---|---|
| Transfert de frais de service (`/api/fee-receiver`, `SERVICE_FEE_*`) | **Supprimé** : aucune instruction de transfert ajoutée |
| Historique sur `/api/user-data` (serveur distant, clé = wallet) | **`./data/tokens.json`** local, ignoré par Git, via Server Actions |
| `/terms-of-use`, `/privacy-policy`, `/learn` | **Supprimées** ; navigation réduite aux outils locaux (6 pages) |
| `/api/trending`, `/api/pumpfunv2`, `/api/pumpfun/coins` proxy vers le site analysé | **Connecteur direct configurable** : DexScreener par défaut, Pump.fun ou votre endpoint (`TRENDING_PROVIDER`) |
| `wss://api.devcoin.io` codé en dur + JWT embarqué | **`XFEED_WS_URL` / `XFEED_WS_TOKEN`** fournis par vous |
| Accès public | **localhost uniquement** par défaut + mot de passe optionnel |
| Analytics, cookies, whitelists | **Supprimés** |
| Upload IPFS inconnu | **Pinata** (fichier + JSON, passerelle vérifiée) |

## Sécurité locale

Le serveur **n'écoute que sur `127.0.0.1`** (`npm run dev` / `npm run start` passent `-H 127.0.0.1`).
C'est la barrière réelle ; le middleware ajoute une défense en profondeur :

- requêtes hors loopback → `403` ;
- `ALLOW_REMOTE=true` sans `LOCAL_ACCESS_PASSWORD` → **refusé (503)** ;
- écritures `cross-site` (CSRF via `Origin` / `Sec-Fetch-Site`) → `403` ;
- `LOCAL_ACCESS_PASSWORD` → authentification HTTP Basic à temps constant ;
- en-têtes `CSP frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer`.

Autres garde-fous : liste blanche de méthodes RPC + corps limité à 64 Ko, allowlist d'images
(`redirect: error`), vérification des magic bytes PNG/JPEG/WebP à l'upload, validation des
programmes Solana avant signature d'une transaction de pool.

Aucune clé privée ne quitte le navigateur : les transactions sont construites côté serveur
(ou client) puis **signées localement** par votre wallet.

> Si vous exposez l'outil sur le réseau, mettez un mot de passe **et** un reverse-proxy TLS :
> `next start` doit rester lié à `127.0.0.1`.

## Installation

Node.js ≥ 22.23.4 (ou 24.22.1+, ou 26.12.1+).

```bash
npm install
cp .env.example .env.local
# éditer .env.local : RPC Helius, IPFS Pinata, XFEED_WS_URL, mot de passe…
npm run dev
```

Ouvrir `http://127.0.0.1:3000`.

### Variables principales

| Variable | Rôle |
|---|---|
| `SOLANA_RPC_URL` | Votre RPC (Helius, etc.). Le client passe par le proxy `/api/rpc`. |
| `SOLANA_MAINNET_RPC_URL` | RPC mainnet séparé (affichage / usages délibérés). |
| `RPC_API_KEY` | Clé RPC, **serveur uniquement**. |
| `PINATA_JWT` (ou couple key/secret) | Pinning Pinata. Sans valeur : stockage local `.data/`. |
| `PINATA_GATEWAY` | Passerelle de lecture (défaut `gateway.pinata.cloud`). |
| `PUMPFUN_API_BASE` | API Pump.fun directe (optionnelle). |
| `TRENDING_PROVIDER` | `dexscreener` (défaut), `pumpfun` ou `custom`. |
| `TRENDING_URL` | Endpoint JSON si `TRENDING_PROVIDER=custom`. |
| `XFEED_PROVIDER` | `dexscreener` (défaut, **gratuit, sans clé**) ou `rss` (votre URL). |
| `XFEED_RSS_URL` | Flux RSS public si `XFEED_PROVIDER=rss`. |
| `XFEED_WS_URL` / `XFEED_WS_TOKEN` | Optionnel : votre propre WebSocket chiffré remplace la source gratuite. |
| `LOCAL_ACCESS_PASSWORD` | Mot de passe Basic Auth optionnel. |
| `ALLOW_REMOTE` | `true` pour autoriser un accès réseau (avec mot de passe). |

## Lancement (Windows)

Double-cliquez sur **`start.bat`** (ou `cmd /c start.bat`). Il enchaîne :

1. ajout du runtime Node local (`node-v26.14.0`) au `PATH` ;
2. vérification de `.env.local` (copie de `.env.example` si absent) ;
3. `npm install` si `node_modules` manque ;
4. vérification que le port 3000 est libre ;
5. `npm run typecheck` puis `npm run build` ;
6. `npm run start` sur `127.0.0.1:3000` et ouverture du navigateur.

Pour un redémarrage rapide sans rebuild :

```bat
set SKIP_BUILD=1
start.bat
```

`cmd /c start.bat check` exécute tous les contrôles **sans démarrer le serveur**.

**`stop.bat`** arrête le processus en écoute sur le port 3000.

> Le serveur est lié à `127.0.0.1` : il n'est pas joignable depuis le réseau.
> Les identifiants restent dans `.env.local` et ne sont jamais affichés par le script.

## Données locales

- `./data/tokens.json` : historique de vos tokens et pools (ignoré par Git), chaque entrée porte le wallet d'origine et l'interface filtre sur le wallet connecté.
- `./data/watchlist.json` : comptes suivis dans le X Tracker (ignoré par Git).
- `./.data/` : images et métadonnées générées par `/api/upload` lorsque Pinata n'est pas configuré (ignoré par Git).

L'identité est le **wallet lui-même** : pas de compte, pas de mot de passe applicatif. Le mot de passe local (`LOCAL_ACCESS_PASSWORD`) protège seulement l'accès réseau à l'outil.

> **Changer de wallet** : après une déconnexion, Phantom conserve l'autorisation du site et la
> reconnexion est silencieuse avec le même compte. L'interface affiche alors un avertissement :
> ouvrez Phantom → Paramètres → Sites connectés, retirez ce site, puis reconnectez-vous.

## Nouvelles fonctionnalités (complétion)

- **Historique par wallet** : chaque token/pool enregistré porte l'adresse du wallet ; `/portfolio` filtre automatiquement sur le wallet connecté et vérifie l'état on-chain via `/api/tokens/status`.
- **Copie Pump.fun enrichie** : les icônes DexScreener complètent les images manquantes, un avatar à initiales sert de secours, et **tous les liens externes** (Twitter, Telegram, site, Discord) sont repris dans les métadonnées publiées sur Pinata.
- **X Tracker** : avatars de secours et liste de **comptes suivis** persistée dans `./data/watchlist.json` (clic sur un pseudo pour le retirer).
- **Dev Dashboard** (`/dev`) : état RPC/Pinata/trending/X-Feed/historique/sécurité via `/api/health`, accès à tous les outils et aux commandes de test.

## Vérification

```bash
npm run typecheck
npm run build
npm run test:client                     # URL RPC absolue + confirmation par polling
npm run test:services                   # Helius + Pinata
npm run test:local-data                 # ./data/tokens.json (append atomique)
npm run test:devnet -- --build-only     # transaction SPL, sans envoi
npm run test:pump-build                 # transaction Pump.fun, sans envoi
npm run test:raydium-pool               # transaction de pool Raydium, sans envoi
```

Le faucet RPC Devnet est fermé (`410`) : pour un envoi réel, obtenez du SOL sur
`https://faucet.solana.com` et renseignez `TEST_SECRET_KEY_JSON` (tableau de 64 octets).

## Création de pool Raydium CPMM

`POST /api/pools/raydium/prepare` construit la ou les transactions avec
`@raydium-io/raydium-sdk-v2` (programme `CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C`),
sans marché OpenBook. Le client signe chaque transaction puis les envoie dans l'ordre.

- Montants attendus en **unités brutes** (`amountA` = token, `amountB` = lamports SOL).
- Le SDK interroge l'API publique Raydium pour les configurations de frais.
- Vérifiez le dépôt initial et les frais de création de pool affichés avant de signer.
