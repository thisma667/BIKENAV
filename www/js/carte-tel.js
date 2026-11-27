// Carte du compteur fabriquée sur le téléphone : données OpenStreetMap demandées à
// Overpass autour du parcours (même requête que l'outil du Mac), puis construction du
// .bncarte dans un Worker (même code que l'outil du Mac, porté en JS, sortie identique).
// Les cartes construites sont gardées sur le téléphone (IndexedDB) pour un nouvel envoi
// sans réseau.
import { requetesOverpass, lireGpx } from './carte/index.js';

const SERVEURS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const COULOIR = 1000;   // m de part et d'autre du parcours, comme l'outil du Mac

// ---------- cache IndexedDB ----------
function base() {
  return new Promise((ok, ko) => {
    const r = indexedDB.open('bikenav', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('cartes');
    r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
  });
}
async function lireCache(cle) {
  try { const db = await base(); return await new Promise(ok => { const q = db.transaction('cartes').objectStore('cartes').get(cle); q.onsuccess = () => ok(q.result || null); q.onerror = () => ok(null); }); }
  catch { return null; }
}
async function ecrireCache(cle, octets) {
  try { const db = await base(); db.transaction('cartes', 'readwrite').objectStore('cartes').put(octets, cle); } catch { /* cache facultatif */ }
}
export async function oublier(cle) {
  try { const db = await base(); db.transaction('cartes', 'readwrite').objectStore('cartes').delete(cle); } catch { /* */ }
}

// ---------- Overpass ----------
const pause = ms => new Promise(r => setTimeout(r, ms));
async function interroger(requete, signal, surEssai) {
  let derniere = null, attente = 5000;
  for (let n = 0; n < 4; n++) {
    const url = SERVEURS[n % SERVEURS.length];
    surEssai?.(n, new URL(url).host);
    try {
      const r = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: requete }), signal });
      if (r.status === 429 || r.status === 504) throw new Error('serveur saturé (' + r.status + ')');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const json = await r.json();
      if (!(json.elements || []).some(e => e.type === 'way')) throw new Error('réponse vide' + (json.remark ? ' : ' + json.remark.slice(0, 80) : ''));
      return json;
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      derniere = /fetch|load failed|network/i.test(e.message) ? 'serveur injoignable' : e.message;
    }
    if (n < 3) { await pause(attente); attente = Math.min(attente * 2, 30000); }
  }
  throw new Error('Données de carte indisponibles : ' + derniere);
}

// gpx : [[lat, lon], …] ; surEtape({ etape, k, n, texte })
export async function fabriquerCarte(gpx, { nom = 'Parcours', cle = null, signal, surEtape } = {}) {   // nom : celui du GPX (en-tête de la carte)
  if (cle) { const c = await lireCache(cle); if (c) { surEtape?.({ etape: 'cache', texte: 'Carte déjà construite sur le téléphone' }); return { octets: c, cache: true }; } }
  const reqs = requetesOverpass(gpx, COULOIR), bruts = [];
  for (let k = 0; k < reqs.length; k++) {
    surEtape?.({ etape: 'osm', k: k + 1, n: reqs.length, texte: `Données de la carte : morceau ${k + 1} sur ${reqs.length}` });
    bruts.push(await interroger(reqs[k], signal, (essai, hote) => essai && surEtape?.({ etape: 'osm', k: k + 1, n: reqs.length, texte: `Données de la carte : morceau ${k + 1} sur ${reqs.length} (nouvel essai, ${hote})` })));
  }
  surEtape?.({ etape: 'construction', texte: 'Construction de la carte' });
  const res = await new Promise((ok, ko) => {
    const w = new Worker(new URL('./carte-worker.js', import.meta.url), { type: 'module' });
    w.onmessage = e => { w.terminate(); e.data.ok ? ok(e.data) : ko(new Error(e.data.erreur)); };
    w.onerror = e => { w.terminate(); ko(new Error(e.message || 'construction impossible')); };
    signal?.addEventListener('abort', () => { w.terminate(); ko(new DOMException('annulé', 'AbortError')); });
    w.postMessage({ gpx, bruts, couloir: COULOIR, nom });
  });
  if (cle) ecrireCache(cle, res.octets);
  return { octets: res.octets, resume: res.resume, ms: res.ms, cache: false };
}

// Depuis le texte GPX lui-même : points et nom lus exactement comme l'outil du Mac
export function fabriquerCarteGpx(texte, opts = {}) {
  const gpx = lireGpx(texte);
  return fabriquerCarte([...gpx], { ...opts, nom: gpx.nom || opts.nom || 'Parcours' });
}
