/* Lecture de l'écran vidéo de la radiocommande sur une photo : étapes, refus, valeurs lues plusieurs fois. Le repérage
   (sens, place des valeurs) est dans hud-find.js, les calculs dans hud.js, glyphs.js et strokes.js.

   Rend des lectures brutes : chaque valeur est lue par ses formes sur plusieurs préparations de l'image (hud-forms.js,
   dans des fils à part : hud-pool.js), et par Tesseract sur les mêmes découpes. Le vote et la confiance sont dans situer/visee-calc.js, l'entrée dans
   situer/visee.js. Chaque étape a deux textes, comme dans pipeline.js : msg (mots du terrain), det (mesures). */
import { rotateCanvas, rotDimsOf, grayOf } from './image.js';
import { sharpness } from './enhance.js';
import { getWorker } from './reader.js';
import { channel } from './strokes.js';
import { GH, denied } from './glyphs.js';
import { SMALL, looseValues } from './hud.js';
import { prepsOf, view } from './hud-forms.js';
import { startPool, run } from './hud-pool.js';
import { CLEAR, FOUND, MARK_NOTE } from './hud-spots.js';
import { loadFont } from './hud-font.js';
import { shrink, cut, findFrames, scaled, tune, locate } from './hud-find.js';
const never = () => false,
  noop = () => {},
  // laisse la page s'afficher entre deux calculs
  breathe = () => new Promise((r) => setTimeout(r, 0)),
  n2 = (v) => v.toFixed(2).replace('.', ',');

// ---------- Réglages ----------
// Moteur Tesseract à part : la photo de l'écran Point se lit sur le 0, un lot sur 0 à 2 (reader.workerCount). Celui-ci
// n'est partagé avec personne, ses réglages ne dérangent aucune lecture
const ENGINE = 3,
  ENGINE_WAIT = 20000, // ms : au-delà (moteur pas encore téléchargé, réseau faible), lecture par les formes seules
  TH = 38, // hauteur des petits chiffres dans l'image que lit Tesseract
  TESS = 3; // les premières préparations de la liste, une par famille, sont aussi lues par Tesseract
// Netteté (enhance.sharpness) au-dessous de laquelle la photo est dite floue : de toute la photo quand aucun nombre vert
// n'est lu, des chiffres verts sinon. text : seuil relevé sur des écrans dessinés, où moins d'une valeur sur cinq est
// alors sûre. doubt, clear : sans RNG ni MSL, « visez au laser » ne se dit que si l'image est nette, ou ASL bien lu
// (une seule vraie photo très floue). Provisoires, à revoir avec d'autres photos floues
export const BLUR = { photo: 0.2, text: 0.42, doubt: 0.6, clear: 0.7 };
export const FAILS = {
  font: 'Lecture impossible : fermez puis rouvrez l’appli, avec du réseau.',
  blur: 'Photo floue : reprenez-la.',
  screen: 'Écran vidéo non reconnu : cadrez les gros chiffres verts (vitesse et hauteur), puis reprenez la photo.',
  laser: 'Distance laser (RNG) non vue. Visez au laser, puis reprenez la photo.'
};

// Image préparée -> canevas pour Tesseract : texte noir sur blanc
function toCanvas(im) {
  const c = document.createElement('canvas');
  c.width = im.w;
  c.height = im.h;
  const g = c.getContext('2d'),
    d = g.createImageData(im.w, im.h);
  for (let i = 0; i < im.a.length; i++) {
    d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = 255 - im.a[i];
    d.data[i * 4 + 3] = 255;
  }
  g.putImageData(d, 0, 0);
  return c;
}

// Places cherchées en même temps ; celle qu'une recherche ne retrouve pas reste où elle était
async function seek(S, fields) {
  const found = await Promise.all(fields.map((m) => locate(S, m)));
  fields.forEach((m, i) => (S.places[m] = found[i] || S.places[m] || null));
}
/** Moteur Tesseract de cette lecture, ou null s'il ne vient pas à temps. */
export const eyes = () =>
  Promise.race([getWorker(ENGINE), new Promise((r) => setTimeout(r, ENGINE_WAIT, null))]).catch(() => null);

/** Tout ce que la première lecture charge, chargé d'avance. */
export function warm() {
  eyes();
  loadFont();
  startPool();
}

// ---------- Lectures ----------
/**
 * Valeurs lues, chacune à sa place, par ses formes puis par Tesseract. S : repérage (hud-find.js), sur l'image S.img.
 * names : champs à lire (ceux de S.places). engine : moteur Tesseract, ou null. o : { stale(), drift : voir
 * hud-forms.readForms, tess(champ) : lu aussi par Tesseract ? (tous par défaut) }.
 * Retour : null si la photo a changé entre-temps ; sinon { champ : { reads : [{ v : texte ou null (lecture qui ne vote
 * pas), fam, by : 'formes' | 'tesseract', prep, seen : texte vu, et pour les formes note, low, margin, force :
 * ressemblance moyenne et pires chiffres }], box : cadre en fractions de la photo droite, px : hauteur sur la photo } }
 */
export async function readPlaces(S, names, engine, { stale = never, drift, tess = () => true } = {}) {
  const size = rotDimsOf(S.img, S.f.angle),
    out = {},
    todo = [];
  let queue = engine ? engine.setParameters({ tessedit_pageseg_mode: '7' }) : null;
  for (const field of names) {
    const p = S.places[field];
    if (!p) continue;
    const pad = 1.3 * p.hs,
      b = { x: p.x0 - pad, y: p.y - p.hs, w: p.x1 - p.x0 + 2 * pad, h: 2 * p.hs, deg: p.deg },
      k = GH / p.hs,
      px = p.hs / S.k,
      seen = [], // lectures de Tesseract : [{ field, read }]
      job = { field, p, b, k, px, seen, forms: run('forms', { field, c: cut(S.img, S.f.angle, b, k), px, drift }) };
    // Tesseract lit une découpe à la fois, pendant que les formes se lisent à côté
    if (engine && tess(field))
      job.eyes = queue = queue.then(async () => {
        const big = stale() ? null : cut(S.img, S.f.angle, b, TH / p.hs);
        for (const prep of big ? prepsOf(field).slice(0, TESS) : []) {
          const r = await engine.recognize(toCanvas(view(big, prep, TH)), {}, { text: true });
          for (const v of looseValues(field, r.data.text || ''))
            seen.push({
              field: v.field,
              read: { v: v.text, fam: 'tesseract', by: 'tesseract', seen: v.text, prep: prep.join(' ') }
            });
        }
      });
    todo.push(job);
    await breathe();
    if (stale()) break;
  }
  await Promise.all([...todo.map((j) => j.forms), queue]);
  if (stale()) return null;
  for (const { p, b, k, px, seen, ...job } of todo) {
    const read = await job.forms,
      slot = (name) => (out[name] = out[name] || { reads: [], box: null, px });
    for (const [name, { reads, at }] of Object.entries(read)) {
      const v = slot(name);
      v.reads.push(...reads);
      // cadre de la valeur : celui de la lecture la plus ressemblante
      if (at)
        v.box = {
          x: (b.x + at[0] / k - 0.3 * p.hs) / size.w,
          y: (p.y - 0.95 * p.hs) / size.h,
          w: ((at[1] - at[0]) / k + 0.6 * p.hs) / size.w,
          h: (1.9 * p.hs) / size.h
        };
    }
    for (const s of seen) slot(s.field).reads.push(s.read);
  }
  // deux moyens indépendants qui se contredisent : pas de valeur sûre
  for (const { reads } of Object.values(out)) {
    const other = reads.filter((r) => r.by === 'tesseract').map((r) => r.seen);
    for (const r of reads) if (r.by === 'formes' && denied(r.seen.replace('-', ''), other)) r.v = null;
  }
  return out;
}

/**
 * Photo de l'écran vidéo lue. orig : canevas de la photo telle que prise (image.loadCanvas). o : { stale(),
 * onStep(étape, état, texte, mesures) }, étapes 'level' (sens et redressement), 'sharp', 'laser', 'read'.
 * Retour : null si la photo a changé entre-temps ; sinon { fail : null ou { id, msg, det }, turn : quart de tour
 * appliqué (0, 90, 180, 270), angle : rotation totale en degrés, img : la photo droite, values : { rng, alt, lat, lon,
 * asl, dist, tilt, cap, height : { reads : [{ v, fam, by, seen }], box : { x, y, w, h } en fractions de img, px } },
 * times (ms), S : repérage, pour lire d'autres images de la même visée (hud-next.js) }. Une valeur absente de values n'a pas été trouvée sur la photo.
 */
export async function readHud(orig, o = {}) {
  const step = o.onStep || noop,
    stale = o.stale || never,
    times = {},
    out = { fail: null, turn: null, angle: 0, img: orig, values: {}, times };
  let t = performance.now();
  const lap = (name) => {
      const n = performance.now();
      times[name] = Math.round(n - t);
      t = n;
    },
    fail = (id, name, det) => {
      out.fail = { id, msg: FAILS[id], det };
      out.values = {};
      step(name, 'fail', out.fail.msg, det);
      return out;
    };

  step('level', 'run', 'recherche de l’écran sur la photo…');
  const engine = eyes();
  if (!(await loadFont())) return fail('font', 'level', 'police Roboto Condensed non chargée');
  startPool();
  await breathe();
  if (stale()) return null;

  // sens, inclinaison, échelle
  const whole = grayOf(orig, null, 800),
    crisp = sharpness(whole.g, whole.w, whole.h),
    R = findFrames(orig);
  lap('level');
  if (!R.list.length) {
    const det = `aucun nombre vert lu · netteté de la photo ${n2(crisp)}`;
    return crisp < BLUR.photo ? fail('blur', 'level', det) : fail('screen', 'level', det);
  }
  await breathe();
  if (stale()) return null;

  // cadre retenu, et image de travail où les petits chiffres ne dépassent pas GH pixels
  let S = null;
  for (const f0 of R.list) {
    const k = Math.min(1, GH / ((SMALL * f0.h) / R.k)),
      f = scaled(f0, k / R.k),
      s = { img: shrink(orig, k), k, f, hs: SMALL * f.h, places: {} };
    await seek(s, ['alt', 'asl']);
    s.score = ['alt', 'asl'].reduce((n, m) => n + (s.places[m]?.note ?? 0), 0);
    if (!S || s.score > S.score) S = s;
    if (S.score > 2 * MARK_NOTE) break; // deux libellés à leur place : ce cadre est le bon
    await breathe();
    if (stale()) return null;
  }
  // cadre recalé sur les libellés ; supposé (un seul nombre vert), il a pu en faire manquer. MSL peu net a pu être
  // confondu avec la ligne du dessous : recherché une fois sa hauteur connue à peu près
  const lone = !!S.f.loose;
  tune(S);
  await seek(
    S,
    ['alt', 'asl'].filter((m) => (S.places[m]?.note ?? 0) < (lone ? FOUND : m === 'alt' ? CLEAR : MARK_NOTE))
  );
  tune(S);
  if (S.score || !lone) await seek(S, ['rng']);
  if (stale()) return null;
  const { f, places } = S,
    det = `${lone ? 'un seul nombre vert' : 'deux nombres verts'} (ressemblance ${n2(f.note)}) · chiffres de ${Math.round(f.h / S.k)} pixels`;
  lap('marks');
  if (lone && !S.score) return fail('screen', 'level', `${det} · aucun libellé à sa place`);
  out.turn = f.turn;
  out.angle = f.angle;
  out.img = rotateCanvas(orig, f.angle);
  const lean = Math.round((f.angle - f.turn) * 10) / 10;
  step(
    'level',
    'ok',
    f.turn || Math.abs(lean) >= 0.3 ? 'écran reconnu, photo remise droite' : 'écran reconnu, photo déjà droite',
    `${det} · quart de tour ${f.turn}°, inclinaison ${String(lean).replace('.', ',')}°`
  );

  // netteté des chiffres eux-mêmes : l'image filmée peut être floue sans que l'écran le soit
  const g = f.height || f.speed,
    big = cut(
      S.img,
      f.angle,
      { x: g.x - g.w / 2 - 0.3 * f.h, y: g.y - 0.8 * f.h, w: g.w + 0.6 * f.h, h: 1.6 * f.h },
      GH / f.h
    ),
    text = sharpness(Uint8Array.from(channel(big.rgba, big.w, big.h, 'g').a), big.w, big.h),
    detS = `netteté des chiffres ${n2(text)}, de la photo ${n2(crisp)}`;
  out.sharp = { photo: crisp, text };
  if (text < BLUR.text) return fail('blur', 'sharp', detS);
  step('sharp', 'ok', 'photo assez nette', detS);
  // télémètre éteint : ni RNG près de la croix, ni cadre MSL. Un seul des deux manque : caché, à taper
  if (!places.rng && !places.alt) {
    const vague = text < BLUR.doubt && (places.asl?.note ?? 0) < BLUR.clear;
    return fail(vague ? 'blur' : 'laser', 'laser', `libellés RNG et MSL non trouvés · ${detS}`);
  }
  step(
    'laser',
    places.rng ? 'ok' : 'warn',
    places.rng
      ? 'distance laser à l’écran'
      : 'distance laser non vue : tapez-la, ou visez au laser et reprenez la photo',
    `ressemblance : RNG ${n2(places.rng?.note ?? 0)}, MSL ${n2(places.alt?.note ?? 0)}`
  );

  step('read', 'run', 'lecture des valeurs…');
  await seek(S, ['pos', 'dist', 'tilt', 'cap', 'height']);
  lap('places');
  const worker = await engine;
  lap('engine');
  if (stale()) return null;
  const values = await readPlaces(S, Object.keys(places), worker, { stale });
  if (!values) return null;
  out.values = values;
  out.S = S;
  lap('read');
  out.engine = !!worker;
  return out;
}
