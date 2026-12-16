# Sécurité

## Modèle local

- Le serveur écoute uniquement sur `127.0.0.1` (`next dev/start -H 127.0.0.1`).
- Le middleware ajoute une défense en profondeur : loopback par `Host`, rejection CSRF
  (`Origin` / `Sec-Fetch-Site`), Basic Auth optionnelle à temps constant.
- `ALLOW_REMOTE=true` sans `LOCAL_ACCESS_PASSWORD` est **refusé (503)**.
- Si vous exposez l'outil : mot de passe **et** reverse-proxy TLS, le serveur restant lié à loopback.

## Secrets

- Tous les secrets vivent dans `.env.local` (gitignoré, ACL restreintes au compte local).
- Aucun secret n'est envoyé au navigateur : RPC et Pinata passent par le serveur.
- `XFEED_WS_TOKEN` n'est exposé que si `XFEED_ALLOW_CLIENT_TOKEN=true` **et** qu'il s'agit d'un
  jeton client à courte durée, lecture seule, révocable.
- Les clés partagées en clair doivent être révoquées et régénérées.

## Entrées et fichiers

- Upload : corps borné **avant** parsing (compteur sur le flux, annulation au plafond),
  magic bytes PNG/JPEG/WebP vérifiés, description ≤ 1000 caractères.
- Proxy RPC : corps ≤ 64 Ko lus en streaming borné, réponse ≤ 512 Ko refusée proprement
  (jamais tronquée), allowlist de méthodes, lot ≤ 20.
- Import d'image : allowlist d'hôtes exacte, HTTPS, `redirect: error`, lecture bornée à 4 Mio.
- Fichiers locaux : segments validés (`uploads|metadata` + UUID), `nosniff`, cache `private`.
- Historique local : les retraits d'entrées sont consignés AVANT suppression dans
  `data/removals.jsonl` (append-only : date, clé, wallet/mint/tx publics) ; si le
  journal ne peut pas être écrit, la suppression est abortée. Suppression locale
  uniquement — jamais d'action on-chain (voir `docs/audit-coherence-5d4026a.md` §3).

## Transactions

- Simulation obligatoire avant signature ; refus si échec.
- Pour les pools (`assertPreparedTransaction`, formats officiels) : payeur == wallet ;
  discriminant CPMM `initialize` vérifié ; positions des mints (4/5) et comptes utilisateur
  (7/8, obligatoires) ; rôles des 20 comptes comparés aux PDA attendus quand fournis
  (config, autorité, pool, LP mint, coffres, observation, frais) ;
  discriminant System **u32** (CreateAccount : lamports u64 @4, space u64 @12, owner @20..52 ;
  CreateAccountWithSeed : base 32 @4, longueur du seed **u64** @36, seed, puis
  lamports/space/owner décalés — base comparée au compte base de l'instruction et adresse
  dérivée `sha256(base || seed || owner)` comparée au compte créé ; permissions du compte
  base explicite (3e) vérifiées : signataire et non modifiable quand il diffère du payeur
  (format SDK) ;
  Transfer : lamports u64 @4) ; SPL Transfer (u8) `[source, destination, autorité]` et
  TransferChecked `[source, mint, destination, autorité]` (mint vérifié contre la source,
  autorité == wallet) ; longueurs binaires exactes imposées ; cumuls par mint vérifiés ;
  exactement 1 instruction CPMM contenant les deux mints attendus **et les montants attendus**
  dans sa data (triés par mint), transferts uniquement depuis les ATA attendues (ou un compte
  créé dans la tx, dont le mint est lu via InitializeAccount) vers le coffre du mint concerné
  avec le montant associé au mint vérifié. Bornes cumulatives SOL et plafonds ComputeBudget appliqués.
  Limite résiduelle : les autres champs de la data CPMM (hors montants/openTime borné) et le
  compte destinataire des LP ne sont pas décodés champ par champ (la simulation reste appliquée).
- Clés privées : jamais hors du wallet ; les keypairs de mint sont générées et signent localement.

### Parcours transactionnel complet (pool) et niveaux de preuve

Le parcours est chaîné sans point de passage non contrôlé :
1. **Préparation** serveur (`/api/pools/raydium/prepare`, format SDK épinglé
   `@raydium-io/raydium-sdk-v2 ^0.2.88-alpha`, transaction legacy) — montants,
   décimales et configuration CPMM relus on-chain à la préparation. Le cluster
   est déduit du hostname du RPC serveur (`src/lib/cluster.ts`) et les
   identifiants CPMM du cluster (programme `CPMMoo8…` mainnet /
   `DRaycpLY…` Devnet, compte de frais associé, `cluster` passé au SDK) sont
   renvoyés au client, qui calcule ses PDA attendus sous ce programme.
2. **Validation locale** (`assertPreparedTransaction`) sur la transaction
   désérialisée, AVANT simulation et confirmation utilisateur (frais affichés =
   frais de la configuration réellement préparée).
3. **Simulation** obligatoire (`simulateTransaction`) avant signature.
4. **Signature wallet**, puis **revalidation post-signature** : la transaction
   sortante est revérifiée contre le même contrat, comparée champ par champ
   (programme, comptes, données, métadonnées) à la version validée/simulée, et
   son message sérialisé (`serializeMessage()`, `recentBlockhash` inclus,
   signatures exclues) doit être **identique octet pour octet** ; la signature
   du payeur est exigée. Toute modification entre validation et envoi est refusée.
5. **Envoi** puis historique `submitted` dès la signature de transaction connue.
6. **Confirmation** par polling : succès → `confirmed` (avec slot) ; rejet
   on-chain explicite → `failed` immédiat ; timeout/RPC → `unknown` immédiat.
   Au chargement suivant, la réconciliation re-tranche les `submitted`/`unknown`
   (statuts monotones, jamais de régression). `confirmed` signifie « signature
   confirmée on-chain », pas « pool identifié » : l'identification CPMM est
   l'étape séparée **7. Vérification manuelle** (`/api/pools/verify` → `verifiedAt`),
   qui identifie l'instruction (programme, discriminant, 32 octets, 20 comptes,
   mints) sans analyser tous les effets historiques de la transaction.

Limites assumées (audit transversal) :
- **Preuves en trois niveaux, à ne pas confondre** : (a) CI hors ligne déterministe ;
  (b) RPC simulé (les tests stubbent `Connection.getParsedTransaction`) — teste le
  traitement des réponses, ni le transport réel vers un fournisseur, ni toutes les
  versions de transactions ; (c) **envoi on-chain réel : non effectué** — les scripts
  réseau sont des diagnostics manuels de construction/lecture, hors CI. Toute
  validation en conditions réseau reste une étape manuelle Devnet par l'utilisateur.
- **Dépendance au format SDK** : longueur de données (32 o), positions de comptes et
  permissions correspondent au SDK épinglé. Toute mise à jour Raydium/web3.js exige de
  re-vérifier les fixtures (dont `tests/fixtures/raydium-pool.json`) avant déploiement.
- **Protocole Devnet (`scripts/devnet-pool-e2e.ts`) — cycle de vie des keypairs** :
  wallet éphémère et mint éphémère générés en mémoire, secrets jamais journalisés
  ni sérialisés (seules les clés publiques sont écrites, y compris dans le fichier
  relais temporaire de financement, supprimé dès le seuil franchi). Procédure
  d'arrêt (module testé `src/lib/devnetRecovery.ts`, RPC simulé en tests) : le
  reliquat SOL du payer est balayé vers `DEVNET_RECOVERY_ADDRESS` (clé publique
  requise **avant** tout financement), le solde est relu, et la keypair n'est
  effacée (`secretKey.fill(0)` sur la copie interne web3.js) **que** si le solde
  est confirmé nul ou ≤ frais de base après balayage — ou si l'opérateur a
  confirmé explicitement l'abandon. Si le balayage échoue (RPC KO, transaction
  rejetée, confirmation indisponible), le processus **reste en vie** et réessaie
  périodiquement : aucune sortie normale ne détruit la dernière clé permettant
  de récupérer un solde positif, et le `finally` du script n'efface jamais la
  keypair payer lui-même. Toute exception inattendue pendant la recovery (y
  compris dans les callbacks injectés, neutralisés par le module) est traitée
  comme un échec de recovery — rapport `BLOCKED`/`WAITING`, keypair conservée,
  retries — jamais comme une autorisation de sortie ; les appels à
  `finalizeCleanup` ne sont pas enveloppés de `.catch()` absorbeurs. Pendant la recovery, le 1er signal arme un abandon
  explicite (avertissement + fenêtre de 10 s), le 2e signal dans la fenêtre le
  confirme — seul ce geste distinct autorise l'effacement avec solde positif,
  tracé comme abandon. Distinctions explicites : un abandon confirmé **à solde
  inconnu** (RPC illisible) n'efface jamais la keypair (`abandonedWithUnknownBalance`,
  processus maintenu en vie pour relire le solde — perte potentielle signalée
  comme non quantifiable) ; une erreur RPC sur `getAccountInfo` de la recovery
  bloque la recovery comme erreur (`recoveryAccountError`) et n'est jamais
  confondue avec un compte inexistant (légitime : le transfert le créera) ;
  l'attente elle-même entre retries est protégée (son échec = échec de recovery
  journalisé, retry immédiat, jamais une sortie de boucle). Limite résiduelle
  assumée : un kill dur du processus perd la mémoire (keypair incluse) — d'où
  la recovery obligatoire avant financement. Portes de solde : relecture après airdrop (même en erreur) et
  après attente manuelle, seuil avant setup ATA, exigence
  `amountB + marge System (100M) + createPoolFee + tampon` avant préparation et
  relecture avant signature — un solde insuffisant bloque avant tout envoi.
  Le run `BLOCKED` observé (faucet fermé, attente expirée) valide uniquement
  l'arrêt propre et la gestion d'erreur, pas le scénario nominal.
- La préparation retourne une transaction CPMM unique (legacy) ; une transaction de
  setup ATA séparée précède si nécessaire. Si le SDK changeait ce contrat, le
  validateur (exactement 1 instruction CPMM par transaction) refuserait plutôt que
  d'accepter silencieusement.

## Dépendances

Audit npm au 2026-12-15 : **19 vulnérabilités transitives (0 critique, 10 élevées, 9 modérées)**,
concentrées dans les chaînes SDK (@solana/*, @coral-xyz/anchor, @metaplex-foundation/*,
@pump-fun/*, @raydium-io/* alpha). Aucun correctif majeur n'est appliqué à l'aveugle :
les SDK blockchain évoluent vite et Raydium est en version alpha épinglée.
Revue régulière : `npm audit` avant chaque release ; correctifs uniquement via
`npm audit fix` non majeur, vérifiés par `npm test` + `test:backtest` + build.

## CSP

`frame-ancestors 'none'`, `X-Frame-Options: DENY`, `object-src 'none'`, `frame-src 'none'`.
`connect-src` limité à same-origin (+ origine WebSocket configurée le cas échéant).
`img-src https:` reste large car les icônes proviennent d'hôtes tiers arbitraires.
`script-src 'unsafe-inline'` est requis par l'hydratation Next 15 sans nonce.
