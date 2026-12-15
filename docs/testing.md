# Tests

## Commandes

| Commande | Nature | Réseau ? |
|---|---|---|
| `npm test` | 37 tests (unitaires `node:test` + intégration routes) : validation, octets UTF-8, u64, persistance, isolation wallet, session wallet, confirmation 429, intégrité des transactions (discriminant, positions, autorités, métadonnées obligatoires dont compte base du seed, seed, fixture SDK réelle, décodage Base58 exact de pools/verify et parcours POST complet avec RPC simulé), bornes RPC/upload/pools | Non |
| `npm run test:backtest` | Backtest déterministe du constructeur SPL (9 instructions, ordre, aucun frais) | Non (fetch banni) |
| `npm run test:client` | URL RPC absolue + confirmation par polling | Non |
| `npm run test:wallet` | Déconnexion / événements fantômes / changement de compte | Non |
| `npm run test:local-data` | Persistance locale (restaure l'état initial) | Non |
| `npm run test:services` | Helius + Pinata réels (pin puis unpin) | **Oui** |
| `npm run test:pump-build` | Construction Pump.fun | **Oui** (lecture RPC) |
| `npm run test:raydium-pool` | Construction du pool Raydium | **Oui** (lecture RPC) |
| `npm run test:devnet -- --build-only` | Construction SPL validée | **Oui** (lecture RPC) |

Les scripts réseau sont des **diagnostics manuels** : ils ne font pas partie de la CI.
`npm test` et `npm run test:backtest` sont déterministes et hors ligne.

## CI

GitHub Actions (`.github/workflows/ci.yml`) : `npm ci` → `typecheck` → `npm test` →
`test:backtest` → `build`, sans aucun secret. Node 22 épinglé (`.nvmrc`).

## Règles

- Ne jamais déclarer un test réussi sans l'avoir exécuté.
- Les tests unitaires écrivent uniquement dans un répertoire temporaire.
- Le backtest interdit tout appel réseau (`fetch` stubbé qui lève).
