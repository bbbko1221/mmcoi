# Audit de cohérence — état de référence au commit `5d4026a`

Date : 2026-12-16 · Portée : lecture seule (fichiers locaux + RPC Devnet en lecture).
**Aucun financement, aucune signature, aucun envoi** pendant cet audit.
Référence CI de `5d4026a` : run 49688785996 `success` (SHA revérifié par l'auditeur indépendant).

## 1. État de référence (identifiants tronqués)

### Historique local (`data/tokens.json`, schéma v1)

| Token | Mint | Tx de création | Statut local | Vérification on-chain (Devnet) |
|---|---|---|---|---|
| Elon First Dog ($BOWIE) | `7xbV5z…UW36` | `qdNE8wDCc6UU…` | hérité, sans wallet/statut | Token-2022, supply 10⁹ (6 déc.), autorités `null` ✅ |
| Stocking ($STOCKING) | `CKgpb3…rtXX` | `2uAJmtrntC1T…` | `confirmed`, slot 533655632 | Token-2022, supply 10⁹, autorités `null` ✅ |
| Floki Santa ($FLOKIMAS) | `QHeMpz…kFH` | `5x2FWSXCg77Z…` | **absent du fichier** (voir §3) | Token-2022, supply 10⁹, autorités `null` ✅ |

- `createdPools: []` — aucun pool enregistré.
- `data/tokens.json.bak` = état juste avant la dernière écriture : Stocking y est
  encore `submitted` (le fichier courant le montre `confirmed` avec slot) — le cycle
  submitted → confirmed est donc tracé par les deux fichiers.
- `data/watchlist.json` : `{"accounts": []}`.
- Wallet des entrées tracées : `Brv9wF…b9UU` (clé publique Devnet).

### Fonctionnalités : validées vs expérimentales

| Domaine | État |
|---|---|
| Création token SPL classique (formulaire) | Validée Devnet (construction + envois historiques) |
| Copie Pump.fun (Token-2022) + dev buy | **Validée Devnet le 2026-12-16** (Floki Santa, Stocking confirmés on-chain) |
| Lecture/vérification de mint (classique + Token-2022) | Corrigée `5d4026a`, vérifiée en commande sur mint réel (HTTP 200) |
| Historique local append/update/remove | Fonctionnel (voir §3 pour les limites) |
| Création de pool CPMM | **Non démontrée** : préparation construite en diagnostic, jamais envoyée ; protocole e2e en 7 étapes livré mais `BLOCKED` au financement sur les 2 runs |
| Pool d'un mint Token-2022 | **Non supporté** (refus explicite, §5) |
| Recovery des fonds éphémères (balayage réel) | Logique testée en RPC simulé ; aucun balayage réel exécuté (soldes éphémères nuls aux 2 runs) |
| X-Feed / Trending | Diagnostics manuels uniquement |

## 2. Priorité 1 — Secrets exposés (constats, pas de révocation possible depuis le dépôt)

| Contrôle | Résultat |
|---|---|
| Fichiers trackés contenant un JWT Pinata (pattern `eyJhbGci…`) | **Aucun** (HEAD et historique Git `-G` : 0 commit) |
| `PINATA_JWT=` / `RPC_API_KEY=` avec valeur dans les fichiers trackés | **Aucun** (valeurs vides dans `.env.example`) |
| URLs Helius avec clé dans les fichiers trackés | Uniquement des placeholders : `.env.example` (`api-key=VOTRE_CLE…`) et `tests/unit.test.ts` (chaînes de test `…/api-key=devnet|mainnet`) |
| `.env.local` commité un jour ? | **Non** (`git log --all -- .env.local` vide) ; gitignoré (`.gitignore:10`), `data/` et `target-capture/` aussi |
| Fichiers `.log` trackés | Aucun |
| ACL sur `.env.local` et `data/tokens.json` | Seule entrée `PC\Aiman:(F)` — pas de groupe « Utilisateurs » |

Limite assumée : les clés Helius/Pinata ont circulé **en clair dans la conversation**
(hors dépôt Git, mais exposées). Leur révocation/régénération chez les fournisseurs
reste une action de l'opérateur aux tableaux de bord — invérifiable depuis le dépôt,
et la validité des clés n'a volontairement pas été testée pendant cet audit.
**Aucun run financé avant rotation effectuée.**

## 3. Priorité 2 — Disparition de Floki Santa de `tokens.json`

### Le bouton « Retirer » est local par construction

1. UI (`src/components/Portfolio.tsx:124-133`) : confirmation explicite
   « Retirer ce token de l'historique local ? », puis `removeToken(mint)`.
2. Hook (`src/hooks/useUserData.ts:82-84`) → Server Action (`src/app/actions.ts:46-50`).
3. Persistance (`src/lib/localData.ts:200-214`) : filtre l'entrée dont
   `tokenAddress ?? txId` égale exactement la clé, réécriture atomique du fichier.
   **Aucun appel RPC, aucune instruction on-chain** : la suppression est uniquement
   locale par nature ; le mint reste vérifiable on-chain (confirmé §1).

Portée exacte : la clé est le `tokenAddress` de l'entrée affichée ; les doublons de
clé sont rejetés à la lecture (`parseEntries`), donc le filtre ne peut pas retirer
une autre entrée. Limites relevées :

- Aucun journal d'audit des retraits : une suppression est indistinguable, après coup,
  d'une édition manuelle du fichier.
- Le contrôle d'appartenance wallet est côté UI (liste filtrée) ; la Server Action
  ne revérifie pas le wallet de l'entrée (modèle local mono-utilisateur assumé).

### Hypothèses classées pour la disparition de l'entrée Floki

1. **Clic « Retirer »** (le plus cohérent) : seul chemin UI supprimant une entrée
   précise ; la capture de l'utilisateur montre ce bouton sur la carte du token.
2. Édition manuelle de `tokens.json`.
3. Écrasement par un diagnostic : `scripts/local-data-check.ts` réécrivait le fichier
   réel complet (non atomique) pour restaurer son état — une course avec l'UI pouvait
   perdre une entrée. **Corrigé dans le commit qui ajoute ce rapport** : le diagnostic
   tourne désormais en répertoire temporaire isolé (hash du fichier réel vérifié
   inchangé avant/après exécution).

Aucune preuve ne permet de trancher entre 1 et 2 ; 3 n'est plus possible.
Recommandation : confirmer si le retrait était volontaire ; sinon, l'entrée peut être
restaurée depuis la chaîne (mint + tx du §1) par un append explicite — non effectué ici.

## 4. Priorité 3 — Réconciliation du delta de solde (−0,106239831 SOL)

Wallet `Brv9wF…b9UU`, Devnet. Historique complet de l'adresse : **6 transactions**.
Fenêtre entre les relevés (slot 533524744 : 9 932 010 050 lamports → slot 533660529 :
9 825 770 219 lamports) : exactement 2 transactions, toutes deux Pump.fun réussies.

| Slot | Transaction | Δ lamports (post − pre, compte wallet) | Frais réseau |
|---|---|---|---|
| 533529567 | `5x2FWSXCg77Z…` (création Floki Santa — seule signature du mint) | −53 123 778 | 10 000 |
| 533655632 | `2uAJmtrntC1T…` (création Stocking) | −53 116 053 | 10 000 |
| **Somme** | | **−106 239 831** | |

La somme égale **exactement** le delta des soldes relevés (−106 239 831). Aucune perte
inexpliquée : le solde restant de chaque transaction est le dev buy (0,05 SOL) + rentes
de comptes (mint/ATA) + frais réseau. La transaction Elon (`qdNE8w…`, slot 533362045)
est antérieure à la fenêtre et n'entre pas dans ce delta.

## 5. Priorité 4 — Architecture des pools : frontière explicite

- **Accepté par le moteur actuel** : mints du programme SPL **classique** uniquement.
  La préparation relit les décimales on-chain et refuse tout mint dont le propriétaire
  n'est pas `Tokenkeg…` ou non initialisé (`src/app/api/pools/raydium/prepare/route.ts`,
  garde « Token-2022 refusé ») ; `createPool` est appelé avec le programme Token
  classique pour les deux mints. Le validateur exige en outre ce même programme aux
  positions 14–16 des comptes CPMM (`src/lib/liquidityTx.ts`).
- **Refusé explicitement** : mints Token-2022 (donc Floki/Stocking/Elon actuels),
  avec erreur claire plutôt qu'un comportement indéfini.
- **États à ne pas confondre** : transaction *préparée* (route `/prepare`) ≠
  *simulée* (`simulateTransaction` OK) ≠ *signée/envoyée* ≠ *confirmée* ≠ *vérifiée*
  (`/verify`). À ce jour, aucun pool n'a dépassé l'état « préparé » en diagnostic ;
  le protocole e2e s'est arrêté à `0-setup BLOCKED` (financement) sur ses 2 runs.
- Avant tout support Token-2022 : établir la compatibilité du programme CPMM et de
  ses comptes (programme par mint aux positions 14/15, extensions : frais de
  transfert, hooks, mint fermable, métadonnées on-chain), puis décider — pas d'adaptation
  du moteur avant cette étude.

## 6. Éléments transmis pour la revue indépendante

- `data/tokens.json` / `.bak` : résumés masqués au §1 (aucun secret dans ces fichiers ;
  wallet et transactions sont publics sur Devnet).
- `src/lib/mintRead.ts` (31 l.) : essaie `getMint(TOKEN_PROGRAM_ID)`, puis
  `getMint(TOKEN_2022_PROGRAM_ID)` en repli, propage l'erreur classique si les deux
  échouent, rend `{ info, tokenProgram }`. Utilisé par `/api/tokens/status` et la
  réconciliation (`src/app/actions.ts`).
- Bouton « Retirer » : chaîne complète au §3.
- Dernier audit Devnet : les 2 runs du protocole e2e se sont terminés en `BLOCKED`
  (étape 0, faucet fermé `410`/`500`, attente expirée), `recovery PASS` à solde 0 —
  ils valident l'arrêt propre, pas le scénario nominal. Ce rapport actualise l'état.

## 7. Recommandations avant tout prochain run financé

1. Révoquer/régénérer les clés Helius et Pinata exposées (opérateur, dashboards).
2. Confirmer si le retrait de Floki Santa était volontaire ; décider d'une éventuelle
   restauration d'entrée depuis la chaîne.
3. Envisager un journal local append-only des retraits d'historique (preuve future).
4. Seulement ensuite : relancer le protocole Devnet financé (recovery déjà configurée),
   puis l'étude de compatibilité Token-2022 avant tout support pool de ces mints.

## Addendum (2026-12-16, après revue)

Sur décision de l'opérateur (« fais tout ce qu'il faut ») :

- **Entrée Floki Santa restaurée** dans `tokens.json` depuis les données on-chain
  vérifiées (mint, tx `5x2F…`, slot 533529567, wallet `Brv9…`, statut `confirmed`) :
  l'historique compte de nouveau 3 tokens, cohérent avec la chaîne.
- **Journal des retraits implémenté** (`data/removals.jsonl`, append-only, écrit avant
  suppression ; échec d'écriture = suppression abortée) + test étendu. Toute future
  disparition d'entrée sera traçable (date, clé, identifiants publics).
- **Vérification navigateur** (Playwright/Chromium headless, le navigateur desktop
  n'étant pas connecté à la session) : page `/portfolio` capturée après restauration —
  « Total local : 3 tokens » visible ; wallet non connecté dans le navigateur headless,
  donc liste du wallet vide (comportement attendu, identique à l'app réelle sans wallet).

## Addendum 2 (2026-12-18) — Run financé complet : **PASS de bout en bout**

Après 4 fenêtres expirées sans financement (nouvelle adresse éphémère à chaque fois,
soldes vérifiés à 0 avant destruction), le run du 2026-12-18 financé manuellement
(1 SOL Devnet de l'opérateur) a exécuté les 7 étapes puis la recovery, et chaque
preuve a été **relue indépendamment sur Devnet** (pas seulement le statut du script) :

| Preuve | Relecture RPC indépendante |
|---|---|
| Création du pool | Tx `62pjy3Nw…` slot 534472456, `err: null` ; instruction CPMM Devnet (`DRaycpLY…`) : données 32 octets, discriminant `initialize` OK, 20 comptes, WSOL en position 4 et mint éphémère en position 5 ; compte pool `HHHeKmWP…` existant, propriétaire = programme CPMM Devnet |
| Balayage vers recovery | Tx `52hYwLbH…` slot 534472467, `err: null` ; transfert éphémère → `Brv9…` de **811 120 375 lamports** |
| Solde final éphémère | `getBalance` relu après coup : **0 lamport** (effacement seulement après cette confirmation) |
| Delta recovery | Référence pré-run 9 746 121 341 lamports (slot 534395667) → 9 557 161 782 après coup = **−188 959 559**, égalant exactement la somme des deltas des 2 seules tx du wallet sur la fenêtre : financement −1 000 079 934 (1 SOL + frais 79 934) puis sweep +811 120 375. Coût net du run : 0,189 SOL Devnet (frais de pool 0,15 inclus) |

Le §5 ci-dessus (« aucun pool n'a dépassé l'état préparé ») est donc **actualisé** :
un pool CPMM Devnet (mint SPL classique éphémère / WSOL) a été créé, confirmé,
vérifié (`pools/verify` : `verified: true`) et l'historique isolé est resté cohérent
(`realDataUnchanged: true`). Restent non démontrés : le pool via l'UI Phantom de
l'opérateur (même préparation/validation/simulation prouvées), tout pool Token-2022
(refusé §5), et tout usage Mainnet.

### Cycle de vie des LP — état des lieux (18/12)

Les LP du pool test existent et sont vérifiables, mais sont détenues par le wallet
**éphémère abandonné** dont la clé a été effacée :

- LP mint : `Qy8k15XrSv6ojSmxse6CBij1MQmZLmQQFWRrcHfGRCo` (PDA calculée,
  propriétaire du compte = programme CPMM Devnet) ;
- ATA LP utilisateur : `4KZiJjvEsyGzafN4kW31JVwoFcEmAxtbGm4W1xBPYjkA`
  (compte 9 de la transaction de création `62pjy3Nw…`) ;
- solde : **31 622 676 unités brutes** (relu via `getAccountInfo`, offset 64).

Conséquence : le sweep ne récupère que les lamports libres du compte système du
payer ; les LP et les rentes des comptes token restent abandonnées sur Devnet —
limite déjà documentée. Pour le prochain jalon (« pool avec Phantom comme
propriétaire des LP puis retrait »), l'application n'a **aucune** fonction de
retrait de liquidité : seul un lien externe vers Raydium LP Lock existe
(`src/components/LiquidityManager.tsx:123`). Le SDK épinglé expose
`raydium.cpmm.withdrawLiquidity({ poolInfo, poolKeys, lpAmount, slippage, txVersion, feePayer })`
(`node_modules/@raydium-io/raydium-sdk-v2/src/raydium/cpmm/cpmm.ts:632`) : la
fonctionnalité reste donc à implémenter, avec la même chaîne
préparation → validation stricte → simulation → signature → confirmation que la
création de pool. Aucun contournement des validations actuelles (notamment le
refus Token-2022) ne doit être introduit dans cette étape.
