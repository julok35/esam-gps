/* Écran Situer, saisie et fiche gardée (sans DOM, testées sous Node) : chiffres tapés au pavé vers valeurs, champ plein,
   minutes valides, relecture, degrés préremplis, changements de la fiche, nettoyage de ce que le téléphone a gardé.

   Saisie : { who: 'sec' | 'ani' | 'wall', how, keys (champs, dans l'ordre), v: { champ : chiffres tapés, sans le point
   décimal }, hemi: { lat: 'N' | 'S', lon: 'E' | 'O' }, cur (champ en cours), fresh (champ juste choisi : le prochain
   chiffre remplace sa valeur), pre (degrés préremplis, pas encore touchés), seen (champs facultatifs déjà proposés), err
   (ce qui cloche dans le champ en cours), step: 'edit' | 'review' | 'done', t (heure de la mesure relue, sinon null), from
   (point lu sur photo relu ici, dont le reste est gardé, sinon null) }.
   Aucune fonction ne modifie la saisie ni la fiche reçue : chacune en rend une nouvelle. La fiche : voir situer-calc.js. */
import { LIMITS } from './situer-calc.js';
import { within } from './visee-calc.js';
import { toDMM } from '../core/formats.js';

const num = Number.isFinite,
  isObj = (x) => !!x && typeof x === 'object';

// ---------- Champs ----------
// max : chiffres au plus ; full : tous exigés ; auto : passage au champ suivant une fois plein ; opt : facultatif ;
// lo, hi : valeurs admises (minutes en millièmes) ; bad : ce qui s'affiche hors de ces valeurs
const MIN = { max: 5, full: true, auto: true, lo: 0, hi: 59999, bad: 'Les minutes vont de 00.000 à 59.999.' };
export const FIELDS = {
  alt: {
    name: 'Altitude',
    max: 4,
    lo: LIMITS.altMin,
    hi: LIMITS.altMax,
    bad: `Altitude impossible : entre ${LIMITS.altMin} et ${LIMITS.altMax} m.`,
    hint: 'Altitude MSL lue sur la vidéo, en mètres.'
  },
  latD: { max: 2, auto: true, lo: 0, hi: 89, bad: 'Degrés de latitude : de 0 à 89.', hint: 'Degrés de la latitude.' },
  latM: { ...MIN, hint: 'Minutes : 5 chiffres, le point se place seul.' },
  lonD: {
    max: 3,
    auto: true,
    lo: 0,
    hi: 179,
    bad: 'Degrés de longitude : de 0 à 179.',
    hint: 'Degrés de la longitude, puis « Suivant ».'
  },
  lonM: { ...MIN, hint: 'Minutes : 5 chiffres, le point se place seul.' },
  dist: {
    name: 'Distance à plat',
    max: 4,
    lo: 1,
    hi: LIMITS.range,
    bad: `Distance impossible : de 1 à ${LIMITS.range} m.`,
    hint: 'Distance à plat du drone au rocher, en mètres.'
  },
  cap: {
    name: 'Cap de la visée',
    max: 3,
    lo: 0,
    hi: 360,
    bad: 'Le cap va de 0 à 360°.',
    hint: 'Cap du drone pendant la visée, en degrés.'
  },
  wall: {
    name: 'Cap face à la paroi',
    max: 3,
    opt: true,
    lo: 0,
    hi: 360,
    bad: 'Le cap va de 0 à 360°.',
    hint: 'Facultatif : cap du drone tourné droit vers la paroi.'
  }
};
const KEYS = { coord: ['alt', 'latD', 'latM', 'lonD', 'lonM'], polar: ['alt', 'dist', 'cap'] };

/**
 * Ce qui cloche dans un champ, en clair, ou ''. done : le champ est quitté ; sinon, en cours de frappe, seulement ce
 * qu'aucun chiffre de plus ne rattraperait (minutes qui commencent par 6, cap de 400...).
 */
export function fieldError(k, s, done) {
  const f = FIELDS[k];
  if (!s) return done && !f.opt ? 'Champ vide : tapez la valeur lue sur la vidéo.' : '';
  const n = f.full ? +s.padEnd(f.max, '0') : +s;
  if (!(n <= f.hi)) return f.bad;
  if (!done) return '';
  if (f.full && s.length < f.max) return `Il manque des chiffres : il en faut ${f.max}, zéros compris.`;
  return n < f.lo ? f.bad : '';
}
/** Chiffres d'un champ tels qu'ils s'affichent : le point des minutes après le deuxième chiffre. */
export function shownDigits(k, s) {
  return FIELDS[k].full && s.length > 2 ? `${s.slice(0, 2)}.${s.slice(2)}` : s;
}

// ---------- Saisie au pavé ----------
/**
 * Saisie qui s'ouvre. who : point à mesurer, ou 'wall' (le cap face à la paroi seul) ; how : variante de la fiche ;
 * wall : cap face à la paroi de la fiche ; deg : degrés préremplis (presetDeg).
 */
export function newEntry({ who, how, wall, deg }) {
  // en coordonnées, le cap face à la paroi se demande à la fin de la mesure du secouriste
  const keys = who === 'wall' ? ['wall'] : who === 'sec' && how === 'coord' ? [...KEYS.coord, 'wall'] : KEYS[how],
    v = Object.fromEntries(keys.map((k) => [k, ''])),
    d = deg || { latH: 'N', latD: '', lonH: 'E', lonD: '' };
  if ('latD' in v) Object.assign(v, { latD: d.latD, lonD: d.lonD });
  if ('wall' in v && num(wall)) v.wall = String(wall);
  return {
    who,
    how,
    keys,
    v,
    hemi: { lat: d.latH, lon: d.lonH },
    cur: keys[0],
    fresh: true,
    pre: ['latD', 'lonD'].filter((k) => v[k]),
    seen: who === 'wall' ? ['wall'] : [],
    err: '',
    step: 'edit',
    t: null,
    from: null
  };
}
/** Point de la fiche à relire tel quel : saisie ouverte sur la relecture, l'heure de la mesure gardée. */
export function reviewEntry(who, how, p) {
  const e = newEntry({ who, how }),
    v = textOf(p, how),
    keys = KEYS[how];
  return { ...e, keys, v: v.v, hemi: v.hemi, pre: [], step: 'review', t: p.t, from: p.photo ? p : null };
}
const go = (e, k) => ({ ...e, cur: k, fresh: true, err: fieldError(k, e.v[k]), seen: [...e.seen, k] });

/** Champ touché : il devient le champ en cours. */
export function pickField(e, k) {
  return e.step === 'edit' && e.keys.includes(k) ? go(e, k) : e;
}
/** Lettre touchée : N / S (which 'lat') ou E / O (which 'lon'). */
export function flipHemi(e, which) {
  if (e.step !== 'edit') return e;
  const other = { N: 'S', S: 'N', E: 'O', O: 'E' };
  return { ...e, hemi: { ...e.hemi, [which]: other[e.hemi[which]] } };
}
// Champ suivant à remplir : le premier incomplet après celui-ci, puis avant ; le facultatif est proposé une fois.
// Plus rien à remplir : la relecture (le cap seul, montré en grand, se valide aussitôt)
function advance(e) {
  const i = e.keys.indexOf(e.cur),
    k = [...e.keys.slice(i + 1), ...e.keys.slice(0, i)].find(
      (x) => fieldError(x, e.v[x], true) || (FIELDS[x].opt && !e.seen.includes(x))
    );
  return k ? go(e, k) : { ...e, err: '', step: e.who === 'wall' ? 'done' : 'review' };
}
/** « Suivant » : le champ en cours doit être rempli et possible. */
export function nextField(e) {
  if (e.step !== 'edit') return e;
  const err = fieldError(e.cur, e.v[e.cur], true);
  return err ? { ...e, err } : advance(e);
}
/** Chiffre tapé. Champ plein : ignoré, sauf s'il vient d'être choisi (le chiffre remplace alors sa valeur). */
export function typeDigit(e, d) {
  if (e.step !== 'edit' || !/^\d$/.test(d)) return e;
  const k = e.cur,
    f = FIELDS[k],
    old = e.fresh ? '' : e.v[k];
  if (old.length >= f.max) return e;
  const s = old + d,
    err = fieldError(k, s),
    out = { ...e, v: { ...e.v, [k]: s }, fresh: false, pre: e.pre.filter((x) => x !== k), err };
  return f.auto && s.length === f.max && !err ? advance(out) : out;
}
/** « Effacer » : le dernier chiffre ; dans un champ vide, retour au champ précédent (sans s'arrêter aux degrés préremplis). */
export function eraseDigit(e) {
  if (e.step !== 'edit') return e;
  const k = e.cur,
    s = e.v[k].slice(0, -1);
  if (e.v[k])
    return { ...e, v: { ...e.v, [k]: s }, fresh: false, pre: e.pre.filter((x) => x !== k), err: fieldError(k, s) };
  const before = e.keys
    .slice(0, e.keys.indexOf(k))
    .filter((x) => !e.pre.includes(x))
    .pop();
  // le champ laissé vide sera proposé à nouveau, même facultatif
  return before ? { ...go(e, before), fresh: false, seen: e.seen.filter((x) => x !== k) } : e;
}
/** « Corriger », depuis la relecture : les valeurs restent, le premier champ est choisi. */
export function editAgain(e) {
  return { ...go(e, e.keys[0]), step: 'edit' };
}

// ---------- Relecture ----------
/** Chiffres d'un point, tels qu'on les taperait : { v, hemi }. */
export function textOf(p, how) {
  const v = { alt: String(p.alt) },
    hemi = { lat: 'N', lon: 'E' };
  if (how === 'polar') return { v: { ...v, dist: String(p.dist), cap: String(p.cap) }, hemi };
  const d = degOf(p),
    min = (x, isLat) => toDMM(x, isLat).slice(-7, -1).replace('.', '');
  return {
    v: { ...v, latD: d.latD, latM: min(p.lat, true), lonD: d.lonD, lonM: min(p.lon, false) },
    hemi: { lat: d.latH, lon: d.lonH }
  };
}
/** Lettre telle que l'écran vidéo l'écrit : l'ouest y est « W ». */
export function letterOf(h) {
  return h === 'O' ? 'W' : h;
}
/** Lignes à relire, [{ k, text }], écrites comme sur l'écran de la radiocommande. e : une saisie, ou textOf(point). */
export function reviewLines(e) {
  const v = e.v,
    dm = (h, d, m) => `${d.padStart(2, '0')}°${shownDigits('latM', m)}' ${letterOf(h)}`,
    out = [{ k: 'Altitude', text: `${v.alt.replace('.', ',')} m` }];
  if ('dist' in v) out.push({ k: 'Distance à plat', text: `${v.dist} m` }, { k: 'Cap de la visée', text: `${v.cap}°` });
  else
    out.push(
      { k: 'Latitude', text: dm(e.hemi.lat, v.latD, v.latM) },
      { k: 'Longitude', text: dm(e.hemi.lon, v.lonD, v.lonM) }
    );
  if ('wall' in v) out.push({ k: 'Cap face à la paroi', text: v.wall ? `${v.wall}°` : 'pas donné' });
  return out;
}

// ---------- Degrés préremplis ----------
/** Lettres et degrés entiers d'un point : { latH, latD, lonH, lonD }. */
export function degOf(p) {
  const la = toDMM(p.lat, true),
    lo = toDMM(p.lon, false),
    deg = (t) => String(parseInt(t.slice(2), 10));
  return { latH: la[0], latD: deg(la), lonH: lo[0], lonD: deg(lo) };
}
/**
 * Degrés à préremplir, lettres comprises (des degrés ouest sans leur « O » seraient faux) : ceux de l'autre point de la
 * fiche, les derniers saisis, le point affiché, la position du téléphone ; sinon vides, au nord et à l'est.
 */
export function presetDeg({ other, last, current, me }) {
  const ok = (p) => isObj(p) && num(p.lat) && num(p.lon);
  if (ok(other)) return degOf(other);
  if (last) return last;
  if (ok(current)) return degOf(current);
  if (ok(me)) return degOf(me);
  return { latH: 'N', latD: '', lonH: 'E', lonD: '' };
}

// ---------- Fiche ----------
export function newFiche(how) {
  return {
    how: how === 'polar' ? 'polar' : 'coord',
    sec: null,
    ani: null,
    wall: null,
    wallPhoto: false,
    moved: null,
    far: false
  };
}
/** Variante changée : les deux mesures sont effacées, le cap face à la paroi reste. */
export function withHow(fiche, how) {
  return { ...newFiche(how), wall: fiche.wall, wallPhoto: fiche.wallPhoto };
}
/**
 * Point mesuré à nouveau : l'écart et le drone qui n'a pas bougé sont à confirmer à nouveau. En distance et cap, le
 * drone avait bougé : l'autre mesure, prise d'ailleurs, est effacée ; les deux sont à refaire (des coordonnées, elles,
 * ne dépendent pas de la place du drone). Première photo du secouriste, sans cap face à la paroi : c'est le sien ; les
 * photos suivantes ne le changent pas (withPhotoCap).
 */
export function withPoint(fiche, who, p) {
  const out = { ...fiche, [who]: p, far: false, moved: null };
  if (fiche.how === 'polar' && fiche.moved === true) out[who === 'sec' ? 'ani' : 'sec'] = null;
  return who === 'sec' && p.photo && !num(fiche.wall) ? withPhotoCap(out) : out;
}
/** Cap face à la paroi : celui de la photo du secouriste. */
export function withPhotoCap(fiche) {
  const cap = fiche.sec?.photo ? fiche.sec.cap : null;
  return num(cap) ? { ...fiche, wall: cap, wallPhoto: true } : fiche;
}
/** Cap de la dernière photo du secouriste, s'il diffère du cap face à la paroi en service ; sinon null. */
export function otherCap(fiche) {
  const { sec, wall } = fiche;
  return sec?.photo && num(sec.cap) && num(wall) && sec.cap !== wall % 360 ? sec.cap : null;
}
/**
 * Même mesure, valeurs comparées ou corrigées : les réponses données restent, sauf l'écart à confirmer s'il a changé. Le
 * cap face à la paroi pris sur cette photo suit la correction.
 */
export function withReview(fiche, who, p) {
  const old = fiche[who],
    same = ['alt', 'lat', 'lon', 'dist', 'cap'].every((k) => old?.[k] === p[k]),
    out = { ...fiche, [who]: p, far: same && fiche.far };
  return who === 'sec' && fiche.wallPhoto && old && fiche.wall === old.cap ? withPhotoCap(out) : out;
}
/** Réponse à « Le drone a-t-il bougé ? ». */
export function withMoved(fiche, moved) {
  return { ...fiche, moved: moved === true };
}
const dd = (d, m, neg) => (+d + +m / 60000) * (neg ? -1 : 1);
// Point lu sur photo et relu ici : ses autres valeurs restent, ce qui a été relu ou corrigé est comparé
function photoPoint(e) {
  const { from, v } = e,
    old = textOf(from, e.how),
    p = { ...from, read: true },
    kept = (...keys) => keys.every((k) => v[k] === old.v[k]),
    seen = ['alt', e.how === 'polar' ? 'cap' : 'pos'];
  if (!kept('alt')) p.alt = +v.alt;
  if (e.how === 'polar') Object.assign(p, { dist: +v.dist, cap: +v.cap });
  else if (!kept('latD', 'latM', 'lonD', 'lonM') || e.hemi.lat !== old.hemi.lat || e.hemi.lon !== old.hemi.lon)
    Object.assign(p, {
      lat: dd(v.latD, v.latM, e.hemi.lat === 'S'),
      lon: dd(v.lonD, v.lonM, e.hemi.lon === 'O')
    });
  p.photo = {
    ...from.photo,
    doubt: from.photo.doubt.filter((f) => !seen.includes(f)),
    seen: [...new Set([...from.photo.seen, ...seen])]
  };
  return p;
}
/** Point d'une saisie relue, ou null si un champ ne va pas. now : heure de la mesure. */
export function pointOf(e, now) {
  if (e.step !== 'review' || e.keys.some((k) => fieldError(k, e.v[k], true))) return null;
  if (e.from) return photoPoint(e);
  const v = e.v,
    base = { alt: +v.alt, t: e.t ?? now, read: true };
  if (e.how === 'polar') return { ...base, dist: +v.dist, cap: +v.cap };
  return { ...base, lat: dd(v.latD, v.latM, e.hemi.lat === 'S'), lon: dd(v.lonD, v.lonM, e.hemi.lon === 'O') };
}
/** Saisie terminée (point relu, ou cap validé) : la fiche avec ses valeurs ; la même fiche si elle ne l'est pas. */
export function applyEntry(fiche, e, now) {
  const w = e.v.wall === '' ? null : +e.v.wall,
    wall = 'wall' in e.v ? { wall: w, wallPhoto: fiche.wallPhoto && w === fiche.wall } : {};
  if (e.who === 'wall') return e.step === 'done' ? { ...fiche, ...wall } : fiche;
  const p = e.how === fiche.how ? pointOf(e, now) : null;
  if (!p) return fiche;
  return e.from ? withReview(fiche, e.who, p) : { ...withPoint(fiche, e.who, p), ...wall };
}

// ---------- Ce que le téléphone a gardé ----------
export const NAMES = { to: 'Corde 1', from: 'Drone' };
const NAME_MAX = 40;

function cleanPoint(p, how) {
  if (!isObj(p)) return null;
  const keys = how === 'polar' ? ['alt', 'dist', 'cap', 't'] : ['alt', 'lat', 'lon', 't'];
  if (!keys.every((k) => num(p[k]))) return null;
  const out = { ...Object.fromEntries(keys.map((k) => [k, p[k]])), read: p.read === true };
  return p.photo === undefined || p.photo === null ? out : cleanPhoto(p, out);
}
// Point lu sur photo : coordonnées, distance et cap à la fois, et ce que ses contrôles attendent. Sans distance laser,
// rien ne garde plus la visée : le point est à refaire, jamais pris pour un point tapé
const SEEN = ['alt', 'pos', 'cap'];
function cleanPhoto(p, out) {
  const x = isObj(p.photo) ? p.photo : {},
    get = (field, v) => (within(field, v) ? v : null),
    known = (l, none) => (Array.isArray(l) ? SEEN.filter((f) => l.includes(f)) : none);
  if (!within('rng', x.rng) || !within('alt', p.alt)) return null;
  const place = num(p.lat) && num(p.lon) && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180;
  return {
    ...out,
    lat: place ? p.lat : null,
    lon: place ? p.lon : null,
    dist: get('dist', p.dist),
    cap: get('cap', p.cap),
    photo: {
      rng: x.rng,
      asl: get('asl', x.asl),
      tilt: x.tilt >= 0 ? get('tilt', x.tilt) : null,
      doubt: known(x.doubt, SEEN),
      seen: known(x.seen, [])
    }
  };
}
function cleanFiche(x) {
  if (!isObj(x)) return newFiche();
  const f = newFiche(x.how);
  f.sec = cleanPoint(x.sec, f.how);
  f.ani = cleanPoint(x.ani, f.how);
  if (Number.isInteger(x.wall) && !fieldError('wall', String(x.wall), true)) {
    f.wall = x.wall;
    f.wallPhoto = x.wallPhoto === true;
  }
  // réponses données pour deux mesures : sans elles, elles sont à redonner
  if (f.sec && f.ani) {
    if (typeof x.moved === 'boolean') f.moved = x.moved;
    f.far = x.far === true;
  }
  return f;
}
function cleanLast(x) {
  if (!isObj(x) || !/^[NS]$/.test(x.latH) || !/^[EO]$/.test(x.lonH)) return null;
  for (const k of ['latD', 'lonD'])
    if (typeof x[k] !== 'string' || !/^\d+$/.test(x[k]) || fieldError(k, x[k], true)) return null;
  return { latH: x.latH, latD: x.latD, lonH: x.lonH, lonD: x.lonD };
}
/**
 * Texte gardé sur le téléphone, nettoyé : { fiche, last (derniers degrés saisis, ou null), names: { to, from, animal
 * (null : celui du suivi) } }. Tout ce qui n'a pas la forme attendue est écarté ; jamais d'exception.
 */
export function readStore(text) {
  let x = null;
  try {
    x = JSON.parse(text);
  } catch (e) {}
  if (!isObj(x)) x = {};
  const n = isObj(x.names) ? x.names : {},
    name = (s, def) => (typeof s === 'string' ? s.slice(0, NAME_MAX) : def);
  return {
    fiche: cleanFiche(x.fiche),
    last: cleanLast(x.last),
    names: { to: name(n.to, NAMES.to), from: name(n.from, NAMES.from), animal: name(n.animal, null) }
  };
}
