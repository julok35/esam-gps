/* Écran Situer, lecture d'une visée sur une photo de l'écran vidéo, ou sur les images d'une rafale : la seule fonction
   d'entrée, readVisee. Les images sont lues par photo/hud-read.js et hud-next.js, leurs lectures
   votées par visee-calc.js, les images départagées par rafale-calc.js ; aucun affichage ici. */
import { readHud, warm } from '../photo/hud-read.js';
import { readNext } from '../photo/hud-next.js';
import { rotateCanvas } from '../photo/image.js';
import { judge, pointFrom, READ } from './visee-calc.js';
import { join, unsettled, inTime } from './rafale-calc.js';

// Valeurs que la personne aura à regarder, en mots du terrain ; la hauteur n'est qu'un repère
const WORDS = {
    lat: 'latitude',
    lon: 'longitude',
    alt: 'altitude',
    rng: 'distance laser',
    cap: 'cap',
    dist: 'distance à plat',
    asl: 'altitude du drone',
    tilt: 'nacelle'
  },
  names = READ.filter((f) => WORDS[f]),
  // champs d'une même ligne de l'écran vidéo (hud.FIELDS)
  LINE = { pos: ['lat', 'lon'] },
  fieldsOf = (place) => LINE[place] || [place];

/** À appeler pendant que la personne cadre : ce que la première lecture charge (moteur, police, fils) l'est d'avance. */
export { warm };

// Bilan des valeurs votées, à l'étape 'read'
function tell(o, values, det) {
  const weak = names.filter((f) => !values[f].firm);
  o.onStep?.(
    'read',
    weak.length ? 'warn' : 'ok',
    weak.length ? `à comparer à la photo : ${weak.map((f) => WORDS[f]).join(', ')}` : 'toutes les valeurs lues',
    names.map(det).join(' · ')
  );
}

/**
 * Visée lue. shots : canevas des images telles que prises, de même taille, la plus nette d'abord ; une seule pour une
 * photo. o : { stale(), onStep(étape, état, texte, mesures), t : heure de la mesure (ms, maintenant par défaut) } ;
 * étapes 'level', 'sharp', 'laser', 'read' ; états 'run', 'ok', 'warn', 'fail'.
 * Retour : null si la photo a changé entre-temps ; sinon ce que rend readHud pour la première image lue, où values est
 * voté (visee-calc.judge, puis rafale-calc.join), et { point, missing } (visee-calc.pointFrom), shots : [{ img : photo
 * droite, ou null si aucune valeur n'en est montrée, values }], read : nombre d'images lues. Chaque valeur porte at : le
 * numéro, dans ce shots, de l'image où elle est lue. Photo refusée : fail { id, msg, det }, values {}, point null.
 * Première image refusée (floue, écran non reconnu) : la deuxième prend sa place ; si elle ne convient pas non plus, le
 * refus de la première est dit. Les images se lisent tant que le temps le permet (rafale-calc.inTime) et qu'une valeur reste à rattraper.
 */
export async function readVisee(shots, o = {}) {
  const stale = o.stale || (() => false),
    t0 = performance.now(),
    // durée de la dernière image lue, et temps pour une autre
    more = () => i < shots.length && inTime(performance.now() - t0, performance.now() - lap);
  let lap = t0,
    first = null,
    raw = null,
    i = 0;
  // la plus nette est refusée : une autre a une petite chance, les suivantes n'en ont plus
  while (!raw || (raw.fail && i < 2 && ['blur', 'screen'].includes(raw.fail.id) && more())) {
    lap = performance.now();
    raw = await readHud(shots[i++], o);
    if (!raw) return null;
    first = first || raw;
  }
  if (raw.fail) return { ...first, point: null, missing: [], shots: [] };
  const { S, ...rest } = raw,
    done = [{ img: raw.img, values: judge(raw.values) }];
  let values = join(done.map((d) => d.values));
  // la deuxième image lit tout, pour contrôle ; la suivante, seulement ce qui reste à rattraper
  for (lap = performance.now(); more(); i++) {
    const left = unsettled(values);
    if (done.length > 1 && !left.length) break;
    lap = performance.now();
    o.onStep?.('read', 'run', `lecture des valeurs : image ${done.length + 1} sur ${shots.length}…`);
    const next = await readNext(S, shots[i], {
      stale,
      tess: (p) => fieldsOf(p).some((f) => left.includes(f)),
      skip: (p) => done.length > 1 && !fieldsOf(p).some((f) => left.includes(f))
    });
    if (!next) return null;
    if (next.lost) continue;
    const judged = judge(next.values);
    // champ non lu cette fois : pas « rien trouvé », mais « pas cherché »
    for (const f of READ) if (!next.values[f]) delete judged[f];
    done.push({ orig: next.orig, angle: next.angle, values: judged });
    values = join(done.map((d) => d.values));
  }
  tell(
    o,
    values,
    (f) =>
      `${WORDS[f]} ${values[f].vote.n}/${values[f].reads.length}${done.length > 1 ? ` (${values[f].sure} image${values[f].sure > 1 ? 's' : ''} sur ${done.length})` : ''}`
  );
  // photo droite des seules images dont une valeur est montrée
  for (const f of READ) {
    const d = done[values[f].at];
    if (!d.img) d.img = rotateCanvas(d.orig, d.angle);
  }
  return {
    ...rest,
    values,
    read: done.length,
    shots: done.map((d) => ({ img: d.img || null, values: d.values })),
    ...pointFrom(values, o.t ?? Date.now())
  };
}
