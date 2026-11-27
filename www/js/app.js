// BikeNav Compagnon : écrans et enchaînements. Bluetooth : transport.js ; protocole : smp.js.
import { Smp } from './smp.js';
import * as strava from './strava.js';
import * as P from './parcours.js';
import * as tracer from './tracer.js';

const $ = id => document.getElementById(id);
let smp = null, lien = null;

const demo = new URLSearchParams(location.search).has('demo');
const transportMod = demo ? import('./demo.js') : import('./transport.js');

function msg(el, texte, err) { el.textContent = texte; el.className = 'msg' + (err ? ' err' : ''); }
function activer(on) { document.body.dataset.etat = on ? 'connecte' : 'off'; }
const ico = (id, cls = '') => `<span class="mini ${cls}"><svg><use href="#${id}"/></svg></span>`;

// Mouvement : coupé si « Réduire les animations » est activé sur l'iPhone
const calme = matchMedia('(prefers-reduced-motion: reduce)');
const ONGLETS = ['v-compteur', 'v-parcours', 'v-sorties', 'v-reglages'];
let ongletK = 0;

// Onglets (barre du bas) et raccourcis
function aller(id) {
  const k = ONGLETS.indexOf(id);
  document.querySelector('main').style.setProperty('--dx', k > ongletK ? '28px' : k < ongletK ? '-28px' : '0px');
  document.querySelector('.onglets').style.setProperty('--k', k); ongletK = k;
  for (const v of document.querySelectorAll('.vue')) v.classList.toggle('active', v.id === id);
  for (const b of document.querySelectorAll('.onglets button')) {
    const on = b.dataset.aller === id; b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  window.scrollTo(0, 0);
  if (id === 'v-parcours') afficherParcours();
  if (id === 'v-sorties') { if (!smp) exigerCompteur($('l-sorties')); else if (!$('l-sorties').querySelector('[aria-label]')) listerSorties(); }
}
for (const b of document.querySelectorAll('[data-aller]')) b.addEventListener('click', () => aller(b.dataset.aller));
$('pastille').onclick = () => aller('v-compteur');

// Couleur d'accent
function theme(t) {
  document.documentElement.dataset.theme = t;
  for (const b of document.querySelectorAll('.themes button')) b.setAttribute('aria-checked', String(b.dataset.theme === t));
  try { localStorage.setItem('bikenav.theme', t); } catch { /* stockage indisponible */ }
}
for (const b of document.querySelectorAll('.themes button')) b.onclick = () => {
  // fondu enchaîné d'une couleur à l'autre quand le navigateur le permet
  if (document.startViewTransition && !calme.matches) document.startViewTransition(() => theme(b.dataset.theme));
  else theme(b.dataset.theme);
};
try { theme(localStorage.getItem('bikenav.theme') || 'nuit'); } catch { theme('nuit'); }

// Message en bas d'écran (résultats, refus)
let tToast = 0;
function toast(texte, err) {
  const t = $('toast'); t.className = 'toast' + (err ? ' err' : ''); void t.offsetWidth;
  t.textContent = texte; t.className = 'toast vu' + (err ? ' err' : '');
  clearTimeout(tToast); tToast = setTimeout(() => { t.className = 'toast' + (err ? ' err' : ''); }, 3200);
}

// Tableau de bord
const memo = { get(k) { try { return localStorage.getItem('bikenav.' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('bikenav.' + k, v); } catch { /* stockage indisponible */ } } };
let nbSorties = null;
// Pose une valeur du tableau de bord : elle monte en place, un nombre défile depuis 0
function poser(el, v) {
  v = String(v); if (el.textContent === v) return;
  el.classList.remove('neuf'); void el.offsetWidth; el.classList.add('neuf');
  if (calme.matches || !/^\d+$/.test(v) || +v === 0) { el.textContent = v; return; }
  const n = +v, t0 = performance.now(), d = 300 + Math.min(n, 40) * 15;
  const pas = t => { const x = Math.min(1, (t - t0) / d); el.textContent = String(Math.round(n * (1 - (1 - x) ** 3))); if (x < 1) requestAnimationFrame(pas); };
  el.textContent = '0'; requestAnimationFrame(pas);
}
async function majTableau() {
  poser($('st-parcours'), memo.get('dernier') || '—');
  if (!smp) { poser($('st-fw'), '—'); poser($('st-sorties'), '—'); return; }
  try { const im = (await smp.etat()).find(i => i.slot === 0); poser($('st-fw'), im ? im.version : '—'); } catch { poser($('st-fw'), '—'); }
  if (nbSorties === null) {
    try { nbSorties = new Set(new TextDecoder().decode(await smp.recevoir('/BN:/SORTIES/index.txt')).split('\n').filter(Boolean)).size; }
    catch (e) { nbSorties = e.rc === 5 ? 0 : null; }
  }
  poser($('st-sorties'), nbSorties === null ? '—' : nbSorties);
}
majTableau();

function exigerCompteur(el) {
  if (smp) return true;
  el.innerHTML = '<li><span>Compteur non connecté<small>Connecte-le d\'abord depuis l\'onglet Compteur.</small></span><button data-aller="v-compteur">Connecter</button></li>';
  el.querySelector('button').onclick = () => aller('v-compteur');
  return false;
}
const ko = n => n < 1024 ? n + ' o' : n < 1048576 ? (n / 1024).toFixed(0) + ' Ko' : (n / 1048576).toFixed(1) + ' Mo';

function nomSur(nom) {   // le compteur n'accepte que /BN:/<nom>.gpx|.bncarte, sans sous-dossier
  const n = nom.split('/').pop().replace(/[^\w.\- àâçéèêëîïôûùüÿ]/gi, '_');
  return n.replace(/\.(gpx|bncarte)$/i, m => m.toLowerCase());
}

$('b-cnx').onclick = async () => {
  if (lien) { await lien.deconnecter(); return; }
  msg($('m-cnx'), '');
  document.body.dataset.etat = 'recherche';
  $('etat-cnx').textContent = 'Recherche…';
  $('heros-titre').textContent = 'Recherche du compteur…';
  try {
    lien = await (await transportMod).connecter();
    smp = new Smp(lien);
    await smp.params().catch(() => {});
    $('etat-cnx').textContent = lien.nom;
    $('heros-titre').textContent = 'Connecté à ' + lien.nom;
    $('heros-aide').textContent = 'Tout est prêt : envoie un parcours ou récupère tes sorties.';
    $('b-cnx').textContent = 'Se déconnecter';
    msg($('m-cnx'), '');
    activer(true);
    verifierEssai();
    nbSorties = null; majTableau();
    toast('Compteur connecté');
    lien.surDeconnexion(() => {
      lien = smp = null; activer(false);
      $('etat-cnx').textContent = 'Non connecté';
      $('heros-titre').textContent = 'Ton compteur n\'est pas connecté';
      $('heros-aide').textContent = 'Allume le compteur et approche l\'iPhone. À la première connexion, saisis le code à 6 chiffres affiché sur son écran.';
      $('b-cnx').textContent = 'Se connecter';
      $('l-sorties').innerHTML = '';
      nbSorties = null; majTableau();
      toast('Compteur déconnecté');
    });
  } catch (e) {
    lien = null; activer(false);
    $('etat-cnx').textContent = 'Non connecté';
    $('heros-titre').textContent = 'Connexion impossible';
    msg($('m-cnx'), e.message, true);
  }
};

// ---------- Parcours : tracés dans l'appli, GPX importés, envoi au compteur ----------
const GPXK = id => 'bikenav.gpx.' + id;      // texte original d'un GPX importé
function gpxOriginal(id) { try { return localStorage.getItem(GPXK(id)); } catch { return null; } }

function metaParcours(p) {
  const s = P.SPORTS[p.sport];
  if (p.source === 'projet') return [p.sourceChiffres || 'Komoot', p.longueur ? P.km(p.longueur) : null, p.dplus != null ? P.metres(p.dplus) + ' D+' : 'D+ à relever'].filter(Boolean).join(' · ') + (p.envoye ? ' · sur le compteur' : '');
  if (p.source === 'gpx') return ['GPX', p.longueur ? P.km(p.longueur) : null, p.dplus != null ? P.metres(p.dplus) + ' D+' : 'D+ à saisir'].filter(Boolean).join(' · ') + (p.envoye ? ' · sur le compteur' : '');
  return p.source === 'gpx' ? 'GPX importé' + (p.envoye ? ' · sur le compteur' : '')
    : [s?.court, p.longueur ? P.km(p.longueur) : null, p.dplus != null ? P.metres(p.dplus) + ' D+' : null].filter(Boolean).join(' · ') + (p.envoye ? ' · sur le compteur' : '');
}

// Carte héros : vraie carte (Maptoolkit, teintée nuit) sous le tracé dessiné en SVG,
// profil d'altitude en pied. Sans réseau : le tracé seul, sur le fond de nuit.
let herosMap = null, herosP = null, herosVu = null;   // herosVu : parcours déjà animé (pas de nouvelle animation au redimensionnement)
function herosDessin() {
  const p = herosP, svg = $('planif-svg'), pr = $('planif-profil'), box = $('planif-carte').getBoundingClientRect();
  const W = Math.round(box.width), H = Math.round(box.height);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  if (!p) {
    svg.innerHTML = `<path class="h-attente" d="M${W * .2} ${H * .62} C ${W * .35} ${H * .2}, ${W * .5} ${H * .8}, ${W * .62} ${H * .42} S ${W * .78} ${H * .3}, ${W * .82} ${H * .5}"/>` +
      `<circle class="h-dep" cx="${W * .2}" cy="${H * .62}" r="5"/><circle class="h-fin" cx="${W * .82}" cy="${H * .5}" r="5"/>`;
    pr.innerHTML = ''; return;
  }
  const c = p.coords, pas = Math.max(1, Math.floor(c.length / 400)), q = c.filter((_, i) => i % pas === 0 || i === c.length - 1);
  let proj;
  if (herosMap) proj = ll => { const o = herosMap.project([ll[0], ll[1]]); return [o.x, o.y]; };
  else {    // projection maison, cadrée dans la zone au-dessus du profil
    const k = Math.cos(q[0][1] * Math.PI / 180), xs = q.map(v => v[0] * k), ys = q.map(v => -v[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const e = Math.min((W - 56) / ((x1 - x0) || 1e-9), (H - 92) / ((y1 - y0) || 1e-9));
    const ox = (W - (x1 - x0) * e) / 2, oy = 24 + (H - 92 - (y1 - y0) * e) / 2;
    proj = ll => [ox + (ll[0] * k - x0) * e, oy + (-ll[1] - y0) * e];
  }
  const pts = q.map(proj), d = pts.map((v, i) => `${i ? 'L' : 'M'}${v[0].toFixed(1)} ${v[1].toFixed(1)}`).join('');
  const a = pts[0], b = pts.at(-1), boucle = Math.hypot(a[0] - b[0], a[1] - b[1]) < 8;
  const nomDep = p.pts?.[0]?.nom, nomFin = !boucle && p.pts?.length > 1 ? p.pts.at(-1).nom : null;
  const etiq = (v, t, cls) => t ? `<text class="h-nom ${cls}" x="${v[0] + (v[0] > W * .6 ? -10 : 10)}" y="${v[1] - 9}" text-anchor="${v[0] > W * .6 ? 'end' : 'start'}">${t.replace(/[<&]/g, '')}</text>` : '';
  const anime = herosVu !== (p.id + ':' + p.maj); herosVu = p.id + ':' + p.maj;
  svg.classList.toggle('fixe', !anime);
  svg.innerHTML = `<path class="h-halo" d="${d}"/><path class="h-trace" pathLength="1" d="${d}"/>` +
    (boucle ? '' : `<circle class="h-fin" cx="${b[0]}" cy="${b[1]}" r="4.5"/>`) + `<circle class="h-dep" cx="${a[0]}" cy="${a[1]}" r="5"/>` +
    etiq(a, nomDep, 'dep') + etiq(b, nomFin, 'fin');
  // profil d'altitude en pied de carte
  if (c[0].length > 2) {
    const z = q.map(v => v[2]), z0 = Math.min(...z), e = Math.max(Math.max(...z) - z0, 30), n = q.length - 1;
    const l = q.map((v, i) => `${(i / n * 300).toFixed(1)},${(40 - (z[i] - z0) / e * 30).toFixed(1)}`).join(' ');
    pr.setAttribute('viewBox', '0 0 300 42'); pr.innerHTML = `<polygon points="0,42 ${l} 300,42"/><polyline points="${l}"/>`;
  } else pr.innerHTML = '';
}
async function heros(p) {
  herosP = p;
  $('planif').classList.toggle('a-parcours', !!p);
  if (!p) { herosDessin(); return; }
  try {
    await tracer.chargerMapLibre();
    if (!herosMap) {
      herosMap = new maplibregl.Map({ container: 'planif-fond', style: 'https://styles.maptoolkit.org/summer.json', interactive: false, attributionControl: false, fadeDuration: 0 });
      herosMap.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-right');
      herosMap.on('moveend', herosDessin);
      // une tuile ou une police manquante ne doit pas faire échouer la carte : on attend « load », 10 s au plus
      await new Promise((ok, ko) => { herosMap.once('load', ok); setTimeout(() => ko(new Error('délai')), 10000); });
      document.querySelector('#planif-fond .maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      // fond épuré : seuls les noms de localités restent (ni pays, ni parcs, ni numéros de route, ni lieux-dits)
      for (const l of herosMap.getStyle().layers) {
        if (l.type !== 'symbol') continue;
        if (!/^place_point_label_rank_[2-5]$/.test(l.id)) herosMap.setLayoutProperty(l.id, 'visibility', 'none');
        else herosMap.setFilter(l.id, ['all', l.filter, ['!', ['in', ['get', 'category'], ['literal', ['country', 'state', 'region', 'national_park', 'protected_area', 'nature_reserve', 'park']]]]]);
      }
    }
    herosMap.resize();
    const b = new maplibregl.LngLatBounds(); p.coords.forEach(c => b.extend([c[0], c[1]]));
    // carte cachée (taille nulle) : MapLibre ne sait pas cadrer, on attend le prochain affichage
    const box = $('planif-carte').getBoundingClientRect();
    if (box.width > 0 && box.height > 0) try { herosMap.fitBounds(b, { padding: { top: 30, bottom: 62, left: 34, right: 34 }, duration: 0, maxZoom: 14 }); } catch { /* cadrage impossible pour l'instant */ }
    $('planif').classList.add('avec-carte');
  } catch { herosMap?.remove(); herosMap = null; $('planif').classList.remove('avec-carte'); }
  herosDessin();
}
addEventListener('resize', () => { if ($('v-parcours').classList.contains('active')) heros(herosP); });

let projetFait = false;
function afficherParcours() {
  if (!projetFait) { projetFait = true; P.synchroniserProjet().then(c => { if (c && $('v-parcours').classList.contains('active')) afficherParcours(); }); }
  const l = P.liste(), ul = $('l-mes');
  // carte héros : le dernier parcours modifié
  const h = l[0];
  heros(h);
  $('planif-nom').textContent = h ? h.nom : 'Ton prochain parcours';
  $('planif-meta').textContent = h ? metaParcours(h) : 'Trace-le ici, ou importe un GPX de Komoot.';
  $('planif').classList.toggle('a-parcours', !!h);
  ul.innerHTML = '';
  for (const p of l) {
    const li = document.createElement('li');
    const s = P.SPORTS[p.sport];
    li.innerHTML = `${P.vignette(p.coords)}<span><button class="lien-parcours" aria-label="Ouvrir ${p.nom.replace(/"/g, '')}">${p.nom}</button><small>${p.source === 'trace' && s ? `<svg class="mini-sport"><use href="#${s.ico}"/></svg>` : ''}${metaParcours(p)}</small></span>`;
    const b = document.createElement('button'); b.textContent = 'Envoyer';
    b.setAttribute('aria-label', 'Envoyer au compteur : ' + p.nom);
    b.onclick = () => envoyerParcours(p);
    li.append(b);
    li.querySelector('.lien-parcours').onclick = () => tracer.ouvrir(p);
    ul.append(li);
  }
}

async function envoyerFichier(nom, data, li, vue) {
  const t0 = Date.now(), sm = li.querySelector('small');
  try {
    await smp.envoyer('/BN:/' + nom, data, (o, n) => {
      sm.innerHTML = `${Math.round(100 * o / n)} % de ${ko(n)}<span class="barre"><i style="width:${100 * o / n}%"></i></span>`;
    });
    return { ok: true, s: ((Date.now() - t0) / 1000).toFixed(1) };
  } catch (e) {
    return { ok: false, t: e.rc === 11 ? 'Refusé : sortie en cours ou nom non accepté' : e.message };
  }
}

// Envoi d'un parcours : carte du compteur fabriquée sur le téléphone, puis GPX et carte
// envoyés au compteur, avec une fenêtre d'étapes (annulable).
let envoiCtrl = null;
function etapeEnvoi(e, etat, texte) {
  const li = document.querySelector(`#envoi-etapes [data-e="${e}"]`);
  li.dataset.etat = etat; if (texte != null) li.querySelector('small').textContent = texte;
}
function barreEnvoi(x) { $('envoi-barre').style.width = Math.round(100 * x) + '%'; }
async function envoyerParcours(p) {
  if (!smp) { toast('Connecte d\'abord le compteur (onglet Compteur)', true); return; }
  const base = tracer.nomFichier(p.nom);
  let gpxTexte, carteFournie = null;
  if (p.source === 'projet') {     // parcours du projet : GPX et carte livrés avec l'appli
    try {
      gpxTexte = await (await fetch(p.gpx)).text();
      carteFournie = new Uint8Array(await (await fetch(p.carte)).arrayBuffer());
    } catch { toast('Fichiers du parcours indisponibles : vérifie la connexion', true); return; }
  } else gpxTexte = (p.source === 'gpx' && gpxOriginal(p.id)) || P.versGpx(p.nom, p.coords);
  // le compteur affiche le D+ de la source (BRouter, ou Komoot saisi) au lieu de recalculer le sien
  const gpxOctets = new TextEncoder().encode(P.avecDenivele(gpxTexte, p.dplus));
  const d = $('envoi'); d.hidden = false; requestAnimationFrame(() => d.classList.add('vu'));
  $('envoi-nom').textContent = p.nom; $('envoi-msg').textContent = ''; $('envoi-msg').className = 'msg';
  $('envoi-sans').hidden = true; $('envoi-fin').textContent = 'Annuler'; barreEnvoi(0);
  for (const e of ['carte', 'gpx', 'bncarte']) etapeEnvoi(e, 'attente', '');
  envoiCtrl = new AbortController(); const signal = envoiCtrl.signal;
  let carte = null;
  // 1. carte du compteur
  etapeEnvoi('carte', 'cours', 'Préparation');
  if (carteFournie) { carte = carteFournie; etapeEnvoi('carte', 'fait', `Fournie avec le parcours · ${ko(carte.length)}`); }
  else try {
    // chargé à la demande : un souci dans la fabrique de carte ne bloque jamais le reste de l'appli
    const { fabriquerCarteGpx } = await import('./carte-tel.js');
    const r = await fabriquerCarteGpx(gpxTexte, { nom: p.nom, cle: p.id + ':' + (p.maj || 0), signal, surEtape: x => {
      etapeEnvoi('carte', 'cours', x.texte); if (x.n) barreEnvoi(.4 * (x.k - 1) / x.n); if (x.etape === 'construction') barreEnvoi(.4);
    } });
    carte = r.octets;
    etapeEnvoi('carte', 'fait', (r.cache ? 'Déjà prête' : 'Construite') + ` · ${ko(carte.length)}` + (r.ms ? ` en ${(r.ms / 1000).toFixed(1)} s` : ''));
  } catch (e) {
    if (e.name === 'AbortError') { fermerEnvoi(); return; }
    etapeEnvoi('carte', 'erreur', navigator.onLine === false ? 'Pas de réseau' : e.message);
    etapeEnvoi('bncarte', 'saute', 'Pas de carte');
    $('envoi-msg').textContent = 'La carte n\'a pas pu être préparée. Le compteur peut quand même guider avec le parcours seul (virages et montées, sans fond de carte ni numéros de sortie).';
    $('envoi-msg').className = 'msg err';
    $('envoi-sans').hidden = false; $('envoi-fin').textContent = 'Fermer';
    const choix = await new Promise(ok => { $('envoi-sans').onclick = () => ok('sans'); $('envoi-fin').onclick = () => ok('fin'); });
    if (choix === 'fin') { fermerEnvoi(); return; }
    $('envoi-sans').hidden = true; $('envoi-fin').textContent = 'Annuler'; $('envoi-msg').textContent = '';
  }
  $('envoi-fin').onclick = () => { envoiCtrl.abort(); fermerEnvoi(); };
  // 2. GPX puis 3. carte, vers le compteur
  const total = gpxOctets.length + (carte?.length || 0);
  const envoyer = async (e, nom, octets, avant) => {
    etapeEnvoi(e, 'cours', `0 % de ${ko(octets.length)}`);
    const t0 = Date.now();
    try {
      await smp.envoyer('/BN:/' + nom, octets, (o, n) => { etapeEnvoi(e, 'cours', `${Math.round(100 * o / n)} % de ${ko(n)}`); barreEnvoi(.4 + .6 * (avant + o) / total); });
      etapeEnvoi(e, 'fait', `${ko(octets.length)} en ${((Date.now() - t0) / 1000).toFixed(1)} s`); return true;
    } catch (err) {
      etapeEnvoi(e, 'erreur', err.rc === 11 ? 'Refusé : sortie en cours ou nom non accepté' : err.message); return false;
    }
  };
  let ok = await envoyer('gpx', base + '.gpx', gpxOctets, 0);
  if (ok && p.dplus != null) etapeEnvoi('gpx', 'fait', document.querySelector('#envoi-etapes [data-e="gpx"] small').textContent + ` · D+ ${P.metres(p.dplus)} transmis`);
  if (ok && carte) ok = await envoyer('bncarte', base + '.bncarte', carte, gpxOctets.length);
  if (ok) {
    barreEnvoi(1); P.marquerEnvoye(p.id); memo.set('dernier', p.nom); majTableau();
    $('envoi-msg').textContent = carte ? 'Parcours et carte sur le compteur.' : 'Parcours sur le compteur, sans carte.';
    $('envoi-msg').className = 'msg ok'; toast(carte ? 'Parcours et carte envoyés au compteur' : 'Parcours envoyé au compteur');
  } else { $('envoi-msg').textContent = 'Envoi interrompu. Rien n\'est perdu : relance l\'envoi.'; $('envoi-msg').className = 'msg err'; }
  $('envoi-fin').textContent = 'Fermer'; $('envoi-fin').onclick = fermerEnvoi;
  afficherParcours();
}
function fermerEnvoi() {
  const d = $('envoi'); d.classList.remove('vu'); setTimeout(() => { d.hidden = true; }, 250);
}

$('b-tracer').onclick = () => tracer.ouvrir();
tracer.init({ toast, envoyer: p => envoyerParcours(p), surChange: afficherParcours, surFermeture: afficherParcours });

$('f-parcours').onchange = async ev => {
  for (const f of ev.target.files) {
    const nom = nomSur(f.name);
    if (/\.gpx$/.test(nom)) {
      const texte = await f.text(), g = P.lireGpx(texte);
      if (g.coords.length < 2) { toast(f.name + ' : aucun tracé trouvé dans ce GPX', true); continue; }
      const id = P.nouvelId();
      P.enregistrer({ id, source: 'gpx', nom: g.nom || nom.replace(/\.gpx$/, '').replace(/[_-]+/g, ' '), sport: null, coords: P.alleger(g.coords), longueur: Math.round(P.longueurGpx(g.coords)), dplus: null, cree: Date.now() });
      try { localStorage.setItem(GPXK(id), texte); } catch { /* trop gros : on renverra le tracé allégé */ }
      toast('Ajouté à « Mes parcours »');
    } else if (/\.bncarte$/.test(nom)) {
      if (!smp) { toast('Connecte d\'abord le compteur pour envoyer une carte', true); continue; }
      const li = document.createElement('li'); $('l-parcours').prepend(li);
      li.innerHTML = `${ico('i-chip')}<span>${nom}<small>0 %</small></span>`;
      const data = new Uint8Array(await f.arrayBuffer()), r = await envoyerFichier(nom, data, li);
      li.querySelector('small').innerHTML = r.ok ? `<b class="ok">✓ Carte envoyée</b> · ${ko(data.length)} en ${r.s} s` : `<b class="err">${r.t}</b>`;
      toast(r.ok ? 'Carte envoyée au compteur' : r.t, !r.ok);
    } else toast(f.name + ' : seuls les .gpx et .bncarte sont acceptés', true);
  }
  ev.target.value = ''; afficherParcours();
};

async function listerSorties() {
  const ul = $('l-sorties');
  if (!exigerCompteur(ul)) return;
  ul.innerHTML = `<li>${ico('i-down')}<span>Lecture des sorties…</span></li>`;
  try {
    const idx = new TextDecoder().decode(await smp.recevoir('/BN:/SORTIES/index.txt'));
    const noms = [...new Set(idx.split('\n').filter(Boolean))].reverse();
    ul.innerHTML = noms.length ? '' : '<li><span>Aucune sortie enregistrée<small>Elles apparaîtront ici après ta première sortie.</small></span></li>';
    nbSorties = noms.length; majTableau();
    const st = strava.etat();
    const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    let mois = '';
    for (const n of noms) {
      const m = n.match(/^(\d{4})-(\d\d)-(\d\d)_(\d\d)h(\d\d)/);
      const li = document.createElement('li');
      const quand = m ? `${+m[3]} ${MOIS[+m[2] - 1]} ${m[1]} à ${m[4]} h ${m[5]}` : n;
      const cle = m ? new Date(+m[1], +m[2] - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : 'Autres';
      if (cle !== mois) { mois = cle; const h = document.createElement('li'); h.className = 'mois'; h.textContent = cle; ul.append(h); }
      const badge = m ? `<span class="jour" aria-hidden="true"><b>${+m[3]}</b><i>${MOIS[+m[2] - 1]}</i></span>` : ico('i-flag');
      li.innerHTML = `${badge}<span>${m ? `${m[4]} h ${m[5]}` : n}<small>${n}</small></span>`;
      const b = document.createElement('button');
      b.textContent = st.connecte ? 'Vers Strava' : 'Enregistrer';
      b.setAttribute('aria-label', (st.connecte ? 'Envoyer à Strava la sortie du ' : 'Enregistrer la sortie du ') + quand);
      b.onclick = () => recupererSortie(n, li, b);
      li.append(b); ul.append(li);
    }
  } catch (e) { ul.innerHTML = `<li class="err">${e.rc === 5 ? 'Aucune sortie sur le compteur' : e.message}</li>`; }
}
$('b-sorties').onclick = listerSorties;

async function recupererSortie(nom, li, b) {
  const sm = li.querySelector('small'); b.disabled = true;
  try {
    const fit = await smp.recevoir('/BN:/SORTIES/' + nom, (o, n) => { sm.textContent = Math.round(100 * o / (n || o)) + ' %'; });
    if (strava.etat().connecte) {
      const url = await strava.envoyerFit(nom, fit, s => { sm.textContent = 'Strava : ' + s; });
      sm.innerHTML = url ? `<a href="${url}" target="_blank" rel="noopener">Voir sur Strava ↗</a>` : '<b class="ok">Envoyée à Strava</b>';
      li.querySelector('.jour,.mini').classList.add('fait'); toast('Sortie envoyée à Strava');
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([fit], { type: 'application/octet-stream' })); a.download = nom; a.click();
      sm.innerHTML = `<b class="ok">${ko(fit.length)} enregistrés</b>`;
      li.querySelector('.jour,.mini').classList.add('fait'); toast('Sortie enregistrée sur le téléphone');
    }
  } catch (e) { sm.innerHTML = `<b class="err">${e.message}</b>`; b.disabled = false; }
}

// Strava
function majStrava() {
  const s = strava.etat();
  $('etat-strava').textContent = s.connecte ? 'Connecté' : s.configure ? 'À connecter' : 'Non configuré';
  $('i-cid').value = s.cid;
}
$('b-strava').onclick = () => {
  if ($('i-cid').value && $('i-csec').value) strava.configurer($('i-cid').value, $('i-csec').value);
  if (!strava.etat().configure) { $('etat-strava').textContent = 'Identifiants manquants'; return; }
  strava.connecter();
};
strava.retourOAuth().then(fait => { if (fait) $('d-strava').open = true; majStrava(); })
  .catch(e => { $('etat-strava').textContent = e.message; });
majStrava();

// Mise à jour du firmware
$('f-maj').onchange = async ev => {
  const f = ev.target.files[0]; if (!f) return;
  if (!smp) { msg($('m-maj'), 'Connecte d\'abord le compteur (onglet Compteur).', true); ev.target.value = ''; return; }
  const img = new Uint8Array(await f.arrayBuffer()), m = $('m-maj'), barre = $('p-maj').firstElementChild;
  ev.target.value = '';
  // en-tête MCUboot : magie 0x96f3b83d en petit-boutiste
  if (img.length < 32 || img[0] !== 0x3d || img[1] !== 0xb8 || img[2] !== 0xf3 || img[3] !== 0x96) {
    msg(m, 'Ce fichier n\'est pas une image signée pour le compteur (zephyr.signed.bin).', true); return;
  }
  try {
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', img));
    msg(m, 'Envoi de ' + ko(img.length) + '…');
    const t0 = Date.now();
    await smp.televerser(img, sha, (o, n) => { barre.style.width = (100 * o / n).toFixed(1) + '%'; });
    const etat = await smp.etat();
    const nouvelle = etat.find(i => i.slot === 1);
    if (!nouvelle) throw new Error('image absente après l\'envoi');
    await smp.tester(nouvelle.hash);
    msg(m, `Envoyée en ${((Date.now() - t0) / 1000).toFixed(0)} s (version ${nouvelle.version}). Redémarrage du compteur…`);
    await smp.reset().catch(() => {});
  } catch (e) { msg(m, e.rc === 10 ? 'Refusé : termine la sortie en cours d\'abord.' : e.message, true); }
};

// Après une mise à jour, la nouvelle version tourne « à l'essai » : si elle ne
// démarre pas bien, le compteur revient à l'ancienne au redémarrage suivant.
// L'appli propose de la valider dès la reconnexion.
async function verifierEssai() {
  try {
    const im = (await smp.etat()).find(i => i.slot === 0);
    if (!im || im.confirmed !== false) return;
    const m = $('m-maj');
    m.innerHTML = `Version ${im.version} à l'essai. `;
    const b = document.createElement('button'); b.textContent = 'Valider cette version';
    b.onclick = async () => { try { await smp.confirmer(im.hash); msg(m, 'Version ' + im.version + ' validée.'); } catch (e) { msg(m, e.message, true); } };
    m.append(b);
  } catch { /* groupe image absent (simulation) */ }
}

// Adresse directe de l'écran Tracer : index.html?tracer[&pts=lon,lat;lon,lat][&sport=gravel]
{
  const q = new URLSearchParams(location.search);
  if (q.has('tracer')) {
    if (q.get('sport')) try { localStorage.setItem('bikenav.sport', q.get('sport')); } catch { /* */ }
    aller('v-parcours'); tracer.ouvrir(null, q.get('pts'));
  }
}
