/* Écran Situer, partie calcul (sans DOM, testée sous Node) : l'animal par rapport au secouriste sur corde, contrôles,
   phrase radio. Deux visées au télémètre laser du drone, saisies en coordonnées ou en distance à plat et cap (jamais les
   deux dans une fiche).

   Point : { alt (m, MSL), lat, lon (variante 'coord'), dist (m à plat depuis le drone), cap (degrés) (variante 'polar'),
   t (heure de la mesure, ms), read (valeurs relues par la personne), photo (seulement pour un point lu sur photo : voir
   visee-calc.js ; il porte alors lat, lon, dist et cap à la fois, dist et cap servant aux recoupements et au cap face à
   la paroi) }.
   Fiche : { how: 'coord' | 'polar', sec, ani (Point ou null), wall (cap face à la paroi ou null), wallPhoto (wall est le
   cap d'une photo du secouriste, pas un cap saisi), moved (le drone a-t-il
   bougé ? null : sans réponse ; demandé en 'polar', et en 'coord' quand deux photos ne donnent pas la même place du
   drone), far (écart de plus de 300 m confirmé) }. */
import { distM, bearing } from '../core/geo.js';
import { photoChecks } from './visee-calc.js';

export const LIMITS = {
  level: 2, // m : en dessous, l'écart ne se chiffre pas (« à ta hauteur », « dans ton axe »)
  step5: 100, // m : au mètre en dessous, à 5 m près à partir de là
  far: 300, // m : au-delà entre les deux points, à confirmer
  old: 600000, // ms (10 minutes) : au-delà, alerte sur l'âge de la mesure
  range: 1200, // m : portée du télémètre
  near: 10, // m : photo, en dessous le laser a touché autre chose que le point visé (goutte, branche)
  triangle: 2, // m : photo, écart admis entre la distance laser lue et celle refaite (distance à plat, ASL − MSL)
  cross: 4, // m : photos, écart admis entre les deux places du drone, en plus de l'arrondi des caps
  altMin: 1, // m : altitudes admises ; 0 est une altitude inconnue, jamais une mesure
  altMax: 4999
};
const RAD = Math.PI / 180,
  LEVELS = ['stop', 'ask', 'warn'], // du plus grave au moins grave
  DU = { sec: 'du secouriste', ani: "de l'animal" },
  CARDINALS = ['le nord', 'le nord-est', "l'est", 'le sud-est', 'le sud', 'le sud-ouest', "l'ouest", 'le nord-ouest'];

const num = Number.isFinite,
  turn = (a) => ((a % 360) + 360) % 360,
  // position complète pour la variante de la fiche
  placed = (p, how) => !!p && (how === 'polar' ? num(p.dist) && num(p.cap) : num(p.lat) && num(p.lon));

/** Cap face à la paroi, [0, 360) : celui de la fiche, à défaut celui de la visée du secouriste ; sinon null. */
export function wallCap(fiche) {
  const c = num(fiche.wall) ? fiche.wall : fiche.sec?.cap;
  return num(c) ? turn(c) : null;
}

/** Écarts en mètres du secouriste vers l'animal, { n (vers le nord), e (vers l'est) } ; null s'il manque une valeur. */
export function delta(fiche) {
  const { how, sec, ani } = fiche;
  if (!placed(sec, how) || !placed(ani, how)) return null;
  if (how === 'polar') {
    const n = (p) => p.dist * Math.cos(p.cap * RAD),
      e = (p) => p.dist * Math.sin(p.cap * RAD);
    return { n: n(ani) - n(sec), e: e(ani) - e(sec) };
  }
  const d = distM(sec, ani),
    b = bearing(sec, ani) * RAD;
  return { n: d * Math.cos(b), e: d * Math.sin(b) };
}

/**
 * Place de l'animal par rapport au secouriste, ou null.
 * Retour : { n, e, flat (m à plat), az (azimut), dz (m, négatif : plus bas), direct (m, en ligne droite), right (m,
 * négatif : à gauche), wall (m, positif : côté paroi, négatif : côté vide) }. dz et direct : null sans les deux
 * altitudes ; right et wall : null sans cap face à la paroi.
 */
export function locate(fiche) {
  const d = delta(fiche);
  if (!d) return null;
  const { n, e } = d,
    { sec, ani } = fiche,
    flat = Math.hypot(n, e),
    dz = [sec.alt, ani.alt].every((a) => num(a) && a !== 0) ? ani.alt - sec.alt : null,
    c = wallCap(fiche),
    cos = c === null ? null : Math.cos(c * RAD),
    sin = c === null ? null : Math.sin(c * RAD);
  return {
    n,
    e,
    flat,
    az: turn(Math.atan2(e, n) / RAD),
    dz,
    direct: dz === null ? null : Math.hypot(flat, dz),
    right: c === null ? null : e * cos - n * sin,
    wall: c === null ? null : e * sin + n * cos
  };
}

/**
 * Contrôles qui ne passent pas, [{ id, level: 'stop' | 'ask' | 'warn', who: 'sec' | 'ani' (ou absent), text }], les plus
 * graves d'abord, ceux des points lus sur photo compris (photoChecks, visee-calc.js). now : heure actuelle (ms).
 */
export function checks(fiche, now) {
  const out = [],
    polar = fiche.how === 'polar',
    add = (id, level, text, who) => out.push(who ? { id, level, who, text } : { id, level, text });
  let missing = false;
  for (const who of ['sec', 'ani']) {
    const p = fiche[who],
      du = DU[who];
    if (!placed(p, fiche.how)) {
      missing = true;
      const what = polar ? 'la distance à plat et le cap' : 'la latitude et la longitude';
      add('missing', 'stop', `Il manque la position ${du} : photographier l'écran vidéo, ou taper ${what}.`, who);
    } else if (polar ? p.dist <= 0 || p.dist > LIMITS.range || p.cap < 0 || p.cap > 360 : badLatLon(p)) {
      const text = polar
        ? `Distance ou cap ${du} impossible : le télémètre porte à ${LIMITS.range} m, le cap va de 0 à 360°.`
        : `Latitude ou longitude ${du} impossible : vérifier la saisie.`;
      add('range', 'stop', text, who);
    }
    if (!p) continue;
    if (!num(p.alt) || p.alt < LIMITS.altMin || p.alt > LIMITS.altMax)
      add(
        'alt',
        'stop',
        `Altitude ${du} absente ou impossible : saisir celle lue sur la vidéo, entre ${LIMITS.altMin} et ${LIMITS.altMax} m.`,
        who
      );
    if (p.read !== true) add('read', 'ask', `Relire les valeurs ${du}, puis confirmer.`, who);
    if (now - p.t > LIMITS.old)
      add('old', 'warn', `La mesure ${du} date de ${since(now - p.t)} : l'animal ou le secouriste a pu bouger.`, who);
  }
  if (!missing) {
    if (polar && fiche.moved === true)
      add('moved', 'stop', 'Le drone a bougé entre les deux visées : refaire les deux mesures.');
    else if (polar && fiche.moved !== false)
      add('moved', 'ask', 'Le drone a-t-il bougé entre les deux visées ? Répondre à la question.');
    const loc = locate(fiche),
      d = loc.direct ?? loc.flat;
    if (d > LIMITS.far && fiche.far !== true)
      add(
        'far',
        'ask',
        `Plus de ${LIMITS.far} m entre le secouriste et l'animal : vérifier les deux mesures, puis confirmer.`
      );
  }
  out.push(...photoChecks(fiche));
  return out.sort((a, b) => LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level));
}
// Âge d'une mesure, en mots ; une photo de la galerie peut être ancienne
function since(ms) {
  const m = Math.floor(ms / 60000);
  return m < 120
    ? `${m} minutes`
    : m < 2880
      ? `plus de ${Math.floor(m / 60)} heures`
      : `plus de ${Math.floor(m / 1440)} jours`;
}
function badLatLon(p) {
  return Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180;
}

/**
 * La seule porte vers la phrase radio : { ok, checks, loc }. ok : aucun contrôle 'stop' ni 'ask', et dénivelé connu ;
 * sans ok, rien n'est annoncé. Un contrôle 'warn' ne ferme pas la porte.
 */
export function announce(fiche, now) {
  const list = checks(fiche, now),
    loc = locate(fiche),
    ok = !list.some((c) => c.level !== 'warn') && !!loc && loc.dz !== null;
  return { ok, checks: list, loc };
}

/** Mètres à annoncer : valeur absolue entière, au mètre sous 100 m, au multiple de 5 le plus proche au-delà. */
export function roundM(x) {
  const a = Math.abs(x);
  return a < LIMITS.step5 ? Math.round(a) : Math.round(a / 5) * 5;
}

/** Une des huit directions, avec son article, à la suite de « Vers ». */
export function cardinal(az) {
  return CARDINALS[Math.round(turn(az) / 45) % 8];
}

// Sens de l'écart, avant tout arrondi : en hauteur (dz), puis à l'horizontale (axis, right, left, ou card sans cap)
const vDir = (loc) => (Math.abs(loc.dz) < LIMITS.level ? 'level' : loc.dz < 0 ? 'down' : 'up');
function hDir(loc) {
  if (loc.right === null) return loc.flat < LIMITS.level ? 'axis' : 'card';
  return Math.abs(loc.right) < LIMITS.level ? 'axis' : loc.right > 0 ? 'right' : 'left';
}

/**
 * Ce que l'écran affiche en très gros : { v: { dir, text } (null sans dénivelé), h: { dir, text }, more: lignes en plus
 * petit }.
 */
export function headline(loc) {
  const dv = loc.dz === null ? null : vDir(loc),
    dh = hDir(loc),
    v = {
      level: () => 'À ta hauteur',
      down: () => `${roundM(loc.dz)} m plus bas`,
      up: () => `${roundM(loc.dz)} m plus haut`
    },
    h = {
      axis: () => 'Dans ton axe',
      right: () => `${roundM(loc.right)} m à droite`,
      left: () => `${roundM(loc.right)} m à gauche`,
      card: () => `${roundM(loc.flat)} m vers ${cardinal(loc.az)}`
    },
    more = [];
  if (loc.wall !== null && Math.abs(loc.wall) >= LIMITS.level)
    more.push(`${roundM(loc.wall)} m côté ${loc.wall > 0 ? 'paroi' : 'vide'}`);
  more.push(`${roundM(loc.flat)} m à plat`);
  if (loc.direct !== null) more.push(`${roundM(loc.direct)} m en ligne directe`);
  return { v: dv && { dir: dv, text: v[dv]() }, h: { dir: dh, text: h[dh]() }, more };
}

/**
 * Phrase radio complète ; '' sans place ou sans dénivelé. o : { to (appelé), from (appelant), animal }. Elle ne refait
 * pas les contrôles : ne l'afficher que si announce() donne ok.
 */
export function phrase(loc, o) {
  if (!loc || loc.dz === null) return '';
  const [to, from, animal] = [o.to, o.from, o.animal].map((s) => String(s ?? '').trim()),
    name = animal || 'Animal',
    dv = vDir(loc),
    dh = hDir(loc),
    m = (x) => `environ ${roundM(x)} mètres`,
    out = [];
  if (to && from) out.push(`${to} de ${from}.`);
  out.push(dv === 'level' ? `${name} à ta hauteur.` : `${name} plus ${dv === 'down' ? 'bas' : 'haut'}, ${m(loc.dz)}.`);
  if (dh === 'axis') out.push('Dans ton axe.');
  else if (dh === 'card') out.push(`Vers ${cardinal(loc.az)}, ${m(loc.flat)}.`);
  else out.push(`À ta ${dh === 'right' ? 'droite' : 'gauche'}, ${m(loc.right)}.`);
  out.push('Répète.');
  return out.join(' ');
}
