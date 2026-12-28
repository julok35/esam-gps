/* Liens courts Google Maps (maps.app.goo.gl) : lus par le relais relais/worker.js, qui suit leurs redirections (une page
   web ne le peut pas). Le lien court est remplacé, dans le texte, par le lien complet ou la position renvoyés. */
import { parse } from '../core/parser.js';
import { mapsPlace } from '../core/gmaps.js';

// Adresse du relais une fois installé (README, « Relais des liens courts »), sans paramètre. Vide : pas de relais,
// l'appli explique comment copier les coordonnées depuis Google Maps. Son origine doit figurer dans le connect-src
// de la Content-Security-Policy de index.html (vérifié par test/shortlink.test.js).
export const RELAY = 'https://esam-gps-relais.esam-gps.workers.dev/';
const WAIT_MS = 10000;

/**
 * Texte qui remplace le lien court : « lat, lon » ou le lien complet, lisible par parse() (position, ou lieu désigné
 * par son nom, voir mapsPlace).
 * @param {{ url?: string, lat?: number, lon?: number }} d réponse du relais
 * @returns {string | null}
 */
export function relayText(d) {
  if (!d) return null;
  if (typeof d.lat === 'number' && typeof d.lon === 'number' && Math.abs(d.lat) <= 90 && Math.abs(d.lon) <= 180)
    return `${d.lat.toFixed(6)}, ${d.lon.toFixed(6)}`;
  // lien complet : avec une position, ou d'un lieu désigné par son nom (son adresse est cherchée ensuite)
  if (typeof d.url === 'string' && /^https:\/\/\S+$/.test(d.url) && (parse(d.url).ok || mapsPlace(d.url))) return d.url;
  return null;
}

/**
 * Lien court lu par le relais. Rejet avec un message court si le relais ne répond pas ou ne trouve rien.
 * @param {string} short
 * @returns {Promise<string>}
 */
export function expandShort(short) {
  const ctl = new AbortController(),
    timer = setTimeout(() => ctl.abort(), WAIT_MS);
  return fetch(`${RELAY}?u=${encodeURIComponent(short)}`, { signal: ctl.signal, credentials: 'omit' })
    .then(
      (r) => r.json().catch(() => ({})),
      () => {
        throw new Error('relais injoignable');
      }
    )
    .then((d) => {
      const t = relayText(d);
      if (!t) throw new Error(d && d.error ? String(d.error) : 'position introuvable');
      return t;
    })
    .finally(() => clearTimeout(timer));
}
