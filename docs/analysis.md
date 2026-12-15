# Analyse technique — `https://maxlaunch.app/fr/create-token`

> Objectif : reconstituer le comportement observable de la page de création de token SPL.
> Ce document sépare strictement **ce qui est vu dans les artefacts**, **ce qui est inféré** et **ce qui reste invisible**. Aucun comportement serveur n'est supposé.

## 1. Périmètre, provenance et méthode

- Page cible : `https://maxlaunch.app/fr/create-token` (interface Next.js App Router, langue `fr`).
- Captures locales : `./target-capture/` (ce dossier est ignoré par git).
  - `page.html` (82 335 octets) — HTML servi, contenant les URLs des chunks.
  - 16 chunks `/_next/static/chunks/*.js` téléchargés depuis `https://maxlaunch.app` (≈ 2,0 Mo au total).
  - `page.pretty.js` — **copie dérivée** du chunk de route, mise en forme avec des retours à la ligne après `;` et `}` pour la lecture. Ce n'est pas une décompilation : le code minifié d'origine est conservé intact à côté.
- Outils REA MCP utilisés :
  - `analyze_javascript_application` sur `target-capture` avec `source_paths = ["_next/static/chunks/app/[locale]/create-token/page-3cb3e974c233f586.js"]`, `semantic_analysis = "complete"`.
    - `evidence_id` parent : `ev_fa4293400fa3df17ff8d173ee985b37dcb4ed9ada6efa839bbe73c01601bf0cc`
    - vue résumée : `ev_df3a84433c75847f94b31cf69ad81c6c555b523d676f0b12011975edbbfd44a7`
    - empreinte du répertoire capturé : `e57d3f80a2b08ff6b70271329b6c64a5c244ea7db77e017ab8c645d75a7d6dfe`
    - couverture : 1 fichier analysé en sémantique, 16 fichiers inventoriés mais **non analysés** ; 68 findings, 8 modules, 6 421 nœuds AST, 0 erreur de parse ; `semantic_unknowns = 3702`, `application_unknowns = 16`.
  - `binary_session` : identité serveur `rea-agents@7.0.0`, catalogue 274 outils, `alignment.state = aligned`.
  - `mcp doctor` : `healthy: true`, 274/274 outils, 6/6 prompts.
- **Limite outil importante** : l'outil Wakaru de REA (`recover_javascript_sources`) est **indisponible sur cet hôte Windows**. Erreur exacte renvoyée :
  `capability_unavailable / unsupported_provider` — « Provide an absolute REA_WAKARU_COMMAND pointing to a Wakaru ^1.13.0 Linux x64 binary (verified with 1.14.0); no tool is installed by REA. »
  En conséquence, l'analyse ci-dessous repose sur l'analyseur JS intégré de REA (AST + graphe sémantique) et sur la lecture directe du bundle minifié. **Aucun code source original n'a été récupéré** : les noms de variables sont ceux du bundle minifié (`_`, `L`, `W`, `Z`, `ea`, `es`, …).

### Avertissement général de REA (à conserver)

L'analyseur déclare explicitement : « JavaScript and HTML were parsed as inert text; bundle bootstrap code was never executed », « Static imports, entrypoints, workers, endpoints, and storage relationships do not prove runtime execution », « graph.coverage.status is partial ». Les appels réseau listés plus bas sont donc des **appels statiquement présents dans le code**, pas des requêtes observées sur le fil.

---

## 2. Champs du formulaire, validations et options d'interface

Toutes les références de ligne ci-dessous pointent vers `target-capture/page.pretty.js`.

| Champ | État React | Contrainte visible dans le bundle | Ligne |
|---|---|---|---|
| Image (drag & drop) | `F` (`File`) / `ew` (`URL.createObjectURL`) | requis : `if(!F) → validation.tokenImage` | 50, 15, 130 |
| Nom | `_` | `if(!_.trim()) → validation.tokenName` ; `maxLength:50`, `placeholder:"MaxLaunch"` | 48, 133 |
| Symbole | `L` | `if(!L.trim()) → validation.tokenSymbol` ; `value.slice(0,8)`, `maxLength:8`, classe `uppercase` | 49, 136 |
| Description | `z` | textarea `rows:2`, aucun contrôle de longueur visible | 140 |
| Site web | `X` | optionnel, `placeholder:"https://mymemecoin.com"` | 145 |
| Twitter | `Y` | optionnel, `placeholder:"https://x.com/mymemecoin"` | 148 |
| Telegram | `H` | optionnel, `placeholder:"https://t.me/mymemecoin"` | 151 |
| Discord | `ee` | optionnel, `placeholder:"https://discord.gg/mymemecoin"` | 154 |
| Offre totale | `Z` | `if(!Z) → validation.tokenSupply` ; entrée filtrée par `/[^0-9]/g`, défaut `"1000000000"` | 51, 161 |
| Décimales | `W` | `if(""===W) → validation.tokenDecimals` ; chiffres seulement, `slice(0,2)`, `Math.min(18, …)`, défaut `"9"` | 52, 164–166 |
| Révoquer mint | `es` (défaut `true`) | case à cocher, étiquette i18n `authorities.mint.*` | 42, 112, 171–176 |
| Révoquer freeze | `ea` (défaut `true`) | case à cocher, `authorities.freeze.*` | 42, 113 |
| Révoquer update | `er` (défaut `true`) | case à cocher, `authorities.update.*` | 42, 114 |
| Infos créateur personnalisées | `ep` (défaut `false`) | si activé : `ei` (nom) et `ed` (site) deviennent requis (`validation.creatorName` / `validation.creatorWebsite`) ; désactiver efface les deux | 42, 53–54, 182–191 |

Autres observations d'interface :
- Le bouton de soumission est `type:"submit"`, désactivé pendant `eb = true` ; libellés i18n `buttons.creating` / `buttons.createToken` (ligne 202).
- Aperçu en direct : nom par défaut `eI = _ || "MaxLaunch"`, symbole `eA = (L || "MAX").toUpperCase()` (ligne 112).
- Guide en 8 étapes (`howTo.step1..8`) et FAQ repliable (`K.d`) — lignes 115, 206–214.
- Modale de succès affiche l'adresse du mint, boutons Copier / « créer un pool » / explorer / solscan (lignes 116–128).
- Un bloc « ⚠️ Phantom peut afficher un avertissement… » est présent dans le HTML rendu (tableau de bord/header, hors chunk de route).
- Newsletter / analytics : `window.plausible("Execute Transaction", {props:{wallet,balance}})` et `window.plausible("Conversion", {revenue:{currency:"USD", amount:F/1e9}})` (lignes 56, 104).
- Un cookie `cc_asw_pso = btoa(feeReceiver)` est écrit après succès (lignes 99–103). **Raison non visible** (probable suivi d'affiliation — à ne pas reprendre).
- Paramètre `?c=affiliate` déclenche `fetch("/api/check-wallet?w=" + wallet)` (lignes 218–222). Logique serveur invisible.

### Tarifs affichés

Valeurs par défaut du contexte `90698` (ligne 268) :

```js
{ liquidity:1e8, copyTrendingTokens:5e8, createToken:1e8, addOn:1e8,
  usd:{ liquidity:10, copyTrendingTokens:50, copyPumpfun:30, createToken:10, addOn:10 } }
```

`1e8` lamports = 0,1 SOL ; `addOn = 1e8` lamports par option, affiché « +$10 » (lignes 174, 181). Ces valeurs sont **remplacées** par `GET /api/getPrices` (ligne 275). Le prix réel est donc déterminé côté serveur et n'est pas visible ici.

---

## 3. Appels réseau présents dans le code

| Endpoint | Méthode | Arguments observés | Preuve |
|---|---|---|---|
| `/api/rpc` | RPC JSON (proxy `Connection`) | `new Connection(window.location.origin + "/api/rpc")` ; `getBalance(wallet)`, `getLatestBlockhash("finalized")` | page.pretty.js:55, 81 ; chunk `4165` (`T()`) |
| `/api/create-token` | POST | `{ wallet: publicKey.toString() }` — appel enveloppé dans `try{}catch{}` **sans exploitation du résultat** | 60–62 |
| `/api/pinFileToIpfs` | POST (`multipart/form-data`, axios) | `FormData` avec `tokenName`, `tokenSymbol`, `tokenDecimals`, `tokenSupply`, `tokenDescription`, `tokenImage`, `creatorName`, `creatorWebsite`, `website`, `twitter`, `telegram`, `discord` | 67–72 |
| `/api/fee-receiver` | GET | réponse lue comme `{ address }` ; repli constant si échec | 88–91 |
| `/api/getPrices` | GET | remplace l'objet de prix par défaut | chunk page l.275, chunk `4165` |
| `/api/check-wallet?w=<wallet>` | GET | utilisé uniquement pour `?c=affiliate` | 218–220 |
| `/api/connect-wallet` | POST | `{ cwa: <base64> }`, réponse `{success, data}` décodée via `atob(data.substring(2))` | chunk `layout-0906…` |
| `https://plausible.io/js/...` | GET (script) | script d'analytics tiers | `page.html` |
| `https://static.cloudflareinsights.com/beacon.min.js/...` | GET (script) | instrumentation Cloudflare | `page.html` |
| `https://vercel.live/_next-live/feedback/feedback.js` | GET (script) | feedback Vercel (opt-in) | chunk `webpack-…` |

Réponse de `/api/pinFileToIpfs` exploitée comme :
- `data.status === 0` → erreur, `data.message` affiché ;
- `data.uri` → passé à l'instruction de métadonnées ;
- `data.image_uri` → enregistré dans le historique local (ligne 97).

**Invisible** : le fournisseur IPFS effectivement utilisé, la valeur de `data.uri`, la structure exacte des métadonnées JSON téléversées, la validation d'image côté serveur, la provenance de `/api/fee-receiver`, la logique de `/api/check-wallet` et `/api/connect-wallet`, le backend réel de `/api/rpc`.

---

## 4. Bibliothèques blockchain identifiées

| Bibliothèque | Preuve observable |
|---|---|
| `@solana/web3.js` | `c.Connection`, `c.PublicKey`, `c.Keypair.generate()`, `c.Transaction`, `c.SystemProgram.createAccount`, `c.SystemProgram.transfer`, `c.ComputeBudgetProgram.setComputeUnitLimit/Price` (lignes 55, 74–79, 83, 92) |
| `@solana/spl-token` (famille de helpers) | `d.Ob(mint, wallet)` (rent exempt), `d.Bb` (taille de mint), `p.Dn(mint, decimals, mintAuthority, freezeAuthority, programId)`, `f.JA(payer, ata, owner, mint)`, `g.OC(mint, destination, authority, amount)`, `h.EZ(mint, authority, AuthorityType, null)`, `u.x5` (program id SPL). Les noms sont **déduits des signatures d'arguments**, les symboles source ayant été minifiés. Les types d'autorité visibles sont `h.I4.FreezeAccount` et `h.I4.MintTokens` (ligne 87). |
| `@metaplex-foundation/mpl-token-metadata` (SDK historique) | `b.createCreateMetadataAccountV3Instruction(...)`, `b.PROGRAM_ID`, PDA dérivé de `["metadata", PROGRAM_ID, mint]` (ligne 74). La chaîne `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s` apparaît dans le chunk `2820` comme programme par défaut d'instructions générées. |
| Wallet Adapter Solana | `(0,r.w5)()` fournit `connection`, `(0,r.vT)()` fournit `publicKey`/`sendTransaction` ; sélection de cluster déduite de `rpcEndpoint` (`devnet`/`testnet`/`mainnet-beta`) dans le chunk `7308` |
| `axios` | `w.A.post(...)`, `w.A.get(...)` ; chunk `963` contient les gestionnaires multipart/FormData d'axios |
| React / Next.js App Router | `useState/useCallback/useEffect`, route `app/[locale]/create-token`, hooks i18n `n.c(namespace)` |
| Lucide React | composant `CloudUpload` identifié dans le chunk `2270` |
| `react-hook-form` (probable) | chunk `7215` : `new FormData(e.form)`, `B(e.validity)` — **non confirmé**, les symboles sont minifiés |

---

## 5. Ordre exact des instructions assemblées

Extrait de `page.pretty.js` lignes 74–96. Les numéros ci-dessous sont l'ordre d'appel à `Transaction.add`.

1. `ComputeBudgetProgram.setComputeUnitLimit({ units: 200000 })` — l.78.
2. `ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 375000 })` — l.79.
3. `await connection.getLatestBlockhash("finalized")` — l.81 (préparation, pas une instruction).
4. `SystemProgram.createAccount({ fromPubkey: wallet, newAccountPubkey: mintKeypair.publicKey, space: d.Bb, lamports: getMinimumBalanceForRentExemptMint(...), programId: SPL })` — l.83.
5. `createInitializeMintInstruction(mint, decimals, mintAuthority = wallet, freezeAuthority = wallet, SPL)` — l.84 (`(0,p.Dn)(t.publicKey, Number(W), eN, eN, u.x5)`).
6. **Conditionnel** (au moins une option cochée **et** wallet non whitelisté) :
   - `SystemProgram.createAccount(...)` pour un second keypair, `lamports: C = 1e9 * 0.07001 = 70 010 000`, `space: m.a8` — l.86 ;
   - `(0,x.ux)(second.publicKey, mint, new PublicKey(S || "CT9yMKRoeY8S1WC8Sh14XJwh9FadwbcJEfjErRKsgyxk"), SPL)` — l.86. Il s'agit d'une instruction d'initialisation de compte SPL dont le **propriétaire est l'adresse du wallet courant `S`, avec repli sur la constante `CT9y…`**. Rôle exact de ce compte : **non visible**.
7. `createAssociatedTokenAccountInstruction(payer: wallet, associatedToken: j, owner: wallet, mint)` où `j = getAssociatedTokenAddress(mint, wallet)` — l.74, 87 (`(0,f.JA)(eN,j,eN,t.publicKey)`).
8. `createMintToInstruction(mint, j, wallet, Z * 10^decimals)` — l.87 (`(0,g.OC)(…)`).
9. `createCreateMetadataAccountV3Instruction({ metadata: PDA, mint, mintAuthority: wallet, payer: wallet, updateAuthority: wallet }, { createMetadataAccountArgsV3: { data: { name: _, symbol: L, uri: data.uri, creators: null, sellerFeeBasisPoints: 0, uses: null, collection: null }, isMutable: false, collectionDetails: null } })` — l.74–77.
10. **Si « freeze » coché (`ea`)** : `setAuthority(mint, wallet, AuthorityType.FreezeAccount, null)` — l.87.
11. **Si « mint » coché (`es`)** : `setAuthority(mint, wallet, AuthorityType.MintTokens, null)` — l.87.
12. **Si ServiceFee > 0** : `SystemProgram.transfer({ fromPubkey: wallet, toPubkey: new PublicKey(feeReceiver), lamports: F - C })` — l.92.
13. `sendTransaction(transaction, connection, { signers: walletWhitelisted ? [mintKeypair] : [mintKeypair, secondKeypair], maxRetries: 5 })` — l.94 ; puis `confirmTransaction(..., "confirmed")` — l.96.

### Faits notables sur les autorités

- L'option « Révoquer l'autorité de mise à jour » (`er`) **ajoute 0,1 SOL au prix** (l.87 `er&&(F+=k)`) mais **aucune instruction correspondante n'est ajoutée** dans le code observé.
- Par ailleurs `isMutable: false` est **codé en dur** dans l'instruction de métadonnées (l.76), indépendamment de `er`. Autrement dit : le comportement « métadonnées immuables » est toujours appliqué, tandis que l'option est facturée. **Écart à signaler, sans en conclure une intention.**

### Calcul des frais (observé)

```
k     = prices.addOn  ?? 1e8                     // 0,1 SOL par option
F     = prices.createToken ?? 1e8                // 0,1 SOL de base
F    += k pour chacune des 4 options cochées
C     = 1e9 * parseFloat("0.07001") = 70 010 000 // 0,07001 SOL
C     = 0 si aucune des 4 options n'est cochée, ou si prices.createToken <= 0
j     = (prices.createToken ?? 1e8) + 2e7        // utilisé seulement pour le contrôle de solde
si solde < j et solde/1e9 < 0.2 → toast "insufficientBalance"
transfert vers feeReceiver = F - C
```

- Adresses whitelistées (saut de la création du second compte, l.85) :
  `D81LxjfxkpcVEF9XJPC8TRjSVuEfgzqUzKZedZcXMEVM`, `APsFRDyU4Y6bh7qgBtad1F4eZakWXE5m1T7HrQxfLfEK`.
- Destinataire de frais par défaut (l.88) : `5RniMwNC1torBMhKEhS3NZwZisjMMRzjuWhEJw5MaYXe`, remplacé par `GET /api/fee-receiver` si la réponse contient `address`.
- Contrôle de solde : `if (v < j && v/1e9 < 0.2)` (l.64) — condition **ET**, pas OU.
- Paramètres de budget compute : 200 000 CU à 375 000 microLamports/CU.

---

## 6. Zones d'ombre (non exposées côté client)

1. **Serveur `/api/pinFileToIpfs`** : fournisseur IPFS, clés d'authentification, format du JSON de métadonnées, validation de l'image, valeurs de `uri` et `image_uri`, gestion des erreurs.
2. **`/api/fee-receiver`** : source de l'adresse, éventuelle variante par wallet/région, expiration.
3. **`/api/getPrices`** : barème réel, devise, arrondis, éventuelle personnalisation par wallet.
4. **`/api/rpc`** : fournisseur RPC (Helius/QuickNode/public…), clés, limites, politique CORS.
5. **`/api/create-token`** : l'appel est fire-and-forget ; finalité (analytics, anti-abus, journalisation) inconnue.
6. **`/api/check-wallet` et `/api/connect-wallet`** : règles d'accès affiliate, contenu du blob décodé.
7. **Rôle exact du second compte SPL** créé avec 0,07001 SOL et de la constante `CT9y…`.
8. **Historique local** : `A.FA(wallet, record)` et `A.Nm(wallet, tokenAddress)` (l.99) — stockage probable en localStorage/indexedDB, schéma non visible.
9. **Aucune transaction n'a été exécutée** pour cette analyse : les valeurs on-chain réelles (comptes créés, frais payés) ne sont pas vérifiées.

## 7. Conséquences pour la reconstitution

- Reproduire **le flux utilisateur et la structure de transaction observable**, avec des composants et visuels originaux (aucun asset du site cible n'est copié).
- **Ne pas** reproduire : analytics Plausible, cookie de suivi, whitelist, prix codés en dur, constante de wallet tiers. Ces valeurs passent par `.env` configurables.
- **Ne pas** prétendre que le serveur original est reproduit : `/api/upload` de la reconstitution sera une implémentation locale indentifiable (stockage local ou IPFS configurable), et `/api/rpc` sera configuré par variable d'environnement.
- Les zones d'ombre ci-dessus doivent rester documentées comme telles dans le code (commentaires + README), sans invention.

---

# 8. Inventaire du site complet (au-delà de `/create-token`)

Les sections 1 à 7 concernaient uniquement `/fr/create-token`. Après découverte récursive des liens internes, **7 routes** ont été identifiées et capturées :

| Route | Chunk de page | Analyse REA (`evidence_id`) | Taille | Findings |
|---|---|---|---|---|
| `/fr` | `page-4df448db764498b3.js` | `ev_f3c0965b58cbebb4eade777b9df8e48c2f9685b1d078c9729738f2f2d1424ecc` | 30 697 o | 93 |
| `/fr/create-token` | `page-3cb3e974c233f586.js` | `ev_fa4293400fa3df17ff8d173ee985b37dcb4ed9ada6efa839bbe73c01601bf0cc` | 24 535 o | 68 |
| `/fr/create-liquidity-pool` | `page-15a3561b002b09aa.js` | `ev_d1cb27474c7e2ccc7098c13b52e819f4211c21eb3ba2a430034d648a85375ab2` | 40 968 o | 64 |
| `/fr/x-feed` | `page-bbaf1a6634846941.js` | `ev_d8fc2ddaf8dd1bdb1dff87cca143b83d562a3fa9fd06dfb33d46b0c90f68704d` | 37 547 o | 86 |
| `/fr/learn` | `page-3fa981469ea575a7.js` | `ev_67b2663517379000dfc47d4be5623cae457a57e841387c09a314536b3b19b8cb` | 7 142 o | 7 |
| `/fr/terms-of-use` | `page-a7e86fbf835ebec0.js` | `ev_4d9b56adfa65dcc82a4880fcdb934c3f9de3f7f17a3ab6e16860e51ac3a4c7db` | 5 438 o | 11 |
| `/fr/privacy-policy` | `page-fad435d4d20ae658.js` | `ev_4f3b75d4883dc44156fb78704dd50a439c6582d18bc25401d6c0db0d14c4631f` | 4 554 o | 11 |

HTML de chaque route : `target-capture/pages/*.html`. Les six pages supplémentaires ont été analysées en `structure-only` (0 erreur de parse) ; seul le chunk de `create-token` a eu une analyse sémantique complète. Les limitations REA de la section 1 s'appliquent à toutes.

## 8.1 Endpoints supplémentaires découverts

| Endpoint | Méthode | Routes où il apparaît |
|---|---|---|
| `/api/trending?category=<cat>` | GET | `/fr` (l.67) — réponse attendue : tableau d'au moins 10 entrées |
| `/api/pumpfunv2?category=<cat>` | GET | `/fr` (l.69) — **repli** si `/api/trending` est vide ou < 10 éléments |
| `/api/user-data?wallet=<addr>` | GET | module partagé présent dans **toutes** les pages interactives (create-token l.332, home l.415, liquidity l.597, x-feed l.468) |
| `/api/user-data` | POST | idem (create-token l.337, home l.420, liquidity l.602, x-feed l.473) |
| `/api/pumpfun/coins/<tokenAddress>` | GET | `/fr/create-liquidity-pool` (l.98, l.112) |

Le store `/api/user-data` est le point central que la première analyse avait manqué :

- GET lit `{ createdTokens, createdPools, pendingPoolToken, error? }`.
- POST envoie `{ wallet, createdTokens, createdPools, pendingPoolToken }`.
- Côté client, fusion par clé (`tokenAddress` pour les tokens, `txId` pour les pools) avec `localStorage` : `currentWallet`, `createdTokens`, `createdPools`, `pendingPoolToken` (create-token l.343–351). Changer de wallet efface ces clés.

**Invisible** : schéma serveur, persistance, propriétaire des enregistrements, contrôle d'accès.

## 8.2 `/fr` — « Copier les coins tendances »

- Sources de données : `/api/trending` puis repli `/api/pumpfunv2` (l.66–72). Catégorie passée en query.
- Deux modes de création (l.133) :
  - **Pump.fun** (`ez`) : `Keypair.generate()`, SDK Pump.fun avec `fetchGlobal()`, `fetchFeeConfig()`, `createV2AndBuyInstructions(...)` ou `createV2Instruction(...)` si le montant d'achat est nul (l.96–102). Dev buy minimum **0,05 SOL** (`toast.minDevBuy`, l.83–85), montant `floor(1e9 * n)` lamports. Transfert de frais conditionnel vers `/api/fee-receiver` (l.103–112), puis `partialSign` + `sendTransaction` + confirmation `confirmed` (l.114–119).
  - **SPL classique** : même logique que `/create-token`, avec `prices.copyTrendingTokens` et contrôle `solde/1e9 < 0.2` (l.136–141).
- Whitelists : 4 adresses (`D81…`, `APs…`, `7sibLLUrEsHjcUrzSpAJXYqyZRMoLZqk9B2axn3U68hi`, `8RkdGtpWQiVqfAd2pwn3iqQgLXhCJfnzeFayikr3imXa`) et une 5ᵉ uniquement pour l'affichage (`6mAraa8aoYqZjsfxKWEMa3KKfdNf6kaa8rhqehS97uDc`) — l.61–64.
- Écrit le cookie `cc_asw_pso = btoa(feeReceiver)` après création (l.122–125).
- Liens externes : `pump.fun/coin/`, `explorer.solana.com/address/`, `solscan.io/token/`.

## 8.3 `/fr/create-liquidity-pool`

- Données : `/api/pumpfun/coins/<mint>` (l.98, 112), `/api/fee-receiver` (l.164, 264), `/api/getPrices` (l.545), `/api/user-data`, `/api/rpc`.
- Rate SOL/USD : `https://api.coingecko.com/api/v3/simple/price?ids=solana&vs_currencies=usd` (l.201).
- DEX visibles :
  - **Raydium** : SDK Raydium (`S._c`, `S.rj`, `cpmm.getPoolInfoFromRpc`, `cpmm.createPool`, `removeLiquidity`) — l.129, 161–176, 267–290. Constantes programme `g.D$8`, `g.x1d`, `d.x5`.
  - **Meteora DLMM** : `https://dlmm-api.meteora.ag/pair/<poolId>` (l.215), config tx `txVersion` LEGACY, `txTipConfig` vers l'adresse de frais (l.170, 270).
  - **Pump.fun** : courbe de liaison `fetchGlobal`, `fetchFeeConfig`, réserves virtuelles, calcul `floor(sol * 1e9 * (virtualTokenReserves/virtualSolReserves) * 0.95)` (l.129–137).
- Pools « mock » (`isMock: true`) créés localement puis enregistrés dans `/api/user-data` (l.255–257) — mécanisme de démonstration, à ne pas confondre avec des pools réels.
- Retrait de liquidité : lecture des comptes LP par `getParsedTokenAccountsByOwner`, pourcentage `eT`, slippage 10/100 (l.161–176).
- Liens externes : Photon, Axiom, Raydium portfolio, Solscan tx, icônes `img-v1.raydium.io/icon/<mint>.png`.
- Whitelist : 4 adresses (l.15). Le transfert de frais est conditionné à `solde * LAMPORTS_PER_SOL > prices.liquidity`.

## 8.4 `/fr/x-feed` — « X Tracker »

- Flux temps réel : `new WebSocket("wss://api.devcoin.io/?token=" + encodeURIComponent(token))` (l.287).
- **Un JWT statique est embarqué dans le bundle** pour cette connexion (l.320). Sa valeur est volontairement **redactée ici** : il s'agit d'un secret client, probablement expiré (`exp` dans le payload). Ne pas le reproduire ni le committer.
- Protocole observé :
  - messages texte JSON `{t, d}` : `crypto:broadcast_key` / `crypto:key` / `crypto:key_rotate` fournissent `key_id` et `key_b64` (clé AES-GCM importée via `crypto.subtle.importKey`) ; `authenticated`, `auth_error`, `error`, `initial-tweets`, `tweets`, `tweet` (l.288–303).
  - messages binaires : cadre `[keyId:1][iv:12][ciphertext+tag:…]`, déchiffrement `AES-GCM` `tagLength:128` (l.269–282).
  - ping JSON `{c:"system",t:"ping",d:{}}` toutes les 30 s (l.288–291).
  - buffer maximum 50 tweets, pause/resume (`xFeed` l.255–318), fenêtre `?popout=true` (l.321).
- « Créer un coin depuis un tweet » : `fetch(imageUrl) → blob`, `FormData` avec `tokenName`, `tokenSymbol`, `tokenDecimals:"6"`, `tokenSupply:"1000000000"`, `tokenDescription`, `tokenImage`, `twitter` (l.143–144), puis `/api/pinFileToIpfs` et transaction SPL avec frais (l.133–162). Whitelist : 2 adresses (l.162).
- Champs de tweet acceptés (norme forgiving) : `full_text`, `note_tweet.text`, `retweeted_status.full_text`, `text`, `content`, plusieurs variantes d'avatar et de `followers_count` (l.38–39).

## 8.5 `/fr/learn`, `/fr/terms-of-use`, `/fr/privacy-policy`

Aucun endpoint et aucune URL externe dans leurs chunks (7, 11 et 11 findings seulement). Le contenu est essentially statique et servi dans le HTML ; ces pages n'ont pas de logique applicative à reconstituer au-delà du texte.

## 8.6 Zones d'ombre supplémentaires

1. `/api/trending` et `/api/pumpfunv2` : sources, classement, catégories, fraîcheur.
2. `/api/pumpfun/coins/<mint>` : données de courbe renvoyées (`token_program`, `virtual_sol_reserves`, `virtual_token_reserves`, `decimals`).
3. `/api/user-data` : stockage, ownership, conflits de fusion.
4. Serveur WebSocket `api.devcoin.io` : authentification par JWT, rotation des clés AES, provenance des tweets.
5. Finalité des listes blanches (4 ou 5 adresses selon la page) et du cookie `cc_asw_pso`.
6. Le schéma exact des réponses `pumpfunv2`, `trending` et `fee-receiver`.

## 8.7 État de la reconstitution

La reconstitution locale implémente **entièrement le flux `/create-token`** et les endpoints partagés utiles (`/api/rpc`, `/api/upload`, `/api/getPrices`, `/api/create-token`, `/api/check-wallet`, `/api/user-data` côté client). Les pages trending, liquidity et x-feed sont **analysées mais non implémentées** : leurs dépendances (SDK Pump.fun, Raydium, Meteora, WebSocket chiffré) dépassent le périmètre initial et nécessiteraient une phase dédiée.
