# Tests

## Commandes

| Commande | Nature | Réseau ? |
|---|---|---|
| `npm test` | 49 tests (unitaires `node:test` + intégration routes) : validation, octets UTF-8, u64, persistance (+ journal des retraits), isolation wallet, session wallet, confirmation 429 + classification failed/unknown, simulation moderne VersionedTransaction (`sigVerify:false`, signature partielle conservée — régression « No signers ») + `simulateTransaction` autorisée par le proxy RPC + blockhash rafraîchi avant signature wallet (échec de simulation Phantom), lecture de mint classique et Token-2022 (Pump.fun), message post-signature inchangé (recentBlockhash inclus), recovery éphémère Devnet (aucun effacement sans récupération confirmée : 6 échecs simulés, confirmation indisponible, retry puis succès, abandon confirmé à solde connu vs solde inconnu jamais effacé, erreur RPC recovery distinguée, callbacks hostiles neutralisés sans exception), cluster mainnet/Devnet (identifiants CPMM), intégrité des transactions (discriminant, positions, autorités, métadonnées obligatoires dont compte base du seed, seed, fixture SDK réelle, décodage Base58 exact de pools/verify et parcours POST complet avec RPC simulé), bornes RPC/upload/pools | Non |
| `npm run test:backtest` | Backtest déterministe du constructeur SPL (9 instructions, ordre, aucun frais) | Non (fetch banni) |
| `npm run test:client` | URL RPC absolue + confirmation par polling | Non |
| `npm run test:wallet` | Déconnexion / événements fantômes / changement de compte | Non |
| `npm run test:local-data` | Persistance locale en répertoire temporaire isolé (`./data` réel intact ; ancien mode réécrivait le fichier réel — corrigé, cf. `docs/audit-coherence-5d4026a.md` §3) | Non |
| `npm run test:services` | Helius + Pinata réels (pin puis unpin) | **Oui** |
| `npm run test:pump-build` | Construction Pump.fun | **Oui** (lecture RPC) |
| `npm run test:raydium-pool` | Construction du pool Raydium | **Oui** (lecture RPC) |
| `npm run test:devnet -- --build-only` | Construction SPL validée | **Oui** (lecture RPC) |
| `npm run test:devnet-pool` | **Protocole Devnet complet en 7 étapes** (préparation, simulation, signature, envoi, confirmation, vérification, historique isolé) via `scripts/devnet-pool-e2e.ts` : `DEVNET_RPC_URL` dédiée + `DEVNET_RECOVERY_ADDRESS` (publique) exigées avant tout financement, genesis hash vérifié, keypairs éphémères effacées après balayage du reliquat vers recovery, un seul airdrop borné (ou `-- --wait-for-funding` : attente d'un financement manuel Devnet), sortie JSONL PASS/FAIL/BLOCKED par étape | **Oui** (envois Devnet) |

Les scripts réseau sont des **diagnostics manuels** : ils ne font pas partie de la CI.
`npm test` et `npm run test:backtest` sont déterministes et hors ligne.

## Niveaux de preuve (à ne pas confondre)

1. **CI verte** : contrôles automatisés hors ligne (typecheck, tests déterministes,
   backtest sans réseau, build).
2. **RPC simulé** : le test de `POST /api/pools/verify` stubbe
   `Connection.getParsedTransaction` — il prouve le traitement des réponses
   (succès, échec on-chain, non-signataire, malformé), pas le transport réel ni
   toutes les versions de transactions.
3. **Réseau réel** : les scripts `diag:*`/`test:raydium-pool`/`test:pump-build`/
   `test:devnet` construisent et lisent on-chain, sans envoyer. **Aucun envoi
   on-chain réel n'a été effectué** ; un test d'envoi Devnet reste une étape
   manuelle séparée (voir `docs/security.md`, limites assumées).

## CI

GitHub Actions (`.github/workflows/ci.yml`) : `npm ci` → `typecheck` → `npm test` →
`test:backtest` → `build`, sans aucun secret. Node 22 épinglé (`.nvmrc`).

## Règles

- Ne jamais déclarer un test réussi sans l'avoir exécuté.
- Les tests unitaires écrivent uniquement dans un répertoire temporaire.
- Le backtest interdit tout appel réseau (`fetch` stubbé qui lève).
