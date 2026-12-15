# Dépannage

## Le serveur ne démarre pas

- **Port 3000 occupé** : lancez `stop.bat`, puis `start.bat`.
- **Build en échec** : `npm run typecheck` pour le détail, puis `npm run build`.
- **Disque plein (`ENOSPC`)** : libérez de l'espace (cache npm régénérable : `%LOCALAPPDATA%\npm-cache`).

## Wallet

- **Reconnexion silencieuse au même compte** : Phantom conserve l'autorisation du site.
  Ouvrez Phantom → Paramètres → Sites connectés, retirez le site, reconnectez-vous.
- **« Le compte actif a changé »** : la transaction a été préparée avec un autre compte.
  L'opération est refusée proprement ; recommencez depuis le début.

## Réseau / services

- **Faucet Devnet fermé (410)** : obtenez du SOL sur https://faucet.solana.com
  puis, pour le script automatique, `TEST_SECRET_KEY_JSON` dans `.env.local`.
- **Pinata non configuré (503 sur l'upload)** : renseignez `PINATA_JWT` (ou clé + secret).
- **API Pump.fun bloquée (Cloudflare)** : `TRENDING_PROVIDER=dexscreener` (défaut, gratuit).
- **X-Feed vide** : source par défaut DexScreener ; pour RSS, `XFEED_PROVIDER=rss` + `XFEED_RSS_URL`.
- **WebSocket refusé** : il exige un contexte sécurisé (`http://127.0.0.1:3000`) et
  `XFEED_ALLOW_CLIENT_TOKEN=true` uniquement pour un jeton client temporaire.

## Historique

- **Fichier corrompu** : restaurez `data/tokens.json.bak` ou déplacez le fichier fautif.
- **Entrées « non attribué »** : cliquez sur « Attribuer à ce wallet » dans `/portfolio`.

## Pool Raydium

- **« Envoyez les tokens à cette adresse »** : l'ATA du mint doit exister et contenir le montant.
  L'app crée l'ATA si elle manque ; le financement reste manuel.
- **LP non verrouillée** : verrouillez via https://raydium.io/liquidity/lock/ avant promotion.
