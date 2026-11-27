// Tracé simplifié pour la mémoire du compteur (Compagnon 0.8.0) : node test/test_simplifier.mjs
import { simplifierCoords, MAX_POINTS_COMPTEUR } from '../www/js/parcours.js';
let echecs = 0;
const ok = (c, m) => { if (!c) { echecs++; console.log('ÉCHEC', m); } else console.log('ok  ', m); };
// 600 km, un point tous les 30 m, petites ondulations de 15 m
const c = [];
for (let i = 0; i < 20000; i++) { const t = i / 20000; c.push([3.5 + 6.5 * t + 0.0002 * Math.sin(i / 40), 50.3 + 1.6 * Math.sin(t * 7), 40 + 30 * Math.sin(i / 300)]); }
const t0 = Date.now(), r = simplifierCoords(c), ms = Date.now() - t0;
ok(r && r.coords.length <= MAX_POINTS_COMPTEUR && r.coords.length > 1000, `20 000 → ${r.coords.length} points en ${ms} ms`);
ok(r.coords[0] === c[0] && r.coords.at(-1) === c.at(-1), 'départ et arrivée gardés');
ok(r.coords.every(p => p.length === 3), 'altitudes gardées');
// écart réel : distance de chaque point d'origine au tracé simplifié ≤ tolérance annoncée (+ 1 cm)
const k = Math.cos(c[0][1] * Math.PI / 180) * 111320, xy = p => [p[0] * k, p[1] * 111320];
let pire = 0, j = 0; const s = r.coords.map(xy);
for (const p of c) {
  const [px, py] = xy(p);
  while (j < s.length - 2 && r.coords[j + 1] !== p && c.indexOf(r.coords[j + 1]) < c.indexOf(p)) j++;
  const [ax, ay] = s[j], [bx, by] = s[Math.min(j + 1, s.length - 1)], dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; t = Math.max(0, Math.min(1, t));
  pire = Math.max(pire, Math.hypot(ax + t * dx - px, ay + t * dy - py));
}
ok(pire <= r.ecart + 0.01, `écart réel ${pire.toFixed(2)} m ≤ tolérance annoncée ${r.ecart.toFixed(2)} m`);
ok(simplifierCoords(c.slice(0, 6000)) === null, '6 000 points : rien à faire');
console.log(echecs ? `${echecs} ÉCHEC(S)` : 'TESTS SIMPLIFICATION : TOUS PASSENT');
process.exit(echecs ? 1 : 0);
