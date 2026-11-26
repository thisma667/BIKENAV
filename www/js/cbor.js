// CBOR minimal (RFC 8949) pour SMP : entiers, octets, texte, tableaux, tables, booléens, null.
const enc = new TextEncoder(), dec = new TextDecoder();

function head(out, major, n) {
  if (n < 24) out.push((major << 5) | n);
  else if (n < 0x100) out.push((major << 5) | 24, n);
  else if (n < 0x10000) out.push((major << 5) | 25, n >> 8, n & 0xff);
  else if (n < 0x100000000) out.push((major << 5) | 26, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff);
  else {
    const hi = Math.floor(n / 0x100000000), lo = n >>> 0;
    out.push((major << 5) | 27, (hi >>> 24) & 0xff, (hi >> 16) & 0xff, (hi >> 8) & 0xff, hi & 0xff,
      (lo >>> 24) & 0xff, (lo >> 16) & 0xff, (lo >> 8) & 0xff, lo & 0xff);
  }
}

function put(out, v) {
  if (v === null || v === undefined) out.push(0xf6);
  else if (v === true) out.push(0xf5);
  else if (v === false) out.push(0xf4);
  else if (typeof v === 'number') {
    if (!Number.isInteger(v)) throw new Error('CBOR : nombre non entier');
    if (v >= 0) head(out, 0, v); else head(out, 1, -1 - v);
  } else if (typeof v === 'string') { const b = enc.encode(v); head(out, 3, b.length); for (const x of b) out.push(x); }
  else if (v instanceof Uint8Array) { head(out, 2, v.length); for (let i = 0; i < v.length; i++) out.push(v[i]); }
  else if (Array.isArray(v)) { head(out, 4, v.length); for (const x of v) put(out, x); }
  else { const k = Object.keys(v); head(out, 5, k.length); for (const key of k) { put(out, key); put(out, v[key]); } }
}

export function encode(v) { const out = []; put(out, v); return Uint8Array.from(out); }

export function decode(buf) {
  let i = 0;
  function n(ai) {
    if (ai < 24) return ai;
    if (ai === 24) return buf[i++];
    if (ai === 25) { const x = (buf[i] << 8) | buf[i + 1]; i += 2; return x; }
    if (ai === 26) { const x = ((buf[i] << 24) >>> 0) + (buf[i + 1] << 16) + (buf[i + 2] << 8) + buf[i + 3]; i += 4; return x; }
    if (ai === 27) { let x = 0; for (let k = 0; k < 8; k++) x = x * 256 + buf[i + k]; i += 8; return x; }
    if (ai === 31) return -1;            // longueur indéfinie
    throw new Error('CBOR : longueur invalide');
  }
  function get() {
    const b = buf[i++], major = b >> 5, ai = b & 31;
    if (major === 7) {
      if (ai === 20) return false; if (ai === 21) return true; if (ai === 22 || ai === 23) return null;
      throw new Error('CBOR : valeur simple non gérée');
    }
    const len = n(ai);
    switch (major) {
      case 0: return len;
      case 1: return -1 - len;
      case 2: { const v = buf.slice(i, i + len); i += len; return v; }
      case 3: { const v = dec.decode(buf.subarray(i, i + len)); i += len; return v; }
      case 4: { const a = []; if (len < 0) { while (buf[i] !== 0xff) a.push(get()); i++; } else for (let k = 0; k < len; k++) a.push(get()); return a; }
      case 5: { const o = {}; if (len < 0) { while (buf[i] !== 0xff) { const k = get(); o[k] = get(); } i++; } else for (let k = 0; k < len; k++) { const key = get(); o[key] = get(); } return o; }
      default: throw new Error('CBOR : type ' + major + ' non géré');
    }
  }
  return get();
}
