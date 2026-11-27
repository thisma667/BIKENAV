// Strava : connexion OAuth (une fois) et envoi d'un FIT. Les identifiants de
// l'« appli API » Strava de l'utilisateur restent dans ce téléphone.
const K = 'bikenav.strava';
const lire = () => { try { return JSON.parse(localStorage.getItem(K) || '{}'); } catch { return {}; } };
const ecrire = o => { try { localStorage.setItem(K, JSON.stringify(o)); } catch { /* stockage indisponible */ } };

export function etat() { const s = lire(); return { configure: !!(s.cid && s.csec), connecte: !!s.refresh, cid: s.cid || '' }; }

export function configurer(cid, csec) { ecrire({ ...lire(), cid: String(cid).trim(), csec: String(csec).trim() }); }

export function oublier() { try { localStorage.removeItem(K); } catch { /* */ } }

// Jeton anti-falsification (« state ») : un ?code= qui n'a pas été demandé par cette page est refusé
const KS = 'bikenav.strava.state';
export function connecter() {
  const s = lire();
  const etatOAuth = [...crypto.getRandomValues(new Uint8Array(16))].map(x => x.toString(16).padStart(2, '0')).join('');
  try { sessionStorage.setItem(KS, etatOAuth); } catch { /* */ }
  const retour = location.origin + location.pathname;
  location.href = 'https://www.strava.com/oauth/mobile/authorize?client_id=' + encodeURIComponent(s.cid) +
    '&redirect_uri=' + encodeURIComponent(retour) + '&response_type=code&approval_prompt=auto&scope=activity:write' +
    '&state=' + etatOAuth;
}

async function jeton(params) {
  const s = lire();
  const r = await fetch('https://www.strava.com/oauth/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: s.cid, client_secret: s.csec, ...params }),
  });
  if (!r.ok) throw new Error('Strava refuse la connexion (' + r.status + ')');
  const j = await r.json();
  ecrire({ ...s, acces: j.access_token, refresh: j.refresh_token, expire: j.expires_at });
  return j.access_token;
}

// Au retour de strava.com : ?code=… dans l'adresse
export async function retourOAuth() {
  const u = new URL(location.href), code = u.searchParams.get('code'), recu = u.searchParams.get('state');
  if (!code && !u.searchParams.has('error')) return false;
  let attendu = null;
  try { attendu = sessionStorage.getItem(KS); sessionStorage.removeItem(KS); } catch { /* */ }
  // l'adresse est nettoyée en gardant les autres paramètres (?demo…)
  for (const k of ['code', 'state', 'scope', 'error']) u.searchParams.delete(k);
  history.replaceState(null, '', u.pathname + u.search);
  if (!code) throw new Error('Connexion Strava refusée');
  if (!attendu || recu !== attendu) throw new Error('Connexion Strava refusée : demande non lancée depuis cette page');
  await jeton({ code, grant_type: 'authorization_code' });
  return true;
}

async function acces() {
  const s = lire();
  if (!s.refresh) throw new Error('Strava non connecté');
  if (s.acces && s.expire && s.expire * 1000 > Date.now() + 60000) return s.acces;
  return jeton({ refresh_token: s.refresh, grant_type: 'refresh_token' });
}

// Envoie un FIT ; renvoie l'adresse de l'activité quand Strava l'a traitée
export async function envoyerFit(nom, octets, suivi) {
  const tok = await acces();
  const f = new FormData();
  f.append('file', new Blob([octets], { type: 'application/octet-stream' }), nom);
  f.append('data_type', 'fit');
  f.append('external_id', 'bikenav-' + nom);
  let r = await fetch('https://www.strava.com/api/v3/uploads', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: f });
  if (!r.ok) throw new Error('envoi refusé par Strava (' + r.status + ')');
  let up = await r.json();
  for (let i = 0; i < 20 && !up.activity_id && !up.error; i++) {
    if (suivi) suivi(up.status);
    await new Promise(res => setTimeout(res, 1500));
    r = await fetch('https://www.strava.com/api/v3/uploads/' + up.id, { headers: { Authorization: 'Bearer ' + tok } });
    up = await r.json();
  }
  if (up.error) throw new Error(up.error);
  return up.activity_id ? 'https://www.strava.com/activities/' + up.activity_id : null;
}
