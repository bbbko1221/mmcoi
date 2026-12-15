# Modèle de données local

## `./data/tokens.json` — schéma v1

```json
{
  "version": 1,
  "createdTokens": [
    {
      "tokenAddress": "string (base58)",
      "txId": "string",
      "name": "string ≤ 64",
      "symbol": "string",
      "totalSupply": "digits",
      "decimals": 0..18,
      "creationDate": "ISO string",
      "isPumpfun": true,
      "source": "x-feed",
      "wallet": "adresse base58 (optionnel, hérité sinon)"
    }
  ],
  "createdPools": [
    {
      "txId": "string",
      "dex": "raydium-cpmm | verified",
      "mintA": "string", "mintB": "string",
      "amountA": "string", "amountB": "string",
      "signatures": ["string"], "programs": ["string"],
      "slot": 0, "createdAt": "ISO", "verifiedAt": "ISO",
      "lpLocked": false,
      "wallet": "adresse base58 (optionnel)"
    }
  ]
}
```

- Lecture v0 (sans `version`) tolérée ; version > 1 refusée explicitement.
- Écriture atomique (`tmp` + `rename`), sauvegarde `tokens.json.bak` avant remplacement.
- Fichier vide ou JSON invalide → erreur explicite (jamais d'écrasement silencieux).
- Plafond 1000 entrées par liste (les plus récentes sont conservées).
- Validation par liste blanche à l'écriture (`sanitizeHistoryEntry`) : champs inconnus retirés.

## Isolation par wallet (`src/lib/walletFilter.ts`)

| Catégorie | Définition | Affichage |
|---|---|---|
| Propre | `wallet` valide et égal au wallet connecté | `/portfolio` (si connecté) |
| Autre wallet | `wallet` valide mais différent | Jamais |
| Non attribué | `wallet` absent/vide | Section dédiée, réclamation explicite |
| Malformé | `wallet` présent mais invalide | Compté en diagnostic, jamais affiché comme propre |

Déconnecté → aucune entrée « propre ». Les entrées héritées exigent une attribution manuelle
(bouton « Attribuer à ce wallet »).

## Concurrence et mono-instance

La file de sérialisation protège les écritures **au sein d'un même processus Node**.
Elle ne constitue pas un verrou inter-processus : deux instances du serveur partageant le
même `./data/` peuvent se marcher dessus (dernière écriture gagnante). L'outil est conçu
mono-instance (un seul `start.bat`) ; ne lancez pas deux serveurs sur les mêmes données.
SQLite n'est pas retenu à ce stade : le JSON versionné avec sauvegarde `.bak` suffit en mono-instance.

## `./data/watchlist.json`

`{ "accounts": ["pseudo", ...] }` — max 100, pseudos `[A-Za-z0-9_]{1,15}`, dédupliqués.

## `./.data/`

`uploads/` et `metadata/` : fichiers générés par `/api/upload` en mode local uniquement.
