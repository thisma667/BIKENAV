// BikeNav Compagnon : écrans et enchaînements. Bluetooth : transport.js ; protocole : smp.js.
import { Smp } from './smp.js';
import * as strava from './strava.js';
import * as P from './parcours.js';
import * as tracer from './tracer.js';

const $ = id => document.getElementById(id);
const esc = P.esc;   // tout texte venu d'un fichier, d'une saisie ou d'un service passe par esc() avant innerHTML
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
// Phrase d'erreur pour l'écran (codes SMP traduits, sans numéro de groupe ni de commande)
function phrase(e) {
  if (e?.rc === 11) return 'Refusé par le compteur : sortie en cours, ou nom de fichier non accepté';
  if (e?.rc === 10) return 'Refusé : termine d\'abord la sortie en cours';
  if (e?.rc === 5) return 'Fichier introuvable sur le compteur';
  return e?.message || String(e);
}
const natif = !!window.Capacitor?.isNativePlatform?.();   // appli iPhone (AltStore), pas le site dans Bluefy
const moKo = k => k >= 1024 ? (k / 1024).toFixed(1).replace('.', ',') + ' Mo' : Math.round(k) + ' Ko';
const ko = n => n < 1024 ? n + ' o' : n < 1048576 ? (n / 1024).toFixed(0) + ' Ko' : (n / 1048576).toFixed(1) + ' Mo';

function nomSur(nom) {   // le compteur n'accepte que /BN:/<nom>.gpx|.bncarte, sans sous-dossier
  const n = nom.split(/[\/\\]/).pop().replace(/[^\w.\- àâçéèêëîïôûùüÿ]/gi, '_');
  const m = n.match(/^(.*?)(\.(gpx|bncarte))?$/i);
  return m[1].slice(0, 38) + (m[2] || '').toLowerCase();
}

$('b-cnx').onclick = async () => {
  if (lien) { await lien.deconnecter(); return; }
  if (document.body.dataset.etat === 'recherche') return;   // un seul essai de connexion à la fois
  $('b-cnx').disabled = true;
  msg($('m-cnx'), '');
  document.body.dataset.etat = 'recherche';
  $('etat-cnx').textContent = 'Recherche…';
  $('heros-titre').textContent = 'Recherche du compteur…';
  try {
    lien = await (await transportMod).connecter();
    smp = new Smp(lien);
    lien.surDeconnexion(deconnecte);   // branché tout de suite : une coupure pendant la suite est vue
    await smp.params().catch(() => {});
    $('etat-cnx').textContent = lien.nom;
    $('heros-titre').textContent = 'Connecté à ' + lien.nom;
    $('heros-aide').textContent = 'Tout est prêt : envoie un parcours ou récupère tes sorties.';
    $('b-cnx').textContent = 'Se déconnecter';
    msg($('m-cnx'), '');
    activer(true);
    nbSorties = null; majTableau(); majDisque();
    toast('Compteur connecté');
  } catch (e) {
    lien = smp = null; activer(false);
    $('etat-cnx').textContent = 'Non connecté';
    $('heros-titre').textContent = 'Connexion impossible';
    msg($('m-cnx'), phrase(e), true);
  } finally { $('b-cnx').disabled = false; }
};
function deconnecte() {
  if (!lien) return;
  lien = smp = null; activer(false);
  $('etat-cnx').textContent = 'Non connecté';
  $('heros-titre').textContent = 'Ton compteur n\'est pas connecté';
  $('heros-aide').textContent = 'Allume le compteur et approche l\'iPhone. À la première connexion, saisis le code à 6 chiffres affiché sur son écran.';
  $('b-cnx').textContent = 'Se connecter';
  $('l-sorties').innerHTML = '';
  nbSorties = null; majTableau(); majDisque();
  toast('Compteur déconnecté');
}

// ---------- Fichiers sur le compteur (firmware 0.10.0 : liste, suppression, place) ----------
let disqueOk = null;   // null : pas encore su ; false : firmware sans gestion des fichiers
async function majDisque() {
  const ul = $('l-disque'), pl = $('disque-place'), barre = $('disque-barre');
  const occupe = x => { barre.style.width = Math.round(100 * x) + '%'; barre.parentElement.setAttribute('aria-valuenow', Math.round(100 * x)); };
  ul.innerHTML = ''; msg($('m-disque'), '');
  if (!smp) { disqueOk = null; pl.textContent = 'Connecte le compteur pour voir ses fichiers.'; occupe(0); return; }
  let l;
  try { l = await smp.liste(); disqueOk = true; } catch (e) {
    occupe(0);
    if (e.rc === 8) { disqueOk = false; pl.textContent = 'La gestion des fichiers demande le firmware 0.10.0 ou plus récent.'; }
    else pl.textContent = phrase(e);
    return;
  }
  const n = l.sorties || 0;
  pl.textContent = `${moKo(l.libre)} libres sur ${moKo(l.total)} · ${n} sortie${n > 1 ? 's' : ''} (onglet Sorties)`;
  occupe(l.total ? 1 - l.libre / l.total : 0);
  const fichiers = (l.f || []).slice().sort((a, b) => a.n.localeCompare(b.n));
  if (!fichiers.length) ul.innerHTML = '<li><span>Aucun parcours ni carte sur le compteur</span></li>';
  for (const f of fichiers) {
    const li = document.createElement('li'), prov = f.n.startsWith('.');
    const nom = prov ? f.n.slice(1) : f.n, carte = /\.bncarte$/i.test(f.n), titre = nom.replace(/\.(gpx|bncarte)$/i, '');
    li.innerHTML = `${ico(carte ? 'i-chip' : 'i-route')}<span>${esc(titre)}<small>${carte ? 'Carte (.bncarte)' : 'Parcours (.gpx)'} · ${ko(f.s)}${prov ? ' · envoi interrompu, pas utilisé' : ''}</small></span>`;
    const b = document.createElement('button'); b.textContent = 'Supprimer'; b.className = 'suppr';
    b.setAttribute('aria-label', 'Supprimer du compteur : ' + nom);
    b.onclick = async () => {
      if (!await confirmer('Supprimer ' + nom + ' ?', 'Le fichier est effacé du compteur (pas du téléphone). Le compteur redémarre à la déconnexion pour en tenir compte.', 'Supprimer')) return;
      try { await smp.supprimer('/BN:/' + f.n); toast(nom + ' supprimé du compteur'); } catch (e) { msg($('m-disque'), phrase(e), true); }
      majDisque();
    };
    li.append(b); ul.append(li);
  }
  if (l.plus) { const li = document.createElement('li'); li.innerHTML = `<span><small>et ${l.plus} autre${l.plus > 1 ? 's' : ''} fichier${l.plus > 1 ? 's' : ''}</small></span>`; ul.append(li); }
}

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
      // conditions de Maptoolkit : crédits et logo (24 px) visibles en permanence
      herosMap.addControl(new maplibregl.AttributionControl({ compact: false }), 'bottom-right');
      import('../vendor/maptoolkit-logo.js').then(({ MaptoolkitLogoControl }) => herosMap?.addControl(new MaptoolkitLogoControl({ position: 'top-left' }))).catch(() => {});
      herosMap.on('moveend', herosDessin);
      // une tuile ou une police manquante ne doit pas faire échouer la carte : on attend « load », 10 s au plus
      await new Promise((ok, ko) => { herosMap.once('load', ok); setTimeout(() => ko(new Error('délai')), 10000); });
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
    li.innerHTML = `${P.vignette(p.coords)}<span><button class="lien-parcours" aria-label="Ouvrir ${esc(p.nom)}">${esc(p.nom)}</button><small>${p.source === 'trace' && s ? `<svg class="mini-sport"><use href="#${s.ico}"/></svg>` : ''}${esc(metaParcours(p))}</small></span>`;
    const b = document.createElement('button'); b.textContent = 'Envoyer'; b.className = 'b-envoyer'; b.disabled = envoiEnCours;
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
    await verifierTaille('/BN:/' + nom, data.length);
    return { ok: true, s: ((Date.now() - t0) / 1000).toFixed(1) };
  } catch (e) {
    return { ok: false, t: phrase(e) };
  }
}

// Taille relue sur le compteur après un envoi : une coupure laisse un fichier plus court
async function verifierTaille(chemin, n) {
  const t = await smp.taille(chemin);
  if (t !== n) throw new Error(`fichier incomplet sur le compteur (${ko(t)} sur ${ko(n)})`);
}

// Envoi d'un parcours : carte du compteur fabriquée sur le téléphone, puis GPX et carte
// envoyés au compteur, avec une fenêtre d'étapes. Un seul envoi à la fois ; « Annuler »
// arrête vraiment l'envoi (le signal est vérifié avant chaque tranche).
let envoiCtrl = null, envoiEnCours = false;
function etapeEnvoi(e, etat, texte) {
  const li = document.querySelector(`#envoi-etapes [data-e="${e}"]`);
  li.dataset.etat = etat; if (texte != null) li.querySelector('small').textContent = texte;
}
function barreEnvoi(x) {
  const v = Math.round(100 * x);
  $('envoi-barre').style.width = v + '%'; $('envoi-barre').parentElement.setAttribute('aria-valuenow', v);
}
function verrouEnvoi(on) {
  envoiEnCours = on;
  for (const b of document.querySelectorAll('#l-mes .b-envoyer, #t-envoyer')) b.disabled = on;
}
// fichiers du projet : une page d'erreur (404) ne doit jamais partir comme parcours ou comme carte
async function telecharger(url, controle) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`fichier introuvable (${r.status})`);
  const o = new Uint8Array(await r.arrayBuffer());
  if (!controle(o)) throw new Error('fichier invalide');
  return o;
}
const estCarte = o => o.length > 96 && new TextDecoder().decode(o.subarray(0, 8)) === 'BNCARTE1';
const estGpx = o => /<(\w+:)?gpx\b/.test(new TextDecoder().decode(o.subarray(0, 4096)));

async function envoyerParcours(p) {
  if (!smp) { toast('Connecte d\'abord le compteur (onglet Compteur)', true); return; }
  if (envoiEnCours) { toast('Un envoi est déjà en cours', true); return; }
  verrouEnvoi(true);
  try { await envoiParcours(p); } finally { verrouEnvoi(false); }
}
async function envoiParcours(p) {
  const base = tracer.nomFichier(p.nom);
  let gpxTexte, carteFournie = null;
  if (p.source === 'projet') {     // parcours du projet : GPX et carte livrés avec l'appli
    try {
      gpxTexte = new TextDecoder().decode(await telecharger(p.gpx, estGpx));
      carteFournie = await telecharger(p.carte, estCarte);
    } catch (e) { toast('Fichiers du parcours indisponibles : ' + phrase(e), true); return; }
  } else gpxTexte = (p.source === 'gpx' && gpxOriginal(p.id)) || P.versGpx(p.nom, p.coords);
  // trop de points pour la mémoire du compteur : tracé simplifié (la carte reste construite sur l'original)
  let simp = null;
  try { simp = P.simplifierGpx(gpxTexte, p.nom); } catch { /* GPX illisible ici : envoyé tel quel */ }
  // le compteur affiche le D+ de la source (BRouter, ou Komoot saisi) au lieu de recalculer le sien
  const gpxOctets = new TextEncoder().encode(P.avecDenivele(simp ? simp.texte : gpxTexte, p.dplus));
  const d = $('envoi'); clearTimeout(tEnvoi); d.hidden = false; requestAnimationFrame(() => d.classList.add('vu'));
  $('envoi-nom').textContent = p.nom; $('envoi-msg').textContent = ''; $('envoi-msg').className = 'msg';
  $('envoi-sans').hidden = true; $('envoi-fin').textContent = 'Annuler'; barreEnvoi(0);
  for (const e of ['carte', 'gpx', 'bncarte']) etapeEnvoi(e, 'attente', '');
  setTimeout(() => $('envoi-titre').focus(), 50);   // VoiceOver entre dans la fenêtre
  envoiCtrl = new AbortController(); const signal = envoiCtrl.signal;
  let ecrit = false;   // un fichier a commencé à partir vers le compteur
  $('envoi-fin').onclick = () => { envoiCtrl.abort(); if (!ecrit) fermerEnvoi(); };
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
    if (e.name === 'AbortError' || signal.aborted) { fermerEnvoi(); return; }
    etapeEnvoi('carte', 'erreur', navigator.onLine === false ? 'Pas de réseau' : phrase(e));
    etapeEnvoi('bncarte', 'saute', 'Pas de carte');
    $('envoi-msg').textContent = 'La carte n\'a pas pu être préparée. Le compteur peut quand même guider avec le parcours seul (virages et montées, sans numéros de sortie). Attention : s\'il garde une ancienne carte de même nom, ou une seule carte d\'un autre parcours, il l\'affichera.';
    $('envoi-msg').className = 'msg err';
    $('envoi-sans').textContent = 'Envoyer sans carte'; $('envoi-sans').hidden = false; $('envoi-fin').textContent = 'Fermer';
    const choix = await new Promise(ok => { $('envoi-sans').onclick = () => ok('sans'); $('envoi-fin').onclick = () => ok('fin'); });
    if (choix === 'fin') { fermerEnvoi(); return; }
    $('envoi-sans').hidden = true; $('envoi-fin').textContent = 'Annuler'; $('envoi-msg').textContent = '';
    $('envoi-fin').onclick = () => { envoiCtrl.abort(); if (!ecrit) fermerEnvoi(); };
  }
  if (signal.aborted) { fermerEnvoi(); return; }
  const total = gpxOctets.length + (carte?.length || 0);
  // firmware 0.10.0 : place vérifiée avant l'envoi, envoi sous un nom provisoire puis renommage
  let disque = null;
  try { disque = await smp.liste(); } catch { /* firmware plus ancien : envoi direct */ }
  if (disque && disque.libre * 1024 < total + 65536) {
    etapeEnvoi('gpx', 'erreur', 'Place insuffisante');
    $('envoi-msg').textContent = `Place insuffisante sur le compteur : ${moKo(disque.libre)} libres, ${moKo((total + 65536) / 1024)} nécessaires. Supprime des fichiers dans l'onglet Compteur, puis renvoie.`;
    $('envoi-msg').className = 'msg err';
    $('envoi-sans').textContent = 'Voir les fichiers'; $('envoi-sans').hidden = false;
    $('envoi-sans').onclick = () => { fermerEnvoi(); aller('v-compteur'); majDisque(); };
    $('envoi-fin').textContent = 'Fermer'; $('envoi-fin').onclick = fermerEnvoi;
    return;
  }
  // 2. GPX puis 3. carte, vers le compteur ; taille relue après chaque fichier
  let annule = false;
  const envoyer = async (e, nom, octets, avant) => {
    etapeEnvoi(e, 'cours', `0 % de ${ko(octets.length)}`);
    const t0 = Date.now(), final = '/BN:/' + nom, chemin = disque ? '/BN:/.' + nom : final;
    try {
      ecrit = true;
      await smp.envoyer(chemin, octets, (o, n) => { etapeEnvoi(e, 'cours', `${Math.round(100 * o / n)} % de ${ko(n)}`); barreEnvoi(.4 + .6 * (avant + o) / total); }, signal);
      await verifierTaille(chemin, octets.length);
      if (disque) await smp.renommer(chemin, final);   // remplace l'ancienne version d'un coup
      etapeEnvoi(e, 'fait', `${ko(octets.length)} en ${((Date.now() - t0) / 1000).toFixed(1)} s`); return true;
    } catch (err) {
      if (disque && smp) smp.supprimer(chemin).catch(() => {});   // fichier provisoire incomplet
      if (err.name === 'AbortError') { annule = true; etapeEnvoi(e, 'erreur', 'Annulé'); return false; }
      etapeEnvoi(e, 'erreur', phrase(err)); return false;
    }
  };
  let ok = await envoyer('gpx', base + '.gpx', gpxOctets, 0);
  if (ok && p.dplus != null) etapeEnvoi('gpx', 'fait', document.querySelector('#envoi-etapes [data-e="gpx"] small').textContent + ` · D+ ${P.metres(p.dplus)} transmis`);
  if (ok && simp) etapeEnvoi('gpx', 'fait', document.querySelector('#envoi-etapes [data-e="gpx"] small').textContent +
    ` · tracé simplifié : ${simp.avant.toLocaleString('fr-FR')} → ${simp.apres.toLocaleString('fr-FR')} points, écart ≤ ${Math.ceil(simp.ecart)} m`);
  if (ok && carte) ok = await envoyer('bncarte', base + '.bncarte', carte, gpxOctets.length);
  if (ok) {
    barreEnvoi(1); P.marquerEnvoye(p.id); memo.set('dernier', p.nom); majTableau();
    // le compteur ne relit ses parcours qu'à la déconnexion (il redémarre alors)
    $('envoi-msg').textContent = (carte ? 'Parcours et carte sur le compteur.' : 'Parcours sur le compteur, sans carte.') +
      ' Touche « Terminer » : le compteur se déconnecte, redémarre et charge ce parcours.';
    $('envoi-msg').className = 'msg ok'; toast(carte ? 'Parcours et carte envoyés au compteur' : 'Parcours envoyé au compteur');
    $('envoi-fin').textContent = 'Terminer';
    $('envoi-fin').onclick = () => { fermerEnvoi(); lien?.deconnecter(); };
    $('envoi-sans').textContent = 'Rester connecté'; $('envoi-sans').hidden = false; $('envoi-sans').onclick = fermerEnvoi;
    majDisque();
  } else {
    $('envoi-msg').textContent = (annule ? 'Envoi annulé.' : 'Envoi interrompu.') + (disque
      ? ' Les fichiers déjà sur le compteur n\'ont pas changé.'
      : ' Le fichier sur le compteur est incomplet : renvoie le parcours avant de partir.');
    $('envoi-msg').className = 'msg err';
    $('envoi-fin').textContent = 'Fermer'; $('envoi-fin').onclick = fermerEnvoi;
  }
  afficherParcours();
}
let tEnvoi = 0;
function fermerEnvoi() {
  const d = $('envoi'); d.classList.remove('vu'); tEnvoi = setTimeout(() => { d.hidden = true; }, 250);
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
      const ok = P.enregistrer({ id, source: 'gpx', nom: g.nom || nom.replace(/\.gpx$/, '').replace(/[_-]+/g, ' '), sport: null, coords: P.alleger(g.coords), longueur: Math.round(P.longueurGpx(g.coords)), dplus: null, cree: Date.now() });
      if (!ok) { toast('Mémoire du téléphone pleine : supprime un ancien parcours, puis réimporte ' + f.name, true); continue; }
      try { localStorage.setItem(GPXK(id), texte); } catch { /* trop gros : on renverra le tracé allégé */ }
      toast('Ajouté à « Mes parcours »');
    } else if (/\.bncarte$/.test(nom)) {
      if (!smp) { toast('Connecte d\'abord le compteur pour envoyer une carte', true); continue; }
      const li = document.createElement('li'); $('l-parcours').prepend(li);
      li.innerHTML = `${ico('i-chip')}<span>${esc(nom)}<small>0 %</small></span>`;
      const data = new Uint8Array(await f.arrayBuffer());
      if (!estCarte(data)) { li.querySelector('small').innerHTML = '<b class="err">Ce fichier n\'est pas une carte du compteur</b>'; continue; }
      // contre-revue R5 : jamais en même temps qu'un envoi de parcours
      if (envoiEnCours) { li.querySelector('small').innerHTML = '<b class="err">Un envoi est déjà en cours : réessaie après</b>'; continue; }
      verrouEnvoi(true);
      let r;
      try { r = await envoyerFichier(nom, data, li); } finally { verrouEnvoi(false); }
      li.querySelector('small').innerHTML = r.ok ? `<b class="ok">✓ Carte envoyée</b> · ${ko(data.length)} en ${r.s} s` : `<b class="err">${esc(r.t)}</b>`;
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
    const st = natif ? { connecte: false } : strava.etat();
    const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
    let mois = '';
    for (const n of noms) {
      const m = n.match(/^(\d{4})-(\d\d)-(\d\d)_(\d\d)h(\d\d)/);
      const li = document.createElement('li');
      const quand = m ? `${+m[3]} ${MOIS[+m[2] - 1]} ${m[1]} à ${m[4]} h ${m[5]}` : n;
      const cle = m ? new Date(+m[1], +m[2] - 1, 1).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' }) : 'Autres';
      if (cle !== mois) { mois = cle; const h = document.createElement('li'); h.className = 'mois'; h.textContent = cle; ul.append(h); }
      const badge = m ? `<span class="jour" aria-hidden="true"><b>${+m[3]}</b><i>${MOIS[+m[2] - 1]}</i></span>` : ico('i-flag');
      li.innerHTML = `${badge}<span>${m ? `${m[4]} h ${m[5]}` : esc(n)}<small>${esc(n)}</small></span>`;
      const b = document.createElement('button');
      b.textContent = st.connecte ? 'Vers Strava' : 'Enregistrer';
      b.setAttribute('aria-label', (st.connecte ? 'Envoyer à Strava la sortie du ' : 'Enregistrer la sortie du ') + quand);
      b.onclick = () => recupererSortie(n, li, b);
      li.append(b);
      if (disqueOk) {
        const s = document.createElement('button'); s.textContent = 'Supprimer'; s.className = 'suppr';
        s.setAttribute('aria-label', 'Supprimer du compteur la sortie du ' + quand);
        s.onclick = async () => {
          if (!await confirmer('Supprimer la sortie du ' + quand + ' ?', 'Elle est effacée du compteur. Enregistre-la ou envoie-la à Strava avant, si ce n\'est pas déjà fait.', 'Supprimer')) return;
          try { await smp.supprimer('/BN:/SORTIES/' + n); li.remove(); nbSorties = Math.max(0, (nbSorties || 1) - 1); majTableau(); toast('Sortie supprimée du compteur'); }
          catch (e) { li.querySelector('small').innerHTML = `<b class="err">${esc(phrase(e))}</b>`; }
        };
        li.append(s);
      }
      ul.append(li);
    }
  } catch (e) { ul.innerHTML = `<li class="err">${e.rc === 5 ? 'Aucune sortie sur le compteur' : esc(phrase(e))}</li>`; }
}
$('b-sorties').onclick = listerSorties;

async function recupererSortie(nom, li, b) {
  const sm = li.querySelector('small'); b.disabled = true;
  try {
    const fit = await smp.recevoir('/BN:/SORTIES/' + nom, (o, n) => { sm.textContent = Math.round(100 * o / (n || o)) + ' %'; });
    // FIT non terminé (taille des données à 0 dans l'en-tête) : sortie en cours ou coupée
    if (fit.length < 14) {   // contre-revue R18 : coupée avant la première écriture, rien à récupérer
      sm.innerHTML = '<b class="err">Sortie interrompue avant son premier enregistrement : fichier vide, illisible</b>';
      b.disabled = false; return;
    }
    if (new DataView(fit.buffer, fit.byteOffset).getUint32(4, true) === 0) {
      sm.innerHTML = '<b class="err">Sortie pas encore terminée sur le compteur : termine-la, puis réessaie</b>';
      b.disabled = false; return;
    }
    if (!natif && strava.etat().connecte) {
      const url = await strava.envoyerFit(nom, fit, s => { sm.textContent = 'Strava : ' + s; });
      sm.innerHTML = url ? `<a href="${esc(url)}" target="_blank" rel="noopener">Voir sur Strava ↗</a>` : '<b class="ok">Envoyée à Strava</b>';
      li.querySelector('.jour,.mini').classList.add('fait'); toast('Sortie envoyée à Strava');
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([fit], { type: 'application/octet-stream' })); a.download = nom; a.click();
      sm.innerHTML = `<b class="ok">${ko(fit.length)} enregistrés</b>`;
      li.querySelector('.jour,.mini').classList.add('fait'); toast('Sortie enregistrée sur le téléphone');
    }
  } catch (e) { sm.innerHTML = `<b class="err">${esc(phrase(e))}</b>`; b.disabled = false; }
}

// Strava
function majStrava() {
  const s = strava.etat();
  // choix du 27/11 : dans l'appli iPhone, le retour de strava.com vers l'appli n'existe pas encore
  if (natif) {
    $('etat-strava').textContent = 'Dans Bluefy';
    $('strava-natif').hidden = false;
    for (const id of ['i-cid', 'i-csec', 'b-strava']) $(id).disabled = true;
    return;
  }
  $('etat-strava').textContent = s.connecte ? 'Connecté' : s.configure ? 'À connecter' : 'Non configuré';
  $('i-cid').value = s.cid;
}
$('b-strava').onclick = () => {
  if ($('i-cid').value && $('i-csec').value) strava.configurer($('i-cid').value, $('i-csec').value);
  if (!strava.etat().configure) { $('etat-strava').textContent = 'Identifiants manquants'; return; }
  strava.connecter();
};
$('b-strava-oubli').onclick = () => { strava.oublier(); $('i-csec').value = ''; majStrava(); toast('Identifiants Strava effacés de ce téléphone'); };
strava.retourOAuth().then(fait => { if (fait) $('d-strava').open = true; majStrava(); })
  .catch(e => { $('etat-strava').textContent = e.message; });
majStrava();

// Mise à jour du firmware : confirmation obligatoire. Le compteur écrase l'ancienne version
// (pas de retour arrière automatique) : en cas d'échec, réparation par le câble USB.
const versionImage = img => {   // en-tête MCUboot : version à l'octet 20 (majeur, mineur, révision sur 16 bits)
  const v = new DataView(img.buffer, img.byteOffset);
  return `${img[20]}.${img[21]}.${v.getUint16(22, true)}`;
};
const comparer = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0); return 0; };
let tConf = 0;
function confirmer(titre, texte, oui) {
  return new Promise(ok => {
    const d = $('conf'); clearTimeout(tConf);
    $('conf-titre').textContent = titre; $('conf-texte').textContent = texte; $('conf-oui').textContent = oui;
    d.hidden = false; requestAnimationFrame(() => d.classList.add('vu')); setTimeout(() => $('conf-titre').focus(), 50);
    const fin = r => { d.classList.remove('vu'); tConf = setTimeout(() => { d.hidden = true; }, 250); ok(r); };
    $('conf-oui').onclick = () => fin(true); $('conf-non').onclick = () => fin(false);
  });
}
let majEnCours = false;
$('f-maj').onchange = async ev => {
  const f = ev.target.files[0]; if (!f) return;
  ev.target.value = '';
  if (!smp) { msg($('m-maj'), 'Connecte d\'abord le compteur (onglet Compteur).', true); return; }
  if (majEnCours) return;
  const img = new Uint8Array(await f.arrayBuffer()), m = $('m-maj'), barre = $('p-maj').firstElementChild;
  // en-tête MCUboot : magie 0x96f3b83d en petit-boutiste
  if (img.length < 32 || img[0] !== 0x3d || img[1] !== 0xb8 || img[2] !== 0xf3 || img[3] !== 0x96) {
    msg(m, 'Ce fichier n\'est pas une image signée pour le compteur (zephyr.signed.bin).', true); return;
  }
  const neuve = versionImage(img);
  let actuelle = null;
  try { actuelle = (await smp.etat()).find(i => i.slot === 0)?.version || null; } catch { /* groupe image absent */ }
  if (!await confirmer('Installer la version ' + neuve + ' ?',
    `Version actuelle du compteur : ${actuelle || 'inconnue'}. Fichier : ${f.name}, ${ko(img.length)}. ` +
    'La nouvelle version remplace l\'ancienne, sans retour arrière automatique : si elle ne démarre pas, il faudra réparer le compteur par le câble USB. Pas pendant une sortie.',
    'Installer')) { msg(m, 'Mise à jour annulée.'); return; }
  if (actuelle && comparer(neuve, actuelle) < 0 && !await confirmer('Version plus ancienne',
    `${neuve} est plus ancienne que la version installée (${actuelle}). L'installer quand même ?`, 'Installer quand même')) { msg(m, 'Mise à jour annulée.'); return; }
  majEnCours = true;
  try {
    const sha = new Uint8Array(await crypto.subtle.digest('SHA-256', img));
    msg(m, 'Envoi de ' + ko(img.length) + '…');
    const t0 = Date.now();
    await smp.televerser(img, sha, (o, n) => { const v = 100 * o / n; barre.style.width = v.toFixed(1) + '%'; $('p-maj').setAttribute('aria-valuenow', Math.round(v)); });
    const etat = await smp.etat();
    const nouvelle = etat.find(i => i.slot === 1);
    if (!nouvelle) throw new Error('image absente du compteur après l\'envoi : rien n\'est installé');
    await smp.tester(nouvelle.hash);
    msg(m, `Envoyée en ${((Date.now() - t0) / 1000).toFixed(0)} s (version ${nouvelle.version}). Le compteur redémarre et l'installe.`);
    await smp.reset().catch(() => {});
  } catch (e) { msg(m, phrase(e), true); } finally { majEnCours = false; }
};

// Adresse directe de l'écran Tracer : index.html?tracer[&pts=lon,lat;lon,lat][&sport=gravel]
{
  const q = new URLSearchParams(location.search);
  if (q.has('tracer')) {
    if (q.get('sport')) try { localStorage.setItem('bikenav.sport', q.get('sport')); } catch { /* */ }
    aller('v-parcours'); tracer.ouvrir(null, q.get('pts'));
  }
}
