# Architecture — Token Studio

Application locale mono-utilisateur (Next.js 15 App Router, TypeScript strict).
Le navigateur orchestre, le serveur ne conserve aucun secret ni clé privée.

## Couches

```
Pages (app/*/page.tsx)            enveloppes fines
  └─ Composants (components/)     présentation + interactions
       ├─ Hooks (hooks/)          état wallet, historique, prix SOL, actions liquidité
       ├─ Lib domaine (lib/)      token.ts, pump.ts, trending.ts, xfeed.ts,
       │                          liquidityTx.ts, walletSession.ts, walletFilter.ts
       ├─ Lib infra               clientRpc.ts, confirmSignature.ts, simulate.ts,
       │                          bounded.ts, ipfs.ts, storage.ts, localData.ts
       └─ Server Actions          persistance locale uniquement (actions.ts)
Routes API (app/api/*)            RPC proxy, upload, trending, xfeed, pools, health
Middleware                        loopback, CSRF Origin/Sec-Fetch, Basic Auth optionnelle
```

## Flux de transaction (uniforme)

1. Construction — SPL/Pump côté client, Raydium côté serveur (`/api/pools/raydium/prepare`).
2. **Simulation** (`lib/simulate.ts`) : refus avant signature si échec.
3. Signature dans le wallet injecté (vérification `feePayer` + programmes pour Raydium).
4. Envoi via proxy `/api/rpc` (clé Helius serveur uniquement).
5. Confirmation par polling `getSignatureStatuses` (retry borné sur 429, `lib/confirmSignature.ts`).
6. Historique local (`data/tokens.json`, append atomique dédupliqué, filtré par wallet).

## Fournisseurs configurables par environnement

RPC (Helius), IPFS (Pinata ou local), trending (DexScreener/Pump.fun/custom),
flux X (DexScreener/RSS/WebSocket personnel). Voir `docs/configuration.md`.

## Persistance

- `./data/tokens.json` — schéma v1 (`{version, createdTokens, createdPools}`), lecture v0 tolérée,
  sauvegarde `.bak` avant chaque remplacement, écriture `tmp+rename`, mutex intra-processus.
- `./data/watchlist.json` — comptes suivis du X Tracker.
- `./.data/` — fichiers générés par `/api/upload` en mode local.
- Isolation stricte par wallet : voir `lib/walletFilter.ts` (propre / autre / non attribué / malformé).
