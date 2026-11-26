# BikeNav Compagnon

Appli iPhone du compteur vélo **BikeNav** (firmware maison pour le Magene C406 Pro) :
connexion Bluetooth au compteur, envoi des parcours GPX, récupération des sorties
(enregistrement ou envoi vers Strava), mise à jour du firmware, et bientôt tracé
d'itinéraire.

- **Site pour le navigateur Bluefy** : https://thisma667.github.io/bikenav-compagnon/
  (compteur simulé : ajouter `?demo`)
- **Appli iPhone** (à installer avec AltStore) : `BikeNav.ipa` dans
  [Dernière version](https://github.com/thisma667/bikenav-compagnon/releases/latest)
- Mode d'emploi complet : [INSTALLER.md](INSTALLER.md)

Un seul code web (`www/`, HTML/CSS/JS sans outil de construction) sert aux deux : Web
Bluetooth dans Bluefy, Capacitor 8 et `@capacitor-community/bluetooth-le` dans l'appli.
Protocole : SMP (MCUmgr) au-dessus du Bluetooth, groupes système, image et fichiers.

Aucun identifiant n'est dans ce dépôt : les identifiants Strava sont saisis sur le
téléphone et y restent.

## Compilations automatiques

| Tâche | Quand | Résultat |
|---|---|---|
| `.github/workflows/ios.yml` | chaque envoi sur `main` | `BikeNav.ipa` non signé, publié dans « Dernière version » |
| `.github/workflows/pages.yml` | modification de `www/` | site mis à jour sur GitHub Pages |

## Essais

- `node test/test_transport.mjs` : transport Bluetooth hors ligne (lancé aussi par la CI).
- `test/test_smp_udp.mjs` : banc contre le firmware BikeNav simulé (dépôt du firmware,
  non public).

Carte du prototype de tracé : MapLibre GL JS (`www/vendor/`, licence dans
`www/vendor/LICENSE.txt`), fond OpenFreeMap, données © contributeurs OpenStreetMap,
itinéraires BRouter.
