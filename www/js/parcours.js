// Parcours enregistrés sur le téléphone (tracés dans l'appli ou GPX importés) et
// outils communs : GPX, revêtements et types de voie d'après BRouter.
// Règle des chiffres : distance, dénivelé et durée viennent de BRouter tels quels ;
// un GPX importé n'a pas de chiffres (ils restent ceux de Komoot / Strava).

const CLE = 'bikenav.parcours';

export const SPORTS = {
  route:  { nom: 'Vélo de route', court: 'Route',  ico: 'i-s-route',  profil: 'fastbike', calme: 'fastbike-lowtraffic' },
  gravel: { nom: 'Gravel',        court: 'Gravel', ico: 'i-s-gravel', profil: 'gravel',   calme: 'gravel' },
  vtt:    { nom: 'VTT',           court: 'VTT',    ico: 'i-s-vtt',    profil: 'mtb',      calme: 'mtb' },
  velo:   { nom: 'Vélo',          court: 'Vélo',   ico: 'i-s-velo',   profil: 'trekking', calme: 'safety' },
};

export function liste() {
  try { return JSON.parse(localStorage.getItem(CLE) || '[]'); } catch { return []; }
}
function ecrire(l) {
  try { localStorage.setItem(CLE, JSON.stringify(l)); return true; } catch { return false; }
}
export function enregistrer(p) {
  const l = liste().filter(x => x.id !== p.id);
  l.unshift({ ...p, maj: Date.now() });
  return ecrire(l);
}
export function supprimer(id) { return ecrire(liste().filter(x => x.id !== id)); }
export function marquerEnvoye(id) {
  const l = liste(); const p = l.find(x => x.id === id);
  if (p) { p.envoye = Date.now(); ecrire(l); }
}
// Parcours du projet livrés avec l'appli (www/parcours/manifest.json) : ajoutés à
// « Mes parcours » au premier lancement, puis tenus à jour (chiffres Komoot du manifeste).
export async function synchroniserProjet() {
  let m;
  try { m = await (await fetch('parcours/manifest.json', { cache: 'no-cache' })).json(); } catch { return false; }
  // préparer d'abord (réseau), puis relire la liste juste avant d'écrire : une action faite
  // pendant le téléchargement (import, enregistrement) n'est jamais écrasée
  const prets = [];
  for (const q of m.parcours || []) {
    const ex = liste().find(x => x.id === q.id);
    if (ex && ex.version === m.version) continue;
    let coords = ex?.coords;
    if (!coords) { try { coords = alleger(lireGpx(await (await fetch(q.gpx)).text()).coords); } catch { continue; } }
    prets.push({ q, coords });
  }
  if (!prets.length) return false;
  const l = liste();
  for (const { q, coords } of prets) {
    const i = l.findIndex(x => x.id === q.id), ex = i >= 0 ? l[i] : null;
    const p = { ...(ex || { cree: Date.now() }), source: 'projet', nom: q.nom, sport: q.sport, gpx: q.gpx, carte: q.carte,
      longueur: q.longueur, dplus: ex?.dplus ?? q.dplus, sourceChiffres: q.source_chiffres, version: m.version, id: q.id, coords };
    if (i >= 0) l[i] = p; else l.push(p);
  }
  ecrire(l);
  return true;
}

export const nouvelId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

// Allège un tracé pour le stockage : garde un point tous les ~10 m au plus.
export function alleger(coords) {
  const out = [coords[0]];
  for (let i = 1; i < coords.length - 1; i++) {
    const a = out[out.length - 1], c = coords[i];
    const k = Math.cos(c[1] * Math.PI / 180);
    if (Math.hypot((c[0] - a[0]) * k, c[1] - a[1]) * 111320 >= 10) out.push(c);
  }
  out.push(coords[coords.length - 1]);
  return out.map(c => c.length > 2 ? [+c[0].toFixed(6), +c[1].toFixed(6), Math.round(c[2])] : [+c[0].toFixed(6), +c[1].toFixed(6)]);
}

// Échappe un texte venu de l'extérieur (nom de GPX, saisie, service) avant de l'insérer en HTML ou en XML
export const esc = s => String(s ?? '').replace(/[<&>"']/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function versGpx(nom, coords, createur = 'BikeNav Compagnon (BRouter)') {
  const pts = coords.map(c => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${c[2] != null ? `<ele>${c[2]}</ele>` : ''}</trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="${esc(createur)}" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${esc(nom)}</name><trkseg>\n${pts}\n</trkseg></trk>\n</gpx>\n`;
}

// D+ de la source du parcours glissé dans le GPX envoyé au compteur (firmware 0.9.0 :
// élément de nom local « denivele_m » dans <metadata><extensions>). Les points ne
// changent pas : la carte du compteur reste celle construite sur le GPX d'origine.
export const NS_BIKENAV = 'https://thisma667.github.io/BIKENAV/gpx/1';
export function avecDenivele(texte, dplus) {
  if (dplus == null || !(dplus >= 0)) return texte;
  const el = `<bikenav:denivele_m xmlns:bikenav="${NS_BIKENAV}">${Math.round(dplus)}</bikenav:denivele_m>`;
  texte = texte.replace(/<(\w+:)?denivele_m\b[^>]*>[^<]*<\/(\w+:)?denivele_m>/g, '');   // ancienne valeur
  const meta = texte.match(/<(\w+:)?metadata\b[^>]*>/);
  if (meta) {
    const fin = texte.search(/<\/(\w+:)?metadata>/);
    const ext = texte.slice(meta.index, fin).search(/<(\w+:)?extensions\b[^>]*>/);
    if (ext >= 0) {
      const o = meta.index + ext, f = texte.indexOf('>', o) + 1;
      return texte.slice(0, f) + el + texte.slice(f);
    }
    return texte.slice(0, fin) + `<extensions>${el}</extensions>` + texte.slice(fin);
  }
  const g = texte.match(/<(\w+:)?gpx\b[^>]*>/);
  if (!g) return texte;
  const f = g.index + g[0].length;
  return texte.slice(0, f) + `<metadata><extensions>${el}</extensions></metadata>` + texte.slice(f);
}

export function lireGpx(texte) {
  const doc = new DOMParser().parseFromString(texte, 'application/xml');
  const nom = doc.querySelector('trk > name, metadata > name, rte > name')?.textContent?.trim() || '';
  const pts = [...doc.querySelectorAll('trkpt, rtept')].map(p => {
    const e = p.querySelector('ele');
    const c = [+p.getAttribute('lon'), +p.getAttribute('lat')];
    if (e) c.push(+e.textContent); return c;
  }).filter(c => isFinite(c[0]) && isFinite(c[1]) && Math.abs(c[1]) <= 90 && Math.abs(c[0]) <= 180);
  return { nom, coords: pts };
}

// Revêtements et types de voie : somme des longueurs de segments renvoyées par BRouter
// (champ « Distance » de ses messages), regroupées par catégorie lisible.
const SURF = [
  ['Asphalte', /^(asphalt|paved|concrete|concrete:.*|chipseal)$/],
  ['Pavés', /^(sett|paving_stones|cobblestone|unhewn_cobblestone|cobblestone:flattened)$/],
  ['Stabilisé / gravier', /^(compacted|fine_gravel|gravel|pebblestone|unpaved)$/],
  ['Terre / herbe', /^(ground|dirt|earth|grass|mud|sand|woodchips)$/],
];
const VOIE = [
  ['Piste cyclable', t => t.highway === 'cycleway' || (t.highway === 'path' && t.bicycle === 'designated')],
  ['Grande route', t => /^(trunk|primary)(_link)?$/.test(t.highway)],
  ['Route secondaire', t => /^(secondary|tertiary)(_link)?$/.test(t.highway)],
  ['Petite route', t => /^(unclassified|residential|living_street|service|road)$/.test(t.highway)],
  ['Chemin', t => /^(track|path|bridleway|footway|pedestrian|steps)$/.test(t.highway)],
];
export function repartition(messages) {
  const surf = new Map(), voie = new Map();
  if (!Array.isArray(messages) || messages.length < 2) return null;
  const h = messages[0], iT = h.indexOf('WayTags'), iD = h.indexOf('Distance');
  for (const r of messages.slice(1)) {
    const d = +r[iD] || 0;
    const t = Object.fromEntries(String(r[iT] || '').split(' ').filter(x => x.includes('=')).map(x => x.split('=')));
    const s = (SURF.find(([, re]) => re.test(t.surface || '')) || ['Non renseigné'])[0];
    const v = (VOIE.find(([, f]) => f(t)) || ['Autre'])[0];
    surf.set(s, (surf.get(s) || 0) + d); voie.set(v, (voie.get(v) || 0) + d);
  }
  const trier = m => [...m].sort((a, b) => b[1] - a[1]);
  return { surfaces: trier(surf), voies: trier(voie) };
}

export const km = m => m < 100 ? Math.round(m) + ' m' : (m / 1000).toFixed(m < 100000 ? 1 : 0).replace('.', ',') + ' km';
// Longueur géométrique d'un tracé GPX (haversine, rayon moyen) : méthode retenue pour les
// distances des GPX (contexte-velo : « exactes, fiables »). Le D+ ne se recalcule pas.
export function longueurGpx(coords) {
  const R = 6371008.8, r = Math.PI / 180; let L = 0;
  for (let i = 1; i < coords.length; i++) {
    const [lo1, la1] = coords[i - 1], [lo2, la2] = coords[i];
    const a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
    L += 2 * R * Math.asin(Math.sqrt(a));
  }
  return L;
}
// Points de passage tous les `pas` m le long du tracé, pour que BRouter le suive
export function jalons(coords, pas = 1500) {
  const out = [coords[0]]; let acc = 0;
  for (let i = 1; i < coords.length; i++) {
    acc += longueurGpx([coords[i - 1], coords[i]]);
    if (acc >= pas) { out.push(coords[i]); acc = 0; }
  }
  if (out.at(-1) !== coords.at(-1)) out.push(coords.at(-1));
  return out;
}
export const metres = m => Math.round(m).toLocaleString('fr-FR') + ' m';
export const pourcent = (x, tot) => { const p = 100 * x / tot; return p > 0 && p < 1 ? '< 1 %' : Math.round(p) + ' %'; };
export const duree = s => { const h = Math.floor(s / 3600), m = Math.round((s % 3600) / 60); return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`; };

// Petite vignette SVG de la forme du parcours : trait fin, départ (anneau) et arrivée (point)
export function vignette(coords, cls = 'apercu') {
  if (!coords || coords.length < 2) return `<span class="${cls} vide" aria-hidden="true"></span>`;
  const pas = Math.max(1, Math.floor(coords.length / 160)), p = coords.filter((_, i) => i % pas === 0 || i === coords.length - 1);
  const k = Math.cos(p[0][1] * Math.PI / 180), xs = p.map(q => q[0] * k), ys = p.map(q => -q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), e = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  const ox = (1 - (Math.max(...xs) - x0) / e) * 12, oy = (1 - (Math.max(...ys) - y0) / e) * 12;
  const X = i => (4 + ox + 24 * (xs[i] - x0) / e).toFixed(1), Y = i => (4 + oy + 24 * (ys[i] - y0) / e).toFixed(1);
  const d = p.map((_, i) => `${i ? 'L' : 'M'}${X(i)} ${Y(i)}`).join('');
  const n = p.length - 1, boucle = Math.hypot(xs[0] - xs[n], ys[0] - ys[n]) < e * .04;
  return `<span class="${cls}" aria-hidden="true"><svg viewBox="0 0 32 32"><path pathLength="1" d="${d}"/>` +
    (boucle ? '' : `<circle class="v-fin" cx="${X(n)}" cy="${Y(n)}" r="1.9"/>`) + `<circle class="v-dep" cx="${X(0)}" cy="${Y(0)}" r="1.9"/></svg></span>`;
}

// Parcours plus long que la mémoire du compteur (6 144 points ; choix de l'utilisateur du
// 27/11 : « l'appli simplifie le tracé ») : Douglas-Peucker sur le plan local, tolérance
// cherchée par dichotomie jusqu'à passer sous max points. Altitudes gardées.
// Renvoie null si rien à faire, sinon { texte, avant, apres, ecart } (écart en m).
export const MAX_POINTS_COMPTEUR = 6000;
function dpGarder(xy, eps) {
  const n = xy.length, garde = new Uint8Array(n), pile = [[0, n - 1]];
  garde[0] = garde[n - 1] = 1;
  while (pile.length) {
    const [a, b] = pile.pop();
    let dmax = -1, k = -1;
    const [ax, ay] = xy[a], [bx, by] = xy[b], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i];
      let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = ax + t * dx - px, ey = ay + t * dy - py, d = ex * ex + ey * ey;
      if (d > dmax) { dmax = d; k = i; }
    }
    if (k > 0 && dmax > eps * eps) { garde[k] = 1; pile.push([a, k], [k, b]); }
  }
  return garde;
}
export function simplifierCoords(coords, max = MAX_POINTS_COMPTEUR) {
  if (coords.length <= max) return null;
  const k = Math.cos(coords[0][1] * Math.PI / 180) * 111320;
  const xy = coords.map(c => [c[0] * k, c[1] * 111320]);
  let bas = 0, haut = 1, garde = null;
  while (true) {   // borne haute : doubler jusqu'à passer sous max
    garde = dpGarder(xy, haut);
    if (garde.reduce((x, v) => x + v, 0) <= max || haut > 5000) break;
    bas = haut; haut *= 2;
  }
  for (let i = 0; i < 14; i++) {   // dichotomie : la plus petite tolérance qui passe
    const m = (bas + haut) / 2, g = dpGarder(xy, m);
    if (g.reduce((x, v) => x + v, 0) <= max) { haut = m; garde = g; } else bas = m;
  }
  return { coords: coords.filter((_, i) => garde[i]), ecart: haut };
}
export function simplifierGpx(texte, nom) {
  const g = lireGpx(texte), r = simplifierCoords(g.coords);
  if (!r) return null;
  return { texte: versGpx(g.nom || nom, r.coords, 'BikeNav Compagnon (tracé simplifié)'), avant: g.coords.length, apres: r.coords.length, ecart: r.ecart };
}
