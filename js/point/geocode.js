/* Position d'un lieu désigné par son nom dans un lien Google Maps (« Nom, adresse, code postal commune »), sans
   coordonnées : son adresse est cherchée dans la Base Adresse Nationale (service de géocodage de la Géoplateforme de
   l'IGN, France seulement). Le point trouvé est celui de l'adresse, pas un repère posé : l'appli le donne toujours
   « à vérifier ». Calcul sans DOM, testé sous Node (test/geocode.test.js). */

const API = 'https://data.geopf.fr/geocodage/search';
const WAIT_MS = 8000;
// Précision acceptée : numéro dans la rue, ou rue seulement (le point est alors au milieu de la rue, peut-être loin).
// Une commune ou un lieu-dit seul est trop vague pour un secours : refusé.
const TYPES = { housenumber: 'adresse', street: 'rue seulement' };
const MIN_SCORE = 0.6;

/**
 * Texte à chercher : l'adresse sans le nom du lieu (« Auberge de Clément, 80 route du Grand-Serre, 26350 Valherbasse »
 * -> « 80 route du Grand-Serre, 26350 Valherbasse »), quand une partie suivante porte un code postal ou un numéro.
 * @param {string} place
 * @returns {string}
 */
export function addressQuery(place) {
  const parts = place
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length > 1 && !/^\d/.test(parts[0]) && parts.slice(1).some((x) => /\b\d{5}\b|^\d/.test(x)))
    return parts.slice(1).join(', ');
  return parts.join(', ');
}

/**
 * Meilleure adresse d'une réponse du service (GeoJSON), si elle est assez précise et assez sûre, sinon null.
 * @param {any} json
 * @returns {{ lat: number, lon: number, label: string, kind: string } | null}
 */
export function pickAddress(json) {
  const f = json && Array.isArray(json.features) ? json.features[0] : null;
  if (!f || !f.geometry || !Array.isArray(f.geometry.coordinates) || !f.properties) return null;
  const [lon, lat] = f.geometry.coordinates,
    p = f.properties,
    kind = TYPES[p.type];
  if (!kind || !(p.score >= MIN_SCORE)) return null;
  if (typeof lat !== 'number' || typeof lon !== 'number' || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, label: String(p.label || ''), kind };
}

/**
 * Adresse d'un lieu cherchée en ligne. Rejet avec un message court si le service ne répond pas ou ne trouve rien
 * d'assez précis.
 * @param {string} place
 * @returns {Promise<{ lat: number, lon: number, label: string, kind: string }>}
 */
export function geocode(place) {
  const ctl = new AbortController(),
    timer = setTimeout(() => ctl.abort(), WAIT_MS);
  const q = addressQuery(place);
  return fetch(`${API}?q=${encodeURIComponent(q)}&index=address&limit=1`, { signal: ctl.signal, credentials: 'omit' })
    .then(
      (r) => (r.ok ? r.json() : null),
      () => {
        throw new Error('service d’adresses injoignable');
      }
    )
    .then((d) => {
      const a = pickAddress(d);
      if (!a) throw new Error('adresse introuvable ou trop vague');
      return a;
    })
    .finally(() => clearTimeout(timer));
}

/**
 * Avertissement du point trouvé : d'où il vient et quoi vérifier.
 * @param {{ label: string, kind: string }} a
 * @returns {string}
 */
export function addressNote(a) {
  return `Position de l’adresse « ${a.label} » (${a.kind}, Base Adresse Nationale), pas la position exacte du lieu : vérifiez sur la carte.`;
}
