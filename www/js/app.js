// BikeNav Compagnon : écrans et enchaînements. Bluetooth : transport.js ; protocole : smp.js.
import { Smp } from './smp.js';
import * as strava from './strava.js';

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

// Aperçu du tracé d'un GPX (forme seulement, pour reconnaître le parcours)
function apercu(texte) {
  const pts = [...texte.matchAll(/lat="(-?[\d.]+)"\s+lon="(-?[\d.]+)"/g)].map(m => [+m[2], +m[1]]);
  if (pts.length < 2) return ico('i-route');
  const pas = Math.max(1, Math.floor(pts.length / 120)), p = pts.filter((_, i) => i % pas === 0);
  const k = Math.cos(p[0][1] * Math.PI / 180);
  const xs = p.map(q => q[0] * k), ys = p.map(q => -q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), e = Math.max(Math.max(...xs) - x0, Math.max(...ys) - y0) || 1;
  const d = p.map((_, i) => `${i ? 'L' : 'M'}${(2 + 28 * (xs[i] - x0) / e).toFixed(1)} ${(2 + 28 * (ys[i] - y0) / e).toFixed(1)}`).join('');
  // pathLength=1 : le tracé se dessine du départ à l'arrivée (voir .apercu path)
  return `<span class="apercu" aria-hidden="true"><svg viewBox="0 0 32 32"><path pathLength="1" d="${d}"/></svg></span>`;
}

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

$('f-parcours').onchange = async ev => {
  const ul = $('l-parcours');
  if (!exigerCompteur(ul)) { ev.target.value = ''; return; }
  if (ul.querySelector('[data-aller]')) ul.innerHTML = '';
  for (const f of ev.target.files) {
    const li = document.createElement('li'); ul.prepend(li);
    const nom = nomSur(f.name);
    if (!/\.(gpx|bncarte)$/.test(nom)) { li.innerHTML = `${ico('i-file', 'rate')}<span>${f.name}<small class="err">Seuls les .gpx et .bncarte sont acceptés</small></span>`; continue; }
    const data = new Uint8Array(await f.arrayBuffer()), t0 = Date.now();
    const vue = /\.gpx$/.test(nom) ? apercu(new TextDecoder().decode(data)) : ico('i-file');
    li.innerHTML = `${vue}<span>${nom}<small>0 %</small><span class="barre"><i></i></span></span>`;
    const sm = li.querySelector('small'), bar = li.querySelector('.barre i');
    try {
      await smp.envoyer('/BN:/' + nom, data, (o, n) => { sm.textContent = Math.round(100 * o / n) + ' % de ' + ko(n); bar.style.width = (100 * o / n) + '%'; });
      li.innerHTML = `${vue}<span>${nom}<small><b class="ok">✓ Envoyé</b> · ${ko(data.length)} en ${((Date.now() - t0) / 1000).toFixed(1)} s</small></span>`;
      if (/\.gpx$/.test(nom)) { memo.set('dernier', nom.replace(/\.gpx$/, '').replace(/[_-]+/g, ' ')); majTableau(); }
      toast('Parcours envoyé au compteur');
    } catch (e) {
      const t = e.rc === 11 ? 'Refusé : sortie en cours ou nom non accepté' : e.message;
      li.innerHTML = `${ico('i-file', 'rate')}<span>${nom}<small class="err">${t}</small></span>`;
      toast(t, true);
    }
  }
  ev.target.value = '';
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
