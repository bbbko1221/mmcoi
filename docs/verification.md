# Rapport de vérification — outil personnel local

Date : 2026-12-15 · Périmètre : Token Studio privé (6 pages, 13 routes API, middleware).
Ce rapport intègre les résultats de **deux audits indépendants** (revue de code et revue de sécurité)
et les correctifs appliqués.

## 1. Bugs bloquants trouvés par l'audit — corrigés et vérifiés

### B1 — `new Connection("/api/rpc")` levait une exception dans le navigateur
`@solana/web3.js` exige une URL absolue (`assertEndpointUrl`). Les **4 flux** (SPL, Pump.fun,
pool, X-Feed) échouaient donc systématiquement avant tout envoi.

**Correctif** : `src/lib/clientRpc.ts` → `rpcEndpoint()` construit l'URL absolue depuis
`window.location.origin`. Appliqué dans les 4 composants.

**Preuve** (`npm run test:client`) :
```
1. URL relative refusée par web3.js : confirmé
2. rpcEndpoint() = http://127.0.0.1:3000/api/rpc · Connection construite : OK
```

### B2 — `confirmTransaction` ne rendait jamais la main
Sa stratégie blockhash ouvre une souscription **WebSocket** (inexistante derrière le proxy HTTP) et
interroge `getBlockHeight`. L'UI restait figée après un envoi réussi, et l'historique n'était jamais écrit.

**Correctif** : `src/lib/confirmSignature.ts` → polling exclusif de `getSignatureStatuses`, avec
timeout progressif et propagation des erreurs on-chain. `getBlockHeight` ajouté à l'allowlist RPC
au cas où.

**Preuve** (`npm run test:client`) :
```
3. confirmSignature : 2 polls getSignatureStatuses, aucun autre appel : OK
4. Erreur on-chain propagée : OK
```

## 2. Autres correctifs issus de l'audit

| # | Problème | Correctif |
|---|---|---|
| I1 | Appel mort vers `/api/create-token` (404 silencieux) | Supprimé |
| I2 | Nom jusqu'à 50 caractères alors que Metaplex plafonne à **32 octets** → échec **après** signature | `LIMITS.name = 32` + validation en **octets UTF-8** |
| I3 | `save()` écrasait l'historique (fermeture React) | `appendLocalData` côté serveur (lecture → ajout → écriture) |
| I4 | Métadonnées pointant vers `http://localhost` (inutilisables on-chain) | `/api/upload` refuse (503) si Pinata absent, sauf `ALLOW_LOCAL_METADATA=true` |
| I5 | `pinataEnabled()` ignorait le couple key/secret | Prend en compte JWT **ou** key+secret |
| I6 | Copie Pump.fun avec `uri: ""` (DexScreener ne fournit pas `metadata_uri`) | Bouton désactivé + garde serveur |
| I7 | Contrôle local basé sur `Host` + CSRF | Voir §3 |
| I8 | `import-image` : redirections suivies, DoS mémoire, SVG | `redirect: "error"`, `content-length`, lecture bornée, types PNG/JPEG/WebP uniquement |
| I9 | X-Feed contournait la validation (symbole/nom) | Nom 32 octets, symbole `[A-Z0-9]{1,8}` |
| I10 | Échec d'écriture locale → l'UI annonce un échec alors que le token existe | `setSuccess` avant l'écriture, écriture isolée en try/catch |
| M5 | Secrets lisibles par « Utilisateurs » | ACL resserrées (voir §5) |
| M6 | `Math.floor(0.29 * 1e9)` perdait 1 lamport | `Math.round` |
| M7 | `supply × 10^decimals` non borné (u64) | Validation explicite |
| M10 | `readLocalData` renvoyait l'objet partagé `EMPTY` | Fabrique `empty()` |
| M11 | `/api/pools/verify` acceptait n'importe quelle tx du wallet | Exige `meta.err === null`, wallet signataire, **et** une instruction CPMM `initialize` identifiée (données base58 décodées, exactement 32 o, 20 comptes, mints valides en positions 4/5) — voir `docs/security.md` (identification ciblée, pas analyse historique complète) |
| M12 | `/api/rpc` sans limite de taille | 64 Ko, vérifié avant et après lecture |
| M13 | Wallet re-résolu une seule fois ; changement de compte non détecté | `signTransaction` revérifie `publicKey` == `feePayer`. **Déconnexion corrigée** : un drapeau de suppression ignore les événements fantômes du provider qui conservent `publicKey` après `disconnect()` ; seul un `connect` le lève (`npm run test:wallet`). |
| M15 | Type MIME client non vérifié | Détection des magic bytes PNG/JPEG/WebP |
| M16 | `@meteora-ag/dlmm`, `beet`, `beet-solana` inutilisés | Désinstallés |
| F6 | `coin_link` distant non validé | Rendu seulement si `https://` |
| F10 | Cache public sur des images privées | `private, max-age=3600` |

## 3. Sécurité — modèle après correctifs

| Contrôle | État | Preuve |
|---|---|---|
| Écoute réseau | **`next dev/start -H 127.0.0.1`** (le vrai verrou) | `package.json` |
| Middleware loopback | Défense en profondeur, parsing `Host` via `URL` (IPv6 compris) | `Host: 192.168.1.50` → **403** |
| `ALLOW_REMOTE=true` sans mot de passe | **Refusé : 503** | middleware |
| CSRF (`Origin` / `Sec-Fetch-Site`) | Écritures cross-site refusées | `Origin: evil` → **403** · `Sec-Fetch-Site: cross-site` → **403** · même origine → **200** |
| En-têtes | CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `no-referrer` | vérifié en HTTP |
| Optimiseur d'images Next | Désactivé (`unoptimized`) — plus de proxy non authentifié | `next.config.ts` |
| Taille du corps RPC | 64 Ko | corps 70 Ko → **413** |
| Import d'image | Allowlist + `redirect: error` + types stricts | hôte autorisé **200** · hôte inconnu **400** |
| Upload | Magic bytes + description ≤ 1000 | faux PNG → **400** · description 1200 → **400** |
| Signature de transaction serveur | Vérification du payeur et des programmes avant signature | `LiquidityManager` |
| Secrets côté client | Aucun (`grep` du bundle : 0 occurrence) | audit |

## 4. Tests fonctionnels (tous rejoués le 2026-12-11)

| Commande | Résultat |
|---|---|
| `npm run typecheck` | ✅ 0 erreur |
| `npm run build` | ✅ 6 pages + 13 API + middleware |
| `npm run test:services` | ✅ Helius devnet + mainnet, Pinata fichier + JSON + gateway, unpin |
| `npm run test:client` | ✅ URL RPC + confirmation par polling |
| `npm run test:wallet` | ✅ Déconnexion + événements fantômes du provider + reconnexion + avertissement « changer de wallet » |
| `npm run test:local-data` | ✅ append atomique, historique préservé |
| `npm run test:devnet -- --build-only` | ✅ 9 instructions, sans frais |
| `npm run test:pump-build` | ✅ 3 instructions Pump.fun |
| `npm run test:raydium-pool` | ✅ pool réel construit (909 o, config #0, 0,15 SOL) |

### HTTP (serveur `next start -H 127.0.0.1`)

| Route | Code |
|---|---|
| `/`, `/create-token`, `/create-liquidity-pool`, `/x-feed` | 200 |
| `/learn`, `/api/fee-receiver`, `/api/getPrices`, `/api/user-data` | **404** (supprimés) |
| `/api/config` | 200 `{network, maxImageBytes}` |
| `/api/health` | 200 : RPC ok (devnet), Pinata ok, trending dexscreener, X-Feed dexscreener, historique lisible, loopback actif |
| `/api/tokens/status?mint=So111…` | 200 `{decimals:9, supply:"0", mintAuthority:null, freezeAuthority:null}` |
| `/portfolio`, `/dev` | 200 |
| `/api/trending` | 200 (30 tokens, DexScreener) |
| `/api/xfeed/token` | 404 (aucun flux configuré) |
| `/api/upload` (Pinata) | 200, URI `gateway.pinata.cloud` |
| `/api/pools/raydium/prepare` | 200, `txs=1`, `createPoolFee=150000000` |
| `/api/rpc` (`getHealth`) | 200 |

## 5. Secrets et accès disque

`.env.local` contient des secrets réels (Helius, Pinata). Les ACL héritées laissaient
`BUILTIN\Utilisateurs` en lecture ; elles ont été resserrées au seul compte utilisateur
(`icacls ... /inheritance:r /grant:r "<user>:F"`), idem pour `data/` et `.data/`.

**Rappel** : ces identifiants ont circulé en clair. Révoquez et régénérez les clés Helius et Pinata.

## 6. Limites restantes (honnêtes)

1. **Aucun envoi on-chain réel** n'a été effectué : les 3 constructeurs sont validés
   structurellement (SPL, Pump.fun, pool Raydium). Le faucet Devnet est fermé (`410`) ;
   utilisez `https://faucet.solana.com` puis `TEST_SECRET_KEY_JSON`.
2. **X-Feed fonctionne sans API payante** : `XFEED_PROVIDER=dexscreener` (défaut) interroge
   `https://api.dexscreener.com/token-profiles/latest/v1` puis enrichit les mints via
   `/latest/dex/tokens/<mint>` — **aucune clé requise**. Testé : `GET /api/xfeed/feed` → **200**,
   `provider=dexscreener`, **12 items** avec avatar et texte. `XFEED_PROVIDER=rss` + `XFEED_RSS_URL`
   accepte n'importe quel flux RSS public. Le WebSocket chiffré reste disponible en option
   (`XFEED_WS_URL`) mais n'est plus nécessaire. Le SOL Devnet sert uniquement aux créations de tokens
   (rent + frais réseau ≈ 0,02 SOL), pas au flux.
   **Bouton « Copier » réparé** : DexScreener ne fournit pas `metadata_uri`, ce qui le désactivait.
   La copie publie désormais ses propres métadonnées via `/api/import-image` (image du token, ou
   PNG neutre) puis `/api/upload` (Pinata), et transmet l'URI obtenue à Pump.fun. Testé de bout en
   bout : `import-image` → `image/jpeg`, `upload` → **200** avec URI `gateway.pinata.cloud`, puis
   unpin des pins de test (200).
3. **API Pump.fun** bloquée par Cloudflare depuis cet environnement → DexScreener par défaut.
4. **Pinata obligatoire** pour un token aux métadonnées publiques (sinon 503 assumé).
5. **M1 (résiduel)** : le client valide la transaction de pool contre un contrat strict
   (PDA, rôles, permissions, montants, métadonnées) avant **et après** signature wallet,
   avec simulation. Restent assumés : les champs internes CPMM hors montants/openTime ne
   sont pas décodés champ par champ, et l'identification on-chain (`pools/verify`) ne
   remplace pas une analyse complète des effets de la transaction historique.
6. **Test navigateur réel** non exécuté (navigateur non connecté à la session) : le comportement
   client a été validé en headless sur les deux points bloquants.

## 7. Mise en service

```bash
npm run typecheck && npm run build
npm run test:client
npm run test:services
npm run test:devnet -- --build-only
npm run test:pump-build
npm run test:raydium-pool
npm run start   # http://127.0.0.1:3000
```
