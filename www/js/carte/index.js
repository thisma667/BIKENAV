// BikeNav — carte compacte BNCARTE1 : point d'entrée (portage de tools/carte).
// Modules ES sans dépendance (navigateur, WKWebView, Web Worker, Node 20+),
// sans accès réseau ni fichier. Sortie identique octet pour octet à
// construire_carte.py.

import { construireCarte, resumer } from "./construire.js";
import * as osm from "./osmbrut.js";

export { Carte, decoderTuile, COUCHES } from "./format.js";
export { analyserReponse, lireGpxComplet } from "./osmbrut.js";
export { resumer };

/**
 * Construit la carte.
 * gpx : [[lat, lon], ...] (comme lireGpx) ; bruts : liste de réponses
 * Overpass décodées ({elements:[...]}), de listes d'éléments déjà normalisés
 * (tronçons du cache tNNN.json.gz) ou de documents « bikenav-osm-brut » ;
 * couloir : demi-largeur (m) ; tuile : côté (m, puissance de 2) ;
 * nom : nom du parcours (défaut : gpx.nom s'il existe, sinon « Parcours »).
 * Renvoie { octets: Uint8Array, resume } ; resume = ce qu'écrirait
 * ecrire_resume (taille, tuiles, rdpt, points, somme, passages, texte).
 */
export function construire({ gpx, bruts, couloir = 1000, tuile = 512, nom } = {}) {
  const n = nom !== undefined ? nom : (gpx && typeof gpx.nom === "string" ? gpx.nom : "Parcours");
  const { octets, res } = construireCarte(gpx, bruts, { couloirM: couloir, T: tuile, nom: n });
  const resume = resumer(octets);
  resume.stats = res.stats;
  resume.troncons = res.troncons.length;
  return { octets, resume };
}

/** Points [[lat, lon], ...] d'un texte GPX (propriété non énumérable `nom`). */
export function lireGpx(texte) {
  return osm.lireGpx(texte);
}

/**
 * Textes des requêtes Overpass, un par tronçon, comme telecharger_osm.py :
 * tracé simplifié à max(10, couloir/20) m, tronçons de `troncon` m.
 */
export function requetesOverpass(gpx, couloir = 1000, { troncon = 25000.0, couches = osm.COUCHES_DEFAUT } = {}) {
  const simp = osm.simplifierLatlon(gpx, Math.max(10.0, couloir / 20));
  return osm.decouperTroncons(simp, troncon).map((t) => osm.requeteOverpass(t, couloir, couches));
}
