// Essais hors ligne des corrections de l'audit du 27/11 (Compagnon 0.7.1) : node test/test_securite.mjs
import { esc } from '../www/js/parcours.js';
import { Smp, SmpError } from '../www/js/smp.js';
import { encode, decode } from '../www/js/cbor.js';

let echecs = 0;
const ok = (c, m) => { if (!c) { echecs++; console.log('ÉCHEC', m); } else console.log('ok  ', m); };

// 1. textes échappés avant innerHTML
const piege = 'Sortie <img src=x onerror="window.__xss=1"> & \'co\'';
const e = esc(piege);
ok(!/[<>"']/.test(e) && e.includes('&lt;img') && e.includes('&amp;') && e.includes('&quot;') && e.includes('&#39;'), 'esc : < > " \' & neutralisés');
ok(esc(null) === '' && esc(undefined) === '' && esc(42) === '42', 'esc : valeurs vides ou nombres');

// 2. compteur fictif minimal : écritures FS comptées, réponse après 2 ms
function faux() {
  const t = { mtu: 185, ecritures: 0, disque: new Map() };
  t.request = async f => {
    const len = (f[2] << 8) | f[3], b = len ? decode(f.subarray(8, 8 + len)) : {};
    let r = {};
    if (f[4] === 0 && f[5] === 8 && f[7] === 0 && f[0] === 2) {
      t.ecritures++;
      const cur = b.off === 0 ? new Uint8Array(b.len) : t.disque.get(b.name);
      cur.set(b.data, b.off); t.disque.set(b.name, cur); r = { off: b.off + b.data.length };
    } else if (f[4] === 0 && f[5] === 8 && f[7] === 1) r = t.disque.has(b.name) ? { len: t.disque.get(b.name).length } : { rc: 5 };
    else if (f[5] === 1) r = { rc: 11 };
    const p = encode(r), o = new Uint8Array(8 + p.length);
    o.set(f.subarray(0, 8)); o[0] = f[0] + 1; o[2] = p.length >> 8; o[3] = p.length & 0xff; o.set(p, 8);
    await new Promise(res => setTimeout(res, 2));
    return o;
  };
  return t;
}

// 3. « Annuler » arrête vraiment l'envoi
{
  const t = faux(), s = new Smp(t), data = new Uint8Array(200000), ctrl = new AbortController();
  const p = s.envoyer('/BN:/a.gpx', data, (o) => { if (o > 20000) ctrl.abort(); }, ctrl.signal);
  let err = null; try { await p; } catch (x) { err = x; }
  const apres = t.ecritures; await new Promise(r => setTimeout(r, 100));
  ok(err?.name === 'AbortError', 'envoi annulé : AbortError levée');
  ok(t.ecritures === apres && t.ecritures < 200000 / s.chunk(), `aucune écriture après l'annulation (${t.ecritures} tranches sur ${Math.ceil(200000 / s.chunk())})`);
}
// 4. envoi complet : taille relue identique
{
  const t = faux(), s = new Smp(t), data = new Uint8Array(50000).map((_, i) => i & 255);
  await s.envoyer('/BN:/b.gpx', data, null, new AbortController().signal);
  ok(await s.taille('/BN:/b.gpx') === 50000 && t.disque.get('/BN:/b.gpx').every((v, i) => v === (i & 255)), 'envoi complet relu à l\'identique');
}
// 5. messages d'erreur sans jargon
{
  const x = new SmpError(11, 8, 0);
  ok(x.message === 'accès refusé' && x.rc === 11 && x.detail === 'groupe 8, commande 0', 'erreur SMP : phrase seule à l\'écran, détail à part');
}
// 6. téléversement annulable
{
  const t = faux(), s = new Smp(t), ctrl = new AbortController(); ctrl.abort();
  let err = null; try { await s.televerser(new Uint8Array(1000), null, null, ctrl.signal); } catch (x) { err = x; }
  ok(err?.name === 'AbortError', 'mise à jour annulée avant la première tranche');
}

console.log(echecs ? `${echecs} ÉCHEC(S)` : 'ESSAIS SÉCURITÉ : TOUS PASSENT');
process.exit(echecs ? 1 : 0);
