// Construit la carte du compteur (.bncarte) hors du fil principal, pour que l'écran reste fluide.
import { construire } from './carte/index.js';

self.onmessage = e => {
  const { gpx, bruts, couloir, nom } = e.data;
  try {
    const t0 = performance.now();
    const { octets, resume } = construire({ gpx, bruts, couloir, nom });
    self.postMessage({ ok: true, octets, resume, ms: Math.round(performance.now() - t0) }, [octets.buffer]);
  } catch (err) {
    self.postMessage({ ok: false, erreur: String(err && err.message || err) });
  }
};
