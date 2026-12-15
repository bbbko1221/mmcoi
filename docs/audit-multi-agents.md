# Audit multi-agents — 2026-12-13

Sept agents lancés en parallèle : revue de code, sécurité, architecture, memecoins 2026,
backtest/simulation, TDD/couverture, performance. Ce document consolide leurs constats
et les correctifs déjà appliqués.

## Verdict global

Aucun bloquant. Le noyau on-chain est sain (vraies révocations, vrai pool CPMM, pas de
frais cachés, pas de secret côté client). L'architecture est fonctionnelle mais perfectible :
orchestration dupliquée dans les composants, fournisseurs non abstraits, persistance locale
historiquement non verrouillée, zéro test automatisé.

## Appliqué (2026-12-13)

| # | Constat | Correctif |
|---|---|---|
| I2 serveur | Validation divergente client/serveur (`upload` comptait en caractères) | `/api/upload` appelle `validateTokenForm` (octets UTF-8, u64, URLs) |
| I3 | Append local non sûr en concurrence (`pid.tmp`) | UUID par transaction + mutex de sérialisation + dédup par mint/txId |
| I4 | Troncature incohérente (premières vs dernières entrées) | `.slice(-MAX_ENTRIES)` partout |
| — | Watchlist écrite non atomiquement, non validée | Écriture `tmp+rename`, pseudos validés `[A-Za-z0-9_]{1,15}` |
| — | Aucune suppression d'historique | `removeLocalData` + boutons « Retirer » (avec confirmation) dans `/portfolio` |
| P0 | Impasse ATA Raydium (ATA créé puis solde nul) | Message explicite avec l'adresse ATA à approvisionner |
| P0 | `fetchFeeConfig` avalé silencieusement | Erreur propagée |
| — | `new Date(badDate).toISOString()` → tout le flux RSS en 502 | `Date.parse` + repli `null`, corps borné à 2 Mo, items isolés |
| — | `price_usd` NaN possible | Passage par `num()` |
| — | Health « ok » inconditionnel pour trending/xfeed | Libellés « configuré, non sondé » |
| Perf P0 | SDK blockchain (~1,3 Mo) chargés au premier rendu | `await import(...)` au clic : `/create-token` 329→110 ko, `/x-feed` 328→109 ko |

Vérifié : `typecheck` ✅, `build` ✅, upload rejette 32 accents (64 octets) → 400,
accepte 4 emojis (16 octets) → 200, supply dépassant u64 → 400.

### Appliqué à la demande « fais tout » (2026-12-15)

| # | Élément | État |
|---|---|---|
| P0-1 | Simulateur avant signature (`simulateTransaction`) dans SPL, Pump.fun, X-Feed, Raydium | ✅ `src/lib/simulate.ts`, refus avant `signTransaction` si échec |
| P0-2 | Slippage dev buy Pump.fun | ✅ `slippageBps` (défaut 100 = 1 %), montant minimum affiché |
| P0-3 | LP lock | ⚠️ Avertissement + lien LP Lock + badge « LP verrouillée/non verrouillée » dans `/portfolio` et `/create-liquidity-pool` (le verrouillage lui-même se fait sur Raydium) |
| P1-4 | Images paresseuses (`loading=lazy`, dimensions) | ✅ Trending + X-Feed |
| P1-5 | Santé réelle des connecteurs | ✅ `/api/health` sonde DexScreener (latences mesurées : 116 ms, 133 ms) |
| P1-8 | Créateur on-chain Metaplex | ✅ `creators: [{address: payer, verified: true, share: 100}]` si option activée |
| Tests | Harnais déterministe + unitaires | ✅ `npm run test:backtest` (9 instructions, ordre, aucun frais) · `npm run test` (21 tests, 0 échec) |
| Consolidation A | Intégrité des transactions préparées (comptes + montants décodés) | ✅ `assertPreparedTransaction` : CPMM unique, mints attendus, transferts SPL bornés aux ATA/coffres avec montants exacts, SOL borné, propriétaires de comptes vérifiés |
| Consolidation B | Corps JSON bornés partout | ✅ `readJsonBounded` sur pools/prepare + pools/verify (+ RPC/upload déjà bornés) |
| Consolidation C | Erreurs uniformes `{error, code}` | ✅ toutes les routes API (upload conserve `status/message` + `code` ajouté) |
| Consolidation D | Multi-instance documentée | ✅ mono-instance assumée dans `docs/data-model.md` (mutex intra-processus) |
| Consolidation E | Tests cas limites | ✅ corruption/backup, concurrence d'append, réponses API malformées, 429, timeout, intégrité — dans `npm test` (21 tests) |
| Dépendances | Revue `npm audit` | ⚠️ 19 transitives (0 critique) documentées dans `docs/security.md`, aucun fix majeur aveugle |

## Restant à faire — priorisé

### P0 — robustesse transactionnelle (dev memecoin)
1. **Simulateur avant signature** (`connection.simulateTransaction`) : afficher jetons reçus,
   prix implicite, frais réels avant `signTransaction` — aujourd'hui seul `skipPreflight`
   protège, sans aperçu.
2. **Slippage dev buy Pump.fun** : `minAmountOut` dérivé du montant attendu + champ `slippageBps`.
3. **LP lock/burn** après création de pool CPMM (bouton dédié + avertissement « LP non verrouillée »
   dans `/portfolio`). Les tokens Pump.fun gradués ont leur LP détenue par le protocole.

### P1 — produit
4. **Bump d'images en grille** : `loading="lazy"`, dimensions explicites, cartes mémoïsées.
5. **Health réel** : sonder trending/xfeed avec timeout, latences, statut `ok/degraded/down`.
6. **Idempotence** : état `pending {mint, signatures}` persistant, reprise « vérifier / renvoyer »
   au lieu de reconstruire (aujourd'hui un retry régénère un nouveau mint).
7. **Suppression du code mort** : variable `price_usd` NaN déjà corrigée ; retirer `pendingPoolToken`
   résiduel des types ; aligner le commentaire « pair le plus liquide ».
8. **Créateur on-chain** : renseigner `creators` dans Metaplex quand l'option est activée
   (aujourd'hui uniquement dans le JSON hors chaîne).

### P1 — tests
9. **Harnais de backtest déterministe** : goldens JSON normalisés (3 builders × devnet/mainnet),
   `fetch` interdit → reproductibilité hors ligne. Remplacer les `console.log` par des assertions.
10. **Tests unitaires `node:test`** (zéro dépendance) : validation (octets, u64), `localData`
    (corruption, concurrence), `trending` (payloads malformés), `xfeed` (CDATA, pubDate invalide),
    `confirmSignature` (timeout, 429), `clientRpc`.
11. **`test:wallet` sur le vrai hook** : aujourd'hui le script réimplémente la logique ;
    un faux positif est possible.

### P2 — architecture / polish
12. Couche application (`src/application/*`) et constantes partagées (`WSOL`, program IDs).
13. Abstraction des fournisseurs (registry) + erreurs typées `{error:{code,message}}`.
14. Protocole WebSocket X-Feed extrait de l'UI (`wsClient.ts`) avec backoff.
15. `solUsd` : prix « réseau uniquement » désormais simple ; documenter les **frais protocole
    Pump.fun** (1,25 % courbe, 0,015 SOL graduation) et le **Block0 fee** (1 %, créateur exempt).
16. Collecte des frais créateur Pump.fun, suivi PnL, alertes graduation/prix.

## Sources (agent memecoins, 2026)

- pump.fun/docs/fees, pump.fun/docs/mayhem-mode, pump.fun/docs/bonding-curve
- github.com/pump-fun/pump-public-docs (fee sweeps, collect_creator_fee)
- Metaplex Token Metadata, Raydium CPMM overview + LP Lock
- Solana Transaction Landing (simulateTransaction), Helius priority fees, Jito docs
- Streamflow / BloFin rug-pull safety 2026, RugCheck, DexScreener API reference
