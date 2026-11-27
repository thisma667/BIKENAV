// Compteur fictif (adresse ?demo) : pour essayer les écrans sans compteur.
// Mêmes règles d'accès aux fichiers que le firmware (sans_fil_chemin_permis).
import { encode, decode } from './cbor.js';

const disque = new Map();
globalThis.__disqueDemo = disque;   // lu par les essais d'écran (compteur fictif seulement)
const txt = s => new TextEncoder().encode(s);
// FIT terminé : taille des données (octets 4 à 7) renseignée ; 0 = sortie en cours ou interrompue
const fit = (n, fini = true) => { const b = new Uint8Array(n); b.set(txt('.FIT'), 8); b[0] = 14; if (fini) new DataView(b.buffer).setUint32(4, n - 16, true); return b; };
disque.set('/BN:/SORTIES/2026-11-22_09h12.fit', fit(48210));
disque.set('/BN:/SORTIES/2026-11-24_14h05.fit', fit(61877));
disque.set('/BN:/SORTIES/index.txt', txt('2026-11-22_09h12.fit\n2026-11-24_14h05.fit\n'));
const images = [{ slot: 0, version: '0.10.0', hash: new Uint8Array(32).fill(7), confirmed: true, active: true }];
// ?demo&sortie : compteur en pleine sortie (envois refusés, dernière sortie non terminée)
let enSortie = new URLSearchParams(location.search).has('sortie');
if (enSortie) {
  disque.set('/BN:/SORTIES/2026-11-27_08h40.fit', fit(30500, false));
  disque.set('/BN:/SORTIES/index.txt', txt('2026-11-22_09h12.fit\n2026-11-24_14h05.fit\n2026-11-27_08h40.fit\n'));
}

function permis(c, w) {
  if (!c || !c.startsWith('/BN:/')) return false;
  const n = c.slice(5);
  if (!n || n.includes('..')) return false;
  if (!w) return true;
  return !enSortie && !n.includes('/') && /\.(gpx|bncarte)$/i.test(n);
}

function traiter(g, id, op, b) {
  if (g === 0 && id === 6) return { buf_size: 1024, buf_count: 2 };
  if (g === 0 && id === 0) return { r: b.d };
  if (g === 0 && id === 5) return {};
  if (g === 8 && id === 0) {
    if (!permis(b.name, op === 2)) return { rc: 11 };
    if (op === 2) {
      const cur = b.off === 0 ? new Uint8Array(b.len) : disque.get(b.name);
      cur.set(b.data, b.off); disque.set(b.name, cur);
      return { off: b.off + b.data.length };
    }
    const f = disque.get(b.name); if (!f) return { rc: 5 };
    const r = { off: b.off, data: f.subarray(b.off, b.off + 512) };
    if (b.off === 0) r.len = f.length;
    return r;
  }
  if (g === 8 && id === 1) { const f = disque.get(b.name); return f ? { len: f.length } : { rc: 5 }; }
  // groupe BikeNav 64 (firmware 0.10.0) : liste, suppression, renommage ; disque de 3 172 Ko
  if (g === 64 && id === 0) {
    const f = [...disque.entries()].filter(([k]) => /^\/BN:\/[^/]+\.(gpx|bncarte)$/i.test(k)).map(([k, v]) => ({ n: k.slice(5), s: v.length }));
    const pris = [...disque.values()].reduce((x, v) => x + v.length, 0);
    return { f, plus: 0, sorties: [...disque.keys()].filter(k => k.endsWith('.fit')).length, libre: Math.max(0, 3172 - Math.ceil(pris / 1024)), total: 3172 };
  }
  if (g === 64 && (id === 1 || id === 2)) {
    if (enSortie) return { rc: 11 };
    const de = id === 1 ? b.name : b.from;
    const ok = id === 1 ? (permis(de, true) || /^\/BN:\/SORTIES\/[^/]+\.fit$/i.test(de)) : permis(b.from, true) && permis(b.to, true);
    if (!ok) return { rc: 11 };
    if (!disque.has(de)) return { rc: 5 };
    if (id === 2) disque.set(b.to, disque.get(de));
    disque.delete(de);
    if (id === 1 && de.endsWith('.fit')) {
      const n = de.slice('/BN:/SORTIES/'.length), ix = new TextDecoder().decode(disque.get('/BN:/SORTIES/index.txt') || new Uint8Array());
      disque.set('/BN:/SORTIES/index.txt', txt(ix.split('\n').filter(l => l && l !== n).map(l => l + '\n').join('')));
    }
    return {};
  }
  if (g === 1 && id === 0) return { images };
  if (g === 1 && id === 1) { if (enSortie) return { rc: 10 }; return { off: b.off + b.data.length }; }
  return { rc: 8 };
}

export async function connecter() {
  await new Promise(r => setTimeout(r, 400));
  let fin = null;
  return {
    nom: 'BikeNav (démo)', mtu: 185,
    async request(f) {
      const len = (f[2] << 8) | f[3], g = (f[4] << 8) | f[5];
      const rsp = encode(traiter(g, f[7], f[0], len ? decode(f.subarray(8, 8 + len)) : {}));
      const o = new Uint8Array(8 + rsp.length);
      o.set(f.subarray(0, 8)); o[0] = f[0] + 1; o[2] = rsp.length >> 8; o[3] = rsp.length & 0xff; o.set(rsp, 8);
      await new Promise(r => setTimeout(r, 4));
      return o;
    },
    async deconnecter() { if (fin) fin(); },
    surDeconnexion(cb) { fin = cb; },
  };
}
