/* Géométrie sur le globe (sans DOM, testée sous Node) : distance et cap entre deux points, zone d'intervention (Alpes,
   France métropolitaine). Servent à la carte, au suivi, à la mesure et au barème du parseur. */

export const ALPES = { la0: 43.0, la1: 48.6, lo0: 4.0, lo1: 17.0 };
export const FRANCE = { la0: 41.0, la1: 51.6, lo0: -5.6, lo1: 10.0 };
// Boîtes lat / lon approximatives
export function inBox(b, lat, lon) {
  return lat >= b.la0 && lat <= b.la1 && lon >= b.lo0 && lon <= b.lo1;
}
// zone d'intervention : Alpes (France, Suisse, Italie, Autriche) et France métropolitaine
export function inRegion(lat, lon) {
  return inBox(ALPES, lat, lon) || inBox(FRANCE, lat, lon);
}

/**
 * Distance en mètres sur la sphère (haversine, rayon moyen de la Terre).
 * @param {{lat: number, lon: number}} a
 * @param {{lat: number, lon: number}} b
 * @returns {number}
 */
export function distM(a, b) {
  const R = 6371008.8,
    r = Math.PI / 180,
    dLa = (b.lat - a.lat) * r,
    dLo = (b.lon - a.lon) * r;
  const h =
    Math.sin(dLa / 2) * Math.sin(dLa / 2) +
    Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
  return 2 * R * Math.asin(Math.sqrt(h));
}
/**
 * Cap initial de a vers b, en degrés depuis le nord géographique (0 à 360).
 * @param {{lat: number, lon: number}} a
 * @param {{lat: number, lon: number}} b
 * @returns {number}
 */
export function bearing(a, b) {
  const r = Math.PI / 180,
    y = Math.sin((b.lon - a.lon) * r) * Math.cos(b.lat * r);
  const x =
    Math.cos(a.lat * r) * Math.sin(b.lat * r) -
    Math.sin(a.lat * r) * Math.cos(b.lat * r) * Math.cos((b.lon - a.lon) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
}
