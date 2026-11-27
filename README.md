# BikeNav Compagnon

Appli iPhone du compteur vélo **BikeNav** (firmware maison pour le Magene C406 Pro) :
connexion Bluetooth au compteur, envoi des parcours GPX, récupération des sorties
(enregistrement ou envoi vers Strava), mise à jour du firmware, et tracé d'itinéraire
(types de vélo, recherche d'adresse, revêtements, parcours enregistrés).

- **Site pour le navigateur Bluefy** : https://thisma667.github.io/BIKENAV/
  (compteur simulé : ajouter `?demo`)
- **Appli iPhone** (à installer avec AltStore) : `BikeNav.ipa` dans
  [Dernière version](https://github.com/thisma667/BIKENAV/releases/latest)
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
- `node test/test_carte.mjs` : carte du compteur en JS comparée octet pour octet à l'outil Python
  du dépôt firmware (non public ; le test le cherche dans `/home/claude/ws/bikenav-firmware`).
- `test/test_smp_udp.mjs` : banc contre le firmware BikeNav simulé (dépôt du firmware,
  non public).

Carte du tracé : MapLibre GL JS (`www/vendor/`, licence dans
`www/vendor/LICENSE.txt`), fond OpenFreeMap, données © contributeurs OpenStreetMap,
itinéraires BRouter, recherche de lieux Photon (Komoot).

## Versions

- **0.8.0** (28/11/2026) : choix de l'audit complet.
  - « Fichiers sur le compteur » (onglet Compteur) : place libre, parcours et cartes, suppression
    avec confirmation ; suppression d'une sortie (onglet Sorties). Demande le firmware 0.10.0.
  - Envoi : place vérifiée avant, fichiers envoyés sous un nom provisoire puis renommés (une
    coupure ou une annulation ne touche pas le parcours déjà sur le compteur).
  - Très long parcours : tracé simplifié sous 6 000 points avant l'envoi (écart affiché).
  - Crédits et logo Maptoolkit toujours visibles (conditions de Maptoolkit).
  - Appli iPhone : Strava renvoyé vers le site dans Bluefy.
- **0.7.1** (27/11/2026) : corrections de l'audit complet de la première version de test.
  - Sécurité : textes venus d'un fichier ou d'un service échappés ; politique de sécurité (CSP)
    qui n'autorise que les scripts de l'appli et les serveurs listés ; Strava avec `state`,
    secret masqué, « Oublier Strava ».
  - Envoi au compteur : un seul à la fois, « Annuler » arrête vraiment l'envoi, taille relue
    sur le compteur après chaque fichier, messages exacts après une coupure ou une annulation,
    « Terminer » déconnecte pour que le compteur charge le parcours, fichiers du projet vérifiés
    (une page 404 ne part plus comme carte).
  - Mise à jour du firmware : confirmation avec les versions et la taille, seconde confirmation
    pour une version plus ancienne, texte exact (pas de retour arrière automatique).
  - Le D+ saisi sur un GPX importé n'est plus effacé par le Tracer ; mémoire pleine signalée ;
    une sortie pas encore terminée n'est pas envoyée à Strava ; coordonnées impossibles refusées ;
    cibles tactiles de 44 px ; VoiceOver dans les fenêtres ; messages sans jargon.
  - CI : essais D+ et sécurité ajoutés ; l'ipa publié est remplacé en place.
- **0.7.0** (27/11/2026) : le D+ du parcours (BRouter pour un tracé, Komoot saisi pour un GPX importé
  ou un parcours du projet) part avec le GPX vers le compteur (`<metadata><extensions>`,
  élément `bikenav:denivele_m`, espace `https://thisma667.github.io/BIKENAV/gpx/1`) ; avec le
  firmware 0.9.0, le D+ restant de la page Montée suit ce chiffre au lieu du sien. La fenêtre
  d'envoi l'indique (« D+ … transmis »).
- **0.6.1** : parcours du projet livrés avec l'appli (`www/parcours/` : Valenciennes ▸ Aix-la-Chapelle et
  Valenciennes ▸ Londres, GPX + carte du compteur, chiffres Komoot) ; GPX importés avec leurs
  caractéristiques (distance mesurée sur le GPX, D+ de Komoot saisi, revêtements et types de voie
  par BRouter en suivant le tracé, profil).
- **0.6.0** : carte du compteur (.bncarte) fabriquée sur le téléphone — même code que l'outil du Mac,
  porté en JavaScript (`www/js/carte/`), sortie identique octet pour octet ; données OSM par Overpass,
  construction dans un Worker, carte gardée sur le téléphone (IndexedDB), fenêtre d'envoi par étapes.
- **0.5.1** (26/11/2026) : finitions du tracé — palette plus sobre (encre de nuit, revêtements et types de voie
  navy / ocre / sarcelle / prune, pentes en dégradé terre), trait d'itinéraire fin, repères discrets, Maptoolkit
  (détaillée) par défaut, carte héros sur vraie carte teintée nuit avec profil d'altitude.
- **0.5.0** (26/11/2026) : page Parcours refaite (carte du dernier parcours, « Mes parcours »),
  écran Tracer intégré : types de vélo Route / Gravel / VTT / Vélo, recherche de lieux,
  position, étapes nommées, boucle, aller-retour, inverser, profil coloré par la pente,
  revêtements et types de voie, durée, deux fonds de carte, enregistrer, envoyer au compteur.
- **0.4.0** (26/11/2026) : animations ; thème « cartographie de nuit » (0.3.0).
