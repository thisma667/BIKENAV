# Essais d'écrans (Playwright)

Scripts lancés contre `www/` servi en local, dans Chrome sans fenêtre (`/usr/bin/google-chrome`).
Chacun affiche une ligne `OK` ou `ÉCHEC` par contrôle et un bilan `N OK, M échec(s)`.

```sh
pip install playwright        # puis Chrome installé sur la machine
python3 test/ecrans/ecrans_080.py www /tmp/captures-080
python3 test/ecrans/ecrans_050.py www /tmp/c050 <un GPX Komoot>
```

| Script | Version | Ce qu'il vérifie |
|---|---|---|
| `ecrans_080.py` | 0.8.0 | fichiers sur le compteur, nom provisoire puis renommage, place insuffisante, suppression de sortie, tracé simplifié, logo Maptoolkit, Strava sur iPhone ; **sans contourner la CSP** |
| `ecrans_071.py` | 0.7.1 | CSP, annulation, 404, confirmation de mise à jour, sortie en cours, Strava ; **sans contourner la CSP** |
| `audit_071.py` | 0.7.1 | reprise des mesures de l'audit du 27/11 (GPX hostiles dans `donnees/hostiles/`) |
| `ecrans_070.py` | 0.7.0 | D+ envoyé avec le GPX |
| `ecrans_projet.py` | 0.6.1 | parcours du projet (Aix, Londres) |
| `ecrans_060.py` | 0.6.0 | carte du compteur fabriquée sur le téléphone |
| `ecrans_050.py` | 0.5.0 | Parcours et Tracer |

Les réponses d'Overpass sont simulées (`donnees/o001.json`, `o002.json`) : le conteneur d'essai n'atteint pas Overpass. Les portraits sont pris en 390×844 et 375×667, les paysages en 844×390.
