// BikeNav — numéros de route (tag OSM `ref`) le long du parcours (format 2).
// Portage de tools/carte/numeros.py.

import { hypot, atan2, degrees, pyMod, pyStrip } from "./pymath.js";
import { tag } from "./osmbrut.js";

export const NUMEROTABLES = new Set(["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link",
  "secondary", "secondary_link", "tertiary", "tertiary_link"]);
export const REF_MAX = 11;
export const PAS = 10.0;
export const DIST_MAX = 15.0;
export const CAP_MAX = 35.0;
export const MIN_TRONCON = 60.0;
export const CELL = 50.0;

const enc = new TextEncoder();
const dec = new TextDecoder("utf-8");

/** ref.split(";")[0].strip(), tronqué à REF_MAX octets UTF-8 (fin incomplète ôtée). */
export function refCourt(ref) {
  const r = pyStrip(String(ref).split(";")[0]);
  let e = enc.encode(r);
  if (e.length <= REF_MAX) return r;
  e = e.subarray(0, REF_MAX);
  // decode("utf-8", "ignore") : séquence finale incomplète ignorée
  let n = e.length, k = n - 1;
  while (k >= 0 && (e[k] & 0xC0) === 0x80) k--;
  if (k >= 0) {
    const c = e[k];
    const lon = c >= 0xF0 ? 4 : c >= 0xE0 ? 3 : c >= 0xC0 ? 2 : 1;
    if (k + lon > n) n = k;
  }
  return dec.decode(e.subarray(0, n));
}

function cap(dx, dy) {
  return pyMod(degrees(atan2(dx, dy)), 180.0);
}

const CLE = (i, j) => (i + 1048576) * 2097152 + (j + 1048576);

/** ways : éléments OSM ; gxy : GPX projeté. Renvoie [[x, y, s, ref]]. */
export function troncons(ways, pr, gxy, reechantillonner) {
  const grille = new Map();
  for (const w of ways) {
    const t = tag(w, "tags", {});
    if (!NUMEROTABLES.has(tag(t, "highway")) || !tag(t, "ref")) continue;
    const ref = refCourt(t.ref);
    const xy = w.geometry.map(([a, b]) => pr.fwd(a, b));
    for (let i = 1; i < xy.length; i++) {
      const [ax, ay] = xy[i - 1], [bx, by] = xy[i];
      const seg = [ax, ay, bx, by, ref, undefined];
      const cx1 = Math.floor((Math.max(ax, bx) + DIST_MAX) / CELL);
      const cy0 = Math.floor((Math.min(ay, by) - DIST_MAX) / CELL);
      const cy1 = Math.floor((Math.max(ay, by) + DIST_MAX) / CELL);
      for (let cx = Math.floor((Math.min(ax, bx) - DIST_MAX) / CELL); cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const c = CLE(cx, cy);
          let l = grille.get(c);
          if (!l) { l = []; grille.set(c, l); }
          l.push(seg);
        }
      }
    }
  }
  const [pts, ss] = reechantillonner(gxy, PAS);
  const refs = [];
  for (let i = 0; i < pts.length; i++) {
    const [x, y] = pts[i];
    const j0 = Math.max(0, i - 1), j1 = Math.min(pts.length - 1, i + 1);
    const c0 = cap(pts[j1][0] - pts[j0][0], pts[j1][1] - pts[j0][1]);
    let best = DIST_MAX, bref = "";
    const l = grille.get(CLE(Math.floor(x / CELL), Math.floor(y / CELL)));
    if (l) {
      for (const seg of l) {
        const [ax, ay, bx, by, ref] = seg;
        const dx = bx - ax, dy = by - ay;
        const L2 = dx * dx + dy * dy;
        if (L2 <= 0) continue;
        if (seg[5] === undefined) seg[5] = cap(dx, dy);     // même valeur à chaque appel
        const dCap = Math.abs(seg[5] - c0);
        if (Math.min(dCap, 180.0 - dCap) > CAP_MAX) continue;
        const t = Math.max(0.0, Math.min(1.0, ((x - ax) * dx + (y - ay) * dy) / L2));
        const d = hypot(x - ax - t * dx, y - ay - t * dy);
        if (d < best) { best = d; bref = ref; }
      }
    }
    refs.push(bref);
  }
  const out = [];
  refs.forEach((r, i) => {
    if (out.length && out[out.length - 1][3] === r) return;
    out.push([pts[i][0], pts[i][1], ss[i], r]);
  });
  const lisse = [];
  out.forEach((tr, k) => {
    const fin = k + 1 < out.length ? out[k + 1][2] : ss[ss.length - 1];
    if (lisse.length && fin - tr[2] < MIN_TRONCON) return;
    if (lisse.length && lisse[lisse.length - 1][3] === tr[3]) return;
    lisse.push(tr);
  });
  if (lisse.length === 1 && lisse[0][3] === "") return [];
  return lisse;
}
