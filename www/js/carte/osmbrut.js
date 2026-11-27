// BikeNav — outils communs de la chaîne carte (portage de tools/carte/osmbrut.py).
//
// Lecture GPX, projection locale, Douglas-Peucker, découpe du tracé en
// tronçons, requête Overpass d'un tronçon, analyse d'une réponse Overpass,
// ensemble d'éléments OSM sans doublon (Brut). Pas d'accès réseau ni fichier.

import { hypot, cos, sin, asin, radians, formatFixed, pyRound, pyRoundN, pyStrip, pyFloat } from "./pymath.js";

export const R_TERRE = 6371008.8;
export const M_PAR_DEG = R_TERRE * Math.PI / 180.0;

// ---------------------------------------------------------------- sélection

export const HIGHWAY_EXCLUS = "proposed|construction|abandoned|razed|disused|platform|elevator|" +
  "corridor|bus_stop|steps|services|rest_area|raceway|emergency_bay|" +
  "no|escape|bus_guideway";
export const FOOTWAY_EXCLUS = "sidewalk|crossing|traffic_island";
export const SERVICE_EXCLUS = "parking_aisle|driveway|drive-through|emergency_access";
export const WATERWAY_GARDES = "river|canal|stream";
export const RAILWAY_GARDES = "rail|light_rail|narrow_gauge|tram|subway";
export const LANDUSE_GARDES = "residential";

export const COUCHES = {
  routes: ["routes et chemins (highway=*), ronds-points compris", [
    `way[highway][highway!~"^(${HIGHWAY_EXCLUS})$"][footway!~"^(${FOOTWAY_EXCLUS})$"][service!~"^(${SERVICE_EXCLUS})$"]{A};`,
    "node[highway=mini_roundabout]{A};",
  ]],
  eau: ["cours d'eau (lignes) et plans d'eau fermés", [
    `way[waterway~"^(${WATERWAY_GARDES})$"]{A};`,
    "way[natural=water]{A};",
  ]],
  rail: ["voies ferrées et tram", [
    `way[railway~"^(${RAILWAY_GARDES})$"]{A};`,
  ]],
  bati: ["zones d'habitation (landuse=residential)", [
    `way[landuse~"^(${LANDUSE_GARDES})$"]{A};`,
  ]],
};
export const COUCHES_DEFAUT = ["routes", "eau", "rail", "bati"];

// re.match("^(...)$") de Python : « $ » accepte aussi un \n final
const _re = (s) => new RegExp(`^(?:${s})\\n?$`);
const _HW_EX = _re(HIGHWAY_EXCLUS), _FW_EX = _re(FOOTWAY_EXCLUS), _SV_EX = _re(SERVICE_EXCLUS);
const _WW = _re(WATERWAY_GARDES), _RW = _re(RAILWAY_GARDES), _LU = _re(LANDUSE_GARDES);

const own = Object.prototype.hasOwnProperty;
/** tags.get(k, defaut) de Python */
export function tag(t, k, defaut = undefined) {
  return own.call(t, k) ? t[k] : defaut;
}

/** Couches auxquelles appartient un way (même règle que la requête). */
export function couchesWay(tags) {
  const out = [];
  const hw = tag(tags, "highway");
  if (hw !== undefined && hw !== null && !_HW_EX.test(hw) &&
      !_FW_EX.test(tag(tags, "footway", "\x00")) && !_SV_EX.test(tag(tags, "service", "\x00"))) {
    out.push("routes");
  }
  if (_WW.test(tag(tags, "waterway", "\x00")) || tag(tags, "natural") === "water") out.push("eau");
  if (_RW.test(tag(tags, "railway", "\x00"))) out.push("rail");
  if (_LU.test(tag(tags, "landuse", "\x00"))) out.push("bati");
  return out;
}

export function garderNode(tags) {
  return tag(tags, "highway") === "mini_roundabout";
}

// ---------------------------------------------------------------- géométrie

export function haversine(lat1, lon1, lat2, lon2) {
  const p1 = radians(lat1), p2 = radians(lat2);
  const dp = p2 - p1, dl = radians(lon2 - lon1);
  const s1 = sin(dp / 2), s2 = sin(dl / 2);
  const a = s1 * s1 + cos(p1) * cos(p2) * (s2 * s2);
  return 2 * R_TERRE * asin(Math.min(1.0, Math.sqrt(a)));
}

/** Projection équirectangulaire locale (mètres), origine (lat0, lon0). */
export class Projection {
  constructor(lat0, lon0) {
    this.lat0 = lat0;
    this.lon0 = lon0;
    this.ky = M_PAR_DEG;
    this.kx = M_PAR_DEG * cos(radians(lat0));
  }
  fwd(lat, lon) {
    return [(lon - this.lon0) * this.kx, (lat - this.lat0) * this.ky];
  }
  inv(x, y) {
    return [this.lat0 + y / this.ky, this.lon0 + x / this.kx];
  }
}

export function distPointSegment(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const L2 = dx * dx + dy * dy;
  if (L2 <= 0) return hypot(px - ax, py - ay);
  const t = Math.max(0.0, Math.min(1.0, ((px - ax) * dx + (py - ay) * dy) / L2));
  return hypot(px - ax - t * dx, py - ay - t * dy);
}

/** Indices gardés (triés) d'une polyligne [[x, y]], itératif. */
export function douglasPeucker(pts, tol) {
  const n = pts.length;
  if (n <= 2) return Array.from({ length: n }, (_, i) => i);
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const pile = [[0, n - 1]];
  while (pile.length) {
    const [a, b] = pile.pop();
    const [ax, ay] = pts[a];
    const [bx, by] = pts[b];
    let dmax = -1.0, imax = -1;
    for (let i = a + 1; i < b; i++) {
      const d = distPointSegment(pts[i][0], pts[i][1], ax, ay, bx, by);
      if (d > dmax) { dmax = d; imax = i; }
    }
    if (dmax > tol) {
      keep[imax] = 1;
      pile.push([a, imax]);
      pile.push([imax, b]);
    }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(i);
  return out;
}

// ---------------------------------------------------------------- GPX

function decoderEntites(s) {
  if (s.indexOf("&") < 0) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#[0-9]+|lt|gt|amp|quot|apos);/g, (m, e) => {
    if (e[0] === "#") {
      const c = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return String.fromCodePoint(c);
    }
    return { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[e];
  });
}

function nomLocal(tagName) {
  const i = tagName.indexOf(":");
  return i >= 0 ? tagName.slice(i + 1) : tagName;
}

// Lecture par expressions régulières (Worker, Node) : mêmes événements « end »
// que xml.etree.ElementTree.iterparse.
function lireGpxRegex(texte) {
  const trk = [], rte = [];
  let nom = null;
  const pile = [];
  const RE = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE(?:[^\[>]|\[[\s\S]*?\])*>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
  const RE_ATTR = /([^\s=/>]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  const fin = (el) => {
    const t = el.tag;
    if (t === "trkpt" || t === "rtept") {
      const sl = el.attrs.lat, so = el.attrs.lon;
      if (sl === undefined || so === undefined) return;
      const la = pyFloat(sl), lo = pyFloat(so);
      if (la === undefined || lo === undefined) return;
      (t === "trkpt" ? trk : rte).push([la, lo]);
    } else if (t === "name" && nom === null && el.text) {
      nom = pyStrip(el.text);
    }
  };
  let m;
  while ((m = RE.exec(texte)) !== null) {
    if (m[6] !== undefined || m[1] !== undefined) {           // texte ou CDATA
      const top = pile[pile.length - 1];
      if (top && !top.enfant) top.text += m[1] !== undefined ? m[1] : decoderEntites(m[6]);
    } else if (m[3] !== undefined) {                          // balise ouvrante
      const top = pile[pile.length - 1];
      if (top) top.enfant = true;
      const attrs = {};
      if (m[4]) {
        let a;
        RE_ATTR.lastIndex = 0;
        while ((a = RE_ATTR.exec(m[4])) !== null) {
          const v = a[2] !== undefined ? a[2] : a[3];
          attrs[nomLocal(a[1]) === a[1] ? a[1] : a[1]] = decoderEntites(v.replace(/[\t\n\r]/g, " "));
        }
      }
      const el = { tag: nomLocal(m[3]), attrs, text: "", enfant: false };
      if (m[5] === "/") fin(el);
      else pile.push(el);
    } else if (m[2] !== undefined) {                          // balise fermante
      const el = pile.pop();
      if (el) fin(el);
    }
  }
  return { points: trk.length ? trk : rte, nom: nom || "Parcours" };
}

function lireGpxDom(texte) {
  const doc = new DOMParser().parseFromString(texte, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("GPX illisible");
  const trk = [], rte = [];
  let nom = null;
  // parcours postfixe (ordre des événements « end » d'iterparse)
  const visiter = (el) => {
    for (let c = el.firstElementChild; c; c = c.nextElementSibling) visiter(c);
    const t = el.localName;
    if (t === "trkpt" || t === "rtept") {
      const sl = el.getAttribute("lat"), so = el.getAttribute("lon");
      if (sl === null || so === null) return;
      const la = pyFloat(sl), lo = pyFloat(so);
      if (la === undefined || lo === undefined) return;
      (t === "trkpt" ? trk : rte).push([la, lo]);
    } else if (t === "name" && nom === null) {
      let txt = "";
      for (let n = el.firstChild; n && n.nodeType !== 1; n = n.nextSibling) {
        if (n.nodeType === 3 || n.nodeType === 4) txt += n.data;
      }
      if (txt) nom = pyStrip(txt);
    }
  };
  visiter(doc.documentElement);
  return { points: trk.length ? trk : rte, nom: nom || "Parcours" };
}

/** Points [lat, lon] du GPX (trkpt s'il y en a, sinon rtept) et nom. */
export function lireGpxComplet(texte) {
  if (typeof DOMParser !== "undefined") return lireGpxDom(texte);
  return lireGpxRegex(texte);
}

/** Points [[lat, lon], ...] du GPX ; le nom est dans la propriété `nom`. */
export function lireGpx(texte) {
  const { points, nom } = lireGpxComplet(texte);
  Object.defineProperty(points, "nom", { value: nom, enumerable: false, writable: true });
  return points;
}

export function longueur(pts) {
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) s += haversine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
  return s;
}

export function simplifierLatlon(pts, tolM) {
  if (pts.length < 3) return pts.slice();
  const pr = new Projection(pts[0][0], pts[0][1]);
  const xy = pts.map((p) => pr.fwd(p[0], p[1]));
  return douglasPeucker(xy, tolM).map((i) => pts[i]);
}

/** Découpe une polyligne (lat, lon) en tronçons d'environ longueurM. */
export function decouperTroncons(pts, longueurM = 25000.0) {
  if (pts.length < 2) return [pts.slice()];
  const out = [];
  let cur = [pts[0]], acc = 0.0, prev = pts[0];
  let i = 1;
  while (i < pts.length) {
    const p = pts[i];
    const d = haversine(prev[0], prev[1], p[0], p[1]);
    if (acc + d > longueurM && d > 0) {
      const f = (longueurM - acc) / d;
      const q = [prev[0] + f * (p[0] - prev[0]), prev[1] + f * (p[1] - prev[1])];
      cur.push(q);
      out.push(cur);
      cur = [q]; acc = 0.0; prev = q;
      continue;
    }
    cur.push(p);
    acc += d;
    prev = p;
    i += 1;
  }
  if (cur.length >= 2) out.push(cur);
  return out;
}

// ---------------------------------------------------------------- Overpass

/** Texte Overpass QL d'un tronçon (polyligne [lat, lon]). */
export function requeteOverpass(troncon, couloirM, couches = COUCHES_DEFAUT, timeoutS = 300) {
  const coords = troncon.map(([la, lo]) => formatFixed(la, 6) + "," + formatFixed(lo, 6)).join(",");
  const A = `(around:${pyRound(couloirM)},${coords})`;
  const lignes = [`[out:json][timeout:${Math.trunc(timeoutS)}];`, "("];
  for (const c of couches) {
    for (const q of COUCHES[c][1]) lignes.push("  " + q.split("{A}").join(A));
  }
  lignes.push(");", "out geom;");
  return lignes.join("\n");
}

/** Réponse Overpass (objet ou texte JSON) -> éléments normalisés. */
export function analyserReponse(data) {
  if (typeof data === "string") data = JSON.parse(data);
  else if (data instanceof Uint8Array) data = JSON.parse(new TextDecoder().decode(data));
  const rem = tag(data, "remark", "");
  if (rem.includes("runtime error") || rem.includes("Query timed out") || rem.includes("out of memory")) {
    throw new Error("Overpass : " + pyStrip(rem));
  }
  const out = [];
  for (const e of tag(data, "elements", [])) {
    const t = tag(e, "type");
    if (t === "way") {
      const g = tag(e, "geometry"), n = tag(e, "nodes");
      if (!g || !g.length || !n || !n.length || g.length !== n.length) continue;
      if (g.some((p) => p === null)) continue;
      out.push({ type: "way", id: e.id, tags: tag(e, "tags", {}), nodes: n,
        geometry: g.map((p) => [pyRoundN(p.lat, 7), pyRoundN(p.lon, 7)]) });
    } else if (t === "node") {
      out.push({ type: "node", id: e.id, tags: tag(e, "tags", {}),
        lat: pyRoundN(e.lat, 7), lon: pyRoundN(e.lon, 7) });
    }
  }
  return out;
}

// ---------------------------------------------------------------- éléments bruts

export const FORMAT_BRUT = "bikenav-osm-brut";

/** Éléments OSM sans doublon (clé : type, id). */
export class Brut {
  constructor(meta = null) {
    this.meta = Object.assign({}, meta || {});
    this._el = new Map();
    this._tri = null;
  }
  ajouter(elements) {
    let n = 0;
    for (const e of elements) {
      const k = e.type + "\u0000" + e.id;
      if (!this._el.has(k)) {
        this._el.set(k, e);
        n += 1;
      }
    }
    if (n) this._tri = null;
    return n;
  }
  get length() { return this._el.size; }
  elements() {
    if (!this._tri) {
      this._tri = Array.from(this._el.values()).sort((a, b) =>
        a.type < b.type ? -1 : a.type > b.type ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
    }
    return this._tri.slice();
  }
  ways() { return this.elements().filter((e) => e.type === "way"); }
  nodes() { return this.elements().filter((e) => e.type === "node"); }

  /** Contenu d'un fichier brut décompressé (objet JSON) : liste d'éléments
   * (tronçon du cache), document « bikenav-osm-brut », ou réponse Overpass. */
  static depuis(doc) {
    let b;
    if (Array.isArray(doc)) {
      b = new Brut({});
      b.ajouter(doc);
    } else if (tag(doc, "format") === FORMAT_BRUT) {
      b = new Brut(tag(doc, "bikenav"));
      b.ajouter(doc.elements);
    } else {
      b = new Brut({});
      b.ajouter(analyserReponse(doc));
    }
    return b;
  }
}
