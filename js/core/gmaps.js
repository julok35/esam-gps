/* Liens Google Maps dans un texte (sans DOM, testés sous Node) : position du repère d'un lien complet, liens courts
   sans position, lieu désigné par son nom, et texte où chaque lien est remplacé par sa position pour parser.js. */

// Un lien complet porte souvent plusieurs positions : le repère (!3d…!4d…, ou q= / query= / destination=) et le
// centre de la carte affichée (@lat,lon), qui peut en être à plusieurs centaines de mètres. Le lien est remplacé
// dans le texte par la position du repère, à défaut par le centre de la carte. Un lien court (maps.app.goo.gl,
// goo.gl/maps) ne contient aucune position : il ne se lit qu'en l'ouvrant, ce que l'appli ne peut pas faire.
const MAPS_URL =
  /https?:\/\/(?:[\w-]+\.)*(?:google\.[a-z.]+\/maps|maps\.google\.[a-z.]+|maps\.app\.goo\.gl|goo\.gl\/maps)\S*/gi;
const SHORT_URL = /^https?:\/\/(?:maps\.app\.goo\.gl|goo\.gl\/maps)\//i;
// « lat,lon », « lat, lon » ou « lat,+lon » (espace encodé %2B dans certains liens de partage)
const PAIR = /^\s*(-?\d{1,3}(?:\.\d+)?)\s*,\s*\+?(-?\d{1,3}(?:\.\d+)?)\s*$/;

/**
 * Position du repère d'un lien Google Maps complet, ou null.
 * @param {string} url
 * @returns {{ lat: string, lon: string } | null}
 */
export function mapsPin(url) {
  let dec = url;
  try {
    dec = decodeURIComponent(url.replace(/\+/g, ' '));
  } catch (e) {}
  // repère d'un lieu ou d'un point posé : le dernier !3d…!4d… (les premiers peuvent être ceux d'un autre lieu)
  const pins = [...dec.matchAll(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/g)];
  if (pins.length) {
    const m = pins[pins.length - 1];
    return { lat: m[1], lon: m[2] };
  }
  let q = null;
  try {
    q = new URL(url).searchParams;
  } catch (e) {}
  if (q)
    for (const k of ['q', 'query', 'destination', 'daddr', 'll', 'center']) {
      const m = (q.get(k) || '').replace(/^loc:/, '').match(PAIR);
      if (m) return { lat: m[1], lon: m[2] };
    }
  // /maps/place/45.27,5.93/ , /maps/search/45.27,+5.93 , /maps/dir//45.27,5.93/
  const path = dec.split(/[?#]/)[0].split('/@')[0];
  const seg = path.split('/').find((x) => PAIR.test(x));
  if (seg) {
    const m = seg.match(PAIR);
    return { lat: m[1], lon: m[2] };
  }
  const at = dec.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/);
  return at ? { lat: at[1], lon: at[2] } : null;
}

/**
 * Liens courts Google Maps du texte (maps.app.goo.gl, goo.gl/maps), dans l'ordre.
 * @param {string} text
 * @returns {string[]}
 */
export function shortLinks(text) {
  return (text.match(MAPS_URL) || []).filter((u) => SHORT_URL.test(u));
}

/**
 * Lieu désigné par son nom dans un lien Google Maps sans position (« Nom, adresse, code postal commune »), ou null.
 * C'est ce que donne le partage d'un lieu (commerce, mairie...) dans l'appli Google Maps, une fois le lien court suivi.
 * @param {string} url
 * @returns {string | null}
 */
export function mapsPlace(url) {
  if (mapsPin(url)) return null;
  let dec = url;
  try {
    dec = decodeURIComponent(url.replace(/\+/g, ' '));
  } catch (e) {}
  const m = dec.split(/[?#]/)[0].match(/\/maps\/(?:place|search)\/([^/]+)/);
  let t = m ? m[1] : '';
  if (!t) {
    let q = null;
    try {
      q = new URL(url).searchParams;
    } catch (e) {}
    t = (q && (q.get('q') || q.get('query'))) || '';
  }
  t = t.replace(/\s+/g, ' ').trim();
  return /[A-Za-zÀ-ÿ]{3}/.test(t) ? t : null;
}

// Texte où chaque lien Google Maps complet (ou à paramètres lat / lng) est remplacé par « lat, lon » ;
// short : un lien court Google Maps y figure ; place : lieu désigné par son nom dans un lien sans position (le lien
// est alors retiré du texte : ses nombres, identifiants de Google, ne sont pas des coordonnées)
export function mapsLinks(text) {
  let short = false,
    place = null;
  const out = text.replace(MAPS_URL, (u) => {
    if (SHORT_URL.test(u)) {
      short = true;
      return ' ';
    }
    const p = mapsPin(u);
    if (p) return ` ${p.lat}, ${p.lon} `;
    const n = mapsPlace(u);
    if (n) {
      place = place || n;
      return ' ';
    }
    return u;
  });
  // autres liens à paramètres lat et lng / lon (Cartes IGN : longitude d'abord) : remis dans l'ordre latitude, longitude
  const fixed = out.replace(/https?:\/\/\S+/gi, (u) => {
    let q = null;
    try {
      q = new URL(u).searchParams;
    } catch (e) {}
    const la = q && q.get('lat'),
      lo = q && (q.get('lng') || q.get('lon'));
    return la && lo && PAIR.test(`${la},${lo}`) ? ` ${la}, ${lo} ` : u;
  });
  return { text: fixed, short, place };
}
