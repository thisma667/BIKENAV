// Parité du constructeur de carte JavaScript (www/js/carte) avec l'outil
// Python du dépôt firmware (tools/carte/construire_carte.py) : octet pour octet.
//
//   node test/test_carte.mjs [dossier du dépôt firmware]
//
// Les références sont produites en lançant le Python (python3 -I) dans un
// dossier temporaire ; test/host/data n'est jamais réécrit.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ICI = path.dirname(fileURLToPath(import.meta.url));
const carte = await import(path.join(ICI, "..", "www", "js", "carte", "index.js"));

const FW = path.resolve(process.argv[2] || "/home/claude/ws/bikenav-firmware");
const OUTIL = path.join(FW, "tools", "carte");
const GPX = path.join(FW, "test", "host", "data", "reel", "valenciennes_aachen_komoot.gpx");
const BRUTS = path.join(FW, "test", "host", "data", "carte", "brut_partiel");
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "test_carte_"));

let echecs = 0;
function ok(cond, msg) {
  console.log((cond ? "  ok    " : "  ÉCHEC ") + msg);
  if (!cond) echecs++;
}

function python(args, entree) {
  return execFileSync("python3", ["-I", ...args], { input: entree, maxBuffer: 1 << 28, encoding: "utf-8" });
}

function lireBrut(f) {
  let b = fs.readFileSync(f);
  if (f.endsWith(".gz")) b = zlib.gunzipSync(b);
  return JSON.parse(b.toString("utf-8"));
}

function premierEcart(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return i;
  return a.length === b.length ? -1 : n;
}

// Localise un écart : en-tête, index, ronds-points, numéros ou tuile.
function localiser(js, py) {
  const i = premierEcart(js, py);
  const cj = new carte.Carte(js), cp = new carte.Carte(py);
  const zone = i < 96 ? "en-tête" : i < cp.off_rdpt ? "index des tuiles" : "ronds-points / numéros / tuiles";
  console.log(`    premier octet différent : ${i} (${zone}) ; tailles JS ${js.length}, Python ${py.length}`);
  console.log(`    tuiles JS ${cj.n_tuiles} / Python ${cp.n_tuiles} ; rdpt ${cj.n_rdpt} / ${cp.n_rdpt} ; numéros ${cj.troncons.length} / ${cp.troncons.length}`);
  const cles = new Set([...cj.cles, ...cp.cles].map((k) => k.join(",")));
  let n = 0;
  for (const k of cles) {
    const [tx, ty] = k.split(",").map(Number);
    const a = cj.octetsTuile(tx, ty), b = cp.octetsTuile(tx, ty);
    if (!a || !b || premierEcart(a, b) >= 0) {
      if (n++ < 5) {
        console.log(`    tuile (${tx}, ${ty}) : JS ${a ? a.length : "absente"} o, Python ${b ? b.length : "absente"} o`);
        if (a && b) {
          const da = cj.tuile(tx, ty), db = cp.tuile(tx, ty);
          for (const [kk, objs] of db) {
            const oa = da.get(kk) || [];
            for (let o = 0; o < Math.max(objs.length, oa.length); o++) {
              if (JSON.stringify(objs[o]) !== JSON.stringify(oa[o])) {
                console.log(`      couche ${carte.COUCHES[kk]} objet ${o} : JS ${JSON.stringify(oa[o])}  Python ${JSON.stringify(objs[o])}`);
                break;
              }
            }
          }
        }
      }
    }
  }
  if (n) console.log(`    ${n} tuile(s) différente(s)`);
  for (let r = 0; r < Math.max(cj.n_rdpt, cp.n_rdpt); r++) {
    if (JSON.stringify(cj.rdpts[r]) !== JSON.stringify(cp.rdpts[r])) {
      console.log(`    rond-point ${r} : JS ${JSON.stringify(cj.rdpts[r])}\n                 Python ${JSON.stringify(cp.rdpts[r])}`);
    }
  }
}

function cas(nom, gpxChemin, bruts, refPy = null) {
  console.log(`\n== ${nom}`);
  const sortie = path.join(TMP, nom + ".bncarte"), resume = path.join(TMP, nom + ".resume");
  let py;
  if (refPy) {
    py = new Uint8Array(fs.readFileSync(refPy));
    console.log(`  référence Python fournie : ${refPy}`);
  } else {
    const t0 = performance.now();
    python([path.join(OUTIL, "construire_carte.py"), gpxChemin, ...bruts, "-o", sortie, "--resume", resume]);
    console.log(`  Python : ${(performance.now() - t0).toFixed(0)} ms (processus complet)`);
    py = new Uint8Array(fs.readFileSync(sortie));
  }
  const gpx = carte.lireGpx(fs.readFileSync(gpxChemin, "utf-8"));
  const contenus = bruts.map(lireBrut);
  const t0 = performance.now();
  const { octets, resume: res } = carte.construire({ gpx, bruts: contenus });
  const dt = performance.now() - t0;
  console.log(`  JS : ${dt.toFixed(0)} ms ; ${octets.length} o (Python ${py.length} o), ${res.tuiles} tuiles, ${res.rdpt} rdpt, ${res.points} points`);
  const identique = octets.length === py.length && premierEcart(octets, py) < 0;
  ok(identique, `${nom} : octets identiques au Python`);
  if (!identique) localiser(octets, py);
  if (!refPy) {
    ok(res.texte === fs.readFileSync(resume, "utf-8"), `${nom} : résumé identique à ecrire_resume`);
  }
  return { identique, taille: octets.length, ms: dt, res };
}

// ---------------------------------------------------------------- 0. GPX
console.log("== lecture GPX");
{
  const pyPts = JSON.parse(python(["-c",
    "import sys, json; sys.path.insert(0, sys.argv[1]); import osmbrut;" +
    "p, n = osmbrut.lire_gpx(sys.argv[2]); print(json.dumps({'p': p, 'n': n}))", OUTIL, GPX]));
  const texte = fs.readFileSync(GPX, "utf-8");
  const pts = carte.lireGpx(texte);
  ok(JSON.stringify(pts) === JSON.stringify(pyPts.p), `lireGpx : ${pts.length} points identiques à osmbrut.lire_gpx`);
  ok(pts.nom === pyPts.n, `lireGpx : nom « ${pts.nom} »`);
}

// ---------------------------------------------------------------- 1, 2. cartes
const b = (k) => path.join(BRUTS, `t00${k}.json.gz`);
const r1 = cas("partiel", GPX, [b(1), b(2)]);
{
  const att = fs.readFileSync(path.join(FW, "test", "host", "data", "carte", "partiel.resume"), "utf-8");
  ok(r1.res.texte === att, "partiel : résumé identique à test/host/data/carte/partiel.resume");
  const ref = new Uint8Array(fs.readFileSync(path.join(FW, "test", "host", "data", "carte", "partiel.bncarte")));
  console.log(`  (partiel.bncarte du dépôt : ${ref.length} o, ${premierEcart(ref, fs.readFileSync(path.join(TMP, "partiel.bncarte"))) < 0 ? "identique" : "différent"} de la sortie Python actuelle)`);
}
{
  // même cas, bruts passés comme réponses Overpass ({elements:[...]}, géométrie {lat, lon})
  const versOverpass = (els) => ({ elements: els.map((e) => e.type === "way"
    ? { type: "way", id: e.id, nodes: e.nodes, tags: e.tags, geometry: e.geometry.map(([lat, lon]) => ({ lat, lon })) }
    : e) });
  const gpx = carte.lireGpx(fs.readFileSync(GPX, "utf-8"));
  const t0 = performance.now();
  const { octets } = carte.construire({ gpx, bruts: [b(1), b(2)].map((f) => versOverpass(lireBrut(f))) });
  const dt = performance.now() - t0;
  const py = fs.readFileSync(path.join(TMP, "partiel.bncarte"));
  ok(octets.length === py.length && premierEcart(octets, py) < 0,
    `partiel, bruts en réponses Overpass : identique au Python (${octets.length} o, ${dt.toFixed(0)} ms)`);
}
const r2 = cas("cinq_troncons", GPX, [0, 1, 2, 3, 4].map(b));
let r3 = null;
const EXTRAIT = "/tmp/t060/extrait.gpx";
if (fs.existsSync(EXTRAIT)) {
  const ref = "/tmp/t060/extrait_py.bncarte";
  r3 = cas("extrait_t060", EXTRAIT, [b(1), b(2)], fs.existsSync(ref) ? ref : null);
} else {
  console.log("\n== extrait_t060 : /tmp/t060/extrait.gpx absent, cas sauté");
}

// ---------------------------------------------------------------- 3. requêtes Overpass
console.log("\n== requêtes Overpass");
{
  const pyReq = JSON.parse(python(["-c",
    "import sys, json; sys.path.insert(0, sys.argv[1]); import osmbrut;" +
    "pts, nom = osmbrut.lire_gpx(sys.argv[2]); c = 1000.0;" +
    "simp = osmbrut.simplifier_latlon(pts, max(10.0, c / 20));" +
    "tr = osmbrut.decouper_troncons(simp, 25000.0);" +
    "print(json.dumps([osmbrut.requete_overpass(t, c, osmbrut.COUCHES_DEFAUT) for t in tr]))", OUTIL, GPX]));
  const gpx = carte.lireGpx(fs.readFileSync(GPX, "utf-8"));
  const t0 = performance.now();
  const req = carte.requetesOverpass(gpx, 1000);
  const dt = performance.now() - t0;
  let n = 0;
  for (let i = 0; i < Math.max(req.length, pyReq.length); i++) if (req[i] !== pyReq[i]) n++;
  ok(req.length === pyReq.length && n === 0,
    `${req.length} requêtes (Python ${pyReq.length}), ${n} différente(s), ${req.reduce((s, q) => s + q.length, 0)} caractères, ${dt.toFixed(0)} ms`);
}

// ---------------------------------------------------------------- bilan
console.log("\n== bilan");
for (const [nom, r] of [["partiel", r1], ["5 tronçons", r2], ["extrait t060", r3]]) {
  if (r) console.log(`  ${nom.padEnd(14)} ${r.identique ? "identique" : "DIFFÉRENT"}  ${r.taille} o  JS ${r.ms.toFixed(0)} ms`);
}
fs.rmSync(TMP, { recursive: true, force: true });
console.log(echecs ? `\n${echecs} échec(s)` : "\ntout est identique");
process.exit(echecs ? 1 : 0);
