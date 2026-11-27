// BikeNav — arithmétique « comme Python » pour le portage de tools/carte.
//
// Le constructeur de carte Python (CPython 3.12+, libm glibc) fixe la sortie
// de référence ; ce module reproduit exactement ses opérations :
//   - round() (demi vers pair), // et % sur flottants (plancher, signe du
//     diviseur), sum() de flottants (Neumaier, CPython >= 3.12),
//     math.hypot (vector_norm de CPython 3.10+, produit exact de Dekker) ;
//   - atan2, cos, sin, asin correctement arrondis (calcul en double-double
//     puis arrondi au plus près) : glibc les arrondit correctement, Math.*
//     de V8/JavaScriptCore non (écart d'un ulp dans ~18 % des atan2) ;
//   - '%.Nf' exact (développement décimal exact du double, demi vers pair) ;
//   - float() et str.strip() de Python.
// Aucune dépendance ; utilisable dans un navigateur, un Worker et Node.

// ------------------------------------------------------------ entiers / flottants

/** round(x) de Python (demi vers pair), résultat entier (Number). */
export function pyRound(x) {
  const f = Math.floor(x);
  const d = x - f;            // exact pour |x| < 2^52
  if (d > 0.5) return f + 1;
  if (d < 0.5) return f;
  return (f % 2 === 0) ? f : f + 1;
}

/** x % y de Python sur flottants (fmod exact, signe du diviseur). */
export function pyMod(x, y) {
  let m = x % y;              // % JavaScript = fmod exact
  if (m) {
    if ((y < 0) !== (m < 0)) m += y;
  } else {
    m = y < 0 ? -0 : 0;
  }
  return m;
}

/** x // y de Python sur flottants (_float_div_mod de CPython). */
export function pyFloorDiv(x, y) {
  let mod = x % y;
  let div = (x - mod) / y;
  if (mod) {
    if ((y < 0) !== (mod < 0)) {
      mod += y;
      div -= 1.0;
    }
  }
  let fd;
  if (div) {
    fd = Math.floor(div);
    if (div - fd > 0.5) fd += 1.0;
  } else {
    fd = (x / y < 0 || Object.is(x / y, -0)) ? -0 : 0;
  }
  return fd;
}

/** int(x // y) (floor division flottante puis conversion entière). */
export function pyIntFloorDiv(x, y) {
  return Math.trunc(pyFloorDiv(x, y)) + 0;
}

/** Somme de flottants comme sum() de CPython >= 3.12 (Neumaier). */
export class Somme {
  constructor() { this.f = 0.0; this.c = 0.0; }
  ajouter(x) {
    const f = this.f;
    const t = f + x;
    if (Math.abs(f) >= Math.abs(x)) this.c += (f - t) + x;
    else this.c += (x - t) + f;
    this.f = t;
  }
  valeur() {
    const c = this.c;
    if (c && Number.isFinite(c)) return this.f + c;
    return this.f;
  }
}

// ------------------------------------------------------------ produit exact

const SPLIT = 134217729.0;    // 2^27 + 1 (Veltkamp)
let LO = 0.0;                 // partie basse du dernier résultat double-double

function twoProd(a, b) {      // a*b = p + LO exactement
  const p = a * b;
  let t = SPLIT * a;
  const ah = t - (t - a), al = a - ah;
  t = SPLIT * b;
  const bh = t - (t - b), bl = b - bh;
  LO = ((ah * bh - p) + ah * bl + al * bh) + al * bl;
  return p;
}

function twoSum(a, b) {
  const s = a + b;
  const bb = s - a;
  LO = (a - (s - bb)) + (b - bb);
  return s;
}

function quickTwoSum(a, b) {
  const s = a + b;
  LO = b - (s - a);
  return s;
}

// ------------------------------------------------------------ math.hypot (CPython)

const _f64 = new Float64Array(1);
const _u32 = new Uint32Array(_f64.buffer);
const _HI = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1 ? 1 : 0;   // petit-boutiste ?

function frexpExp(x) {        // exposant e tel que x = m 2^e, 0,5 <= m < 1 (x normal > 0)
  _f64[0] = x;
  return ((_u32[_HI] >>> 20) & 0x7ff) - 1022;
}

function ldexp1(e) {          // 2^e exact (|e| <= 1023)
  _f64[0] = 0;
  _u32[_HI] = ((e + 1023) & 0x7ff) << 20;
  _u32[1 - _HI] = 0;
  return _f64[0];
}

const DBL_MIN = 2.2250738585072014e-308;

function vectorNorm2(a, b, max) {
  if (max === Infinity) return max;
  if (a !== a || b !== b) return NaN;
  if (max === 0.0) return max;
  const maxE = frexpExp(max);
  if (maxE < -1021 || max < DBL_MIN) {
    return DBL_MIN * vectorNorm2(a / DBL_MIN, b / DBL_MIN, max / DBL_MIN);
  }
  const scale = ldexp1(-maxE);
  let csum = 1.0, frac1 = 0.0, frac2 = 0.0, x, p, s;
  x = a * scale;
  p = twoProd(x, x); frac1 += LO;
  s = csum + p; frac2 += (csum - s) + p; csum = s;
  x = b * scale;
  p = twoProd(x, x); frac1 += LO;
  s = csum + p; frac2 += (csum - s) + p; csum = s;
  let h = Math.sqrt(csum - 1.0 + (frac1 + frac2));
  p = twoProd(-h, h); frac1 += LO;
  s = csum + p; frac2 += (csum - s) + p; csum = s;
  x = csum - 1.0 + (frac1 + frac2);
  h += x / (2.0 * h);
  return h / scale;
}

/** math.hypot(x, y) de CPython (bit pour bit). */
export function hypot(x, y) {
  const a = Math.abs(x), b = Math.abs(y);
  let max = 0.0;
  if (a > max) max = a;
  if (b > max) max = b;
  return vectorNorm2(a, b, max);
}

// ------------------------------------------------------------ double-double

// Opérations double-double (hi, lo) ; le résultat est renvoyé en hi, lo dans LO.
function ddAdd(ah, al, bh, bl) {
  let s = twoSum(ah, bh); let e = LO;
  const t = twoSum(al, bl); const f = LO;
  e += t;
  s = quickTwoSum(s, e); e = LO;
  e += f;
  return quickTwoSum(s, e);
}

function ddMul(ah, al, bh, bl) {
  const p = twoProd(ah, bh);
  let e = LO;
  e += ah * bl + al * bh;
  return quickTwoSum(p, e);
}

function ddMulD(ah, al, b) {
  const p = twoProd(ah, b);
  let e = LO;
  e += al * b;
  return quickTwoSum(p, e);
}

function ddDiv(ah, al, bh, bl) {
  const q1 = ah / bh;
  let rh = ddMulD(bh, bl, q1); let rl = LO;
  rh = ddAdd(ah, al, -rh, -rl); rl = LO;
  const q2 = rh / bh;
  let th = ddMulD(bh, bl, q2); let tl = LO;
  rh = ddAdd(rh, rl, -th, -tl); rl = LO;
  const q3 = rh / bh;
  let qh = quickTwoSum(q1, q2); let ql = LO;
  return ddAdd(qh, ql, q3, 0.0);
}

function ddSqrt(ah, al) {
  if (ah <= 0) { LO = 0; return 0; }
  const q = Math.sqrt(ah);
  const p = twoProd(q, q); const pl = LO;
  let rh = ddAdd(ah, al, -p, -pl); let rl = LO;
  const c = rh / (2 * q);
  return quickTwoSum(q, c);
}

// constantes en double-double
const PI_H = 3.141592653589793, PI_L = 1.2246467991473532e-16;
const PIO2_H = 1.5707963267948966, PIO2_L = 6.123233995736766e-17;
// pi/2 en trois morceaux (réduction d'argument)
const P2_1 = 1.5707963267948966, P2_2 = 6.123233995736766e-17, P2_3 = -1.4973849048591698e-33;

// coefficients des séries (double-double), calculés une fois
const N_ATAN = 22, N_TRIG = 16;
const ATAN_C = [];            // 1/(2n+1)
const SIN_C = [], COS_C = []; // 1/(2n+1)!, 1/(2n)!
(function init() {
  for (let n = 0; n < N_ATAN; n++) {
    const h = ddDiv(1.0, 0.0, 2 * n + 1, 0.0);
    ATAN_C.push([h, LO]);
  }
  let fh = 1.0, fl = 0.0;               // k!
  for (let k = 0; k <= 2 * N_TRIG + 1; k++) {
    if (k > 0) { fh = ddMulD(fh, fl, k); fl = LO; }
    const h = ddDiv(1.0, 0.0, fh, fl);
    if (k % 2 === 0) COS_C.push([h, LO]); else SIN_C.push([h, LO]);
  }
})();

// atan(q) en double-double, 0 <= q <= 1 (q en double-double)
function ddAtanUnit(qh, ql) {
  // trois demi-angles : atan(q) = 2 atan(q / (1 + sqrt(1 + q^2)))
  let mult = 1;
  for (let k = 0; k < 3; k++) {
    let zh = ddMul(qh, ql, qh, ql); let zl = LO;
    zh = ddAdd(1.0, 0.0, zh, zl); zl = LO;
    zh = ddSqrt(zh, zl); zl = LO;
    zh = ddAdd(1.0, 0.0, zh, zl); zl = LO;
    qh = ddDiv(qh, ql, zh, zl); ql = LO;
    mult *= 2;
  }
  // série : q (1 - z/3 + z^2/5 - ...), z = q^2, |q| < 0,1
  const zh = ddMul(qh, ql, qh, ql); const zl = LO;
  let sh = 0.0, sl = 0.0;
  for (let n = N_ATAN - 1; n >= 0; n--) {
    sh = ddMul(sh, sl, zh, zl); sl = LO;
    const c = ATAN_C[n];
    if (n % 2 === 0) sh = ddAdd(sh, sl, c[0], c[1]);
    else sh = ddAdd(sh, sl, -c[0], -c[1]);
    sl = LO;
  }
  sh = ddMul(sh, sl, qh, ql); sl = LO;
  return ddMulD(sh, sl, mult);
}

// atan2 en double-double (entrées double-double), résultat dans (hi, LO)
function ddAtan2(yh, yl, xh, xl) {
  const ay = Math.abs(yh), ax = Math.abs(xh);
  const sy = yh < 0 ? -1 : 1, sx = xh < 0 ? -1 : 1;
  const ayl = yl * sy, axl = xl * sx;
  let th, tl;
  if (ay <= ax) {
    let qh = ddDiv(ay, ayl, ax, axl); let ql = LO;
    th = ddAtanUnit(qh, ql); tl = LO;
  } else {
    let qh = ddDiv(ax, axl, ay, ayl); let ql = LO;
    th = ddAtanUnit(qh, ql); tl = LO;
    th = ddAdd(PIO2_H, PIO2_L, -th, -tl); tl = LO;
  }
  if (sx < 0) { th = ddAdd(PI_H, PI_L, -th, -tl); tl = LO; }
  if (sy < 0) { th = -th; tl = -tl; }
  LO = tl;
  return th;
}

/** atan2(y, x) correctement arrondi (comme glibc). */
export function atan2(y, x) {
  if (y !== y || x !== x) return NaN;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return Math.atan2(y, x);
  if (y === 0) {
    if (x > 0 || Object.is(x, 0)) return y;                // ±0
    return Object.is(y, -0) ? -PI_H : PI_H;                 // x < 0 ou x = -0
  }
  if (x === 0) return y > 0 ? PIO2_H : -PIO2_H;
  const h = ddAtan2(y, 0.0, x, 0.0);
  return h + LO;
}

// réduction : x = k pi/2 + r, |r| <= pi/4 ; r en double-double
function reduire(x) {
  const k = Math.round(x / PIO2_H);
  let rh = twoProd(k, P2_1); let rl = LO;
  rh = ddAdd(x, 0.0, -rh, -rl); rl = LO;
  let th = twoProd(k, P2_2); let tl = LO;
  rh = ddAdd(rh, rl, -th, -tl); rl = LO;
  rh = ddAdd(rh, rl, -k * P2_3, 0.0); rl = LO;
  LO = rl;
  return [k, rh, rl];
}

function ddSinCos(rh, rl, cosinus) {
  const zh = ddMul(rh, rl, rh, rl), zl = LO;
  const C = cosinus ? COS_C : SIN_C;
  let sh = 0.0, sl = 0.0;
  for (let n = N_TRIG - 1; n >= 0; n--) {
    sh = ddMul(sh, sl, zh, zl); sl = LO;
    const c = C[n];
    if (n % 2 === 0) sh = ddAdd(sh, sl, c[0], c[1]);
    else sh = ddAdd(sh, sl, -c[0], -c[1]);
    sl = LO;
  }
  if (!cosinus) { sh = ddMul(sh, sl, rh, rl); sl = LO; }
  LO = sl;
  return sh;
}

function trig(x, cosinus) {
  if (!Number.isFinite(x)) return NaN;
  if (Math.abs(x) > 1e5) return cosinus ? Math.cos(x) : Math.sin(x);   // hors usage
  if (!cosinus && x === 0) return x;
  const [k, rh, rl] = reduire(x);
  let q = ((k % 4) + 4) % 4;
  if (cosinus) q = (q + 1) % 4;          // cos x = sin(x + pi/2)
  let h, l;
  if (q === 0) { h = ddSinCos(rh, rl, false); l = LO; }
  else if (q === 1) { h = ddSinCos(rh, rl, true); l = LO; }
  else if (q === 2) { h = ddSinCos(rh, rl, false); l = LO; h = -h; l = -l; }
  else { h = ddSinCos(rh, rl, true); l = LO; h = -h; l = -l; }
  return h + l;
}

/** cos(x) correctement arrondi. */
export function cos(x) { return trig(x, true); }
/** sin(x) correctement arrondi. */
export function sin(x) { return trig(x, false); }

/** asin(x) correctement arrondi, |x| <= 1. */
export function asin(x) {
  if (x !== x || x > 1 || x < -1) return NaN;
  if (x === 0) return x;
  if (x === 1) return PIO2_H;
  if (x === -1) return -PIO2_H;
  // sqrt((1 - x)(1 + x)) en double-double
  let ah = twoSum(1.0, -x); let al = LO;
  let bh = twoSum(1.0, x); let bl = LO;
  let ph = ddMul(ah, al, bh, bl); let pl = LO;
  const sh = ddSqrt(ph, pl); const sl = LO;
  const h = ddAtan2(x, 0.0, sh, sl);
  return h + LO;
}

const DEG_TO_RAD = Math.PI / 180.0;
const RAD_TO_DEG = 180.0 / Math.PI;
/** math.radians de CPython. */
export function radians(x) { return x * DEG_TO_RAD; }
/** math.degrees de CPython. */
export function degrees(x) { return x * RAD_TO_DEG; }

// ------------------------------------------------------------ chaînes

/** '%.Nf' % x de Python : développement décimal exact, demi vers pair. */
export function formatFixed(x, n) {
  if (x !== x) return "nan";
  if (x === Infinity) return "inf";
  if (x === -Infinity) return "-inf";
  _f64[0] = x;
  const hi = _u32[_HI], lo = _u32[1 - _HI];
  const neg = (hi >>> 31) === 1;
  const ebits = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let e;
  if (ebits === 0) e = -1074;
  else { mant |= 1n << 52n; e = ebits - 1075; }
  const p10 = 10n ** BigInt(n);
  let q;
  if (e >= 0) {
    q = (mant << BigInt(e)) * p10;
  } else {
    const num = mant * p10;
    const den = 1n << BigInt(-e);
    q = num / den;
    const r2 = (num % den) * 2n;
    if (r2 > den || (r2 === den && (q & 1n) === 1n)) q += 1n;
  }
  let s = q.toString();
  if (n > 0) {
    if (s.length <= n) s = "0".repeat(n - s.length + 1) + s;
    s = s.slice(0, s.length - n) + "." + s.slice(s.length - n);
  }
  return (neg ? "-" : "") + s;
}

/** round(x, n) de Python (flottant), n >= 0. */
export function pyRoundN(x, n) {
  if (!Number.isFinite(x)) return x;
  return Number(formatFixed(x, n));
}

// espaces au sens de str.isspace() de Python
const ESPACES = "\t\n\x0b\x0c\r\x1c\x1d\x1e\x1f \x85\xa0     " +
  "           　";

/** str.strip() de Python. */
export function pyStrip(s) {
  let a = 0, b = s.length;
  while (a < b && ESPACES.includes(s[a])) a++;
  while (b > a && ESPACES.includes(s[b - 1])) b--;
  return s.slice(a, b);
}

const RE_FLOAT = /^[+-]?(?:(?:\d(?:_?\d)*)(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?$/;
const RE_SPECIAL = /^([+-]?)(inf|infinity|nan)$/i;

/** float(s) de Python ; NaN signale une ValueError (sauf « nan » écrit). */
export function pyFloat(s) {
  const t = pyStrip(s);
  if (RE_FLOAT.test(t)) return Number(t.replace(/_/g, ""));
  const m = RE_SPECIAL.exec(t);
  if (m) {
    if (m[2].toLowerCase() === "nan") return NaN;
    return m[1] === "-" ? -Infinity : Infinity;
  }
  return undefined;
}

// ------------------------------------------------------------ CRC-32 (zlib)

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
    t[n] = c >>> 0;
  }
  return t;
})();

/** zlib.crc32(octets) & 0xFFFFFFFF */
export function crc32(octets, debut = 0, fin = octets.length) {
  let c = 0xFFFFFFFF;
  for (let i = debut; i < fin; i++) c = CRC_TABLE[(c ^ octets[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}
