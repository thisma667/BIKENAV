// BikeNav — format de carte compact « BNCARTE1 » (portage de tools/carte/format_carte.py).
// Spécification : docs/carte.md du dépôt firmware. Tout est petit-boutiste.

import { crc32, pyRound } from "./pymath.js";

export const MAGIC = "BNCARTE1";
export const VERSION = 2;
export const TAILLE_ENTETE = 96;
export const TAILLE_REF = 12;
export const TAILLE_TRONCON = 13;
export const TAILLE_RDPT = 20;
export const TAILLE_BRANCHE = 4;

export const COUCHES = ["BATI", "EAU_SURF", "RIVIERE", "RUISSEAU", "RAIL", "CHEMIN", "CYCLABLE",
  "PETITE", "MOYENNE", "SECONDAIRE", "PRINCIPALE", "AUTOROUTE"];
export const C = Object.fromEntries(COUCHES.map((n, i) => [n, i]));
export const SURFACES = new Set([C.BATI, C.EAU_SURF]);

export const F_SENS_UNIQUE = 1;
export const F_RONDPOINT = 2;

const enc = new TextEncoder();

/** Tampon d'octets extensible. */
export class Octets {
  constructor(n = 256) { this.b = new Uint8Array(n); this.n = 0; }
  _place(k) {
    if (this.n + k > this.b.length) {
      let m = this.b.length * 2;
      while (m < this.n + k) m *= 2;
      const nb = new Uint8Array(m);
      nb.set(this.b.subarray(0, this.n));
      this.b = nb;
    }
  }
  push(v) { this._place(1); this.b[this.n++] = v; }
  ajouter(octets) {
    const o = octets instanceof Octets ? octets.vue() : octets;
    this._place(o.length);
    this.b.set(o, this.n);
    this.n += o.length;
  }
  get length() { return this.n; }
  vue() { return this.b.subarray(0, this.n); }
  copie() { return this.b.slice(0, this.n); }
}

/** Écriture petit-boutiste (équivalent de struct.pack). */
class Ecrivain {
  constructor(taille) {
    this.b = new Uint8Array(taille);
    this.dv = new DataView(this.b.buffer);
    this.i = 0;
  }
  i32(v) { this.dv.setInt32(this.i, v, true); this.i += 4; }
  u32(v) { this.dv.setUint32(this.i, v, true); this.i += 4; }
  i16(v) { this.dv.setInt16(this.i, v, true); this.i += 2; }
  u16(v) { this.dv.setUint16(this.i, v, true); this.i += 2; }
  u8(v) { this.b[this.i++] = v; }
  f32(v) { this.dv.setFloat32(this.i, v, true); this.i += 4; }
  octets(o) { this.b.set(o, this.i); this.i += o.length; }
}

function verifier(v, min, max, quoi) {
  if (!Number.isInteger(v) || v < min || v > max) throw new RangeError(`struct.error : ${quoi} hors limites (${v})`);
  return v;
}

export function zz(v) {
  return v < 0 ? -2 * v - 1 : 2 * v;
}

export function unzz(u) {
  return (u % 2) ? -(u + 1) / 2 : u / 2;
}

export function varint(u, out) {
  while (u >= 0x80) {
    out.push((u % 128) | 0x80);
    u = Math.floor(u / 128);
  }
  out.push(u);
}

export function lireVarint(b, i) {
  let r = 0, m = 1;
  for (;;) {
    const c = b[i++];
    r += (c & 0x7F) * m;
    if (c < 0x80) return [r, i];
    m *= 128;
  }
}

/** pts : [[x, y]] entiers (unités, relatifs au coin de la tuile). */
export function encoderObjet(pts, drapeaux, out) {
  varint(pts.length * 4 + drapeaux, out);
  let px = 0, py = 0;
  for (const [x, y] of pts) {
    varint(zz(x - px), out);
    varint(zz(y - py), out);
    px = x; py = y;
  }
}

/** couches : Map(indice -> [[pts, drapeaux], ...]) -> octets de la tuile. */
export function encoderTuile(couches) {
  let masque = 0;
  const corps = new Octets(1024), longueurs = [];
  for (let k = 0; k < COUCHES.length; k++) {
    const objs = couches.get(k);
    if (!objs || !objs.length) continue;
    masque |= 1 << k;
    const avant = corps.length;
    for (const [pts, fl] of objs) encoderObjet(pts, fl, corps);
    longueurs.push(corps.length - avant);
  }
  const out = new Octets(16 + corps.length);
  out.push(masque & 0xFF);
  out.push(masque >> 8);
  for (const L of longueurs) varint(L, out);
  out.ajouter(corps);
  return out.copie();
}

/** octets -> Map(indice -> [[pts, drapeaux]]) */
export function decoderTuile(b) {
  const masque = b[0] | (b[1] << 8);
  let i = 2;
  const Ls = [], ks = [];
  for (let k = 0; k < 16; k++) if ((masque >> k) & 1) ks.push(k);
  for (let n = 0; n < ks.length; n++) {
    let L;
    [L, i] = lireVarint(b, i);
    Ls.push(L);
  }
  const out = new Map();
  for (let n = 0; n < ks.length; n++) {
    const fin = i + Ls[n], objs = [];
    while (i < fin) {
      let h, u;
      [h, i] = lireVarint(b, i);
      const np = Math.floor(h / 4), fl = h % 4;
      let x = 0, y = 0;
      const pts = [];
      for (let j = 0; j < np; j++) {
        [u, i] = lireVarint(b, i); x += unzz(u);
        [u, i] = lireVarint(b, i); y += unzz(u);
        pts.push([x, y]);
      }
      objs.push([pts, fl]);
    }
    out.set(ks[n], objs);
  }
  return out;
}

function utf8Tronque(s, n) {
  const e = enc.encode(s);
  return e.length > n ? e.subarray(0, n) : e;
}

/** [[x, y, s, ref]] -> { octets, nTroncons, nNumeros } */
export function tableRefs(troncons) {
  let noms = [];
  for (const t of troncons) if (t[3] && !noms.includes(t[3])) noms.push(t[3]);
  noms = noms.slice(0, 255);
  const trs = troncons.slice(0, 65535);
  const w = new Ecrivain(noms.length * TAILLE_REF + trs.length * TAILLE_TRONCON);
  for (const n of noms) {
    const e = utf8Tronque(n, TAILLE_REF - 1);
    w.octets(e);
    w.i += TAILLE_REF - e.length;
  }
  for (const [x, y, s, r] of trs) {
    const k = noms.includes(r) ? noms.indexOf(r) + 1 : 0;
    w.i32(verifier(pyRound(x * 10), -2147483648, 2147483647, "x_dm"));
    w.i32(verifier(pyRound(y * 10), -2147483648, 2147483647, "y_dm"));
    w.f32(s);
    w.u8(k);
  }
  return { octets: w.b, nTroncons: Math.min(troncons.length, 65535), nNumeros: noms.length };
}

/**
 * entete : { lat0, lon0, kx, ky, unit_cm, tile_shift, nom } ;
 * tuiles : Map(clé -> { tx, ty, octets }) ; rdpts : liste (branches :
 * [[angle_u16, classe, drapeaux]]) ; troncons : [[x, y, s, ref]].
 * Renvoie le fichier complet (Uint8Array).
 */
export function ecrire(entete, tuiles, rdpts, troncons = []) {
  const cles = Array.from(tuiles.values()).sort((a, b) => (a.ty - b.ty) || (a.tx - b.tx));
  const n = cles.length;
  const offIndex = TAILLE_ENTETE;
  // ronds-points
  let tRd = 0;
  for (const r of rdpts) tRd += TAILLE_RDPT + TAILLE_BRANCHE * Math.min(15, r.branches.length);
  const rdw = new Ecrivain(tRd);
  for (const r of rdpts) {
    const br = r.branches.slice(0, 15);
    rdw.i32(verifier(r.x_dm, -2147483648, 2147483647, "x_dm"));
    rdw.i32(verifier(r.y_dm, -2147483648, 2147483647, "y_dm"));
    rdw.f32(r.s);
    rdw.u16(verifier(Math.min(65535, r.r_dm), 0, 65535, "r_dm"));
    rdw.u8(r.drapeaux); rdw.u8(br.length); rdw.u8(r.entree); rdw.u8(r.sortie);
    rdw.u8(verifier(r.num_velo, 0, 255, "num_velo")); rdw.u8(verifier(r.num_tout, 0, 255, "num_tout"));
    for (const [a, cl, fl] of br) { rdw.u16(a & 0xFFFF); rdw.u8(cl); rdw.u8(fl); }
  }
  const offRdpt = offIndex + 8 * n + 4;
  const refs = tableRefs(Array.from(troncons));
  const offRef = offRdpt + tRd;
  const offData = offRdpt + tRd + refs.octets.length;
  let tData = 0;
  for (const c of cles) tData += c.octets.length;
  const taille = offData + tData;
  const w = new Ecrivain(taille);
  // index
  w.i = TAILLE_ENTETE;
  let off = offData;
  for (const c of cles) {
    w.i16(verifier(c.tx, -32768, 32767, "tx"));
    w.i16(verifier(c.ty, -32768, 32767, "ty"));
    w.u32(off);
    off += c.octets.length;
  }
  w.u32(off);
  w.octets(rdw.b);
  w.octets(refs.octets);
  for (const c of cles) w.octets(c.octets);
  if (w.i !== taille) throw new Error("taille incohérente");
  const crc = crc32(w.b, TAILLE_ENTETE, taille);
  // en-tête
  const txs = n ? cles.map((c) => c.tx) : [0];
  const tys = n ? cles.map((c) => c.ty) : [0];
  const nom = utf8Tronque(entete.nom || "", 23);
  w.i = 0;
  for (let k = 0; k < 8; k++) w.u8(MAGIC.charCodeAt(k));
  w.u16(VERSION); w.u16(TAILLE_ENTETE);
  w.i32(verifier(pyRound(entete.lat0 * 1e7), -2147483648, 2147483647, "lat0"));
  w.i32(verifier(pyRound(entete.lon0 * 1e7), -2147483648, 2147483647, "lon0"));
  w.f32(entete.kx); w.f32(entete.ky);
  w.u16(entete.unit_cm); w.u8(entete.tile_shift); w.u8(COUCHES.length);
  w.u32(n); w.u32(offIndex); w.u32(rdpts.length); w.u32(offRdpt);
  w.u32(taille); w.u32(crc);
  w.i16(Math.min(...txs)); w.i16(Math.min(...tys)); w.i16(Math.max(...txs)); w.i16(Math.max(...tys));
  w.octets(nom);
  w.i = 88;
  w.u32(offRef); w.u16(refs.nTroncons); w.u8(refs.nNumeros); w.u8(TAILLE_REF);
  if (w.i !== TAILLE_ENTETE) throw new Error("en-tête : " + w.i);
  return w.b;
}

/** Relecture d'un fichier BNCARTE1 (versions 1 et 2) depuis ses octets. */
export class Carte {
  constructor(octets) {
    const b = octets;
    this.b = b;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    for (let k = 0; k < 8; k++) if (b[k] !== MAGIC.charCodeAt(k)) throw new Error("pas un fichier BNCARTE1");
    this.version = dv.getUint16(8, true);
    const hs = dv.getUint16(10, true);
    this.lat0 = dv.getInt32(12, true) / 1e7;
    this.lon0 = dv.getInt32(16, true) / 1e7;
    this.kx = dv.getFloat32(20, true);
    this.ky = dv.getFloat32(24, true);
    this.unit_cm = dv.getUint16(28, true);
    this.tile_shift = b[30];
    this.n_couches = b[31];
    this.n_tuiles = dv.getUint32(32, true);
    this.off_index = dv.getUint32(36, true);
    this.n_rdpt = dv.getUint32(40, true);
    this.off_rdpt = dv.getUint32(44, true);
    this.taille = dv.getUint32(48, true);
    this.crc = dv.getUint32(52, true);
    this.bbox = [dv.getInt16(56, true), dv.getInt16(58, true), dv.getInt16(60, true), dv.getInt16(62, true)];
    const dec = new TextDecoder("utf-8");
    const zone = b.subarray(64, this.version < 2 ? 96 : 88);
    const z = zone.indexOf(0);
    this.nom = dec.decode(z >= 0 ? zone.subarray(0, z) : zone);
    this.troncons = [];
    if (this.version >= 2) {
      const offRef = dv.getUint32(88, true), nTr = dv.getUint16(92, true);
      const nNoms = b[94], cas = b[95];
      const noms = [];
      for (let k = 0; k < nNoms; k++) {
        const c = b.subarray(offRef + cas * k, offRef + cas * (k + 1));
        const j = c.indexOf(0);
        noms.push(dec.decode(j >= 0 ? c.subarray(0, j) : c));
      }
      let i = offRef + cas * nNoms;
      for (let k = 0; k < nTr; k++) {
        const x = dv.getInt32(i, true), y = dv.getInt32(i + 4, true), s = dv.getFloat32(i + 8, true);
        const r = b[i + 12];
        i += TAILLE_TRONCON;
        this.troncons.push([x / 10.0, y / 10.0, s, r ? noms[r - 1] : ""]);
      }
    }
    if (crc32(b, hs) !== this.crc) throw new Error("CRC faux");
    this.cles = [];
    const offs = [];
    for (let k = 0; k < this.n_tuiles; k++) {
      this.cles.push([dv.getInt16(this.off_index + 8 * k, true), dv.getInt16(this.off_index + 8 * k + 2, true)]);
      offs.push(dv.getUint32(this.off_index + 8 * k + 4, true));
    }
    offs.push(dv.getUint32(this.off_index + 8 * this.n_tuiles, true));
    this.plage = new Map();
    this.cles.forEach(([tx, ty], i) => this.plage.set(tx + "," + ty, [offs[i], offs[i + 1]]));
    this.rdpts = [];
    let i = this.off_rdpt;
    for (let k = 0; k < this.n_rdpt; k++) {
      const r = {
        x_dm: dv.getInt32(i, true), y_dm: dv.getInt32(i + 4, true), s: dv.getFloat32(i + 8, true),
        r_dm: dv.getUint16(i + 12, true), drapeaux: b[i + 14], entree: b[i + 16], sortie: b[i + 17],
        num_velo: b[i + 18], num_tout: b[i + 19], branches: [],
      };
      const nb = b[i + 15];
      i += TAILLE_RDPT;
      for (let j = 0; j < nb; j++) r.branches.push([dv.getUint16(i + 4 * j, true), b[i + 4 * j + 2], b[i + 4 * j + 3]]);
      i += 4 * nb;
      this.rdpts.push(r);
    }
  }
  get uniteM() { return this.unit_cm / 100.0; }
  get tuileM() { return (1 << this.tile_shift) * this.uniteM; }
  tuile(tx, ty) {
    const p = this.plage.get(tx + "," + ty);
    return p ? decoderTuile(this.b.subarray(p[0], p[1])) : null;
  }
  octetsTuile(tx, ty) {
    const p = this.plage.get(tx + "," + ty);
    return p ? this.b.subarray(p[0], p[1]) : null;
  }
  fwd(lat, lon) { return [(lon - this.lon0) * this.kx, (lat - this.lat0) * this.ky]; }
}
