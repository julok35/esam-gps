/* Formats de coordonnées (sans DOM, testés sous Node) : degrés décimaux vers DMM (degrés, minutes), DMS (degrés,
   minutes, secondes) et UTM, et UTM vers latitude / longitude. La détection d'un format dans un texte est dans
   parser.js. */

// Constantes de l'ellipsoïde WGS84 et de la projection UTM
const WGS84_A = 6378137, // demi-grand axe (m)
  WGS84_F = 1 / 298.257223563, // aplatissement
  UTM_K0 = 0.9996; // facteur d'échelle au méridien central

// UTM -> lat / lon (développement en série classique, Snyder). band : lettre de bande, < N au sud.
export function utmToLatLon(zone, band, E, N) {
  const a = WGS84_A,
    f = WGS84_F,
    k0 = UTM_K0,
    e2 = f * (2 - f),
    ep2 = e2 / (1 - e2);
  const x = E - 500000,
    y = band < 'N' ? N - 10000000 : N;
  const M = y / k0,
    mu = M / (a * (1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 =
    mu +
    ((3 * e1) / 2 - (27 * Math.pow(e1, 3)) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * Math.pow(e1, 4)) / 32) * Math.sin(4 * mu) +
    ((151 * Math.pow(e1, 3)) / 96) * Math.sin(6 * mu) +
    ((1097 * Math.pow(e1, 4)) / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1),
    c = Math.cos(p1),
    tn = Math.tan(p1);
  const N1 = a / Math.sqrt(1 - e2 * s * s),
    T1 = tn * tn,
    C1 = ep2 * c * c,
    R1 = (a * (1 - e2)) / Math.pow(1 - e2 * s * s, 1.5),
    D = x / (N1 * k0);
  const lat =
    p1 -
    ((N1 * tn) / R1) *
      ((D * D) / 2 -
        ((5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * ep2) * Math.pow(D, 4)) / 24 +
        ((61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * ep2 - 3 * C1 * C1) * Math.pow(D, 6)) / 720);
  const lon =
    (D -
      ((1 + 2 * T1 + C1) * Math.pow(D, 3)) / 6 +
      ((5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * ep2 + 24 * T1 * T1) * Math.pow(D, 5)) / 120) /
    c;
  return { lat: (lat * 180) / Math.PI, lon: (zone - 1) * 6 - 180 + 3 + (lon * 180) / Math.PI };
}

function pad(n, w) {
  let s = String(n);
  while (s.length < w) s = `0${s}`;
  return s;
}
// v : degrés décimaux ; isLat : latitude (N / S, degrés sur 2 chiffres) ou longitude (E / O, sur 3)
/** « N 45°12.345' » @param {number} v @param {boolean} isLat @returns {string} */
export function toDMM(v, isLat) {
  const h = isLat ? (v < 0 ? 'S' : 'N') : v < 0 ? 'O' : 'E';
  const a = Math.abs(v);
  let d = Math.floor(a);
  let m = (a - d) * 60;
  if (+m.toFixed(3) >= 60) {
    d += 1;
    m = 0;
  }
  return `${h} ${pad(d, isLat ? 2 : 3)}°${pad(m.toFixed(3), 6)}'`;
}
/** « N 45°12'20.7" » @param {number} v @param {boolean} isLat @returns {string} */
export function toDMS(v, isLat) {
  const h = isLat ? (v < 0 ? 'S' : 'N') : v < 0 ? 'O' : 'E';
  const a = Math.abs(v);
  let d = Math.floor(a);
  const mf = (a - d) * 60;
  let m = Math.floor(mf);
  let s = (mf - m) * 60;
  if (+s.toFixed(1) >= 60) {
    s = 0;
    m += 1;
  }
  if (m >= 60) {
    m = 0;
    d += 1;
  }
  return `${h} ${pad(d, isLat ? 2 : 3)}°${pad(m, 2)}'${pad(s.toFixed(1), 4)}"`;
}
/**
 * « 32T 274729 5009234 » : zone et bande, est et nord en mètres (zones standard, sans les exceptions Norvège / Svalbard).
 * @param {number} lat
 * @param {number} lon
 * @returns {string}
 */
export function toUTM(lat, lon) {
  const zone = Math.floor((lon + 180) / 6) + 1,
    a = WGS84_A,
    f = WGS84_F,
    k0 = UTM_K0,
    e2 = f * (2 - f),
    ep2 = e2 / (1 - e2),
    r = Math.PI / 180;
  const p = lat * r,
    l = lon * r,
    l0 = ((zone - 1) * 6 - 180 + 3) * r;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) * Math.sin(p)),
    T = Math.tan(p) * Math.tan(p),
    C = ep2 * Math.cos(p) * Math.cos(p),
    A = Math.cos(p) * (l - l0);
  const M =
    a *
    ((1 - e2 / 4 - (3 * e2 * e2) / 64 - (5 * e2 * e2 * e2) / 256) * p -
      ((3 * e2) / 8 + (3 * e2 * e2) / 32 + (45 * e2 * e2 * e2) / 1024) * Math.sin(2 * p) +
      ((15 * e2 * e2) / 256 + (45 * e2 * e2 * e2) / 1024) * Math.sin(4 * p) -
      ((35 * e2 * e2 * e2) / 3072) * Math.sin(6 * p));
  const E =
    k0 *
      N *
      (A + ((1 - T + C) * Math.pow(A, 3)) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * Math.pow(A, 5)) / 120) +
    500000;
  let Nn =
    k0 *
    (M +
      N *
        Math.tan(p) *
        ((A * A) / 2 +
          ((5 - T + 9 * C + 4 * C * C) * Math.pow(A, 4)) / 24 +
          ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * Math.pow(A, 6)) / 720));
  if (lat < 0) Nn += 10000000;
  const bands = 'CDEFGHJKLMNPQRSTUVWX',
    band = bands.charAt(Math.min(19, Math.max(0, Math.floor((lat + 80) / 8))));
  return `${zone + band} ${Math.round(E)} ${Math.round(Nn)}`;
}
