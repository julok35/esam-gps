/* Écran vidéo de la radiocommande, images suivantes d'une même visée : la première (hud-read.js) a trouvé l'écran et la
   place de chaque valeur ; celles prises juste après s'y recalent sur les deux nombres verts, sans rien chercher à
   nouveau. Chaque image est lue comme une photo seule : aucune lecture ne passe d'une image à l'autre ici. */
import { follow } from './hud.js';
import { FOUND } from './hud-spots.js';
import { shrink, pinBig, locate } from './hud-find.js';
import { eyes, readPlaces } from './hud-read.js';

const DRIFT = 4, // écart en hauteur admis entre la place recalée et la ligne lue, en pixels de l'image lue (GH)
  SIDES = ['speed', 'height'];

/**
 * Autre image de la même visée. S : repérage de la première (readHud, S). orig : canevas de même taille. o : { stale(),
 * tess(champ) : à lire aussi par Tesseract ?, skip(champ de places) : à ne pas lire }.
 * Retour : null si la lecture est abandonnée ; { lost : true } si l'écran n'y est pas retrouvé ; sinon { orig, angle :
 * rotation qui la met droite, values : lectures brutes, comme readHud }.
 */
export async function readNext(S, orig, o = {}) {
  const stale = o.stale || (() => false),
    img = shrink(orig, S.k),
    lost = { lost: true };
  if (img.width !== S.img.width || img.height !== S.img.height) return lost;
  // la première image mesurée de la même façon : seul l'écart entre les deux compte
  S.big = S.big || Object.fromEntries(SIDES.map((s) => [s, S.f[s] && pinBig(S.img, S.f, s)]));
  const pts = SIDES.filter((s) => S.big[s])
      .map((s) => ({ from: S.big[s], to: pinBig(img, S.f, s) }))
      .filter((p) => p.to),
    m = follow(S.f, S.places, pts, img.width, img.height);
  if (!m) return lost;
  const T = { ...S, img, f: m.f, places: m.places, hs: (S.hs * m.f.span) / S.f.span },
    names = Object.keys(T.places).filter((n) => !o.skip?.(n));
  // place manquée ou mal assurée sur la première image (reflet, goutte) : cherchée sur celle-ci
  await Promise.all(
    names
      .filter((n) => !((T.places[n]?.note ?? 0) >= FOUND))
      .map(async (n) => (T.places[n] = (await locate(T, n, true)) || T.places[n]))
  );
  const values = stale() ? null : await readPlaces(T, names, await eyes(), { stale, drift: DRIFT, tess: o.tess });
  return values && { orig, angle: T.f.angle, values };
}
