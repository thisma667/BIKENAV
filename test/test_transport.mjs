// Test hors ligne du transport BLE : découpage des écritures, réassemblage de réponses
// fragmentées, sérialisation, délai, déconnexion, et le client SMP par-dessus.
// Usage : node test/test_transport.mjs
import { creerCanal, Reassembleur, depuisValeur, connecter, SERVICE_SMP, CARAC_SMP } from '../www/js/transport.js';
import { Smp } from '../www/js/smp.js';
import { encode, decode } from '../www/js/cbor.js';

let ok = 0, ko = 0;
const check = (c, msg) => { if (c) { ok++; console.log('OK    ' + msg); } else { ko++; console.log('ÉCHEC ' + msg); } };
const pause = ms => new Promise(r => setTimeout(r, ms));

// --- Réassembleur seul
{
  const r = new Reassembleur();
  const t = new Uint8Array([1, 0, 0, 3, 0, 0, 7, 0, 0xa, 0xb, 0xc]);
  check(r.ajouter(t.subarray(0, 5)).length === 0, 'réassembleur : en-tête incomplet -> rien');
  check(r.ajouter(t.subarray(5, 9)).length === 0, 'réassembleur : charge incomplète -> rien');
  const f = r.ajouter(t.subarray(9));
  check(f.length === 1 && f[0].length === 11 && f[0][10] === 0xc, 'réassembleur : trame complète en 3 morceaux');
  const deux = new Uint8Array([...t, 1, 0, 0, 0, 0, 0, 8, 0]);
  const g = r.ajouter(deux);
  check(g.length === 2 && g[1].length === 8 && g[1][6] === 8, 'réassembleur : deux trames dans un fragment');
  check(depuisValeur('0a ff 10').join() === '10,255,16', 'conversion hexadécimal -> octets');
}

// --- Faux compteur : reçoit les morceaux écrits, répond en SMP par notifications fragmentées
function fauxCompteur({ mtu, fragment, muet = false }) {
  const ecrits = [];
  let recu = new Uint8Array(0);
  let canal;
  const ecrire = async (morceau) => {
    ecrits.push(morceau.length);
    const b = new Uint8Array(recu.length + morceau.length); b.set(recu); b.set(morceau, recu.length); recu = b;
    if (recu.length < 8) return;
    const total = 8 + ((recu[2] << 8) | recu[3]);
    if (recu.length < total) return;
    const req = recu.slice(0, total); recu = recu.slice(total);
    if (muet) return;
    const corps = decode(req.subarray(8));
    // écho : renvoie d plus un remplissage pour forcer une réponse longue
    const rep = encode({ r: corps.d, bourre: new Uint8Array(corps.n || 0).fill(0x55) });
    const t = new Uint8Array(8 + rep.length);
    t.set(req.subarray(0, 8)); t[0] = req[0] + 1; t[2] = rep.length >> 8; t[3] = rep.length & 0xff;
    t.set(rep, 8);
    setTimeout(async () => {
      for (let o = 0; o < t.length; o += fragment) { await pause(1); canal.recevoir(t.slice(o, o + fragment)); }
    }, 2);
  };
  canal = creerCanal({ ecrire, mtu, delaiMs: 300 });
  return { canal, ecrits };
}

{
  const { canal, ecrits } = fauxCompteur({ mtu: 23, fragment: 7 });
  const smp = new Smp(canal);
  const texte = 'BikeNav '.repeat(20);   // ~160 o -> plusieurs morceaux de 20 o
  const r = await smp.write(0, 0, { d: texte, n: 300 });
  check(r.r === texte && r.bourre.length === 300, `réponse de ${300 + texte.length}+ o en fragments de 7 o réassemblée`);
  check(ecrits.every(n => n <= 20) && ecrits.length > 1, `écriture découpée en ${ecrits.length} morceaux ≤ mtu-3 (20 o)`);
}

{
  const { canal } = fauxCompteur({ mtu: 185, fragment: 50 });
  const smp = new Smp(canal);
  // requêtes lancées en même temps : la file doit les passer une par une, dans l'ordre
  const res = await Promise.all([1, 2, 3, 4, 5].map(i => smp.write(0, 0, { d: 'n' + i, n: 120 })));
  check(res.map(r => r.r).join() === 'n1,n2,n3,n4,n5', 'requêtes simultanées sérialisées, séquences correctes');
}

{
  const { canal } = fauxCompteur({ mtu: 185, fragment: 20, muet: true });
  const smp = new Smp(canal);
  const t0 = Date.now();
  try { await smp.echo('x'); check(false, 'délai : aurait dû échouer'); }
  catch (e) { check(/ne répond pas/.test(e.message) && Date.now() - t0 >= 290, `délai dépassé : « ${e.message} »`); }
}

{
  const { canal } = fauxCompteur({ mtu: 185, fragment: 20, muet: true });
  const p = canal.request(new Uint8Array([0, 0, 0, 0, 0, 0, 1, 0]));
  setTimeout(() => canal.fermer(new Error('Compteur déconnecté.')), 20);
  try { await p; check(false, 'déconnexion : aurait dû échouer'); }
  catch (e) { check(e.message === 'Compteur déconnecté.', 'requête en cours rejetée à la déconnexion'); }
  try { await canal.request(new Uint8Array(8)); check(false, 'après fermeture : aurait dû échouer'); }
  catch (e) { check(e.message === 'Compteur déconnecté.', 'requête refusée après déconnexion'); }
}

{
  const canal = creerCanal({ ecrire: async () => { throw new Error('Authentication is insufficient.'); }, mtu: 185 });
  try { await canal.request(new Uint8Array(8)); check(false, 'auth : aurait dû échouer'); }
  catch (e) { check(/Appairage/.test(e.message), `échec d'authentification traduit : « ${e.message.slice(0, 60)}… »`); }
}


// --- Simulateur de compteur commun : renvoie la réponse SMP (écho) d'une trame complète
function repondreEcho(req) {
  const corps = decode(req.subarray(8));
  const rep = encode({ r: corps.d });
  const t = new Uint8Array(8 + rep.length);
  t.set(req.subarray(0, 8)); t[0] = req[0] + 1; t[2] = rep.length >> 8; t[3] = rep.length & 0xff; t.set(rep, 8);
  return t;
}

// --- connecter() côté appli Capacitor : faux pont natif (nativePromise / nativeCallback)
{
  const ecouteurs = new Map(); const appels = []; let recu = new Uint8Array(0);
  const hex = u => Array.from(u, o => o.toString(16).padStart(2, '0')).join('');
  globalThis.Capacitor = {
    isNativePlatform: () => true,
    nativeCallback(plugin, m, o, cb) {
      if (m === 'addListener') { ecouteurs.set(o.eventName, cb); return 'cb' + ecouteurs.size; }
      if (m === 'removeListener') { for (const [k, v] of ecouteurs) if (k === o.eventName) ecouteurs.delete(k); }
      return 'x';
    },
    async nativePromise(plugin, m, o) {
      appels.push(m);
      if (plugin !== 'BluetoothLe') throw new Error('mauvais plugin');
      switch (m) {
        case 'requestDevice': return { deviceId: 'ID-1', name: 'BikeNav' };
        case 'getMtu': return { value: 64 };
        case 'writeWithoutResponse': {
          check(o.service === SERVICE_SMP && o.characteristic === CARAC_SMP && /^[0-9a-f]+$/.test(o.value)
            && o.value.length <= 2 * 61, 'Capacitor : écriture en hexadécimal ≤ mtu-3') || 0;
          const b = depuisValeur(o.value); const n = new Uint8Array(recu.length + b.length); n.set(recu); n.set(b, recu.length); recu = n;
          if (recu.length >= 8 && recu.length >= 8 + ((recu[2] << 8) | recu[3])) {
            const t = repondreEcho(recu); recu = new Uint8Array(0);
            const cle = `notification|ID-1|${SERVICE_SMP}|${CARAC_SMP}`;
            setTimeout(() => { for (let i = 0; i < t.length; i += 13) ecouteurs.get(cle)?.({ value: hex(t.subarray(i, i + 13)) }); }, 1);
          }
          return {};
        }
        case 'disconnect': setTimeout(() => ecouteurs.get('disconnected|ID-1')?.({}), 1); return {};
        default: return {};
      }
    },
  };
  const t = await connecter();
  check(t.nom === 'BikeNav' && t.mtu === 64, `Capacitor : connecté à « ${t.nom} », mtu ${t.mtu}`);
  check(appels.slice(0, 6).join() === 'initialize,setDisplayStrings,requestDevice,connect,getMtu,startNotifications',
    'Capacitor : ordre des appels au plugin');
  const smp = new Smp(t);
  const texte = 'écho '.repeat(30);
  check((await smp.echo(texte)) === texte, 'Capacitor : écho SMP aller-retour (écriture découpée, notifications hex)');
  let coupe = null; t.surDeconnexion(i => { coupe = i; });
  await t.deconnecter(); await pause(5);
  check(coupe && coupe.volontaire === true, 'Capacitor : rappel de déconnexion (volontaire)');
  delete globalThis.Capacitor;
}

// --- connecter() côté navigateur : faux navigator.bluetooth
{
  let filtres = null; let recu = new Uint8Array(0);
  const cibleDeco = new EventTarget(); const carac = new EventTarget();
  const tailles = [];
  carac.startNotifications = async () => carac; carac.stopNotifications = async () => carac;
  carac.writeValueWithoutResponse = async (v) => {
    tailles.push(v.length);
    const n = new Uint8Array(recu.length + v.length); n.set(recu); n.set(v, recu.length); recu = n;
    if (recu.length >= 8 && recu.length >= 8 + ((recu[2] << 8) | recu[3])) {
      const t = repondreEcho(recu); recu = new Uint8Array(0);
      setTimeout(() => { for (let i = 0; i < t.length; i += 30) {
        const ev = new Event('characteristicvaluechanged');
        const f = t.slice(i, i + 30);
        Object.defineProperty(ev, 'target', { value: { value: new DataView(f.buffer) } });
        carac.dispatchEvent(ev);
      } }, 1);
    }
  };
  const appareil = cibleDeco; appareil.name = 'BikeNav';
  appareil.gatt = { connected: true,
    connect: async () => ({ getPrimaryService: async () => ({ getCharacteristic: async () => carac }) }),
    disconnect() { this.connected = false; appareil.dispatchEvent(new Event('gattserverdisconnected')); } };
  Object.defineProperty(globalThis, 'navigator', { value: { bluetooth: { requestDevice: async (o) => { filtres = o; return appareil; } } }, configurable: true });
  const t = await connecter();
  check(filtres.filters[0].services[0] === SERVICE_SMP && filtres.filters[0].namePrefix === 'BikeNav',
    'Web : filtre service SMP + préfixe BikeNav');
  check(t.mtu === 185, 'Web : mtu par défaut 185');
  const smp = new Smp(t);
  const texte = 'x'.repeat(400);
  check((await smp.echo(texte)) === texte && Math.max(...tailles) === 182, 'Web : écho de 400 o, morceaux de 182 o');
  let coupe = null; t.surDeconnexion(i => { coupe = i; });
  await t.deconnecter();
  check(coupe && coupe.volontaire === true, 'Web : rappel de déconnexion');
}

console.log(`\n${ok} OK, ${ko} échec(s)`);
process.exit(ko ? 1 : 0);
