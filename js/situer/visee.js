/* Écran Situer, lecture d'une visée sur une photo de l'écran vidéo : la seule fonction d'entrée, readVisee. La photo est
   lue par photo/hud-read.js, ses lectures votées par visee-calc.js ; aucun affichage ici. */
import { readHud } from '../photo/hud-read.js';
import { judge, pointFrom, READ } from './visee-calc.js';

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
};

/**
 * Visée lue sur une photo. orig : canevas de la photo telle que prise (image.loadCanvas). o : { stale(), onStep(étape,
 * état, texte, mesures), t : heure de la mesure (ms, maintenant par défaut) } ; étapes 'level', 'sharp', 'laser',
 * 'read' ; états 'run', 'ok', 'warn', 'fail'.
 * Retour : null si la photo a changé entre-temps ; sinon ce que rend readHud, où values est voté (visee-calc.judge), et
 * { point, missing } (visee-calc.pointFrom). Photo refusée : fail { id, msg, det }, values {}, point null.
 */
export async function readVisee(orig, o = {}) {
  const raw = await readHud(orig, o);
  if (!raw) return null;
  if (raw.fail) return { ...raw, point: null, missing: [] };
  const values = judge(raw.values),
    names = READ.filter((f) => WORDS[f]),
    weak = names.filter((f) => !values[f].firm);
  o.onStep?.(
    'read',
    weak.length ? 'warn' : 'ok',
    weak.length ? `à comparer à la photo : ${weak.map((f) => WORDS[f]).join(', ')}` : 'toutes les valeurs lues',
    names.map((f) => `${WORDS[f]} ${values[f].vote.n}/${values[f].reads.length}`).join(' · ')
  );
  return { ...raw, values, ...pointFrom(values, o.t ?? Date.now()) };
}
