/* Écran Situer, relecture d'une visée lue sur photo (sans DOM, testée sous Node) : état de chaque valeur, ce qu'il reste
   à régler, chiffres des molettes et touches du pavé vers valeurs, cadre à découper dans la photo, point validé.

   Relecture : { who: 'sec' | 'ani', t (heure de la mesure), again (point déjà dans la fiche, comparé à nouveau), order
   (champs, dans l'ordre d'affichage), rows: { champ : { v (nombre ou null), st, by } }, seen (déjà comparés, noms de
   photo.seen) }.
   st, ce que la lecture a donné : 'ok' (lue), 'compare' (lue sans certitude, ou comparaison demandée), 'type' (non lue).
   by, ce que la personne en a fait : '' (rien), 'seen' (confirmée), 'fix' (corrigée), 'typed' (tapée), 'none' (pas
   visible : seulement l'altitude du drone et la nacelle, qui ne font que recouper).
   Aucune fonction ne modifie la relecture reçue : chacune en rend une nouvelle. */
import { value, altSure, triangle, suspect, photoChecks } from './visee-calc.js';
import { DIGITS } from '../core/wheels.js';

const num = Number.isFinite,
  pad = (n, w) => String(n).padStart(w, '0');

// ---------- Champs ----------
// mark : le libellé à l'écran vidéo ; where : où la trouver ; skip : peut rester inconnu ; bad : ce qui s'affiche quand la valeur ne va pas
export const ROWS = {
  lat: { name: 'Latitude', bad: 'Latitude impossible : vérifiez les chiffres.' },
  lon: { name: 'Longitude', bad: 'Longitude impossible : vérifiez les chiffres et la lettre.' },
  alt: { name: 'Altitude du point visé', mark: 'MSL', unit: 'm', bad: 'Altitude impossible : entre 1 et 4999 m.' },
  cap: { name: 'Cap', where: 'en vert, au-dessus de la boussole', bad: 'Le cap va de 000 à 359.' },
  dist: {
    name: 'Distance à plat',
    where: 'à droite de la boussole',
    unit: 'm',
    bad: 'Distance impossible : 1200 m au plus.'
  },
  rng: { name: 'Distance laser', mark: 'RNG', unit: 'm', bad: 'Distance laser impossible : de 3 à 1200 m.' },
  asl: { name: 'Altitude du drone', mark: 'ASL', unit: 'm', skip: true, bad: 'Altitude du drone impossible.' },
  tilt: {
    name: 'Nacelle',
    where: 'à gauche de la boussole ; le signe ne compte pas',
    unit: '°',
    skip: true,
    bad: 'La nacelle va de 0 à 90°.'
  }
};
const ORDER = Object.keys(ROWS),
  // champs d'un contrôle (visee-calc.js) vers lignes de la relecture
  EYE = { alt: ['alt'], pos: ['lat', 'lon'], cap: ['cap'] };

/** Valeur écrite comme sur l'écran vidéo, sans unité ('' si elle manque). */
export function textFor(field, v) {
  if (!num(v)) return '';
  if (field === 'lat' || field === 'lon') {
    const m = Math.round(Math.abs(v) * 60000),
      end = field === 'lat' ? (v < 0 ? 'S' : 'N') : v < 0 ? 'W' : 'E';
    return `${pad(Math.floor(m / 60000), 2)}°${pad(Math.floor((m % 60000) / 1000), 2)}.${pad(m % 1000, 3)}' ${end}`;
  }
  if (field === 'cap') return pad(v, 3);
  if (field === 'dist' || field === 'tilt') return String(v);
  // laser : pas de décimale sous 10 m ; altitude du point visé : selon les cas ; altitude du drone : sur quatre chiffres
  if (field === 'asl') return v.toFixed(1).padStart(6, '0').replace('.', ',');
  return (field === 'rng' ? v < 10 && Number.isInteger(v) : Number.isInteger(v))
    ? String(v)
    : v.toFixed(1).replace('.', ',');
}
// Texte des molettes ou du pavé vers valeur, ou null
function read(field, text) {
  const s = text.replace(/\s/g, '');
  if (field === 'lat' || field === 'lon') return value(field, s);
  const n = s.replace('.', ','),
    int = /^\d+$/.test(n);
  // un entier : « RNG 3 m » s'écrit sans décimale sous 10 m
  return value(field, field === 'rng' && int && +n < 10 ? `${n},0` : n);
}

// ---------- Relecture ----------
const row = (v, st) => ({ v, st, by: '' }),
  put = (r, f, over) => ({ ...r, rows: { ...r.rows, [f]: { ...r.rows[f], ...over } } });
// Ce qui demande quelque chose d'abord ; l'ordre ne change plus ensuite, une ligne réglée ne saute pas ailleurs
function sorted(rows) {
  const todo = (f) => rows[f].st !== 'ok';
  return [...ORDER.filter(todo), ...ORDER.filter((f) => !todo(f))];
}
/** Relecture d'une photo. values : valeurs votées (visee.readVisee), d'où qu'elles viennent ; t : heure de la mesure. */
export function reviewOf(who, values, t) {
  const rows = {};
  for (const f of ORDER) {
    const x = values[f],
      v = num(x?.v) ? x.v : null;
    rows[f] = row(v, v === null ? 'type' : x.firm ? 'ok' : 'compare');
  }
  return { who, t, again: false, order: sorted(rows), rows, seen: [] };
}
/** Point photo de la fiche à comparer à nouveau. fields : lignes demandées (askedRows), toutes par défaut. */
export function reviewAgain(who, p, fields = ORDER) {
  const vals = { ...p, ...p.photo },
    rows = {};
  for (const f of ORDER) {
    const v = num(vals[f]) ? vals[f] : null;
    rows[f] = row(v, v === null ? (ROWS[f].skip ? 'ok' : 'type') : fields.includes(f) ? 'compare' : 'ok');
    if (v === null && ROWS[f].skip) rows[f].by = 'none';
  }
  return { who, t: p.t, again: true, order: sorted(rows), rows, seen: p.photo.seen };
}
/** Lignes à montrer pour régler un contrôle c (visee-calc.photoChecks) du point p. */
export function askedRows(c, p) {
  if (c.id === 'eye') return c.fields.flatMap((f) => EYE[f]);
  if (c.id === 'near') return ['rng'];
  if (c.id === 'cross') return ['lat', 'lon', 'cap', 'dist'];
  if (c.id !== 'triangle') return ORDER;
  if (triangle(p)?.ok) return ['alt', 'asl', 'tilt'];
  const bad = suspect(p);
  return bad === 'alt' ? ['alt', 'asl'] : bad ? [bad] : ['alt', 'dist', 'rng', 'asl'];
}

/** Valeur confirmée : « C'est bien ça ». */
export function confirmRow(r, f) {
  return r.rows[f].v === null ? r : put(r, f, { by: 'seen' });
}
/** Valeur corrigée aux molettes, ou tapée ; la même valeur qu'avant : confirmée. */
export function setRow(r, f, v) {
  const old = r.rows[f];
  if (!num(v)) return r;
  if (textFor(f, old.v) === textFor(f, v)) return old.by && old.by !== 'none' ? r : put(r, f, { by: 'seen' });
  return put(r, f, { v, by: old.v === null || old.by === 'typed' ? 'typed' : 'fix' });
}
/** Valeur que la photo ne montre pas (altitude du drone, nacelle) : l'altitude visée se compare alors à l'œil. */
export function skipRow(r, f) {
  return ROWS[f].skip ? put(r, f, { v: null, by: 'none' }) : r;
}

const CROSS = ['dist', 'rng', 'asl', 'tilt'],
  done = (x) => !!x.by || x.st === 'ok';
// Le point tel qu'il serait gardé
function draft(r) {
  const v = Object.fromEntries(ORDER.map((f) => [f, r.rows[f].v])),
    looked = (f) => !['', 'none'].includes(r.rows[f].by);
  return {
    alt: v.alt,
    lat: v.lat,
    lon: v.lon,
    dist: v.dist,
    cap: v.cap,
    t: r.t,
    read: true,
    photo: {
      rng: v.rng,
      asl: v.asl,
      tilt: v.tilt,
      doubt: [],
      seen: Object.keys(EYE).filter((k) => r.seen.includes(k) || EYE[k].every(looked))
    }
  };
}
/**
 * État d'une ligne à l'écran : 'ok', 'compare', 'type', 'seen', 'fix', 'typed' ou 'none'. Une altitude bien lue que les
 * autres valeurs de la photo ne confirment pas est à comparer aussi, dès que ces valeurs sont réglées.
 */
export function stateOf(r, f) {
  const x = r.rows[f];
  if (x.by) return x.by;
  if (f === 'alt' && x.st === 'ok' && !r.seen.includes('alt') && CROSS.every((k) => done(r.rows[k])))
    return altSure(draft(r)) ? 'ok' : 'compare';
  return x.st;
}
/** Lignes qui restent à comparer ou à taper, dans l'ordre d'affichage. */
export function pending(r) {
  return r.order.filter((f) => ['compare', 'type'].includes(stateOf(r, f)));
}
/** Point validé, pour la fiche ; null tant qu'une valeur reste à comparer ou à taper. */
export function reviewedPoint(r) {
  return pending(r).length ? null : draft(r);
}
/** Ce qui ne va pas entre les valeurs, une fois toutes réglées : textes des contrôles qui fermeraient le résultat. */
export function clashes(r) {
  const p = reviewedPoint(r);
  return p
    ? photoChecks({ how: 'coord', [r.who]: p })
        .filter((c) => c.level === 'stop')
        .map((c) => c.text)
    : [];
}

// ---------- Molettes ----------
// Chiffres d'un champ, zéros devant compris : [avant la virgule, après]
const SIZE = { alt: [4, 1], dist: [4, 0], cap: [3, 0], rng: [4, 1], asl: [4, 1], tilt: [2, 0] };
/** Caractères des molettes d'une valeur : [{ ch, opts (ce sur quoi la molette tourne) ou null (signe fixe) }]. */
export function wheelCells(field, v) {
  const [a, b] = SIZE[field] || [],
    s = a
      ? v
          .toFixed(b)
          .padStart(a + (b ? b + 1 : 0), '0')
          .replace('.', ',')
      : textFor(field, v);
  return [...s].map((ch) => ({
    ch,
    opts: DIGITS.includes(ch) ? DIGITS : field === 'lon' && /[EW]/.test(ch) ? 'EW' : null
  }));
}
/** Texte des molettes vers valeur, ou null si elle est impossible. */
export function fromWheels(field, text) {
  const s = text.replace(/\s/g, '');
  if (field === 'lat' || field === 'lon') return value(field, s);
  const n = Number(s.replace(',', '.'));
  return read(field, field === 'rng' ? n.toFixed(1) : String(field === 'asl' ? n.toFixed(1) : n));
}

// ---------- Pavé : valeur non lue ----------
// Frappe : { f, s : chiffres (et virgule) tapés, h : 'E' ou 'W', err }
const COORD = 7; // chiffres d'une coordonnée : deux de degrés, deux et trois de minutes
/** Valeur à taper. deg : degrés préremplis (saisie-calc.presetDeg), écrits devant. */
export function newTyping(f, deg) {
  const d = f === 'lat' ? deg?.latD : f === 'lon' ? deg?.lonD : '',
    s = d && d.length < 3 ? d.padStart(2, '0') : '';
  return { f, s, h: f === 'lon' && deg?.lonH === 'O' ? 'W' : 'E', err: '' };
}
/** Touche de gauche du pavé, selon le champ : la virgule, la lettre, ou rien. */
export function extraKey(f) {
  return f === 'lon' ? 'EW' : SIZE[f]?.[1] ? ',' : '';
}
const isCoord = (f) => f === 'lat' || f === 'lon',
  // texte complet d'une frappe, au format de l'écran
  whole = (x) =>
    isCoord(x.f)
      ? `${x.s.slice(0, 2)}°${x.s.slice(2, 4)}.${x.s.slice(4)}'${x.f === 'lat' ? 'N' : x.h}`
      : x.s.replace(/,$/, '');
/** Valeur tapée, ou null si elle est incomplète ou impossible. */
export function typedValue(x) {
  return isCoord(x.f) && x.s.length < COORD ? null : read(x.f, whole(x));
}
/** Touche : un chiffre, ',', 'EW' (l'autre lettre) ou 'back'. */
export function typeKey(x, k) {
  const { f, s } = x;
  if (k === 'back') return { ...x, s: s.slice(0, -1), err: '' };
  if (k === 'EW') return { ...x, h: x.h === 'E' ? 'W' : 'E', err: '' };
  if (isCoord(f)) {
    if (!/^\d$/.test(k) || s.length >= COORD) return x;
    // dizaine des minutes : 6 et plus n'existent pas
    return s.length === 2 && +k > 5
      ? { ...x, err: 'Les minutes vont de 00.000 à 59.999.' }
      : { ...x, s: s + k, err: '' };
  }
  const [a, b] = SIZE[f],
    [int, dec] = s.split(',');
  if (k === ',') return b && int && dec === undefined ? { ...x, s: `${s},`, err: '' } : x;
  if (!/^\d$/.test(k) || (dec === undefined ? int.length >= a : dec.length >= b)) return x;
  return { ...x, s: s + k, err: '' };
}
/** « Valider » du pavé : la frappe avec ce qui cloche (err), '' si la valeur est bonne. */
export function checkTyping(x) {
  const need = !x.s
    ? 'Tapez la valeur lue sur la photo.'
    : isCoord(x.f) && x.s.length < COORD
      ? 'Il manque des chiffres : deux de degrés, puis cinq de minutes, zéros compris.'
      : (x.f === 'asl' || (x.f === 'rng' && +x.s.split(',')[0] >= 10)) && !/,\d$/.test(x.s)
        ? 'Il manque le chiffre après la virgule.'
        : typedValue(x) === null
          ? ROWS[x.f].bad
          : '';
  return { ...x, err: need };
}
/** Frappe à l'écran : { head (tapé), tail (places qui restent), end (unité ou lettre) }. */
export function typedText(x) {
  if (!isCoord(x.f)) return { head: x.s, tail: x.s ? '' : '–', end: ROWS[x.f].unit || '' };
  const mask = "––°––.–––'",
    marks = { 2: '°', 4: '.' };
  let head = '';
  for (let i = 0; i < x.s.length; i++) head += (marks[i] || '') + x.s[i];
  return { head, tail: mask.slice(head.length), end: x.f === 'lat' ? 'N' : x.h };
}

// ---------- Découpe de la photo ----------
// Hauteur d'un cadre de valeur (photo/hud-read.js) et milieu habituel de chaque valeur, origine au milieu des deux gros
// nombres verts, unité : leur écart. w, h : place à montrer autour, large, quand la valeur n'a pas été trouvée
const BOX_H = 1.9 * 0.0425,
  PLACE = {
    alt: [-1.63, -0.4, 1, 0.34],
    lat: [-1.67, -0.31, 1.1, 0.34],
    lon: [-1.34, -0.31, 1.1, 0.34],
    cap: [0, -0.35, 0.6, 0.26],
    dist: [0.25, -0.28, 0.6, 0.28],
    rng: [0.28, -0.85, 1.3, 0.6],
    asl: [0.6, 0.11, 0.8, 0.34],
    tilt: [-0.41, -0.12, 0.6, 0.28]
  };
const middle = (l) => [...l].sort((p, q) => p - q)[l.length >> 1];
/**
 * Morceau de la photo à montrer pour un champ, en pixels d'une photo W x H : { x, y, w, h, sure }. values : valeurs
 * votées, avec leur cadre (box, fractions). sure : la valeur y est ; sinon sa place est déduite de celle des autres, en
 * plus large. null : rien ne la situe, montrer la photo entière.
 */
export function cropRect(field, values, W, H) {
  const px = (b) => ({ x: b.x * W, y: b.y * H, w: b.w * W, h: b.h * H }),
    fit = (cx, cy, w, h) => {
      const ww = Math.min(w, W),
        hh = Math.min(h, H);
      return {
        x: Math.min(Math.max(cx - ww / 2, 0), W - ww),
        y: Math.min(Math.max(cy - hh / 2, 0), H - hh),
        w: ww,
        h: hh
      };
    },
    own = values[field]?.box;
  if (own) {
    // le cadre suit les chiffres lus : large de côté, un chiffre manqué au bord reste visible
    const b = px(own);
    if (num(values[field].v))
      return { ...fit(b.x + b.w / 2, b.y + b.h / 2, Math.max(b.w + 2 * b.h, 3.6 * b.h), 1.5 * b.h), sure: true };
    // rien de lu à cet endroit : plus de place autour, la valeur est peut-être à côté
    return { ...fit(b.x + b.w / 2, b.y + b.h / 2, b.w + 5 * b.h, 2.6 * b.h), sure: false };
  }
  const known = ORDER.filter((f) => values[f]?.box).map((f) => ({ p: PLACE[f], b: px(values[f].box) }));
  if (!known.length) return null;
  const span = middle(known.map((k) => k.b.h / BOX_H)),
    mx = middle(known.map((k) => k.b.x + k.b.w / 2 - k.p[0] * span)),
    my = middle(known.map((k) => k.b.y + k.b.h / 2 - k.p[1] * span)),
    [x, y, w, h] = PLACE[field];
  return { ...fit(mx + x * span, my + y * span, w * span, h * span), sure: false };
}
