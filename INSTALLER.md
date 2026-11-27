# Installer BikeNav Compagnon sur l'iPhone

Deux façons d'avoir l'appli. Elles font la même chose : se connecter au compteur en
Bluetooth, envoyer les traces GPX, récupérer les sorties, mettre à jour le compteur.

## A. Le site dans Bluefy (le plus simple)

Safari ne sait pas faire de Bluetooth. Le navigateur **Bluefy** (gratuit, App Store) sait le faire.

1. Installe **Bluefy** depuis l'App Store.
2. Dans Bluefy, ouvre l'adresse du site : **https://thisma667.github.io/BIKENAV/**
   (sans compteur BikeNav à portée : ajoute `?demo` à la fin pour un compteur simulé).
3. Touche « Se connecter au compteur », choisis **BikeNav** dans la liste.
4. La première fois, iOS demande un **code** : tape le code à 6 chiffres affiché sur l'écran
   du compteur.

Pour la retrouver vite : bouton de partage de Bluefy, puis ajout aux favoris.

Le site se met à jour tout seul à chaque modification du dossier `www/` (tâche
« Site Bluefy (GitHub Pages) » dans l'onglet Actions du dépôt).
Les animations sont coupées si Réglages iOS ▸ Accessibilité ▸ Mouvement ▸ « Réduire les
animations » est activé.

## B. L'appli BikeNav (installée avec AltStore)

Apple ne laisse installer une appli hors App Store qu'avec une signature. AltStore la fait
avec ton identifiant Apple (gratuit). Il faut **un Mac** avec AltServer.

### 1. Récupérer le fichier BikeNav.ipa

GitHub compile l'appli tout seul à chaque modification du dépôt (tâche « Appli iPhone
(ipa non signé) » dans l'onglet **Actions**, environ 2 minutes) et la publie.

1. Sur l'iPhone, ouvre **https://github.com/thisma667/BIKENAV/releases/latest**
   dans Safari.
2. Section **Assets**, touche **BikeNav.ipa** : le fichier va dans Fichiers ▸ Téléchargements.

GitHub Actions est gratuit et illimité pour ce dépôt public.

### 2. Installer AltStore (une seule fois)

Le mode d'emploi officiel est sur <https://altstore.io> (rubrique AltStore Classic, macOS).
En résumé :

1. Sur le Mac, télécharge **AltServer** depuis altstore.io, copie-le dans *Applications*
   et lance-le : une icône apparaît dans la barre des menus.
2. Branche l'iPhone au Mac en USB, déverrouille-le, accepte « Faire confiance ».
3. Dans le Finder, sélectionne l'iPhone et coche l'option qui l'affiche quand il est en
   Wi-Fi (synchronisation Wi-Fi).
4. Icône AltServer > **Install AltStore** > ton iPhone. Donne ton identifiant Apple.
   Si AltServer demande d'installer un « Mail Plug-in », suis ses instructions.
5. Sur l'iPhone : **Réglages > Général > VPN et gestion de l'appareil**, touche ton
   identifiant Apple, puis **Faire confiance**.
6. iOS 16 ou plus récent : **Réglages > Confidentialité et sécurité > Mode développeur**,
   active-le (l'iPhone redémarre).

### 3. Installer BikeNav

1. Télécharge `BikeNav.ipa` sur l'iPhone (étape 1).
2. Ouvre **AltStore**, onglet **My Apps**, bouton **+**, et choisis `BikeNav.ipa`.
   Le Mac avec AltServer ouvert doit être sur le même Wi-Fi.
3. Ouvre BikeNav. La première connexion au compteur demande l'accès Bluetooth (accepte),
   puis le **code** à 6 chiffres affiché par le compteur.

Pour importer un GPX, passe par **Importer** dans l'onglet Parcours. Depuis la 0.7.1, BikeNav
ne se propose plus dans « Ouvrir dans… » pour les `.gpx` : l'appli ne savait pas encore traiter
le fichier reçu. Ce sera rétabli avec la feuille de partage Komoot.

### 4. Les limites du compte Apple gratuit

- **7 jours** : une appli signée avec un compte gratuit cesse de s'ouvrir au bout de 7 jours.
  AltStore la renouvelle tout seul, **à condition que l'iPhone soit sur le même Wi-Fi que
  le Mac et qu'AltServer y soit ouvert**. Le renouvellement en arrière-plan n'est pas
  garanti : ouvre AltStore de temps en temps (onglet My Apps, **Refresh All**) quand tu
  es chez toi.
- **3 applis** : un compte gratuit permet au plus 3 applis installées de cette façon en
  même temps. AltStore occupe normalement l'une de ces places.
- Si l'appli a expiré, rien n'est perdu côté compteur : renouvelle-la dans AltStore, ou
  utilise le site dans Bluefy en attendant.

### Mettre à jour l'appli

Télécharge le nouveau `BikeNav.ipa` (étape 1) et réinstalle-le par le **+** d'AltStore.

## Tracer un itinéraire (onglet Parcours)

1. Onglet **Parcours** ▸ **Tracer un itinéraire**.
2. Choisis le type de vélo en haut : **Route**, **Gravel**, **VTT** ou **Vélo**.
3. Pose le départ : touche la carte, cherche un lieu ou une adresse, ou touche le bouton
   de position (iOS demande l'autorisation la première fois).
4. Touche la carte pour chaque étape ; glisse un repère pour corriger. **Boucle**,
   **Aller-retour** et **Inverser** sont dans le détail (tire la poignée vers le haut).
5. **Enregistrer** garde le parcours dans « Mes parcours » ; **Envoyer au compteur** prépare
   la carte du compteur sur le téléphone (données OpenStreetMap à 1 km de part et d'autre du
   parcours, demandées à Overpass), puis envoie le GPX et la carte (compteur connecté, pas
   pendant une sortie). La carte reste sur le téléphone : un nouvel envoi se fait sans réseau.
   Sans réseau ou si Overpass est saturé : « Envoyer sans carte » (virages et montées,
   sans numéros de sortie ; si le compteur garde une ancienne carte du même nom, il l'affiche).
6. En fin d'envoi, touche **Terminer** : le compteur se déconnecte, redémarre et charge le
   parcours. Il ne relit ses parcours qu'à ce moment-là. **Annuler** arrête l'envoi, mais le
   fichier déjà commencé reste incomplet sur le compteur : renvoie-le avant de partir.

Distance, dénivelé, durée, revêtements et types de voie sont ceux calculés par BRouter.
Un GPX importé affiche la distance mesurée sur son tracé, le D+ affiché par Komoot (à saisir
dans le détail du parcours) et les revêtements calculés par BRouter en suivant le tracé. Ce D+
part avec le GPX vers le compteur (firmware 0.9.0 ou plus).
Le tracé demande du réseau (carte, calcul, recherche) ; les parcours enregistrés restent
consultables et envoyables sans réseau.
Sources : carte Maptoolkit (par défaut) ou OpenFreeMap (style Liberty), données © contributeurs
OpenStreetMap ; itinéraires BRouter ; recherche Photon (Komoot).

## Strava

1. Sur https://www.strava.com/settings/api, crée une « appli API ». **Domaine de rappel** :
   `thisma667.github.io`.
2. Dans BikeNav, Réglages ▸ Compte Strava : colle le Client ID et le Client Secret, puis
   **Connecter Strava**. Ils restent sur ce téléphone (Strava n'offre pas d'autre méthode pour
   une appli sans serveur). **Oublier Strava sur ce téléphone** les efface.
3. Onglet Sorties ▸ **Vers Strava**. Une sortie pas encore terminée sur le compteur n'est pas
   envoyée.

Strava se connecte depuis le site dans **Bluefy**. Dans l'appli installée par AltStore, la
connexion Strava est désactivée (le retour de strava.com vers l'appli n'existe pas encore) ;
« Enregistrer » y garde le fichier de la sortie sur le téléphone.

## Fichiers sur le compteur (firmware 0.10.0)

Onglet Compteur ▸ **Fichiers sur le compteur** : place libre, parcours et cartes présents,
bouton **Supprimer** (avec confirmation). Les sorties se suppriment dans l'onglet Sorties. Tout
est refusé pendant une sortie. Avant chaque envoi, l'appli vérifie la place ; s'il en manque,
elle le dit et propose de voir les fichiers.

## Mettre à jour le firmware du compteur

Réglages ▸ **Choisir le firmware** (`zephyr.signed.bin`). L'appli affiche la version du fichier
et celle du compteur, puis demande une confirmation. La nouvelle version **remplace** l'ancienne :
il n'y a pas de retour arrière automatique. Si elle ne démarre pas, il faut réparer le compteur
par le câble USB. Refusé pendant une sortie.
