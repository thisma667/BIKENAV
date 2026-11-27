// Tracer un itinéraire, plein écran, à la manière de Komoot.
// Carte : MapLibre GL JS (chargée à la première ouverture) sur OpenFreeMap ou Maptoolkit.
// Calcul : BRouter (types de vélo : route, gravel, VTT, vélo). Recherche : Photon (Komoot).
// Chiffres affichés : ceux de BRouter, jamais recalculés par l'appli.
import * as P from './parcours.js';

const $ = id => document.getElementById(id);
const calme = matchMedia('(prefers-reduced-motion: reduce)');
const paysage = matchMedia('(orientation: landscape) and (max-height: 600px)');
const BROUTER = 'https://brouter.de/brouter';
const PHOTON = 'https://photon.komoot.io';
const FONDS = {
  maptoolkit: () => 'https://styles.maptoolkit.org/summer.json',      // détaillée (choix du 26/11), par défaut
  openfreemap: () => 'https://tiles.openfreemap.org/styles/liberty',
};
const memo = { get: k => { try { return localStorage.getItem('bikenav.' + k); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('bikenav.' + k, v); } catch { /* stockage indisponible */ } } };

let opts = {}, map = null, pret = null;
const E = {   // état de l'écran
  id: null, source: 'trace', sport: 'route', calme: false, nom: '', nomAuto: true,
  pts: [],          // [{ ll:[lon,lat], nom }]
  trace: null,      // { coords, longueur, dplus, duree, rep }
};
let reperes = [], requete = null;

// ---------- chargement de MapLibre (une seule fois) ----------
export function chargerMapLibre() {
  if (window.maplibregl) return Promise.resolve();
  return new Promise((ok, ko) => {
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/maplibre-gl.css'; document.head.append(l);
    const s = document.createElement('script'); s.src = 'vendor/maplibre-gl.js'; s.onload = ok;
    s.onerror = () => ko(new Error('carte indisponible')); document.head.append(s);
  });
}

function couleur(v) { return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }

function ajouterCouches() {
  if (!map.getSource('trace')) map.addSource('trace', { type: 'geojson', data: geo() });
  if (!map.getLayer('trace-bord')) map.addLayer({ id: 'trace-bord', type: 'line', source: 'trace', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-opacity': .92, 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3.5, 14, 6.5] } });
  if (!map.getLayer('trace')) map.addLayer({ id: 'trace', type: 'line', source: 'trace', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': couleur('--trace') || '#22357e', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 1.8, 14, 3.6] } });
}
const geo = () => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: E.trace ? E.trace.coords.map(c => [c[0], c[1]]) : [] } });

async function preparer() {
  await chargerMapLibre();
  const fond = memo.get('fond') in FONDS ? memo.get('fond') : 'maptoolkit';
  majFonds(fond);
  map = new maplibregl.Map({
    container: 't-carte', style: FONDS[fond](), center: [3.86, 50.14], zoom: 10.2,
    attributionControl: false, dragRotate: false, pitchWithRotate: false,
  });
  // crédits toujours visibles en bas à droite, logo Maptoolkit en bas à gauche (conditions de
  // Maptoolkit, choix du 27/11) ; décalés au-dessus de la fiche (ou à gauche du panneau en paysage)
  map.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
  logoFond(fond);
  const fiche = $('t-fiche'), carte = $('t-carte');
  const decaler = () => {
    const c = carte.getBoundingClientRect(), f = fiche.getBoundingClientRect();
    const pleine = f.width >= c.width - 2;   // portrait : la fiche couvre le bas de la carte
    carte.style.setProperty('--att-b', pleine ? Math.max(0, c.bottom - f.top) + 'px' : '0px');
    carte.style.setProperty('--att-r', pleine ? '0px' : Math.max(0, c.right - f.left) + 'px');
  };
  new ResizeObserver(decaler).observe(fiche); addEventListener('resize', decaler); decaler();
  map.touchZoomRotate.disableRotation();
  map.on('style.load', ajouterCouches);
  map.on('click', e => { if (E.source === 'trace') ajouterPoint([e.lngLat.lng, e.lngLat.lat]); });
  await new Promise(r => map.once('load', r));
}

let logo = null;
async function logoFond(fond) {
  if (fond === 'maptoolkit' && !logo) {
    const { MaptoolkitLogoControl } = await import('../vendor/maptoolkit-logo.js');
    logo = new MaptoolkitLogoControl({ position: 'bottom-left' }); map.addControl(logo);
  } else if (fond !== 'maptoolkit' && logo) { map.removeControl(logo); logo = null; }
}

// ---------- ouverture / fermeture ----------
export function init(o) { opts = o; brancher(); }

export async function ouvrir(p = null, depart = null) {   // depart : « lon,lat;lon,lat » (adresse ?pts=)
  const t = $('tracer'); t.hidden = false; document.body.classList.add('trace-ouvert');
  requestAnimationFrame(() => t.classList.add('vu'));
  pret ??= preparer().catch(e => { aide(e.message + ' : vérifie la connexion.', true); throw e; });
  Object.assign(E, { id: null, source: 'trace', nom: '', nomAuto: true, pts: [], trace: null });
  E.sport = p?.sport in P.SPORTS ? p.sport : (memo.get('sport') in P.SPORTS ? memo.get('sport') : 'route');
  E.calme = p ? !!p.calme : memo.get('calme') === '1';
  if (p) {
    Object.assign(E, { id: p.id, source: p.source, nom: p.nom, nomAuto: false, pts: (p.pts || []).map(x => ({ ...x })) });
    E.trace = p.coords ? { coords: p.coords, longueur: p.longueur, dplus: p.dplus, duree: p.duree, rep: p.rep } : null;
  }
  $('t-nom').value = E.nom; $('t-calme').checked = E.calme;
  $('t-suppr').hidden = !E.id || E.source === 'projet';
  t.classList.toggle('gpx', E.source === 'gpx' || E.source === 'projet');
  majSports(); deplier(false);
  try { await pret; } catch { return; }
  map.resize();
  majReperes(); dessiner(); majFiche();
  if (E.trace) cadrer(false);
  $('t-dplus-saisi').value = p?.dplus ?? '';
  if (p && (p.source === 'gpx' || p.source === 'projet') && !p.rep) suivre(p);
  if (depart && !p) {
    for (const s of depart.split(';')) { const ll = s.split(',').map(Number); if (ll.length === 2 && ll.every(isFinite)) { E.pts.push({ ll, nom: null }); } }
    E.pts.forEach(nommer); await calculer(); cadrer(false);
  }
}

function fermer() {
  const t = $('tracer'); t.classList.remove('vu'); document.body.classList.remove('trace-ouvert');
  setTimeout(() => { t.hidden = true; }, calme.matches ? 0 : 280);
  $('t-res').hidden = true; opts.surFermeture?.();
}

// ---------- étapes ----------
function ajouterPoint(ll, nom = null) {
  E.pts.push({ ll, nom }); if (!nom) nommer(E.pts[E.pts.length - 1]);
  calculer();
}
const estBoucle = () => E.pts.length > 2 && E.pts.at(-1).ll[0] === E.pts[0].ll[0] && E.pts.at(-1).ll[1] === E.pts[0].ll[1];

// Nom d'une étape : géocodage inverse Photon, une requête par seconde au plus
let fileNoms = Promise.resolve();
function nommer(pt) {
  fileNoms = fileNoms.then(async () => {
    if (!E.pts.includes(pt) || pt.nom) return;
    try {
      const r = await fetch(`${PHOTON}/reverse?lon=${pt.ll[0]}&lat=${pt.ll[1]}&lang=fr&limit=1`);
      const p = (await r.json()).features?.[0]?.properties;
      pt.nom = p ? (p.city || p.town || p.village || p.name || p.locality || p.county || '').trim() || null : null;
      for (const q of E.pts) if (!q.nom && q.ll[0] === pt.ll[0] && q.ll[1] === pt.ll[1]) q.nom = pt.nom;
      majEtapes(); nomAuto();
    } catch { /* hors ligne : l'étape reste numérotée */ }
    await new Promise(r => setTimeout(r, 1000));
  });
}

function nomAuto() {
  if (!E.nomAuto || E.source !== 'trace' || E.pts.length < 2) return;
  const a = E.pts[0].nom, b = E.pts.at(-1).nom;
  const mil = E.pts.slice(1, -1).map(p => p.nom).find(n => n && n !== a);
  E.nom = estBoucle() ? (a ? `Boucle depuis ${a}${mil ? ' par ' + mil : ''}` : 'Boucle') : (a && b ? `${a} → ${b}` : '');
  $('t-nom').value = E.nom;
}

function majReperes() {
  reperes.forEach(m => m.remove()); reperes = [];
  if (!map || E.source !== 'trace') return;
  E.pts.forEach((p, i) => {
    if (i && i === E.pts.length - 1 && estBoucle()) return;
    const el = document.createElement('button');
    const fin = i === E.pts.length - 1 && i > 0;
    el.className = 'repere' + (i === 0 ? ' depart' : fin ? ' arrivee' : '');
    el.innerHTML = `<i>${i === 0 ? (estBoucle() ? '↺' : 'D') : fin ? 'A' : i}</i>`;
    el.setAttribute('aria-label', (i === 0 ? 'Départ' : fin ? 'Arrivée' : 'Étape ' + i) + (p.nom ? ' : ' + p.nom : ''));
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(p.ll).addTo(map);
    m.on('dragend', () => {
      const q = m.getLngLat(), boucle = estBoucle();
      p.ll = [q.lng, q.lat]; p.nom = null; if (i === 0 && boucle) E.pts[E.pts.length - 1] = { ll: p.ll, nom: null };
      nommer(p); calculer();
    });
    reperes.push(m);
  });
}

function majEtapes() {
  const ol = $('t-etapes');
  ol.innerHTML = E.pts.map((p, i) => {
    const fin = i === E.pts.length - 1 && i > 0, rol = i === 0 ? 'Départ' : fin ? (estBoucle() ? 'Retour au départ' : 'Arrivée') : 'Étape ' + i;
    return `<li><span class="t-pastille${i === 0 ? ' depart' : fin ? ' arrivee' : ''}">${i === 0 ? 'D' : fin ? 'A' : i}</span><span>${p.nom ? P.esc(p.nom) : 'Point sur la carte'}<small>${rol}</small></span>` +
      (E.source === 'trace' ? `<button data-suppr="${i}" aria-label="Retirer : ${rol}${p.nom ? ', ' + P.esc(p.nom) : ''}"><svg><use href="#i-x"/></svg></button>` : '') + '</li>';
  }).join('') || '<li class="vide">Touche la carte ou cherche un lieu pour poser le départ.</li>';
}

// ---------- calcul BRouter ----------
async function calculer() {
  majReperes(); majFiche(); nomAuto();
  if (E.pts.length < 2) { E.trace = null; dessiner(); majFiche(); return; }
  requete?.abort(); const ctrl = requete = new AbortController();
  $('t-fiche').classList.add('calcul');
  const s = P.SPORTS[E.sport], profil = E.calme ? s.calme : s.profil;
  const ll = E.pts.map(p => p.ll[0].toFixed(6) + ',' + p.ll[1].toFixed(6)).join('|');
  try {
    const r = await fetch(`${BROUTER}?lonlats=${ll}&profile=${profil}&alternativeidx=0&format=geojson`, { signal: ctrl.signal });
    if (!r.ok) throw new Error((await r.text()).trim().slice(0, 90) || 'HTTP ' + r.status);
    const f = (await r.json()).features[0], pr = f.properties;
    E.trace = { coords: f.geometry.coordinates, longueur: +pr['track-length'], dplus: +pr['filtered ascend'], duree: +pr['total-time'], rep: P.repartition(pr.messages) };
    dessiner();
  } catch (e) {
    if (e.name === 'AbortError') return;
    E.trace = null; dessiner();
    aide(navigator.onLine === false ? 'Pas de réseau : le calcul d\'itinéraire demande une connexion.'
      : /not mapped|position/i.test(e.message) ? 'Ce point est trop loin d\'une route. Déplace-le sur une route ou un chemin.'
      : 'Itinéraire impossible : ' + e.message, true);
    return;
  } finally { if (requete === ctrl) $('t-fiche').classList.remove('calcul'); }
  majFiche();
}

// ---------- GPX importé : revêtements et types de voie par BRouter, en suivant le tracé ----------
async function suivre(p) {
  const pts = P.jalons(p.coords, 1000).map(c => c[0].toFixed(6) + ',' + c[1].toFixed(6)).join('|');
  $('t-fiche').classList.add('calcul');
  try {
    const r = await fetch(`${BROUTER}?lonlats=${pts}&profile=${P.SPORTS[p.sport || 'route'].profil}&alternativeidx=0&format=geojson`);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const brut = P.repartition((await r.json()).features[0].properties.messages);
    // BRouter ne colle pas toujours au GPX (détours de quelques %) : on garde ses proportions,
    // ramenées à la longueur du GPX pour que les km s'additionnent à la distance affichée
    const tot = brut ? brut.surfaces.reduce((x, e) => x + e[1], 0) : 0, k = tot && p.longueur ? p.longueur / tot : 1;
    const rep = brut && { surfaces: brut.surfaces.map(([n, m]) => [n, m * k]), voies: brut.voies.map(([n, m]) => [n, m * k]), approche: true };
    if (E.id !== p.id || !E.trace) return;
    E.trace.rep = rep; repartitions();
    const l = P.liste(), q = l.find(x => x.id === p.id); if (q) { q.rep = rep; P.enregistrer(q); }
  } catch { /* hors ligne : on réessaiera à la prochaine ouverture */ }
  finally { $('t-fiche').classList.remove('calcul'); }
}

// ---------- affichage ----------
function aide(t, err) { const a = $('t-aide'); a.textContent = t; a.classList.toggle('err', !!err); }

function poser(el, v) {
  if (el.textContent === v) return;
  el.classList.remove('neuf'); void el.offsetWidth; el.classList.add('neuf'); el.textContent = v;
}

function majFiche() {
  const tr = E.trace, gpx = E.source === 'gpx' || E.source === 'projet', projet = E.source === 'projet';
  poser($('t-dist'), tr && tr.longueur ? P.km(tr.longueur) : '—');
  poser($('t-dplus'), tr && tr.dplus != null ? P.metres(tr.dplus) : '—');
  poser($('t-duree'), tr && !gpx && tr.duree ? '≈ ' + P.duree(tr.duree) : '—');
  $('t-annuler').disabled = !E.pts.length || gpx;
  for (const id of ['t-boucle', 't-aller', 't-inverser']) $(id).disabled = E.pts.length < 2 || gpx;
  $('t-enreg').disabled = !tr; $('t-enreg').hidden = E.source === 'projet'; $('t-envoyer').disabled = !tr; $('t-gpx').disabled = !tr;
  $('t-fiche').classList.toggle('sans-trace', !tr);
  if (!$('t-aide').classList.contains('err') || tr) {
    aide(projet ? 'Parcours du projet : distance et dénivelé relevés dans Komoot' + (tr?.dplus == null ? ' (D+ à saisir dans le détail).' : '.')
      : gpx ? 'GPX importé : distance mesurée sur le tracé du GPX' + (tr?.dplus == null ? ' ; D+ de Komoot à saisir dans le détail.' : ' ; D+ saisi depuis Komoot.')
      : !E.pts.length ? 'Touche la carte ou cherche un lieu pour poser le départ.'
      : E.pts.length === 1 ? 'Départ posé. Touche la carte pour la prochaine étape.'
      : estBoucle() ? 'Boucle fermée. Glisse un repère pour modifier le tracé.'
      : 'Glisse un repère pour modifier le tracé.');
  }
  majEtapes(); profil(); repartitions();
}

function dessiner() {
  map?.getSource('trace')?.setData(geo());
}

function cadrer(anime = true) {
  if (!E.trace || !map) return;
  const b = new maplibregl.LngLatBounds(); E.trace.coords.forEach(c => b.extend([c[0], c[1]]));
  const f = $('t-fiche').getBoundingClientRect(), c = $('t-carte').getBoundingClientRect();
  const pad = paysage.matches ? { top: 30, bottom: 30, left: 40, right: Math.max(40, c.right - f.left + 80) }
    : { top: 30, left: 30, right: 70, bottom: Math.max(30, c.bottom - f.top + 20) };
  if (!c.width || !c.height) return;   // écran pas encore affiché
  try { map.fitBounds(b, { padding: pad, duration: anime && !calme.matches ? 800 : 0, maxZoom: 15 }); } catch { /* cadrage impossible pour l'instant */ }
}

// Profil d'altitude coloré par la pente (comme Komoot). Altitudes : BRouter ; l'axe
// des distances est recalé sur la distance annoncée par BRouter.
let echelle = null;
function profil() {
  const svg = $('t-alt'), W = 300, H = 72;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const tr = E.trace;
  if (!tr || tr.coords.length < 2 || tr.coords[0].length < 3) { svg.innerHTML = ''; echelle = null; return; }
  const c = tr.coords, d = [0];
  for (let i = 1; i < c.length; i++) {
    const k = Math.cos(c[i][1] * Math.PI / 180);
    d.push(d[i - 1] + Math.hypot((c[i][0] - c[i - 1][0]) * k, c[i][1] - c[i - 1][1]) * 111320);
  }
  const tot = d.at(-1) || 1, L = tr.longueur || tot, km = d.map(v => v / tot * L / 1000);
  const z = c.map(p => p[2]), z0 = Math.min(...z), z1 = Math.max(...z), e = Math.max(z1 - z0, 20);
  const X = i => km[i] / km.at(-1) * W, Y = i => H - 3 - (z[i] - z0) / e * (H - 12);
  // classe de pente sur une fenêtre de ±80 m
  const cls = c.map((_, i) => {
    let a = i, b = i;
    while (a > 0 && d[i] - d[a] < 80) a--;
    while (b < c.length - 1 && d[b] - d[i] < 80) b++;
    const dist = (d[b] - d[a]) || 1, p = (z[b] - z[a]) / dist * 100;
    return p < 3 ? 0 : p < 6 ? 1 : p < 10 ? 2 : 3;
  });
  let h = '', debut = 0;
  for (let i = 1; i <= c.length; i++) {
    if (i === c.length || cls[i] !== cls[debut]) {
      const fin = Math.min(i, c.length - 1), seg = [];
      for (let j = debut; j <= fin; j++) seg.push(`${X(j).toFixed(1)},${Y(j).toFixed(1)}`);
      h += `<polygon class="p${cls[debut]}" points="${X(debut).toFixed(1)},${H} ${seg.join(' ')} ${X(fin).toFixed(1)},${H}"/>`;
      debut = i;
    }
  }
  const ligne = c.map((_, i) => `${X(i).toFixed(1)},${Y(i).toFixed(1)}`).join(' ');
  svg.innerHTML = h + `<polyline class="ligne-alt" points="${ligne}"/><line class="base" x1="0" y1="${H - .5}" x2="${W}" y2="${H - .5}"/>` +
    `<line class="viseur" id="t-viseur" y1="0" y2="${H}" x1="-9" x2="-9"/>`;
  $('t-profil').setAttribute('aria-label', `Profil d'altitude : de ${Math.round(z0)} à ${Math.round(z1)} m`);
  echelle = { km, z, X };
}

let curseur = null;
function viser(ev) {
  if (!echelle) return;
  const zone = $('t-profil'), r = zone.getBoundingClientRect(), x = Math.min(Math.max(ev.clientX - r.left, 0), r.width);
  const cible = x / r.width * echelle.km.at(-1);
  let i = echelle.km.findIndex(v => v >= cible); if (i < 0) i = echelle.km.length - 1;
  const v = $('t-viseur'), sx = echelle.X(i); v.setAttribute('x1', sx); v.setAttribute('x2', sx);
  const b = $('t-bulle'); b.textContent = `km ${echelle.km[i].toFixed(1).replace('.', ',')} · ${Math.round(echelle.z[i])} m`;
  b.style.left = Math.min(Math.max(x, 52), r.width - 52) + 'px'; b.classList.add('vu');
  curseur ??= new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'repere-curseur' }) });
  curseur.setLngLat(E.trace.coords[i]).addTo(map);
}
function finVisee() {
  $('t-bulle').classList.remove('vu'); curseur?.remove();
  const v = $('t-viseur'); if (v) { v.setAttribute('x1', -9); v.setAttribute('x2', -9); }
}

// Revêtements et types de voie : barre empilée + légende chiffrée (sommes BRouter)
const NEUTRES = new Set(['Non renseigné', 'Autre']);
function repartitions() {
  const rep = E.trace?.rep;
  for (const [cle, barre, leg] of [['surfaces', 't-surf', 't-surf-l'], ['voies', 't-voie', 't-voie-l']]) {
    const l = rep?.[cle] || [], tot = l.reduce((s, x) => s + x[1], 0) || 1;
    let k = 0;
    const items = l.map(([n, m]) => ({ n, m, c: NEUTRES.has(n) ? 'cn' : 'cc' + (k++ % 4) }));
    $(barre).innerHTML = items.map(x => `<i class="${x.c}" style="flex-grow:${x.m}" title="${x.n}"></i>`).join('');
    $(leg).innerHTML = items.map(x => `<li><i class="${x.c}"></i><span>${x.n}</span><b>${P.km(x.m)}</b><small>${P.pourcent(x.m, tot)}</small></li>`).join('')
      || '<li class="vide">Disponible pour un itinéraire tracé ici.</li>';
  }
}

function majSports() {
  for (const b of document.querySelectorAll('.t-sports button')) b.setAttribute('aria-checked', String(b.dataset.sport === E.sport));
}
function majFonds(f) {
  for (const b of document.querySelectorAll('.t-fonds button')) b.setAttribute('aria-checked', String(b.dataset.fond === f));
}
function deplier(on) {
  const f = $('t-fiche'); f.dataset.etat = on ? 'deplie' : 'replie';
  $('t-poignee').setAttribute('aria-expanded', String(on));
  $('t-poignee').setAttribute('aria-label', on ? 'Masquer le détail' : 'Afficher le détail');
}

// ---------- recherche de lieux (Photon) ----------
let tQ = 0, dernier = 0, ctrlQ = null;
async function chercher(q) {
  const ul = $('t-res');
  if (q.trim().length < 3) { ul.hidden = true; $('t-q').setAttribute('aria-expanded', 'false'); return; }
  const attente = Math.max(0, 1000 - (Date.now() - dernier));   // une requête par seconde au plus
  await new Promise(r => setTimeout(r, attente)); dernier = Date.now();
  ctrlQ?.abort(); ctrlQ = new AbortController();
  const c = map?.getCenter();
  try {
    const r = await fetch(`${PHOTON}/api/?q=${encodeURIComponent(q)}&lang=fr&limit=6${c ? `&lat=${c.lat.toFixed(4)}&lon=${c.lng.toFixed(4)}` : ''}`, { signal: ctrlQ.signal });
    const f = (await r.json()).features || [];
    ul.innerHTML = f.map((x, i) => {
      const p = x.properties, titre = [p.name, p.housenumber && p.street ? `${p.housenumber} ${p.street}` : p.street].filter(Boolean)[0] || p.city;
      const sous = [p.postcode, p.city !== titre ? p.city : null, p.state].filter(Boolean).join(' ');
      return `<li role="option" data-i="${i}" tabindex="-1"><svg><use href="#i-pin"/></svg><span>${titre ? P.esc(titre) : 'Lieu'}<small>${P.esc(sous)}</small></span></li>`;
    }).join('') || '<li class="vide">Aucun lieu trouvé. Essaie avec le nom de la commune.</li>';
    ul.hidden = false; $('t-q').setAttribute('aria-expanded', 'true');
    ul.onclick = ev => {
      const li = ev.target.closest('[data-i]'); if (!li) return;
      const x = f[+li.dataset.i], ll = x.geometry.coordinates, p = x.properties;
      ul.hidden = true; $('t-q').value = ''; $('t-q').blur();
      map.flyTo({ center: ll, zoom: Math.max(map.getZoom(), 12.5), duration: calme.matches ? 0 : 900 });
      ajouterPoint(ll, p.city || p.name || null);
      opts.toast?.((E.pts.length === 1 ? 'Départ : ' : 'Étape ajoutée : ') + (p.name || p.city || 'lieu'));
    };
  } catch (e) { if (e.name !== 'AbortError') { ul.innerHTML = '<li class="vide">Recherche indisponible pour le moment.</li>'; ul.hidden = false; } }
}

// ---------- branchements ----------
function brancher() {
  $('t-retour').onclick = fermer;
  $('t-poignee').onclick = () => deplier($('t-fiche').dataset.etat !== 'deplie');
  let y0 = null;
  $('t-poignee').addEventListener('pointerdown', e => { y0 = e.clientY; });
  addEventListener('pointerup', e => { if (y0 != null && Math.abs(e.clientY - y0) > 30) deplier(e.clientY < y0); y0 = null; });
  for (const b of document.querySelectorAll('.t-sports button')) b.onclick = () => {
    if (E.sport === b.dataset.sport) return;
    E.sport = b.dataset.sport; memo.set('sport', E.sport); majSports(); calculer();
  };
  $('t-calme').onchange = e => { E.calme = e.target.checked; memo.set('calme', E.calme ? '1' : '0'); calculer(); };
  $('t-fond').onclick = () => { const d = $('t-fonds'); d.hidden = !d.hidden; $('t-fond').setAttribute('aria-expanded', String(!d.hidden)); };
  for (const b of document.querySelectorAll('.t-fonds button')) b.onclick = () => {
    memo.set('fond', b.dataset.fond); majFonds(b.dataset.fond); map?.setStyle(FONDS[b.dataset.fond]()); if (map) logoFond(b.dataset.fond);
    $('t-fonds').hidden = true; $('t-fond').setAttribute('aria-expanded', 'false');
  };
  $('t-moi').onclick = () => {
    if (!navigator.geolocation) { opts.toast?.('Position indisponible sur cet appareil', true); return; }
    $('t-moi').classList.add('cherche');
    navigator.geolocation.getCurrentPosition(pos => {
      $('t-moi').classList.remove('cherche');
      const ll = [pos.coords.longitude, pos.coords.latitude];
      map.flyTo({ center: ll, zoom: 13, duration: calme.matches ? 0 : 900 });
      if (!E.pts.length && E.source === 'trace') { ajouterPoint(ll); opts.toast?.('Départ posé à ta position'); }
    }, err => {
      $('t-moi').classList.remove('cherche');
      opts.toast?.(err.code === 1 ? 'Position refusée : autorise-la dans les réglages de l\'iPhone' : 'Position introuvable pour le moment', true);
    }, { enableHighAccuracy: true, timeout: 10000 });
  };
  $('t-annuler').onclick = () => { E.pts.pop(); calculer(); };
  $('t-etapes').onclick = e => {
    const b = e.target.closest('[data-suppr]'); if (!b) return;
    E.pts.splice(+b.dataset.suppr, 1); calculer();
  };
  $('t-boucle').onclick = () => { if (E.pts.length >= 2 && !estBoucle()) { E.pts.push({ ...E.pts[0] }); calculer().then(() => cadrer()); } };
  $('t-aller').onclick = () => {
    if (E.pts.length < 2) return;
    const ret = E.pts.slice(0, -1).reverse().map(p => ({ ...p }));
    E.pts.push(...ret); if (E.nomAuto && E.pts[0].nom) { E.nom = 'Aller-retour depuis ' + E.pts[0].nom; E.nomAuto = false; $('t-nom').value = E.nom; }
    calculer().then(() => cadrer());
  };
  $('t-inverser').onclick = () => { E.pts.reverse(); calculer(); };
  $('t-nom').oninput = e => { E.nom = e.target.value; E.nomAuto = !E.nom.trim(); };
  $('t-dplus-saisi').onchange = e => {
    const v = e.target.value.trim() === '' ? null : Math.round(+e.target.value);
    if (v != null && !(v >= 0 && v < 20000)) { opts.toast?.('D+ invalide', true); return; }
    if (E.trace) E.trace.dplus = v;
    const l = P.liste(), q = l.find(x => x.id === E.id);
    if (q) {
      q.dplus = v;
      if (!P.enregistrer(q)) { opts.toast?.('Mémoire du téléphone pleine : D+ non enregistré', true); return; }
      opts.surChange?.();
    }
    majFiche(); opts.toast?.(v == null ? 'D+ effacé' : 'D+ Komoot enregistré');
  };
  const zone = $('t-profil');
  zone.addEventListener('pointerdown', e => { zone.setPointerCapture(e.pointerId); viser(e); });
  zone.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'mouse') viser(e); });
  zone.addEventListener('pointerup', finVisee); zone.addEventListener('pointerleave', finVisee);
  $('t-q').addEventListener('input', e => { clearTimeout(tQ); tQ = setTimeout(() => chercher(e.target.value), 350); });
  $('t-q').addEventListener('keydown', e => { if (e.key === 'Escape') { $('t-res').hidden = true; } });
  $('t-enreg').onclick = () => { if (garder()) opts.toast?.('Parcours enregistré dans « Mes parcours »'); };
  $('t-envoyer').onclick = async () => {
    if (!garder()) return;
    const p = P.liste().find(x => x.id === E.id);
    await opts.envoyer?.(p);
  };
  $('t-gpx').onclick = async () => {
    if (!E.trace) return;
    const nom = (E.nom || 'Parcours BikeNav').trim();
    const f = new File([P.versGpx(nom, E.trace.coords)], nomFichier(nom) + '.gpx', { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f], title: nom }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    opts.toast?.('GPX exporté');
  };
  $('t-suppr').onclick = () => {
    if (!E.id) return;
    P.supprimer(E.id); opts.toast?.('Parcours supprimé'); fermer();
  };
  addEventListener('resize', () => map?.resize());
}

export const nomFichier = nom => nom.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/→/g, '-').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 36) || 'parcours';   // 36 + « .bncarte » tient dans les 47 caractères du compteur

function garder() {
  if (!E.trace) return false;
  if (E.source === 'projet') return true;   // livré avec l'appli : déjà dans « Mes parcours »
  if (!E.nom.trim()) { E.nom = E.source === 'gpx' ? 'Parcours importé' : 'Parcours du ' + new Date().toLocaleDateString('fr-FR'); $('t-nom').value = E.nom; }
  E.id ??= P.nouvelId();
  // GPX importé : le tracé ne change pas, on garde ses chiffres (distance du GPX, D+ Komoot
  // saisi) et la marque « sur le compteur » ; seuls le nom et les revêtements sont mis à jour
  const ex = P.liste().find(x => x.id === E.id);
  const ok = P.enregistrer(E.source === 'gpx' && ex ? { ...ex, nom: E.nom.trim(), rep: E.trace.rep || ex.rep || null } : {
    id: E.id, source: E.source, nom: E.nom.trim(), sport: E.sport, calme: E.calme,
    pts: E.pts.map(p => ({ ll: p.ll.map(v => +v.toFixed(6)), nom: p.nom })),
    coords: E.source === 'gpx' ? E.trace.coords : P.alleger(E.trace.coords),
    longueur: E.source === 'gpx' ? null : E.trace.longueur, dplus: E.source === 'gpx' ? E.trace.dplus ?? null : E.trace.dplus,
    duree: E.source === 'gpx' ? null : E.trace.duree, rep: E.trace.rep || null, cree: ex?.cree ?? Date.now(),
  });
  if (!ok) { opts.toast?.('Mémoire du téléphone pleine : supprime un ancien parcours', true); return false; }
  $('t-suppr').hidden = false; opts.surChange?.();
  return true;
}
