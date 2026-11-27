// BikeNav — construit la carte compacte BNCARTE1 d'un parcours
// (portage de tools/carte/construire_carte.py : même sortie, octet pour octet).
//
// Étapes : projection locale centrée sur le parcours ; classement des ways en
// couches ; découpe au couloir (cellules de 100 m) ; Douglas-Peucker ;
// quantification au mètre ; découpe aux bords des tuiles ; varints ;
// passages des ronds-points ; numéros de route.

import * as F from "./format.js";
import * as osm from "./osmbrut.js";
import * as RP from "./rondpoints.js";
import * as numeros from "./numeros.js";
import { pyRound, pyIntFloorDiv, formatFixed, Somme, hypot as osmHypot } from "./pymath.js";

const C = F.C;
const tag = osm.tag;

export const HW_COUCHE = new Map(Object.entries({
  motorway: "AUTOROUTE", motorway_link: "AUTOROUTE", trunk: "AUTOROUTE", trunk_link: "AUTOROUTE",
  primary: "PRINCIPALE", primary_link: "PRINCIPALE",
  secondary: "SECONDAIRE", secondary_link: "SECONDAIRE",
  tertiary: "MOYENNE", tertiary_link: "MOYENNE",
  unclassified: "PETITE", residential: "PETITE", living_street: "PETITE",
  road: "PETITE", service: "PETITE", pedestrian: "PETITE", busway: "PETITE",
  cycleway: "CYCLABLE",
  track: "CHEMIN", path: "CHEMIN", footway: "CHEMIN", bridleway: "CHEMIN",
}));
export const TOL = new Map(Object.entries({ BATI: 5.0, EAU_SURF: 4.0, RIVIERE: 3.0, RUISSEAU: 3.0, RAIL: 3.0 }));
export const TOL_ROUTE = 2.0;
export const AIRE_MIN = new Map(Object.entries({ BATI: 1500.0, EAU_SURF: 300.0 }));

/** Couche de stockage d'un way (ou null). */
export function coucheWay(t) {
  const hw = tag(t, "highway");
  if (hw) {
    let c = HW_COUCHE.has(hw) ? HW_COUCHE.get(hw) : null;
    if (hw === "path" && tag(t, "bicycle") === "designated") c = "CYCLABLE";
    if (c && osm.couchesWay(t).includes("routes")) return c;
    return null;
  }
  const ww = tag(t, "waterway");
  if (ww === "river" || ww === "canal") return "RIVIERE";
  if (ww === "stream") return "RUISSEAU";
  if (tag(t, "natural") === "water") return "EAU_SURF";
  const rw = tag(t, "railway");
  if (rw === "rail" || rw === "light_rail" || rw === "narrow_gauge" || rw === "tram" || rw === "subway") return "RAIL";
  if (tag(t, "landuse") === "residential") return "BATI";
  return null;
}

export function drapeauxWay(t) {
  let fl = 0;
  if (RP.sens(t) !== 0) fl |= F.F_SENS_UNIQUE;
  if (RP.estAnneau(t)) fl |= F.F_RONDPOINT;
  return fl;
}

// clés numériques de cellules et de tuiles (|i|, |j| < 2^20)
const OFF = 1048576, MUL = 2097152;
const CLE = (i, j) => (i + OFF) * MUL + (j + OFF);

// ---------------------------------------------------------------- couloir

export class Couloir {
  constructor(xy, largeur, cell = 100.0) {
    this.cell = cell;
    this.ok = new Set();
    const [pts] = RP.reechantillonner(xy, cell / 2);
    const r = largeur + cell * 0.7072;
    const n = Math.trunc(Math.ceil(r / cell));
    const r2 = r * r;
    const ok = this.ok;
    for (const [x, y] of pts) {
      const i0 = Math.floor(x / cell), j0 = Math.floor(y / cell);
      for (let i = i0 - n; i <= i0 + n; i++) {
        const cx = (i + 0.5) * cell;
        const dx = cx - x, dx2 = dx * dx;
        for (let j = j0 - n; j <= j0 + n; j++) {
          const dy = (j + 0.5) * cell - y;
          // (cx - x) ** 2 + (cy - y) ** 2 <= r * r
          if (dx2 + dy * dy <= r2) ok.add(CLE(i, j));
        }
      }
    }
  }
  dedans(x, y) {
    return this.ok.has(CLE(Math.floor(x / this.cell), Math.floor(y / this.cell)));
  }
  /** Tuiles (taille T m) qui touchent le couloir (Set de clés). */
  tuiles(T) {
    const out = new Set();
    const cell = this.cell;
    for (const c of this.ok) {
      const i = Math.floor(c / MUL) - OFF, j = (c % MUL) - OFF;
      for (const x of [i * cell, (i + 1) * cell - 1e-6]) {
        for (const y of [j * cell, (j + 1) * cell - 1e-6]) {
          out.add(CLE(Math.floor(x / T), Math.floor(y / T)));
        }
      }
    }
    return out;
  }
}

export function couperCouloir(xy, couloir, pas = 25.0) {
  const morceaux = [];
  let cur = [];
  for (let i = 0; i + 1 < xy.length; i++) {
    const [x0, y0] = xy[i], [x1, y1] = xy[i + 1];
    const L = osmHypot(x1 - x0, y1 - y0);
    const n = Math.max(1, pyIntFloorDiv(L, pas));
    for (let k = 0; k < n; k++) {
      const t0 = k / n, t1 = (k + 1) / n;
      const a = [x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0];
      const b = [x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1];
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
      if (couloir.dedans(a[0], a[1]) || couloir.dedans(b[0], b[1]) || couloir.dedans(mx, my)) {
        if (!cur.length) cur.push(a);
        cur.push(b);
      } else if (cur.length) {
        morceaux.push(cur);
        cur = [];
      }
    }
  }
  if (cur.length >= 2) morceaux.push(cur);
  return morceaux;
}

// ---------------------------------------------------------------- tuiles

/** Polyligne (m) -> Map(clé -> {tx, ty, morceaux}) découpée aux bords des tuiles. */
export function couperTuilesLigne(pts, T) {
  const out = new Map();
  let cur = [], cle = null, ctx = 0, cty = 0;
  const ranger = () => {
    let e = out.get(cle);
    if (!e) { e = { tx: ctx, ty: cty, morceaux: [] }; out.set(cle, e); }
    e.morceaux.push(cur);
  };
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
    let ts = [0.0, 1.0];
    for (const [a, b] of [[x0, x1], [y0, y1]]) {
      if (a !== b) {
        const lo = a < b ? a : b, hi = a < b ? b : a;
        let k = Math.floor(lo / T) + 1;
        while (k * T < hi) {
          ts.push((k * T - a) / (b - a));
          k += 1;
        }
      }
    }
    ts = Array.from(new Set(ts)).sort((u, v) => u - v);
    for (let n = 0; n + 1 < ts.length; n++) {
      const u0 = ts[n], u1 = ts[n + 1];
      const pa = [pyRound(x0 + (x1 - x0) * u0), pyRound(y0 + (y1 - y0) * u0)];
      const pb = [pyRound(x0 + (x1 - x0) * u1), pyRound(y0 + (y1 - y0) * u1)];
      const um = (u0 + u1) / 2;
      const mx = x0 + (x1 - x0) * um, my = y0 + (y1 - y0) * um;
      const tx = Math.floor(mx / T), ty = Math.floor(my / T);
      const k2 = CLE(tx, ty);
      if (k2 !== cle) {
        if (cle !== null && cur.length >= 2) ranger();
        cle = k2; ctx = tx; cty = ty; cur = [pa];
      }
      const der = cur[cur.length - 1];
      if (pb[0] !== der[0] || pb[1] !== der[1]) cur.push(pb);
    }
  }
  if (cle !== null && cur.length >= 2) ranger();
  return out;
}

function clipPoly(poly, axe, val, garderSup) {
  const out = [];
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const p = poly[i], q = poly[(i + 1) % n];
    const pin = garderSup ? p[axe] >= val : p[axe] <= val;
    const qin = garderSup ? q[axe] >= val : q[axe] <= val;
    if (pin) out.push(p);
    if (pin !== qin) {
      const t = (val - p[axe]) / (q[axe] - p[axe]);
      out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  return out;
}

/** Aire signée d'un anneau de flottants (sum() de Python). */
export function aire(ring) {
  const n = ring.length;
  const s = new Somme();
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    s.ajouter(p[0] * q[1] - q[0] * p[1]);
  }
  return 0.5 * s.valeur();
}

/** Aire signée d'un anneau d'entiers (somme entière exacte). */
function aireEntiere(ring) {
  const n = ring.length;
  let s = 0;
  for (let i = 0; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    s += p[0] * q[1] - q[0] * p[1];
  }
  if (!Number.isSafeInteger(s)) {        // repli exact (jamais atteint en pratique)
    let b = 0n;
    for (let i = 0; i < n; i++) {
      const p = ring[i], q = ring[(i + 1) % n];
      b += BigInt(p[0]) * BigInt(q[1]) - BigInt(q[0]) * BigInt(p[1]);
    }
    return 0.5 * Number(b);
  }
  return 0.5 * s;
}

/** Anneau (m, non répété) -> Map(clé -> {tx, ty, anneau entier}). */
export function couperTuilesSurface(ring, T, garder) {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const [x, y] of ring) {
    if (x < minX) minX = x; if (x > maxX) maxX = x;
    if (y < minY) minY = y; if (y > maxY) maxY = y;
  }
  const out = new Map();
  const tx1 = Math.floor(maxX / T), ty0 = Math.floor(minY / T), ty1 = Math.floor(maxY / T);
  for (let tx = Math.floor(minX / T); tx <= tx1; tx++) {
    const col = clipPoly(clipPoly(ring, 0, tx * T, true), 0, (tx + 1) * T, false);
    if (col.length < 3) continue;
    for (let ty = ty0; ty <= ty1; ty++) {
      const cle = CLE(tx, ty);
      if (!garder.has(cle)) continue;
      const p = clipPoly(clipPoly(col, 1, ty * T, true), 1, (ty + 1) * T, false);
      const q = [];
      for (const [x, y] of p) {
        const r = [pyRound(x), pyRound(y)];
        const d = q[q.length - 1];
        if (!q.length || d[0] !== r[0] || d[1] !== r[1]) q.push(r);
      }
      if (q.length > 1 && q[0][0] === q[q.length - 1][0] && q[0][1] === q[q.length - 1][1]) q.pop();
      if (q.length >= 3 && Math.abs(aireEntiere(q)) >= 4) out.set(cle, { tx, ty, anneau: q });
    }
  }
  return out;
}

// ---------------------------------------------------------------- construction

/**
 * gpx : [[lat, lon], ...] ; bruts : contenus décompressés des fichiers bruts ;
 * nom : nom du parcours (en-tête). Renvoie { octets, res } (res : comme le
 * dictionnaire renvoyé par construire_carte.construire).
 */
export function construireCarte(gpx, bruts, { couloirM = 1000.0, T = 512, nom = "Parcours" } = {}) {
  let laMin = Infinity, laMax = -Infinity, loMin = Infinity, loMax = -Infinity;
  for (const [la, lo] of gpx) {
    if (la < laMin) laMin = la; if (la > laMax) laMax = la;
    if (lo < loMin) loMin = lo; if (lo > loMax) loMax = lo;
  }
  const lat0 = (laMin + laMax) / 2, lon0 = (loMin + loMax) / 2;
  const pr = new osm.Projection(lat0, lon0);
  const gxy = gpx.map(([a, b]) => pr.fwd(a, b));
  const cou = new Couloir(gxy, couloirM);
  const tuilesOk = cou.tuiles(T);

  const brut = new osm.Brut();
  for (const b of bruts) brut.ajouter(b instanceof osm.Brut ? b.elements() : osm.Brut.depuis(b).elements());
  const ways = brut.ways(), nodes = brut.nodes();

  const shift = Math.round(Math.log2(T));
  if (2 ** shift !== T) throw new Error("taille de tuile : puissance de 2");
  const contenu = new Map();       // clé -> { tx, ty, couches: Map(k -> [[pts, fl]]) }
  const stats = { ways: 0, pts_osm: 0, pts_garde: 0, objets: 0 };
  const parCouche = new Map();

  const ajouter = (cle, tx, ty, k, pts, fl) => {
    const ox = tx * T, oy = ty * T;
    const loc = pts.map(([x, y]) => [x - ox, y - oy]);
    let e = contenu.get(cle);
    if (!e) { e = { tx, ty, couches: new Map() }; contenu.set(cle, e); }
    let l = e.couches.get(k);
    if (!l) { l = []; e.couches.set(k, l); }
    l.push([loc, fl]);
    stats.objets += 1;
    stats.pts_garde += loc.length;
    parCouche.set(k, (parCouche.get(k) || 0) + loc.length);
  };

  for (const w of ways) {
    const cname = coucheWay(w.tags);
    if (cname === null) continue;
    const k = C[cname];
    let xy = w.geometry.map(([a, b]) => pr.fwd(a, b));
    stats.ways += 1;
    stats.pts_osm += xy.length;
    if (F.SURFACES.has(k)) {
      if (xy.length < 4 || w.nodes[0] !== w.nodes[w.nodes.length - 1]) continue;
      let ring = xy.slice(0, -1);
      if (Math.abs(aire(ring)) < AIRE_MIN.get(cname)) continue;
      const keep = osm.douglasPeucker(ring.concat([ring[0]]), TOL.get(cname));
      ring = keep.slice(0, -1).map((i) => ring[i]);
      if (ring.length < 3) continue;
      for (const [cle, e] of couperTuilesSurface(ring, T, tuilesOk)) ajouter(cle, e.tx, e.ty, k, e.anneau, 0);
      continue;
    }
    const fl = drapeauxWay(w.tags);
    if (RP.sens(w.tags) < 0) xy = xy.slice().reverse();
    const tol = TOL.has(cname) ? TOL.get(cname) : TOL_ROUTE;
    for (let m of couperCouloir(xy, cou)) {
      const keep = osm.douglasPeucker(m, tol);
      m = keep.map((i) => m[i]);
      for (const [cle, e] of couperTuilesLigne(m, T)) {
        for (const p of e.morceaux) ajouter(cle, e.tx, e.ty, k, p, fl);
      }
    }
  }

  const tuiles = new Map();
  for (const [cle, e] of contenu) tuiles.set(cle, { tx: e.tx, ty: e.ty, octets: F.encoderTuile(e.couches) });

  // ronds-points
  const anneaux = RP.trouverAnneaux(ways, nodes, pr);
  const pas = RP.passages(anneaux, gxy);
  const rd = pas.map((p) => {
    const an = anneaux[p.anneau];
    return {
      x_dm: pyRound(an.cx * 10), y_dm: pyRound(an.cy * 10),
      s: p.s, r_dm: pyRound(an.r * 10), drapeaux: p.fl,
      entree: p.entree, sortie: p.sortie, num_velo: p.num_velo, num_tout: p.num_tout,
      branches: an.branches.map((b) => [pyRound(b.ang / (2 * Math.PI) * 65536) & 0xFFFF, b.classe, b.fl]),
    };
  });
  // numéros de route le long du GPX (format 2)
  const trs = numeros.troncons(ways, pr, gxy, RP.reechantillonner);
  const octets = F.ecrire({ lat0, lon0, kx: pr.kx, ky: pr.ky, unit_cm: 100, tile_shift: shift, nom },
    tuiles, rd, trs);
  const res = {
    taille: octets.length, tuiles: tuiles.size, stats, par_couche: parCouche,
    anneaux, passages: pas, proj: pr, gxy, nom,
    tailles_tuiles: Array.from(tuiles.values(), (v) => v.octets.length).sort((a, b) => a - b),
    troncons: trs, octets_refs: F.tableRefs(trs).octets.length,
  };
  return { octets, res };
}

/** Résumé (comme ecrire_resume) : tailles, somme de contrôle des points
 * décodés, passages de ronds-points ; `texte` = contenu du fichier .resume. */
export function resumer(octets) {
  const c = new F.Carte(octets);
  let npts = 0, somme = 0;
  const M = 4294967296;
  for (const [tx, ty] of c.cles) {
    for (const [k, objs] of c.tuile(tx, ty)) {
      for (const [pts, fl] of objs) {
        for (const [x, y] of pts) {
          npts += 1;
          const v = somme + (x + 3 * y + 7 * fl + 11 * k) * (1 + (npts & 7));
          somme = ((v % M) + M) % M;
        }
      }
    }
  }
  const passages = c.rdpts.map((r) => ({ s: r.s, num_velo: r.num_velo, num_tout: r.num_tout, branches: r.branches.length }));
  let texte = `taille ${c.taille}\ntuiles ${c.n_tuiles}\nrdpt ${c.n_rdpt}\npoints ${npts}\nsomme ${somme}\n`;
  for (const p of passages) texte += `passage ${formatFixed(p.s, 1)} ${p.num_velo} ${p.num_tout} ${p.branches}\n`;
  return { taille: c.taille, tuiles: c.n_tuiles, rdpt: c.n_rdpt, points: npts, somme, passages, texte };
}
