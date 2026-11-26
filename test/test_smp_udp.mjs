// Banc du client SMP de l'appli compagnon contre le firmware BikeNav simulé
// (native_sim compilé avec sim_smp.conf, scénario serveur_smp, SMP en UDP 1337).
// Usage : node test/test_smp_udp.mjs <zephyr.exe> <fichier.gpx>
import { spawn } from 'node:child_process';
import dgram from 'node:dgram';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { Smp, SmpError } from '../www/js/smp.js';

const [exe, gpxPath] = process.argv.slice(2);
let ok = 0, ko = 0;
const check = (c, msg) => { if (c) { ok++; console.log('OK    ' + msg); } else { ko++; console.log('ÉCHEC ' + msg); } };

class UdpTransport {
  constructor(port) { this.port = port; this.s = dgram.createSocket('udp4'); this.mtu = 0; this.wait = null;
    this.s.on('message', m => { if (this.wait) { const w = this.wait; this.wait = null; w(new Uint8Array(m)); } }); }
  request(frame) {
    return new Promise((res, rej) => {
      const t = setTimeout(() => { this.wait = null; rej(new Error('délai dépassé')); }, 3000);
      this.wait = r => { clearTimeout(t); res(r); };
      this.s.send(frame, this.port, '127.0.0.1');
    });
  }
  close() { this.s.close(); }
}

const fw = spawn(exe, ['--scenario=serveur_smp'], { stdio: ['ignore', 'pipe', 'pipe'] });
let journal = '';
const marque = m => new Promise(res => { const f = () => { if (journal.includes(m)) res(); else setTimeout(f, 50); }; f(); });
fw.stdout.on('data', d => { journal += d.toString(); });
fw.stderr.on('data', d => { journal += d.toString(); });

const refuse = async (p, msg) => {
  try { await p; check(false, msg + ' (accepté !)'); }
  catch (e) { check(e instanceof SmpError && e.rc === 11, `${msg} : « ${e.message} »`); }
};

try {
  const smp = new Smp(new UdpTransport(1337));
  const gpx = new Uint8Array(fs.readFileSync(gpxPath));
  await marque('@@SMP_SORTIE');
  check((await smp.echo('BikeNav')) === 'BikeNav', 'écho');
  const p = await smp.params();
  check(p.buf_size > 0, `paramètres : tampon ${p.buf_size} o, ${p.buf_count} tampons`);
  await refuse(smp.envoyer('/BN:/essai.gpx', gpx), 'envoi d\'un GPX pendant la sortie refusé');

  await marque('@@SMP_PRET');
  let t0 = Date.now(), n = 0;
  await smp.envoyer('/BN:/essai.gpx', gpx, () => n++);
  check(true, `envoi de essai.gpx (${gpx.length} o, ${n} tranches de ${smp.chunk()} o, ${Date.now() - t0} ms en UDP)`);
  check((await smp.taille('/BN:/essai.gpx')) === gpx.length, 'taille relue sur le compteur');
  const relu = await smp.recevoir('/BN:/essai.gpx');
  const h = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
  check(h(relu) === h(gpx), `relu à l'identique (SHA-256 ${h(gpx)}…)`);
  await refuse(smp.envoyer('/BN:/essai.txt', gpx.subarray(0, 100)), 'fichier .txt refusé');
  await refuse(smp.envoyer('/BN:/SORTIES/x.gpx', gpx.subarray(0, 100)), 'écriture dans SORTIES refusée');
  await refuse(smp.envoyer('/BN:/../x.gpx', gpx.subarray(0, 100)), 'chemin avec « .. » refusé');
  await refuse(smp.recevoir('/autre/x.gpx'), 'lecture hors de /BN:/ refusée');

  const idx = new TextDecoder().decode(await smp.recevoir('/BN:/SORTIES/index.txt'));
  const noms = idx.split('\n').filter(Boolean);
  check(noms.length >= 1, `index des sorties : ${noms.length} sortie(s) : ${noms.join(', ')}`);
  if (noms.length) {
    const fit = await smp.recevoir('/BN:/SORTIES/' + noms[noms.length - 1]);
    const sig = new TextDecoder().decode(fit.subarray(8, 12));
    check(fit.length > 14 && sig === '.FIT', `FIT relu : ${fit.length} o, signature « ${sig} »`);
    fs.writeFileSync('/tmp/compagnon_sortie.fit', fit);
  }
  smp.t.close();
} catch (e) {
  check(false, 'exception : ' + e.message);
} finally {
  fw.kill();
  console.log(`\n${ok} OK, ${ko} échec(s)`);
  const ref = journal.match(/sans_fil_sim: accès refusé[^\n]*/g) || [];
  console.log(`journal du compteur : ${ref.length} refus tracés`);
  process.exit(ko ? 1 : 0);
}
