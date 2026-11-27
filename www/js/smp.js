// Client SMP (MCUmgr) : le protocole que parle le firmware BikeNav en Bluetooth.
// Indépendant du transport : transport.request(Uint8Array) -> Promise<Uint8Array>.
import { encode, decode } from './cbor.js';

export const GRP = { OS: 0, IMG: 1, FS: 8, BIKENAV: 64 };
const OP = { READ: 0, READ_RSP: 1, WRITE: 2, WRITE_RSP: 3 };

// Codes d'erreur SMP (version 1) -> phrase pour l'écran
const ERR = {
  1: 'erreur inconnue', 2: 'mémoire insuffisante', 3: 'requête invalide', 4: 'délai dépassé',
  5: 'fichier introuvable', 6: 'état incorrect', 7: 'réponse trop longue', 8: 'commande non gérée',
  9: 'données corrompues', 10: 'occupé', 11: 'accès refusé', 12: 'version de protocole',
  256: 'refusé par le compteur',
};

// Message lisible à l'écran ; le détail technique (groupe, commande) reste dans .detail
export class SmpError extends Error {
  constructor(rc, group, id) { super(ERR[rc] || 'erreur ' + rc); this.rc = rc; this.detail = `groupe ${group}, commande ${id}`; }
}
const annule = () => new DOMException('Envoi annulé', 'AbortError');

export class Smp {
  constructor(transport) { this.t = transport; this.seq = 0; this.bufSize = 384; }

  async cmd(op, group, id, body) {
    const payload = encode(body || {});
    const seq = this.seq = (this.seq + 1) & 0xff;
    const h = new Uint8Array(8 + payload.length);
    h[0] = op; h[1] = 0; h[2] = payload.length >> 8; h[3] = payload.length & 0xff;
    h[4] = group >> 8; h[5] = group & 0xff; h[6] = seq; h[7] = id;
    h.set(payload, 8);
    const r = await this.t.request(h);
    if (r.length < 8) throw new Error('réponse SMP trop courte');
    const len = (r[2] << 8) | r[3];
    if (r[6] !== seq) throw new Error('réponse SMP hors séquence');
    const rsp = len ? decode(r.subarray(8, 8 + len)) : {};
    // erreur v1 : rc ; v2 : err {group, rc}
    if (typeof rsp.rc === 'number' && rsp.rc !== 0) throw new SmpError(rsp.rc, group, id);
    if (rsp.err && rsp.err.rc) throw new SmpError(256, rsp.err.group, id);   // erreur propre au groupe (v2)
    return rsp;
  }

  read(g, id, b) { return this.cmd(OP.READ, g, id, b); }
  write(g, id, b) { return this.cmd(OP.WRITE, g, id, b); }

  // --- OS
  echo(texte) { return this.write(GRP.OS, 0, { d: texte }).then(r => r.r); }
  reset() { return this.write(GRP.OS, 5, {}); }
  async params() {
    const r = await this.read(GRP.OS, 6, {});
    if (r.buf_size) this.bufSize = r.buf_size;
    return r;
  }

  // --- Fichiers
  chunk() { return Math.max(64, Math.min(this.bufSize, this.t.mtu ? this.t.mtu * 4 : this.bufSize) - 96); }

  // signal (AbortSignal, facultatif) : vérifié avant chaque tranche ; une annulation arrête l'envoi
  async envoyer(nom, data, progres, signal) {
    let off = 0;
    const tranche = this.chunk();
    do {
      if (signal?.aborted) throw annule();
      const n = Math.min(tranche, data.length - off);
      const b = { off, data: data.subarray(off, off + n), name: nom };
      if (off === 0) b.len = data.length;
      const r = await this.write(GRP.FS, 0, b);
      off = typeof r.off === 'number' ? r.off : off + n;
      if (progres) progres(off, data.length);
    } while (off < data.length);
  }

  async recevoir(nom, progres) {
    let off = 0, total = null;
    const parts = [];
    do {
      const r = await this.read(GRP.FS, 0, { off, name: nom });
      if (off === 0) total = r.len;
      if (!(r.data instanceof Uint8Array) || r.data.length === 0) break;
      parts.push(r.data); off += r.data.length;
      if (progres) progres(off, total);
    } while (total === null || off < total);
    const out = new Uint8Array(off); let k = 0;
    for (const p of parts) { out.set(p, k); k += p.length; }
    return out;
  }

  taille(nom) { return this.read(GRP.FS, 1, { name: nom }).then(r => r.len); }
  async empreinte(nom) { const r = await this.read(GRP.FS, 2, { name: nom, type: 'sha256' }); return r.output; }

  // --- Gestion du disque (firmware 0.10.0, groupe BikeNav 64)
  // liste : { f: [{n, s}], plus, sorties, libre (Ko), total (Ko) } ; rc 8 avec un firmware plus ancien
  liste() { return this.read(GRP.BIKENAV, 0, {}); }
  supprimer(nom) { return this.write(GRP.BIKENAV, 1, { name: nom }); }
  renommer(de, vers) { return this.write(GRP.BIKENAV, 2, { from: de, to: vers }); }

  // --- Images (mise à jour du firmware)
  etat() { return this.read(GRP.IMG, 0, {}).then(r => r.images || []); }

  async televerser(image, sha256, progres, signal) {
    let off = 0;
    const tranche = this.chunk();
    do {
      if (signal?.aborted) throw annule();
      const n = Math.min(tranche, image.length - off);
      const b = { off, data: image.subarray(off, off + n) };
      if (off === 0) { b.image = 0; b.len = image.length; if (sha256) b.sha = sha256; }
      const r = await this.write(GRP.IMG, 1, b);
      off = typeof r.off === 'number' ? r.off : off + n;
      if (progres) progres(off, image.length);
    } while (off < image.length);
  }

  tester(hash) { return this.write(GRP.IMG, 0, { hash, confirm: false }); }
  confirmer(hash) { return this.write(GRP.IMG, 0, hash ? { hash, confirm: true } : { confirm: true }); }
}
