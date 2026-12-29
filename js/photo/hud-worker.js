/* Fil de calcul de la lecture de l'écran vidéo : cherche et lit une valeur dans une découpe (hud-spots.js, hud-forms.js)
   hors de la page, qui reste libre. Lancé par hud-pool.js ; reçoit { id, op, job, shapes : formes dessinées, celles qu'il
   n'a pas encore }, rend { id, ok, out }. */
import { shapeKey } from './hud-forms.js';
import { OPS } from './hud-spots.js';

const shapes = new Map(),
  glyphs =
    ([, kind]) =>
    (text, px) =>
      shapes.get(shapeKey(text, px, kind === 'lined'));

self.onmessage = ({ data: { id, op, job, shapes: more } }) => {
  for (const [k, f] of more) shapes.set(k, f);
  let out = null,
    ok = true; // non : lecture impossible ici, la page la refait
  try {
    out = OPS[op](job, glyphs);
  } catch (e) {
    ok = false;
  }
  self.postMessage({ id, ok, out });
};
