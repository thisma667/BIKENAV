// D+ de la source ajouté au GPX envoyé au compteur (firmware 0.9.0) : node test/test_denivele.mjs
import { avecDenivele, NS_BIKENAV } from '../www/js/parcours.js';

let echecs = 0;
const ok = (c, m) => { if (!c) { echecs++; console.log('ÉCHEC', m); } else console.log('ok  ', m); };
const el = n => `<bikenav:denivele_m xmlns:bikenav="${NS_BIKENAV}">${n}</bikenav:denivele_m>`;
const compte = (t, s) => t.split(s).length - 1;

const komoot = `<?xml version='1.0' encoding='UTF-8'?>
<gpx version="1.1" creator="https://www.komoot.de" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata>
    <name>Valenciennes à Aix-la-Chapelle</name>
  </metadata>
  <trk><trkseg><trkpt lat="50.35" lon="3.52"><ele>40</ele></trkpt></trkseg></trk>
</gpx>`;
const brouter = `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="BikeNav Compagnon (BRouter)" xmlns="http://www.topografix.com/GPX/1/1">\n<trk><name>x</name><trkseg>\n<trkpt lat="50" lon="3"><ele>1</ele></trkpt>\n</trkseg></trk>\n</gpx>\n`;
const avecExt = `<gpx version="1.1"><metadata><extensions><autre>1</autre></extensions></metadata><trk/></gpx>`;

let t = avecDenivele(komoot, 1550);
ok(t.includes(`<extensions>${el(1550)}</extensions>\n  </metadata>`) || t.includes(`<extensions>${el(1550)}</extensions></metadata>`), 'Komoot : extension dans <metadata>');
ok(t.indexOf(el(1550)) < t.indexOf('<trk>'), 'Komoot : avant le tracé');
ok(avecDenivele(t, 1600).includes(el(1600)) && compte(avecDenivele(t, 1600), 'denivele_m>') === 1 && !avecDenivele(t, 1600).includes('1550'), 'nouvelle valeur remplace l’ancienne');

t = avecDenivele(brouter, 321.4);
ok(/<gpx[^>]*>\s*<metadata><extensions>/.test(t) && t.includes(el(321)), 'tracé BRouter : <metadata> créé juste après <gpx>, arrondi');

t = avecDenivele(avecExt, 80);
ok(t.includes(`<extensions>${el(80)}<autre>1</autre></extensions>`), 'extensions existantes gardées');

ok(avecDenivele(komoot, null) === komoot && avecDenivele(komoot, undefined) === komoot, 'sans D+ : GPX inchangé');
ok(avecDenivele(komoot, -5) === komoot, 'D+ négatif ignoré');
ok(compte(avecDenivele(komoot, 1550), '<trkpt') === 1, 'points inchangés');

console.log(echecs ? `${echecs} ÉCHEC(S)` : 'TESTS DÉNIVELÉ : TOUS PASSENT');
process.exit(echecs ? 1 : 0);
