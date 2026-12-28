/* Point affiché, partie calcul (sans DOM, testée sous Node) : lecture dans le format de sa source, ce qui ferme AirOps
   et Itinéraire, ce qu'une lecture a d'inhabituel, autres formats, vérification annulable. */
import { f6 } from '../core/util.js';
import { toDMM, toDMS, toUTM } from '../core/formats.js';
import { checkPoint } from '../core/go.js';
import { trusted } from '../core/trust.js';

// Lecture dans le format de la source (celui de l'écran GPS ou du texte reçu), ligne à ligne, pour la comparer
// chiffre par chiffre : [libellé, valeur]
export function srcLines(c) {
  const f = c.fmt || '';
  if (/UTM/.test(f)) {
    const u = toUTM(c.lat, c.lon).split(' ');
    return [
      ['Zone', u[0]],
      ['Est', u[1]],
      ['Nord', u[2]]
    ];
  }
  if (/DMS/.test(f))
    return [
      ['Latitude', toDMS(c.lat, true)],
      ['Longitude', toDMS(c.lon, false)]
    ];
  if (/DMM|NMEA/.test(f))
    return [
      ['Latitude', toDMM(c.lat, true)],
      ['Longitude', toDMM(c.lon, false)]
    ];
  // degrés décimaux : sans zéros ajoutés (45.1033 et non 45.103300), et longitude d'abord si la source l'écrit ainsi
  const dd = [
    ['Latitude', String(+c.lat.toFixed(6))],
    ['Longitude', String(+c.lon.toFixed(6))]
  ];
  return c.lonFirst ? dd.reverse() : dd;
}
// Ce qui ferme AirOps et Itinéraire même une fois le point vérifié (null : rien ne s'y oppose)
export function goStop(chk) {
  if (chk.ok) return null;
  return chk.swap
    ? 'Latitude et longitude semblent inversées : AirOps et Itinéraire restent fermés tant qu’elles ne sont pas remises dans l’ordre.'
    : 'Point hors de France métropolitaine : AirOps et Itinéraire restent fermés, même une fois le point confirmé.';
}

// Ce que la lecture r (point c) a d'inhabituel : avertissements du texte, autres lectures, confiance d'une photo.
// Le point hors de France ou inversé est dit une seule fois, avec ce qu'il ferme (goStop).
export function warnings(r, c) {
  const stop = goStop(checkPoint(c.lat, c.lon)),
    l = c.notes.filter((n) => !(stop && /hors de France/.test(n.t))).map((n) => n.t);
  if (stop) l.push(stop);
  if (r.alts.length) l.push(`Plusieurs lectures possibles : comparez avec ${r.ocr ? 'la photo' : 'votre source'}.`);
  if (r.ocr && r.trust && r.trust.why.length && r.trust.level !== 'ok')
    l.push(`Confiance ${r.trust.pct} % : ${r.trust.why.join(', ')}.`);
  return l;
}
// Autres formats du point : [nom, lignes]
export function eqRows(c) {
  return [
    ['DD', [`${f6(c.lat)}, ${f6(c.lon)}`]],
    ['Lat', [f6(c.lat)]],
    ['Lon', [f6(c.lon)]],
    ['DMM', [toDMM(c.lat, true), toDMM(c.lon, false)]],
    ['DMS', [toDMS(c.lat, true), toDMS(c.lon, false)]],
    ['UTM', [toUTM(c.lat, c.lon)]]
  ];
}
// Les formats en un message ; place : lieu du point en clair (place.placeText), ou ''
export function eqText(c, place) {
  return `Point ESAM\n${eqRows(c)
    .filter((x) => x[0] !== 'Lat' && x[0] !== 'Lon')
    .map((x) => `${x[0]} : ${x[1].join(' ')}`)
    .join('\n')}${place ? `\n${place}` : ''}`;
}
// Vérification annulable (sh : fiche de la photo affichée, ou null) : seulement quand la lecture d'origine est douteuse (une lecture fiable corrigée à la main
// se corrige à nouveau)
export function undoable(r, sh) {
  if (sh && sh.fix) {
    const o = sh.r && sh.r.res && sh.r.res.p;
    return !!o && o.ok && !trusted({ ...o, verified: false });
  }
  return !trusted({ ...r, verified: false });
}
