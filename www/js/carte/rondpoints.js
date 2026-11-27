// BikeNav — ronds-points : anneaux OSM, branches, passages du GPX, numéro de
// sortie (portage de tools/carte/rondpoints.py ; règles dans docs/carte.md).

import { hypot, atan2, pyMod, pyIntFloorDiv, radians, degrees, Somme } from "./pymath.js";
import { tag } from "./osmbrut.js";

export const B_SORTIE_INTERDITE = 1;
export const B_ENTREE_INTERDITE = 2;
export const B_NON_ROUTIER = 4;
export const B_VELO_INTERDIT = 8;
export const B_PRIVE = 16;
export const B_COMPTEE = 32;
export const B_COMPTEE_TOUT = 64;

export const R_MINI = 1;
export const R_HORAIRE = 2;
export const R_SORTIE_NON_COMPTEE = 4;
export const R_INCOMPLET = 8;
export const R_DOUTEUX = 16;

export const ROUTES = new Set(["trunk", "trunk_link", "primary", "primary_link", "secondary", "secondary_link",
  "tertiary", "tertiary_link", "unclassified", "residential", "living_street",
  "service", "road", "track", "busway"]);
export const AUTOROUTES = new Set(["motorway", "motorway_link"]);
export const NON_ROUTIERS = new Set(["footway", "path", "cycleway", "bridleway", "pedestrian", "steps",
  "corridor", "via_ferrata"]);
export const CLASSE = new Map(Object.entries({
  motorway: 0, motorway_link: 0, trunk: 1, trunk_link: 1,
  primary: 2, primary_link: 2, secondary: 3, secondary_link: 3,
  tertiary: 4, tertiary_link: 4, unclassified: 5, residential: 5,
  living_street: 5, road: 5, busway: 5, service: 6, track: 6,
}));
export const CLASSE_NON_ROUTIER = 7;
export const ANNEAU = ["roundabout", "circular"];

const DEUX_PI = 2 * Math.PI;

export function estAnneau(tags) {
  const j = tag(tags, "junction");
  return j === "roundabout" || j === "circular";
}

/** +1 sens unique dans le sens du way, -1 inverse, 0 double sens. */
export function sens(tags) {
  const o = tag(tags, "oneway", "");
  if (o === "yes" || o === "true" || o === "1") return 1;
  if (o === "-1" || o === "reverse") return -1;
  if (estAnneau(tags) && o !== "no") return 1;
  const hw = tag(tags, "highway");
  if ((hw === "motorway" || hw === "motorway_link") && o !== "no") return 1;
  return 0;
}

function veloContresens(tags) {
  if (tag(tags, "oneway:bicycle") === "no") return true;
  for (const k of ["cycleway", "cycleway:left", "cycleway:right", "cycleway:both"]) {
    if (String(tag(tags, k, "")).startsWith("opposite")) return true;
  }
  return false;
}

function prive(tags) {
  const acc = tag(tags, "access", ""), vel = tag(tags, "bicycle", "");
  return (acc === "private" || acc === "no") && !(vel === "yes" || vel === "designated" || vel === "permissive");
}

export function drapeauxBranche(tags, direction) {
  const hw = tag(tags, "highway", "");
  const s = sens(tags);
  let fl = 0;
  const sortieAuto = !(s !== 0 && s !== direction);
  const entreeAuto = !(s !== 0 && s === direction);
  if (!sortieAuto) fl |= B_SORTIE_INTERDITE;
  if (!entreeAuto) fl |= B_ENTREE_INTERDITE;
  const sortieVelo = sortieAuto || veloContresens(tags);
  if (NON_ROUTIERS.has(hw) || !(ROUTES.has(hw) || AUTOROUTES.has(hw))) fl |= B_NON_ROUTIER;
  if (AUTOROUTES.has(hw) || tag(tags, "motorroad") === "yes" || tag(tags, "bicycle") === "no") fl |= B_VELO_INTERDIT;
  if (prive(tags)) fl |= B_PRIVE;
  if (ROUTES.has(hw) && sortieVelo && !(fl & (B_VELO_INTERDIT | B_PRIVE | B_NON_ROUTIER))) fl |= B_COMPTEE;
  if ((ROUTES.has(hw) || AUTOROUTES.has(hw)) && sortieAuto && !(fl & (B_PRIVE | B_NON_ROUTIER))) fl |= B_COMPTEE_TOUT;
  return fl;
}

function angle(cx, cy, x, y) {
  return atan2(y - cy, x - cx);
}

function dang(a, b) {
  const d = pyMod(b - a, DEUX_PI);
  return Math.min(d, DEUX_PI - d);
}

export class Anneau {
  constructor() {
    this.noeuds = [];
    this.xy = [];
    this.cx = this.cy = 0.0;
    this.r = 0.0;
    this.mini = false;
    this.incomplet = false;
    this.horaire = false;
    this.branches = [];
    this.ways = [];
  }
}

function pointADistance(cx, cy, pts, d) {
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1], [x1, y1] = pts[i];
    const d0 = hypot(x0 - cx, y0 - cy), d1 = hypot(x1 - cx, y1 - cy);
    if (d1 >= d) {
      if (d1 === d0) return [x1, y1];
      const t = Math.max(0.0, Math.min(1.0, (d - d0) / (d1 - d0)));
      return [x0 + t * (x1 - x0), y0 + t * (y1 - y0)];
    }
  }
  return pts[pts.length - 1];
}

/** ways, nodes : éléments OSM ; proj : Projection. Renvoie [Anneau]. */
export function trouverAnneaux(ways, nodes, proj) {
  const pos = new Map();
  for (const w of ways) {
    const n = Math.min(w.nodes.length, w.geometry.length);
    for (let i = 0; i < n; i++) pos.set(w.nodes[i], proj.fwd(w.geometry[i][0], w.geometry[i][1]));
  }
  const routes = ways.filter((w) => Object.prototype.hasOwnProperty.call(w.tags, "highway"));
  const ringWays = routes.filter((w) => estAnneau(w.tags));
  const parent = new Map();
  const find = (a) => {
    while (parent.get(a) !== a) {
      parent.set(a, parent.get(parent.get(a)));
      a = parent.get(a);
    }
    return a;
  };
  for (const w of ringWays) {
    for (const n of w.nodes) if (!parent.has(n)) parent.set(n, n);
    for (let i = 0; i + 1 < w.nodes.length; i++) {
      const ra = find(w.nodes[i]), rb = find(w.nodes[i + 1]);
      if (ra !== rb) parent.set(ra, rb);
    }
  }
  const comp = new Map();
  for (const w of ringWays) {
    const r = find(w.nodes[0]);
    if (!comp.has(r)) comp.set(r, []);
    comp.get(r).push(w);
  }
  const parNoeud = new Map();
  for (const w of routes) {
    w.nodes.forEach((n, k) => {
      if (!parNoeud.has(n)) parNoeud.set(n, []);
      parNoeud.get(n).push([w, k]);
    });
  }
  const out = [];
  for (const ws of comp.values()) {
    const succ = new Map();
    for (const w of ws) {
      const s = sens(w.tags);
      const ns = s >= 0 ? w.nodes : w.nodes.slice().reverse();
      for (let i = 0; i + 1 < ns.length; i++) if (ns[i] !== ns[i + 1]) succ.set(ns[i], ns[i + 1]);
    }
    const preds = new Set(succ.values());
    const debut = [];
    for (const n of succ.keys()) if (!preds.has(n)) debut.push(n);
    const an = new Anneau();
    an.ways = ws;
    an.incomplet = debut.length > 0;
    let n0;
    if (debut.length) n0 = debut[0];
    else {
      for (const n of succ.keys()) if (n0 === undefined || n < n0) n0 = n;
    }
    const seq = [], vu = new Set();
    let n = n0;
    while (n !== undefined && !vu.has(n)) {
      vu.add(n);
      seq.push(n);
      n = succ.get(n);
    }
    if (seq.length < 3) continue;
    if (n === undefined) an.incomplet = true;
    an.noeuds = seq;
    an.xy = seq.map((k) => pos.get(k));
    const L = seq.length;
    let sx = new Somme(), sy = new Somme();
    for (const p of an.xy) sx.ajouter(p[0]);
    for (const p of an.xy) sy.ajouter(p[1]);
    an.cx = sx.valeur() / L;
    an.cy = sy.valeur() / L;
    const sr = new Somme();
    for (const p of an.xy) sr.ajouter(hypot(p[0] - an.cx, p[1] - an.cy));
    an.r = sr.valeur() / L;
    const sa = new Somme();
    for (let i = 0; i < L; i++) {
      const p = an.xy[i], q = an.xy[(i + 1) % L];
      sa.ajouter(p[0] * q[1] - q[0] * p[1]);
    }
    an.horaire = sa.valeur() < 0;
    const idsAnneau = new Set(seq);
    const ringIds = new Set(ws.map((w) => w.id));
    seq.forEach((nid, rang) => {
      for (const [w, k] of parNoeud.get(nid) || []) {
        if (ringIds.has(w.id)) continue;
        for (const d of [1, -1]) {
          const j = k + d;
          if (j < 0 || j >= w.nodes.length || idsAnneau.has(w.nodes[j])) continue;
          ajouterBranche(an, nid, rang, w, k, d, pos);
        }
      }
    });
    ordonner(an);
    out.push(an);
  }
  for (const nd of nodes) {
    if (tag(nd.tags, "highway") !== "mini_roundabout") continue;
    const nid = nd.id;
    const an = new Anneau();
    an.mini = true;
    an.noeuds = [nid];
    [an.cx, an.cy] = proj.fwd(nd.lat, nd.lon);
    an.xy = [[an.cx, an.cy]];
    an.r = 0.0;
    an.horaire = tag(nd.tags, "direction") === "clockwise";
    for (const [w, k] of parNoeud.get(nid) || []) {
      for (const d of [1, -1]) {
        const j = k + d;
        if (j >= 0 && j < w.nodes.length) ajouterBranche(an, nid, 0, w, k, d, pos);
      }
    }
    if (an.branches.length >= 2) {
      ordonner(an);
      out.push(an);
    }
  }
  return out;
}

function ajouterBranche(an, nid, rang, w, k, d, pos) {
  const ns = [];
  if (d > 0) for (let i = k; i < w.nodes.length; i++) ns.push(w.nodes[i]);
  else for (let i = k; i >= 0; i--) ns.push(w.nodes[i]);
  const pts = ns.map((n) => pos.get(n));
  const [ax, ay] = pts[0];
  const [fx, fy] = pointADistance(an.cx, an.cy, pts, Math.max(an.r, hypot(ax - an.cx, ay - an.cy)) + 20.0);
  const hw = tag(w.tags, "highway", "");
  an.branches.push({
    noeud: nid, rang, way: w.id, dir: d, tags: w.tags,
    fl: drapeauxBranche(w.tags, d),
    classe: CLASSE.has(hw) ? CLASSE.get(hw) : CLASSE_NON_ROUTIER,
    ax, ay, fx, fy,
    ang: angle(an.cx, an.cy, fx, fy),
  });
}

// tri stable selon une clé (comparaison « < » de Python)
function trierPar(liste, cle, cmp) {
  const t = liste.map((v, i) => [cle(v), i, v]);
  t.sort((a, b) => cmp(a[0], b[0]) || (a[1] - b[1]));
  for (let i = 0; i < t.length; i++) liste[i] = t[i][2];
}
const cmpNum = (a, b) => (a < b ? -1 : b < a ? 1 : 0);
const cmpTuple = (a, b) => cmpNum(a[0], b[0]) || cmpNum(a[1], b[1]);

function ordonner(an) {
  const sgn = an.horaire ? -1.0 : 1.0;
  if (an.mini) {
    const a0 = an.branches[0].ang;
    trierPar(an.branches, (b) => pyMod(sgn * (b.ang - a0), DEUX_PI), cmpNum);
    return;
  }
  trierPar(an.branches, (b) => {
    const ref = angle(an.cx, an.cy, b.ax, b.ay);
    return [b.rang, pyMod(sgn * (b.ang - ref) + Math.PI, DEUX_PI)];
  }, cmpTuple);
}

/** (num_velo, num_tout, n_velo, n_tout, non_comptee) */
export function numeroSortie(an, ie, isx) {
  const nb = an.branches.length;
  let ordre;
  if (an.mini) {
    ordre = [];
    for (let k = 1; k <= nb; k++) ordre.push((ie + k) % nb);
  } else {
    const ne = an.branches[ie].noeud;
    const apres = [], avant = [], meme = [];
    for (let i = ie + 1; i < nb; i++) if (an.branches[i].noeud !== ne) apres.push(i);
    for (let i = 0; i < ie; i++) if (an.branches[i].noeud !== ne) avant.push(i);
    for (let i = 0; i < nb; i++) if (an.branches[i].noeud === ne && i !== ie) meme.push(i);
    ordre = apres.concat(avant, meme, [ie]);
  }
  let nv = 0, nt = 0, numV = 0, numT = 0;
  for (const i of ordre) {
    const fl = an.branches[i].fl;
    if (fl & B_COMPTEE) nv += 1;
    if (fl & B_COMPTEE_TOUT) nt += 1;
    if (i === isx && !numV) {
      numV = (fl & B_COMPTEE) ? nv : nv + 1;
      numT = (fl & B_COMPTEE_TOUT) ? nt : nt + 1;
    }
  }
  let nV = 0, nT = 0;
  for (const b of an.branches) {
    if (b.fl & B_COMPTEE) nV++;
    if (b.fl & B_COMPTEE_TOUT) nT++;
  }
  const non = !(an.branches[isx].fl & B_COMPTEE);
  return [numV, numT, nV, nT, non];
}

// ---------------------------------------------------------------- passages du GPX

/** Polyligne [[x, y]] -> [points tous les `pas` m, distances cumulées]. */
export function reechantillonner(xy, pas = 2.0) {
  const out = [xy[0]], sOut = [0.0];
  let s = 0.0, reste = 0.0;
  for (let i = 1; i < xy.length; i++) {
    const [x0, y0] = xy[i - 1], [x1, y1] = xy[i];
    const L = hypot(x1 - x0, y1 - y0);
    if (L <= 0) continue;
    let t = pas - reste;
    while (t <= L) {
      out.push([x0 + (x1 - x0) * t / L, y0 + (y1 - y0) * t / L]);
      sOut.push(s + t);
      t += pas;
    }
    reste = L - (t - pas);
    s += L;
  }
  return [out, sOut];
}

function distAnneau(an, x, y) {
  if (an.mini || an.xy.length < 2) return hypot(x - an.cx, y - an.cy);
  let best = 1e18;
  const n = an.xy.length;
  const fin = an.incomplet ? n - 1 : n;
  for (let i = 0; i < fin; i++) {
    const [ax, ay] = an.xy[i], [bx, by] = an.xy[(i + 1) % n];
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy;
    const t = L2 <= 0 ? 0.0 : Math.max(0.0, Math.min(1.0, ((x - ax) * dx + (y - ay) * dy) / L2));
    best = Math.min(best, hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}

const CLE = (i, j) => (i + 1048576) * 2097152 + (j + 1048576);

/** Passages du GPX projeté dans les anneaux, triés par s. */
export function passages(anneaux, gpxXy, tolM = 10.0, pas = 2.0) {
  const [pts, ss] = reechantillonner(gpxXy, pas);
  const Cc = 200.0;
  const grille = new Map();
  anneaux.forEach((an, k) => {
    const rr = an.r + tolM + 30;
    const i1 = pyIntFloorDiv(an.cx + rr, Cc), j1 = pyIntFloorDiv(an.cy + rr, Cc);
    for (let i = pyIntFloorDiv(an.cx - rr, Cc); i <= i1; i++) {
      for (let j = pyIntFloorDiv(an.cy - rr, Cc); j <= j1; j++) {
        const c = CLE(i, j);
        if (!grille.has(c)) grille.set(c, []);
        grille.get(c).push(k);
      }
    }
  });
  const proches = new Map();
  pts.forEach(([x, y], idx) => {
    const l = grille.get(CLE(pyIntFloorDiv(x, Cc), pyIntFloorDiv(y, Cc)));
    if (!l) return;
    for (const k of l) {
      const an = anneaux[k];
      if (hypot(x - an.cx, y - an.cy) > an.r + tolM) continue;
      if (distAnneau(an, x, y) <= (!an.mini ? tolM : 12.0)) {
        if (!proches.has(k)) proches.set(k, []);
        proches.get(k).push(idx);
      }
    }
  });
  const out = [];
  const trou = Math.trunc(30 / pas);
  for (const [k, idxs] of proches) {
    const an = anneaux[k];
    const groupes = [];
    let g = [idxs[0]];
    for (let n = 1; n < idxs.length; n++) {
      const i = idxs[n];
      if (i - g[g.length - 1] <= trou) g.push(i);
      else { groupes.push(g); g = [i]; }
    }
    groupes.push(g);
    for (const gr of groupes) {
      const p = analyserPassage(an, pts, ss, gr[0], gr[gr.length - 1]);
      if (p) {
        p.anneau = k;
        out.push(p);
      }
    }
  }
  trierPar(out, (p) => p.s, cmpNum);
  return out;
}

function analyserPassage(an, pts, ss, a, b) {
  const R = Math.max(an.r, 0.0) + 20.0;
  let i = a;
  while (i > 0 && hypot(pts[i][0] - an.cx, pts[i][1] - an.cy) < R) i -= 1;
  let j = b;
  while (j < pts.length - 1 && hypot(pts[j][0] - an.cx, pts[j][1] - an.cy) < R) j += 1;
  if (i === 0 && hypot(pts[0][0] - an.cx, pts[0][1] - an.cy) < R) return null;
  if (j === pts.length - 1 && hypot(pts[j][0] - an.cx, pts[j][1] - an.cy) < R) return null;
  const ae = angle(an.cx, an.cy, pts[i][0], pts[i][1]);
  const as = angle(an.cx, an.cy, pts[j][0], pts[j][1]);
  if (!an.branches.length) return null;

  const choisir = (ang, interdit) => {
    let best = null, bd = 1e9;
    an.branches.forEach((br, n) => {
      let d = dang(ang, br.ang);
      if (br.fl & interdit) d += radians(20);
      if (d < bd) { best = n; bd = d; }
    });
    return [best, bd];
  };

  const [ie, de] = choisir(ae, B_ENTREE_INTERDITE);
  const [isx, ds] = choisir(as, B_SORTIE_INTERDITE);
  let fl = 0;
  if (an.mini) fl |= R_MINI;
  if (an.horaire) fl |= R_HORAIRE;
  if (an.incomplet) fl |= R_INCOMPLET;
  if (degrees(de) > 30 || degrees(ds) > 30) fl |= R_DOUTEUX;
  if (ie === isx && (b - a) * 2.0 < 2 * Math.PI * an.r * 0.6) return null;
  const [nv, nt, nV, nT, non] = numeroSortie(an, ie, isx);
  if (non) fl |= R_SORTIE_NON_COMPTEE;
  let m = a, dm = hypot(pts[a][0] - an.cx, pts[a][1] - an.cy);
  for (let t = a + 1; t <= b; t++) {
    const d = hypot(pts[t][0] - an.cx, pts[t][1] - an.cy);
    if (d < dm) { m = t; dm = d; }
  }
  return {
    s: ss[m], entree: ie, sortie: isx, num_velo: nv, num_tout: nt,
    n_velo: nV, n_tout: nT, fl, ecart_e: degrees(de), ecart_s: degrees(ds),
  };
}
