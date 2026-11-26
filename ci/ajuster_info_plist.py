#!/usr/bin/env python3
"""Complète l'Info.plist de l'appli iOS générée par Capacitor (utilisé par la CI).

- NSBluetoothAlwaysUsageDescription : texte affiché par iOS à la demande d'accès Bluetooth ;
- NSLocationWhenInUseUsageDescription : position pour le départ d'un itinéraire ;
- CFBundleShortVersionString : version de package.json ;
- CFBundleDocumentTypes + UTImportedTypeDeclarations : l'appli apparaît dans la feuille
  de partage / « Ouvrir dans… » pour les fichiers .gpx (copiés dans l'appli, pas ouverts
  sur place).

Idempotent : relancer le script ne duplique rien.
Usage : python3 ajuster_info_plist.py ios/App/App/Info.plist
"""
import json
import os
import plistlib
import sys

try:
    VERSION = json.load(open(os.path.join(os.path.dirname(__file__), '..', 'package.json')))['version']
except (OSError, KeyError, ValueError):
    VERSION = None

UTI_GPX = 'com.topografix.gpx'

DOC_GPX = {
    'CFBundleTypeName': 'Trace GPX',
    'CFBundleTypeRole': 'Viewer',
    'LSHandlerRank': 'Alternate',
    'LSItemContentTypes': [UTI_GPX],
}

TYPE_GPX = {
    'UTTypeIdentifier': UTI_GPX,
    'UTTypeDescription': 'Trace GPX',
    'UTTypeConformsTo': ['public.xml'],
    'UTTypeTagSpecification': {
        'public.filename-extension': ['gpx'],
        'public.mime-type': ['application/gpx+xml'],
    },
}


def ajuster(chemin):
    with open(chemin, 'rb') as f:
        pl = plistlib.load(f)

    pl['NSBluetoothAlwaysUsageDescription'] = 'BikeNav se connecte à ton compteur en Bluetooth.'
    pl['NSLocationWhenInUseUsageDescription'] = 'BikeNav utilise ta position pour placer le départ de l\'itinéraire.'
    pl['LSSupportsOpeningDocumentsInPlace'] = False
    # version affichée de l'appli (Réglages iOS, AltStore) : celle de package.json
    if VERSION:
        pl['CFBundleShortVersionString'] = VERSION

    docs = [d for d in pl.get('CFBundleDocumentTypes', [])
            if UTI_GPX not in d.get('LSItemContentTypes', [])]
    docs.append(DOC_GPX)
    pl['CFBundleDocumentTypes'] = docs

    types = [t for t in pl.get('UTImportedTypeDeclarations', [])
             if t.get('UTTypeIdentifier') != UTI_GPX]
    types.append(TYPE_GPX)
    pl['UTImportedTypeDeclarations'] = types

    with open(chemin, 'wb') as f:
        plistlib.dump(pl, f, sort_keys=False)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('usage : ajuster_info_plist.py <Info.plist>')
    ajuster(sys.argv[1])
    print('Info.plist complété :', sys.argv[1])
