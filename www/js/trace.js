// Prototype de cadrage « Tracer » : carte OpenFreeMap (MapLibre), itinéraire BRouter.
// Les chiffres affichés (distance, dénivelé) sont ceux renvoyés par BRouter, jamais recalculés.
const $ = id => document.getElementById(id);
const calme = matchMedia('(prefers-reduced-motion: reduce)');
const sombre = matchMedia('(prefers-color-scheme: dark)');
const BROUTER = 'https://brouter.de/brouter';

// Hauteur du bandeau -> haut de la carte
const haut = document.querySelector('.haut');
const majHaut = () => document.documentElement.style.setProperty('--h-haut', haut.offsetHeight + 'px');
majHaut(); addEventListener('resize', majHaut);

// Onglet actif : Parcours (index 1)
document.querySelector('.onglets').style.setProperty('--k', 1);
for (const b of document.querySelectorAll('[data-aller]')) b.onclick = () => { location.href = 'index.html' + location.search; };

let tToast = 0;
function toast(t, err) {
  const e = $('toast'); e.className = 'toast'; void e.offsetWidth;
  e.textContent = t; e.className = 'toast vu' + (err ? ' err' : '');
  clearTimeout(tToast); tToast = setTimeout(() => { e.className = 'toast'; }, 3200);
}

const accent = () => getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#3157d5';
const map = new maplibregl.Map({
  container: 'carte',
  style: 'https://tiles.openfreemap.org/styles/' + (sombre.matches ? 'dark' : 'positron'),
  center: [3.86, 50.14], zoom: 10.2,
  attributionControl: { compact: true },
  dragRotate: false, pitchWithRotate: false,
});
map.touchZoomRotate.disableRotation();

let profil = 'fastbike';
const points = [];        // [lon, lat]
const reperes = [];
let trace = null;         // { coords:[[lon,lat,ele]], longueur, dplus }
let requete = null;

const boucle = () => points.length > 2 && Math.abs(points.at(-1)[0] - points[0][0]) < 1e-7 && Math.abs(points.at(-1)[1] - points[0][1]) < 1e-7;
function majFiche() {
  $('t-pts').textContent = boucle() ? (points.length - 1) + ' ↺' : String(points.length);
  $('t-pts').setAttribute('aria-label', boucle() ? `${points.length - 1} points, boucle` : `${points.length} points`);
  document.querySelector('.fiche').classList.toggle('sans-trace', points.length < 2);
  $('b-annuler').disabled = $('b-effacer').disabled = !points.length;
  $('b-boucler').disabled = points.length < 2;
  $('b-gpx').disabled = $('b-envoyer').disabled = !trace;
  const aide = $('aide'); aide.classList.remove('err');
  aide.textContent = !points.length ? 'Touche la carte pour poser le départ, puis chaque point de passage.'
    : points.length === 1 ? 'Départ posé. Touche la carte pour le point suivant.'
    : boucle() ? 'Boucle fermée : retour au départ. Glisse un repère pour modifier.'
    : 'Glisse un repère pour modifier le tracé.';
}

function poser(el, v) {
  if (el.textContent === v) return;
  el.classList.remove('neuf'); void el.offsetWidth; el.classList.add('neuf'); el.textContent = v;
}

function majReperes() {
  reperes.forEach(m => m.remove()); reperes.length = 0;
  points.forEach((p, i) => {
    if (i && i === points.length - 1 && boucle()) return;   // retour au départ : le repère D suffit
    const el = document.createElement('div');
    el.className = 'repere' + (i === 0 ? ' depart' : '');
    el.innerHTML = `<i>${i === 0 ? (boucle() ? '↺' : 'D') : i}</i>`;
    el.setAttribute('aria-label', i === 0 ? 'Départ' : 'Point ' + i);
    const m = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(p).addTo(map);
    m.on('dragend', () => { const q = m.getLngLat(), b = boucle(); points[i] = [q.lng, q.lat]; if (i === 0 && b) points[points.length - 1] = [q.lng, q.lat]; calculer(); });
    reperes.push(m);
  });
}

async function calculer() {
  majReperes(); majFiche();
  if (points.length < 2) { trace = null; dessiner(); return; }
  requete?.abort(); const ctrl = requete = new AbortController();
  document.querySelector('.fiche').classList.add('calcul');
  const ll = points.map(p => p[0].toFixed(6) + ',' + p[1].toFixed(6)).join('|');
  try {
    const r = await fetch(`${BROUTER}?lonlats=${ll}&profile=${profil}&alternativeidx=0&format=geojson`, { signal: ctrl.signal });
    if (!r.ok) throw new Error((await r.text()).slice(0, 120) || 'HTTP ' + r.status);
    const f = (await r.json()).features[0];
    trace = { coords: f.geometry.coordinates, longueur: +f.properties['track-length'], dplus: +f.properties['filtered ascend'] };
    dessiner();
  } catch (e) {
    if (e.name === 'AbortError') return;
    trace = null; dessiner();
    const aide = $('aide'); aide.classList.add('err');
    aide.textContent = navigator.onLine === false ? 'Pas de réseau : le calcul d\'itinéraire demande une connexion.'
      : 'Itinéraire impossible ici (' + e.message + '). Déplace le point sur une route.';
  } finally { if (requete === ctrl) document.querySelector('.fiche').classList.remove('calcul'); majFiche(); }
}

function dessiner() {
  const src = map.getSource('trace');
  const geo = { type: 'Feature', geometry: { type: 'LineString', coordinates: trace ? trace.coords.map(c => [c[0], c[1]]) : [] }, properties: {} };
  if (src) src.setData(geo);
  poser($('t-dist'), trace ? (trace.longueur / 1000).toFixed(1).replace('.', ',') + ' km' : '—');
  poser($('t-dplus'), trace ? trace.dplus + ' m' : '—');
  profilAlt();
}

// Profil d'altitude : altitudes du tracé BRouter ; l'axe des distances est
// recalé pour que son total soit la distance annoncée par BRouter.
let echelle = null;
function profilAlt() {
  const svg = $('alt'), W = 300, H = 64;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!trace || trace.coords.length < 2) {
    svg.innerHTML = `<line class="base" x1="0" y1="${H - 1}" x2="${W}" y2="${H - 1}"/>`; echelle = null; return;
  }
  const c = trace.coords, d = [0];
  for (let i = 1; i < c.length; i++) {
    const k = Math.cos(c[i][1] * Math.PI / 180), dx = (c[i][0] - c[i - 1][0]) * k, dy = c[i][1] - c[i - 1][1];
    d.push(d[i - 1] + Math.hypot(dx, dy));
  }
  const tot = d[d.length - 1] || 1, km = d.map(v => v / tot * trace.longueur / 1000);
  const z = c.map(p => p[2] ?? 0), z0 = Math.min(...z), z1 = Math.max(...z), e = Math.max(z1 - z0, 20);
  const X = i => km[i] / km[km.length - 1] * W, Y = i => H - 4 - (z[i] - z0) / e * (H - 10);
  const pts = c.map((_, i) => `${X(i).toFixed(1)},${Y(i).toFixed(1)}`).join(' ');
  svg.innerHTML = `<polygon class="aire" points="0,${H} ${pts} ${W},${H}"/><polyline class="ligne-alt" points="${pts}"/>` +
    `<line class="base" x1="0" y1="${H - 0.5}" x2="${W}" y2="${H - 0.5}"/><line class="viseur" id="viseur" y1="0" y2="${H}" x1="-9" x2="-9"/>`;
  echelle = { km, z, X, W };
}

// Viseur : glisser le doigt sur le profil montre le point sur la carte
const curseur = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'repere-curseur' }) });
const zone = $('profil');
function viser(ev) {
  if (!echelle) return;
  const r = zone.getBoundingClientRect(), x = Math.min(Math.max(ev.clientX - r.left, 0), r.width);
  const cible = x / r.width * echelle.km[echelle.km.length - 1];
  let i = echelle.km.findIndex(v => v >= cible); if (i < 0) i = echelle.km.length - 1;
  const v = $('viseur'); const sx = echelle.X(i); v.setAttribute('x1', sx); v.setAttribute('x2', sx);
  const b = $('bulle'); b.textContent = `km ${echelle.km[i].toFixed(1).replace('.', ',')} · ${Math.round(echelle.z[i])} m`;
  b.style.left = Math.min(Math.max(x, 50), r.width - 50) + 'px'; b.classList.add('vu');
  curseur.setLngLat(trace.coords[i]).addTo(map);
}
zone.addEventListener('pointerdown', e => { zone.setPointerCapture(e.pointerId); viser(e); });
zone.addEventListener('pointermove', e => { if (e.buttons || e.pointerType === 'mouse') viser(e); });
const finVisee = () => { $('bulle').classList.remove('vu'); curseur.remove(); const v = $('viseur'); if (v) { v.setAttribute('x1', -9); v.setAttribute('x2', -9); } };
zone.addEventListener('pointerup', finVisee); zone.addEventListener('pointerleave', finVisee);

map.on('load', () => {
  map.addSource('trace', { type: 'geojson', data: { type: 'Feature', geometry: { type: 'LineString', coordinates: [] }, properties: {} } });
  map.addLayer({ id: 'trace-bord', type: 'line', source: 'trace', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': '#ffffff', 'line-width': 8 } });
  map.addLayer({ id: 'trace', type: 'line', source: 'trace', layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': accent(), 'line-width': 4.5 } });
  // Points fournis par l'adresse (essais) : ?pts=lon,lat;lon,lat
  const q = new URLSearchParams(location.search).get('pts');
  if (q) { for (const s of q.split(';')) points.push(s.split(',').map(Number)); calculer().then(cadrer); }
  else { majFiche(); profilAlt(); }
});
function cadrer() {
  if (!trace) return;
  const b = new maplibregl.LngLatBounds(); trace.coords.forEach(c => b.extend([c[0], c[1]]));
  const pay = matchMedia('(orientation: landscape) and (max-height: 600px)').matches;
  const fiche = document.querySelector('.fiche').getBoundingClientRect(), H = innerHeight - haut.offsetHeight;
  map.fitBounds(b, { padding: pay ? { top: 30, bottom: 80, left: 30, right: innerWidth - fiche.left + 70 }
    : { top: 30, left: 30, right: 70, bottom: H - (fiche.top - haut.offsetHeight) + 20 }, duration: calme.matches ? 0 : 900 });
}

map.on('click', e => { points.push([e.lngLat.lng, e.lngLat.lat]); calculer(); });
$('b-annuler').onclick = () => { points.pop(); calculer(); };
$('b-effacer').onclick = () => { points.length = 0; calculer(); };
$('b-boucler').onclick = () => { if (points.length >= 2) { points.push([...points[0]]); calculer().then(cadrer); } };
for (const b of document.querySelectorAll('.profils button')) b.onclick = () => {
  profil = b.dataset.profil;
  for (const x of document.querySelectorAll('.profils button')) x.setAttribute('aria-checked', String(x === b));
  calculer();
};

// Export GPX : coordonnées et altitudes de BRouter, telles quelles
$('b-gpx').onclick = () => {
  if (!trace) return;
  const nom = 'Tracé BikeNav ' + new Date().toLocaleDateString('fr-FR');
  const pts = trace.coords.map(c => `<trkpt lat="${c[1].toFixed(6)}" lon="${c[0].toFixed(6)}">${c[2] != null ? `<ele>${c[2]}</ele>` : ''}</trkpt>`).join('\n');
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="BikeNav Compagnon (BRouter)" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>${nom}</name><trkseg>\n${pts}\n</trkseg></trk>\n</gpx>\n`;
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([gpx], { type: 'application/gpx+xml' }));
  a.download = 'trace_bikenav.gpx'; a.click(); toast('GPX exporté');
};
$('b-envoyer').onclick = () => toast('Prototype : l\'envoi au compteur sera branché après le cadrage');
majFiche();
