/* Calculs de la lecture de l'écran vidéo partagés entre plusieurs fils (hud-worker.js) : les valeurs d'une photo se
   cherchent et se lisent en même temps, et la page ne se fige pas. Un fil qui manque ou tombe en panne (vieux
   navigateur, fichier absent) : le même calcul se fait dans la page, avec le même résultat. */
import { shapeKey } from './hud-forms.js';
import { OPS, shapesFor } from './hud-spots.js';
import { glyphOf, glyphs } from './hud-font.js';

const MOST = 3, // fils au plus : la page et Tesseract travaillent en même temps
  STALL = 20000, // ms sans réponse : la page fait le calcul elle-même
  jobs = new Map(); // calculs en attente : { op, job, done, fail, timer, crew : son fil }
let crew = null, // fils : { w, has : formes qu'il a déjà, busy : calculs en attente } ; [] : aucun ne marche ici
  no = 0;

function take(id) {
  const j = jobs.get(id);
  if (!j) return null;
  jobs.delete(id);
  clearTimeout(j.timer);
  j.crew.busy--;
  return j;
}
// Un calcul en attente, fait dans la page
function rescue(id) {
  const j = take(id);
  if (!j) return;
  try {
    j.done(OPS[j.op](j.job, glyphs));
  } catch (e) {
    j.fail(e);
  }
}
// Un fil en panne : plus aucun ne sert, tout ce qui attend se fait dans la page
function broken() {
  for (const { w } of crew) w.terminate();
  crew = [];
  for (const id of [...jobs.keys()]) rescue(id);
}
function answer({ data: { id, ok, out } }) {
  if (ok) take(id)?.done(out);
  else rescue(id);
}
/** Fils lancés, si ce n'est déjà fait. */
export function startPool() {
  if (crew) return;
  crew = [];
  try {
    for (let i = Math.max(1, Math.min(MOST, (navigator.hardwareConcurrency || 2) - 1)); i > 0; i--) {
      const w = new Worker(new URL('./hud-worker.js', import.meta.url), { type: 'module' });
      w.onmessage = answer;
      w.onerror = w.onmessageerror = broken;
      crew.push({ w, has: new Set(), busy: 0 });
    }
  } catch (e) {
    broken();
  }
}
/** Calcul op (hud-spots.OPS) sur job, police chargée (hud-font.loadFont) : dans le fil le moins chargé, ou dans la page. */
export function run(op, job) {
  if (!crew?.length) return Promise.resolve().then(() => OPS[op](job, glyphs));
  return new Promise((done, fail) => {
    const id = ++no,
      c = crew.reduce((a, b) => (b.busy < a.busy ? b : a)),
      shapes = [];
    // formes dessinées ici, au premier besoin ; chaque fil garde les siennes
    for (const s of shapesFor(op, job)) {
      const k = shapeKey(...s);
      if (c.has.has(k)) continue;
      c.has.add(k);
      shapes.push([k, glyphOf(...s)]);
    }
    c.busy++;
    jobs.set(id, { op, job, done, fail, crew: c, timer: setTimeout(rescue, STALL, id) });
    c.w.postMessage({ id, op, job, shapes });
  });
}
