/* Écran Situer, visées lues sur photo (sans DOM, testées sous Node) : valeurs lues, vote des lectures, recoupements et
   contrôles propres aux photos.

   Une photo de l'écran vidéo de la radiocommande donne plus que ce qui sert au calcul : les valeurs en trop se
   recoupent, et c'est ce qui permet de repérer une valeur mal lue.

   Point lu sur photo : le Point de situer-calc.js (alt = MSL, lat, lon, dist = distance à plat, cap, t, read) qui porte
   en plus photo: { rng, asl, tilt, doubt, seen } :
   - rng (distance laser en ligne droite, m), asl (altitude du drone, m), tilt (nacelle, degrés, signe ignoré car il se
     lit mal) : nombres, ou null si la valeur n'est pas lue ;
   - doubt : champs dont la lecture n'est pas nette, parmi 'pos' (latitude et longitude), 'alt', 'cap' ;
   - seen : mêmes noms, champs que la personne a comparés à la photo et confirmés ou corrigés.
   Un point sans photo est un point tapé à la main : aucun contrôle d'ici ne le vise.

   L'altitude d'un point photo n'est tenue pour confirmée que si deux recoupements passent : le triangle (triangle) et
   le dénivelé contre la nacelle (drop). Sans nacelle lue, elle se compare à l'œil.

   Les deux modules s'importent l'un l'autre (LIMITS d'un côté, photoChecks de l'autre) : ici, LIMITS ne se lit que
   dans les fonctions, jamais au chargement du module. */
import { LIMITS } from './situer-calc.js';
import { distM, inRegion } from '../core/geo.js';

const RAD = Math.PI / 180,
  M_DEG = 6371008.8 * RAD, // m par degré de latitude, sur la même sphère que distM
  TILT_STEP = 0.0175, // un degré de nacelle, en radians
  CAP_STEP = 0.0087, // arrondi du cap au degré (un demi-degré), en radians
  DU = { sec: 'du secouriste', ani: "de l'animal" },
  // champs à comparer à l'œil, dans l'ordre de la phrase
  EYE = { alt: "l'altitude", pos: 'les coordonnées', cap: 'le cap' },
  CHECK_FIRST = {
    rng: 'la distance laser (RNG)',
    dist: 'la distance à plat',
    alt: 'les altitudes (point visé et drone)'
  };

const num = Number.isFinite;

// ---------- Valeurs lues ----------
// Degrés et minutes d'un axe, écrits par la lecture (photo/hud.js) : « 45°13.243'N », « 5°37.348'E »
const AXIS = { lat: [/^(\d{2})°(\d{2}\.\d{3})'(N)$/, 5], lon: [/^(\d{1,2})°(\d{2}\.\d{3})'([EW])$/, 45] };
// Plus petite et plus grande valeur admises (tilt : signe compris)
const boundsOf = (field) =>
  ({
    alt: [LIMITS.altMin, LIMITS.altMax],
    rng: [3, LIMITS.range],
    dist: [0, LIMITS.range],
    cap: [0, 359],
    asl: [1, 9999],
    tilt: [-90, 90],
    height: [-999, 9999] // repère, hors du calcul
  })[field];
/** Nombre n possible pour ce champ d'une photo (hors latitude et longitude). */
export function within(field, n) {
  const b = boundsOf(field);
  return !!b && num(n) && n >= b[0] && n <= b[1];
}
/**
 * Texte lu (virgule ou point) vers nombre ; null si le format ou la plage ne va pas. tilt : en valeur absolue.
 * L'altitude du point visé s'affiche entière ou avec une décimale, selon les cas.
 * lat, lon : degrés et minutes vers degrés décimaux, null hors de la zone d'intervention.
 */
export function value(field, text) {
  if (AXIS[field]) {
    const m = AXIS[field][0].exec(String(text ?? '').trim());
    if (!m || Number(m[2]) >= 60) return null;
    const d = (m[3] === 'W' ? -1 : 1) * (Number(m[1]) + Number(m[2]) / 60);
    // chaque axe seul : l'autre est pris dans la zone (AXIS)
    return (field === 'lat' ? inRegion(d, AXIS.lat[1]) : inRegion(AXIS.lon[1], d)) ? d : null;
  }
  const int = /^\d+$/,
    tenth = /^\d+[.,]\d$/,
    form = {
      alt: /^\d+([.,]\d)?$/,
      rng: tenth,
      dist: int,
      cap: int,
      asl: tenth,
      tilt: /^[-−]?\d+$/,
      height: /^[-−]?\d+[.,]\d$/
    }[field],
    s = String(text ?? '').trim();
  if (!form || !form.test(s)) return null;
  const n = Number(s.replace(',', '.').replace('−', '-'));
  if (!within(field, n)) return null;
  return field === 'tilt' ? Math.abs(n) : n;
}

/**
 * Vote entre plusieurs lectures d'une même valeur. reads : [{ v (null : rien lu, ne compte pas), fam (famille de
 * préparation de l'image) }]. Retour : { v (la plus lue, ou null), n (ses lectures), total, fams (familles qui la
 * donnent), rival: { v, n } ou null, firm }. firm : au moins 3 lectures d'accord, de 2 familles au moins, et 2 de plus
 * que la concurrente.
 */
export function vote(reads) {
  const by = new Map();
  let total = 0;
  for (const { v, fam } of reads) {
    if (v === null || v === undefined) continue;
    total++;
    const c = by.get(v) || { v, n: 0, fams: new Set() };
    c.n++;
    c.fams.add(fam);
    by.set(v, c);
  }
  // à égalité de lectures : le plus de familles, puis la première lue (l'égalité n'est de toute façon pas ferme)
  const [best, second] = [...by.values()].sort((a, b) => b.n - a.n || b.fams.size - a.fams.size),
    n = best?.n ?? 0,
    fams = best?.fams.size ?? 0,
    rival = second ? { v: second.v, n: second.n } : null;
  return { v: best ? best.v : null, n, total, fams, rival, firm: n >= 3 && fams >= 2 && n - (rival?.n ?? 0) >= 2 };
}

/**
 * Lectures brutes d'une photo (photo/hud-read.js : { champ : { reads : [{ v : texte ou null, fam }], ... } }) vers
 * valeurs votées : pour chaque champ de READ, { v (nombre ou null), text (tel que lu, ou ''), vote (voir vote), firm,
 * reads, box, px }. Un texte hors format ou hors bornes ne vote pas. height et speed, qui ne servent pas au calcul, ne
 * sont pas convertis au-delà du nombre.
 */
export const READ = ['lat', 'lon', 'alt', 'rng', 'cap', 'dist', 'asl', 'tilt', 'height'];
export function judge(values) {
  const out = {};
  for (const field of READ) {
    const r = values?.[field] ?? { reads: [], box: null, px: 0 },
      seen = r.reads.map((x) => ({ ...x, v: x.v === null ? null : value(field, x.v) })),
      w = vote(seen),
      i = seen.findIndex((x) => x.v !== null && x.v === w.v);
    out[field] = {
      v: w.v,
      text: i < 0 ? '' : r.reads[i].v,
      vote: w,
      firm: w.firm,
      reads: r.reads,
      box: r.box,
      px: r.px
    };
  }
  return out;
}

/**
 * Point de situer-calc.js d'après les valeurs votées (judge), prises à l'heure t : { point, missing }. Une valeur non
 * ferme est gardée mais marquée douteuse (photo.doubt) ; absente, elle est null et douteuse aussi. missing : champs du
 * calcul à taper, parmi 'pos', 'alt', 'cap', 'dist'. Les valeurs des recoupements (RNG, ASL, nacelle) et la distance à
 * plat n'entrent que fermes : une lecture incertaine n'y confirmerait rien, son absence fait comparer à l'œil.
 */
export function pointFrom(values, t) {
  const sure = (f) => (values[f].firm ? values[f].v : null),
    { lat, lon, alt, cap } = values,
    pos = lat.v !== null && lon.v !== null,
    doubt = [
      ['pos', pos && lat.firm && lon.firm],
      ['alt', alt.firm],
      ['cap', cap.firm]
    ]
      .filter(([, ok]) => !ok)
      .map(([f]) => f),
    point = {
      alt: alt.v,
      lat: pos ? lat.v : null,
      lon: pos ? lon.v : null,
      dist: sure('dist'),
      cap: cap.v,
      t,
      read: false,
      photo: { rng: sure('rng'), asl: sure('asl'), tilt: sure('tilt'), doubt, seen: [] }
    };
  return {
    point,
    missing: [
      ['pos', pos],
      ['alt', point.alt !== null],
      ['cap', point.cap !== null],
      ['dist', point.dist !== null]
    ]
      .filter(([, ok]) => !ok)
      .map(([f]) => f)
  };
}

// ---------- Recoupement d'une visée : laser, distance à plat, dénivelé, nacelle ----------
/**
 * RNG contre distance à plat et ASL − MSL : { gap (m), ok } ; null s'il manque une des quatre valeurs.
 * La nacelle n'y entre pas : plus la visée est proche de l'horizontale, moins une altitude fausse se voit.
 */
export function triangle(p) {
  const { rng, asl } = p?.photo ?? {};
  if (![rng, asl, p?.dist, p?.alt].every(num)) return null;
  const gap = Math.abs(Math.hypot(p.dist, asl - p.alt) - rng);
  return { gap, ok: gap <= LIMITS.triangle };
}

/**
 * Dénivelé ASL − MSL contre RNG et nacelle (RNG × sin de l'inclinaison) : { gap (m), ok } ; null s'il manque une valeur.
 * C'est ce contrôle qui tient l'altitude quand la visée est proche de l'horizontale, là où le triangle ne voit rien
 * (à 80 m et nacelle à 0°, il laisse passer 18 m d'erreur). Tolérance : celle du triangle, plus un degré de nacelle.
 */
export function drop(p) {
  const { rng, asl, tilt } = p?.photo ?? {};
  if (![rng, asl, tilt, p?.alt].every(num)) return null;
  const gap = Math.abs(Math.abs(asl - p.alt) - rng * Math.sin(Math.abs(tilt) * RAD));
  return { gap, ok: gap <= LIMITS.triangle + rng * TILT_STEP };
}

/** Altitude du point visé confirmée par les autres valeurs de la photo : triangle et dénivelé passent tous les deux. */
export function altSure(p) {
  return !!triangle(p)?.ok && !!drop(p)?.ok;
}

/**
 * Triangle qui ne passe pas : la valeur à mettre en cause, 'rng', 'dist' ou 'alt' (ASL − MSL), ou null si on ne peut
 * pas trancher (ou sans nacelle). Chacune est écartée à son tour : les deux autres s'accordent-elles avec la nacelle ?
 */
export function suspect(p) {
  const t = triangle(p),
    tilt = p?.photo?.tilt;
  if (!t || t.ok || !num(tilt)) return null;
  const { rng, asl } = p.photo,
    { dist } = p,
    drop = Math.abs(asl - p.alt),
    a = Math.abs(tilt) * RAD,
    tol = LIMITS.triangle + rng * TILT_STEP,
    fits = (x, y) => Math.abs(x - y) <= tol,
    out = [
      ['rng', fits(drop, dist * Math.tan(a))],
      ['dist', fits(drop, rng * Math.sin(a))],
      ['alt', fits(dist, rng * Math.cos(a))]
    ].filter(([, ok]) => ok);
  return out.length === 1 ? out[0][0] : null;
}

// ---------- Recoupement des deux visées : la place du drone ----------
/**
 * Place du drone d'après une visée, { lat, lon } ou null : à dist mètres du point visé, à l'opposé du cap. Calcul à
 * plat, suffisant sous 1200 m.
 */
export function droneAt(p) {
  if (![p?.lat, p?.lon, p?.dist, p?.cap].every(num)) return null;
  const a = p.cap * RAD;
  return {
    lat: p.lat - (p.dist * Math.cos(a)) / M_DEG,
    lon: p.lon - (p.dist * Math.sin(a)) / (M_DEG * Math.cos(p.lat * RAD))
  };
}

/**
 * Les deux visées donnent-elles la même place du drone ? { gap (m), ok } ou null s'il en manque une. ok : les
 * coordonnées, les caps et les distances à plat se confirment, à la tolérance près.
 */
export function sameDrone(a, b) {
  const x = droneAt(a),
    y = droneAt(b);
  if (!x || !y) return null;
  const gap = distM(x, y);
  return { gap, ok: gap <= LIMITS.cross + CAP_STEP * (a.dist + b.dist) };
}

// ---------- Contrôles ----------
// « a », « a et b », « a, b et c »
const list = (l) => (l.length > 1 ? `${l.slice(0, -1).join(', ')} et ${l[l.length - 1]}` : l[0]);

// Champs d'un point photo à comparer à la photo et pas encore vus. cross : recoupement des places du drone ;
// undefined : sans objet (autre point pas encore mesuré, ou fiche en distance et cap)
function toCompare(fiche, who, cross) {
  const p = fiche[who],
    { doubt = [], seen = [] } = p.photo,
    unsure = cross !== undefined && !cross?.ok,
    need = {
      alt: !altSure(p),
      pos: unsure,
      // le cap du secouriste donne la gauche et la droite, sauf si le cap face à la paroi de la fiche vient d'ailleurs
      cap: unsure && who === 'sec' && num(p.cap) && (!num(fiche.wall) || (!!fiche.wallPhoto && fiche.wall === p.cap))
    };
  return Object.keys(EYE).filter((f) => (need[f] || doubt.includes(f)) && !seen.includes(f));
}

/**
 * Contrôles propres aux points lus sur photo, au format de checks() (situer-calc.js, qui les ajoute aux siens et les
 * trie) ; celui qui demande une comparaison à l'œil ('eye') porte en plus fields: ['alt' | 'pos' | 'cap'].
 * fiche.moved : réponse à « le drone a-t-il bougé ? ». Les places du drone ne se recoupent que dans une fiche en
 * coordonnées ; ailleurs, seules les valeurs d'une visée et les lectures douteuses sont contrôlées.
 */
export function photoChecks(fiche) {
  const out = [],
    coord = fiche.how === 'coord',
    { sec, ani } = fiche,
    cross = coord && sec?.photo && ani?.photo ? sameDrone(sec, ani) : null;

  if (cross && !cross.ok) {
    if (fiche.moved === false)
      out.push({
        id: 'cross',
        level: 'warn',
        text: `Coordonnées et visée des deux photos ne se recoupent pas (${Math.round(cross.gap)} m d'écart sur la place du drone) : vérifier les coordonnées, les caps et les distances à plat.`
      });
    else if (fiche.moved !== true)
      out.push({
        id: 'moved',
        level: 'ask',
        text: 'Les deux photos ne donnent pas la même place du drone : a-t-il bougé entre les deux ?'
      });
  }

  for (const who of ['sec', 'ani']) {
    const p = fiche[who];
    if (!p?.photo) continue;
    const t = triangle(p),
      d = drop(p);
    if (num(p.photo.rng) && p.photo.rng < LIMITS.near)
      out.push({
        id: 'near',
        level: 'stop',
        who,
        text: `Distance laser de ${String(p.photo.rng).replace('.', ',')} m sur la photo ${DU[who]} : le laser a touché quelque chose tout près du drone (goutte, branche). Visez à nouveau, puis reprenez la photo.`
      });
    if (t?.ok && d && !d.ok)
      out.push({
        id: 'triangle',
        level: 'warn',
        who,
        text: `L'altitude lue sur la photo ${DU[who]} ne s'accorde pas avec l'inclinaison de la nacelle : ${Math.round(d.gap)} m d'écart. Regarder d'abord ${CHECK_FIRST.alt}.`
      });
    if (t && !t.ok) {
      const bad = suspect(p),
        first = bad ? ` Regarder d'abord ${CHECK_FIRST[bad]}.` : '';
      // toutes les valeurs ont été montrées à la personne : une visée qui ne se recoupe toujours pas est à refaire
      out.push({
        id: 'triangle',
        level: 'stop',
        who,
        text: `Les valeurs de la photo ${DU[who]} ne se recoupent pas : ${Math.round(t.gap)} m d'écart avec la distance laser.${first} Si elles sont justes, visez à nouveau.`
      });
    }
    const other = fiche[who === 'sec' ? 'ani' : 'sec'],
      fields = toCompare(fiche, who, coord && other ? cross : undefined);
    if (fields.length)
      out.push({
        id: 'eye',
        level: 'ask',
        who,
        fields,
        text: `Comparer à la photo ${list(fields.map((f) => EYE[f]))} ${DU[who]}.`
      });
  }
  return out;
}
