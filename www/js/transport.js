// Transport Bluetooth LE pour le client SMP (smp.js) :
//  - dans le navigateur Bluefy : Web Bluetooth (navigator.bluetooth) ;
//  - dans l'appli iPhone (Capacitor) : plugin natif @capacitor-community/bluetooth-le.
//
// connecter() renvoie { nom, mtu, request, deconnecter, surDeconnexion(cb) }.
// request(trame SMP) -> Promise<trame SMP de réponse complète> ; une requête à la fois,
// délai 8 s, réponse réassemblée à partir des notifications (en-tête 8 o + longueur).
//
// Aucune dépendance chargée par le réseau ni import statique de Capacitor : dans l'appli,
// le pont natif de Capacitor (injecté par iOS dans la page) fournit window.Capacitor, et
// on appelle le plugin natif « BluetoothLe » directement, comme le fait BleClient
// (valeurs en hexadécimal, UUID en minuscules, événements « notification|… »).

export const SERVICE_SMP = '8d53dc1d-1db7-4cd3-868b-8a527460aa84';
export const CARAC_SMP = '8d53dc1e-1db7-4cd3-868b-8a527460aa84';
export const PREFIXE_NOM = 'BikeNav';
export const DELAI_MS = 8000;
const MTU_DEFAUT = 185;
const PLUGIN = 'BluetoothLe';

// ---------------------------------------------------------------- messages d'erreur

const RE_AUTH = /authenti|encrypt|insufficient|pairing|appair|bond|security|sécurité|peer removed/i;

function messageErreur(e, quoi) {
  const brut = (e && (e.message || e.errorMessage)) || String(e);
  if (/peer removed pairing/i.test(brut)) {
    return new Error('Le compteur ne reconnaît plus cet iPhone. Dans Réglages > Bluetooth, touche (i) à côté de '
      + '« BikeNav » puis « Oublier cet appareil », et reconnecte-toi : iOS redemandera le code.');
  }
  if (RE_AUTH.test(brut)) {
    return new Error('Appairage refusé ou incomplet : saisis le code à 6 chiffres affiché par le compteur quand '
      + 'iOS le demande. Si rien ne s\'affiche, oublie « BikeNav » dans Réglages > Bluetooth et recommence.');
  }
  const err = new Error(`${quoi} : ${brut}`);
  err.cause = e;
  return err;
}

// ---------------------------------------------------------------- réassemblage

// Accumule les fragments reçus et rend des trames SMP complètes (8 + longueur octets).
export class Reassembleur {
  constructor() { this.buf = new Uint8Array(0); }
  vider() { this.buf = new Uint8Array(0); }
  // Ajoute un fragment ; renvoie la liste (souvent vide) des trames complètes.
  ajouter(fragment) {
    const f = fragment instanceof Uint8Array ? fragment : new Uint8Array(fragment);
    const b = new Uint8Array(this.buf.length + f.length);
    b.set(this.buf, 0); b.set(f, this.buf.length);
    this.buf = b;
    const trames = [];
    while (this.buf.length >= 8) {
      const total = 8 + ((this.buf[2] << 8) | this.buf[3]);
      if (this.buf.length < total) break;
      trames.push(this.buf.slice(0, total));
      this.buf = this.buf.slice(total);
    }
    return trames;
  }
}

// ---------------------------------------------------------------- canal générique

// Logique commune aux deux transports : file d'attente, délai, découpage, réassemblage.
//   ecrire(Uint8Array morceau) -> Promise   (écriture sans réponse d'un morceau)
//   mtu : MTU ATT ; les morceaux font au plus mtu - 3 octets.
// Renvoie { request, recevoir(fragment), fermer(raison), mtu } ; recevoir est à brancher
// sur les notifications.
export function creerCanal({ ecrire, mtu, delaiMs = DELAI_MS }) {
  const ras = new Reassembleur();
  let attente = null;          // { resoudre, rejeter, minuteur }
  let file = Promise.resolve();
  let ferme = null;            // Error si le canal est fermé
  let premiere = true;         // aucune réponse reçue encore

  const canal = { mtu };
  const secondes = Math.round(delaiMs / 100) / 10;

  canal.recevoir = (fragment) => {
    const trames = ras.ajouter(fragment);
    for (const t of trames) {
      if (!attente) continue;    // notification sans requête en cours : ignorée
      const a = attente; attente = null;
      clearTimeout(a.minuteur);
      premiere = false;
      a.resoudre(t);
    }
  };

  canal.fermer = (raison) => {
    ferme = raison || new Error('connexion fermée');
    if (attente) { const a = attente; attente = null; clearTimeout(a.minuteur); a.rejeter(ferme); }
  };

  const unique = async (trame) => {
    if (ferme) throw ferme;
    ras.vider();
    const reponse = new Promise((resoudre, rejeter) => {
      const minuteur = setTimeout(() => {
        attente = null;
        ras.vider();
        rejeter(new Error(premiere
          ? `Le compteur ne répond pas (${secondes} s). Vérifie qu'il est allumé, à portée, et que `
            + 'l\'appairage par code a bien été fait.'
          : `Le compteur ne répond plus (${secondes} s).`));
      }, delaiMs);
      attente = { resoudre, rejeter, minuteur };
    });
    reponse.catch(() => {});   // évite un rejet non géré si l'écriture échoue d'abord
    const taille = Math.max(20, (canal.mtu || MTU_DEFAUT) - 3);
    try {
      for (let off = 0; off < trame.length; off += taille) {
        await ecrire(trame.subarray(off, Math.min(off + taille, trame.length)));
      }
    } catch (e) {
      if (attente) { clearTimeout(attente.minuteur); attente = null; }
      throw messageErreur(e, 'Écriture Bluetooth impossible');
    }
    return reponse;
  };

  // Sérialisation : chaque requête attend la fin (réussie ou non) de la précédente.
  canal.request = (trame) => {
    const p = file.then(() => unique(trame));
    file = p.catch(() => {});
    return p;
  };

  return canal;
}

// Petit gestionnaire de rappels de déconnexion
function rappels() {
  const liste = [];
  return {
    ajouter(cb) { if (typeof cb === 'function') liste.push(cb); },
    appeler(...a) { for (const cb of liste.splice(0)) { try { cb(...a); } catch (e) { console.error(e); } } },
  };
}

// ---------------------------------------------------------------- Web Bluetooth

async function connecterWeb() {
  const bt = globalThis.navigator && navigator.bluetooth;
  if (!bt) {
    throw new Error('Bluetooth indisponible dans ce navigateur. Sur iPhone, ouvre ce site dans l\'appli Bluefy, '
      + 'ou utilise l\'appli BikeNav.');
  }
  let appareil;
  try {
    appareil = await bt.requestDevice({
      filters: [{ services: [SERVICE_SMP], namePrefix: PREFIXE_NOM }],
      optionalServices: [SERVICE_SMP],
    });
  } catch (e) {
    if (e && e.name === 'NotFoundError') throw new Error('Aucun compteur choisi (ou aucun BikeNav à portée).');
    throw messageErreur(e, 'Recherche Bluetooth impossible');
  }

  const deco = rappels();
  let canal = null;
  let volontaire = false;
  const surCoupure = () => {
    if (canal) canal.fermer(new Error('Compteur déconnecté.'));
    deco.appeler({ volontaire });
  };
  appareil.addEventListener('gattserverdisconnected', surCoupure);

  let carac;
  try {
    const serveur = await appareil.gatt.connect();
    const service = await serveur.getPrimaryService(SERVICE_SMP);
    carac = await service.getCharacteristic(CARAC_SMP);
  } catch (e) {
    appareil.removeEventListener('gattserverdisconnected', surCoupure);
    try { appareil.gatt.disconnect(); } catch { /* rien */ }
    throw messageErreur(e, 'Connexion au compteur impossible');
  }

  const ecrire = (morceau) => {
    // copie : certaines implémentations exigent un ArrayBuffer non partagé
    const v = morceau.slice();
    if (typeof carac.writeValueWithoutResponse === 'function') return carac.writeValueWithoutResponse(v);
    return carac.writeValue(v);
  };
  // L'API Web Bluetooth ne donne pas le MTU : 185 est la valeur habituelle sur iPhone.
  canal = creerCanal({ ecrire, mtu: MTU_DEFAUT });

  carac.addEventListener('characteristicvaluechanged', (ev) => {
    const dv = ev.target.value;
    canal.recevoir(new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength));
  });
  try {
    await carac.startNotifications();
  } catch (e) {
    appareil.removeEventListener('gattserverdisconnected', surCoupure);
    try { appareil.gatt.disconnect(); } catch { /* rien */ }
    throw messageErreur(e, 'Abonnement aux notifications impossible');
  }

  return {
    nom: appareil.name || PREFIXE_NOM,
    get mtu() { return canal.mtu; },
    request: canal.request,
    async deconnecter() {
      volontaire = true;
      try { await carac.stopNotifications(); } catch { /* déjà coupé */ }
      if (appareil.gatt.connected) appareil.gatt.disconnect();
      else surCoupure();
    },
    surDeconnexion: deco.ajouter,
  };
}

// ---------------------------------------------------------------- Capacitor (appli iPhone)

const HEX = '0123456789abcdef';
function versHex(u8) {
  let s = '';
  for (const o of u8) s += HEX[o >> 4] + HEX[o & 15];
  return s;
}
// Accepte une chaîne hexadécimale (avec ou sans espaces), un DataView ou un tableau.
export function depuisValeur(v) {
  if (v == null) return new Uint8Array(0);
  if (typeof v === 'string') {
    const h = v.replace(/[^0-9a-fA-F]/g, '');
    const out = new Uint8Array(h.length >> 1);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(h.substr(2 * i, 2), 16);
    return out;
  }
  if (v instanceof DataView) return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  if (v instanceof Uint8Array) return v;
  if (Array.isArray(v)) return Uint8Array.from(v);
  return new Uint8Array(0);
}

// Accès minimal au plugin natif via le pont Capacitor (pas besoin de @capacitor/core en JS).
function pluginNatif(cap) {
  if (typeof cap.nativePromise !== 'function') {
    throw new Error('Pont Capacitor incomplet : le plugin Bluetooth n\'est pas accessible.');
  }
  const appel = (methode, options) => cap.nativePromise(PLUGIN, methode, options || {});
  const ecouter = (evenement, cb) => {
    const id = cap.nativeCallback(PLUGIN, 'addListener', { eventName: evenement }, (donnees, err) => {
      if (!err) cb(donnees);
    });
    return () => {
      try { cap.nativeCallback(PLUGIN, 'removeListener', { callbackId: id, eventName: evenement }, () => {}); }
      catch { /* rien */ }
    };
  };
  return { appel, ecouter };
}

async function connecterCapacitor(cap) {
  const ble = pluginNatif(cap);
  try {
    await ble.appel('initialize', {});
  } catch (e) {
    const m = String((e && e.message) || e);
    if (/denied|unauthori/i.test(m)) {
      throw new Error('BikeNav n\'a pas le droit d\'utiliser le Bluetooth : Réglages > BikeNav > Bluetooth.');
    }
    if (/unsupported|off/i.test(m)) throw new Error('Bluetooth désactivé ou indisponible sur cet iPhone.');
    throw messageErreur(e, 'Bluetooth indisponible');
  }
  try {
    await ble.appel('setDisplayStrings', {
      scanning: 'Recherche du compteur…', cancel: 'Annuler',
      availableDevices: 'Compteurs à portée', noDeviceFound: 'Aucun compteur BikeNav trouvé',
    });
  } catch { /* textes par défaut */ }

  let appareil;
  try {
    appareil = await ble.appel('requestDevice', { services: [SERVICE_SMP], namePrefix: PREFIXE_NOM });
  } catch (e) {
    if (/cancel/i.test(String((e && e.message) || e))) throw new Error('Aucun compteur choisi.');
    throw messageErreur(e, 'Recherche Bluetooth impossible');
  }
  const id = appareil.deviceId;

  const deco = rappels();
  let canal = null;
  let volontaire = false;
  const ecouteurs = [];
  const nettoyer = () => { for (const f of ecouteurs.splice(0)) f(); };
  const surCoupure = () => {
    nettoyer();
    if (canal) canal.fermer(new Error('Compteur déconnecté.'));
    deco.appeler({ volontaire });
  };

  ecouteurs.push(ble.ecouter(`disconnected|${id}`, surCoupure));
  try {
    await ble.appel('connect', { deviceId: id });
  } catch (e) {
    nettoyer();
    throw messageErreur(e, 'Connexion au compteur impossible');
  }

  let mtu = MTU_DEFAUT;
  try {
    const r = await ble.appel('getMtu', { deviceId: id });
    if (r && Number.isFinite(r.value) && r.value > 23) mtu = r.value;
  } catch { /* getMtu absent : valeur par défaut */ }

  const ecrire = (morceau) => ble.appel('writeWithoutResponse',
    { deviceId: id, service: SERVICE_SMP, characteristic: CARAC_SMP, value: versHex(morceau) });
  canal = creerCanal({ ecrire, mtu });

  // Le plugin iOS nomme l'événement avec les UUID en minuscules.
  ecouteurs.push(ble.ecouter(`notification|${id}|${SERVICE_SMP}|${CARAC_SMP}`,
    (ev) => canal.recevoir(depuisValeur(ev && ev.value))));
  try {
    // Écriture du descripteur de notifications : si elle exige le chiffrement, c'est ici
    // qu'iOS affiche la saisie du code d'appairage.
    await ble.appel('startNotifications', { deviceId: id, service: SERVICE_SMP, characteristic: CARAC_SMP });
  } catch (e) {
    nettoyer();
    try { await ble.appel('disconnect', { deviceId: id }); } catch { /* rien */ }
    throw messageErreur(e, 'Abonnement aux notifications impossible');
  }

  return {
    nom: appareil.name || PREFIXE_NOM,
    get mtu() { return canal.mtu; },
    request: canal.request,
    async deconnecter() {
      volontaire = true;
      try { await ble.appel('stopNotifications', { deviceId: id, service: SERVICE_SMP, characteristic: CARAC_SMP }); }
      catch { /* déjà coupé */ }
      try { await ble.appel('disconnect', { deviceId: id }); } catch { /* déjà coupé */ }
      // l'événement « disconnected » n'arrive pas toujours après une déconnexion demandée
      if (canal) { canal.fermer(new Error('Déconnecté.')); }
      if (ecouteurs.length) surCoupure();
    },
    surDeconnexion: deco.ajouter,
  };
}

// ---------------------------------------------------------------- point d'entrée

export function estAppliNative() {
  const cap = globalThis.Capacitor;
  return !!(cap && typeof cap.isNativePlatform === 'function' && cap.isNativePlatform());
}

export async function connecter() {
  if (estAppliNative()) return connecterCapacitor(globalThis.Capacitor);
  return connecterWeb();
}
