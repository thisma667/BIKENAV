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

export function versGpx(nom, coords) {
  const esc = s => s.replace(/[<&>"]/g, c => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
  const pts = coords.map(c => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${c[2] != null ? `<ele>${c[2]}</ele>` : ''}</trkpt>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="BikeNav Compagnon (BRouter)" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${esc(nom)}</name><trkseg>\n${pts}\n</trkseg></trk>\n</gpx>\n`;
}

export function lireGpx(texte) {
  const doc = new DOMParser().parseFromString(texte, 'application/xml');
  const nom = doc.querySelector('trk > name, metadata > name, rte > name')?.textContent?.trim() || '';
  const pts = [...doc.querySelectorAll('trkpt, rtept')].map(p => {
    const e = p.querySelector('ele');
    const c = [+p.getAttribute('lon'), +p.getAttribute('lat')];
    if (e) c.push(+e.textContent); return c;
  }).filter(c => isFinite(c[0]) && isFinite(c[1]));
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
