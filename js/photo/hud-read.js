/* Lecture de l'écran vidéo de la radiocommande sur une photo : étapes, refus, valeurs lues plusieurs fois. Le repérage
   (sens, place des valeurs) est dans hud-find.js, les calculs dans hud.js, glyphs.js et strokes.js.

   Rend des lectures brutes : chaque valeur est lue par ses formes sur plusieurs préparations de l'image, puis par
   Tesseract sur les mêmes découpes. Le vote et la confiance sont dans situer/visee-calc.js, l'entrée dans
   situer/visee.js. Chaque étape a deux textes, comme dans pipeline.js : msg (mots du terrain), det (mesures). */
import { rotateCanvas, rotDimsOf, grayOf } from './image.js';
import { sharpness } from './enhance.js';
import { getWorker } from './reader.js';
import { channel } from './strokes.js';
import { GH, parseFormat, withSums, readLine, confirm, denied } from './glyphs.js';
import { FIELDS, SMALL, valuesOf, looseValues } from './hud.js';
import {
  CLEAR,
  FOUND,
  MARK_NOTE,
  WHITE,
  GREEN,
  loadFont,
  glyphs,
  view,
  shrink,
  cut,
  findFrames,
  scaled,
  tune,
  locate
} from './hud-find.js';
const never = () => false,
  noop = () => {},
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

// ---------- Lectures ----------
// Une valeur, à la place p : lue par ses formes sur chaque préparation, puis par Tesseract. Retour : { champ : { reads :
// [{ v : texte ou null (lecture qui ne vote pas), fam, by : 'formes' | 'tesseract', prep, seen : texte vu, et pour les
// formes note, low, margin, force : ressemblance moyenne et pires chiffres }], box, px : hauteur sur la photo } }
async function readAt(S, field, p, engine) {
  const F = FIELDS[field],
    states = parseFormat(F.format),
    preps = F.green ? GREEN : WHITE,
    pad = 1.3 * p.hs,
    b = { x: p.x0 - pad, y: p.y - p.hs, w: p.x1 - p.x0 + 2 * pad, h: 2 * p.hs, deg: p.deg },
    k = GH / p.hs,
    out = {},
    slot = (name) => (out[name] = out[name] || { reads: [], forms: [], box: null, px: p.hs / S.k });
  const c = cut(S.img, S.f.angle, b, k);
  // place et taille ajustées sur les deux premières préparations ; les suivantes lisent là où c'était le plus net
  let at = null;
  for (const [i, prep] of preps.entries()) {
    const im = withSums(view(c, prep, GH)),
      base = channel(c.rgba, c.w, c.h, prep[0]),
      wide =
        i < 2
          ? { scales: [0.96, 1, 1.04], y: [im.h / 2, 2] }
          : { scales: [at?.scale ?? 1], y: [at?.cy ?? im.h / 2, 1] },
      l = readLine(im, states, { glyphOf: glyphs(prep), base, ...wide });
    if (l && i < 2 && (!at || l.note > at.note)) at = l;
    for (const v of l ? valuesOf(field, l.chars) : []) {
      const s = slot(v.field),
        a = v.chars[0],
        z = v.chars[v.chars.length - 1],
        nums = v.chars.filter((x) => /\d/.test(x.c));
      const read = {
        v: null,
        fam: prep[1],
        by: 'formes',
        prep: prep.join(' '),
        seen: v.text,
        note: v.chars.reduce((t, x) => t + x.n, 0) / v.chars.length,
        low: Math.min(...nums.map((x) => x.n)),
        margin: Math.min(...nums.map((x) => x.m)),
        force: Math.min(...nums.map((x) => x.s))
      };
      s.reads.push(read);
      // le signe de la nacelle, lu ou non, ne compte pas
      s.forms.push({
        text: v.text.replace('-', ''),
        fam: read.fam,
        chars: v.chars.filter((x) => x.c !== '-'),
        rest: v.rest,
        edge: l.edge,
        read
      });
      // cadre de la valeur : celui de la lecture la plus ressemblante
      if (!s.top || read.note > s.top) {
        s.top = read.note;
        s.box = {
          x: b.x + a.x / k - 0.3 * p.hs,
          w: (z.x + z.w - a.x) / k + 0.6 * p.hs,
          y: p.y - 0.95 * p.hs,
          h: 1.9 * p.hs
        };
      }
    }
  }
  for (const { forms } of Object.values(out)) {
    const ok = confirm(forms, p.hs / S.k);
    forms.forEach((f, i) => (f.read.v = ok[i] ? f.read.seen : null));
  }
  if (engine) {
    const big = cut(S.img, S.f.angle, b, TH / p.hs);
    await engine.setParameters({ tessedit_pageseg_mode: '7' });
    for (const prep of preps.slice(0, TESS)) {
      const r = await engine.recognize(toCanvas(view(big, prep, TH)), {}, { text: true });
      for (const v of looseValues(field, r.data.text || ''))
        slot(v.field).reads.push({ v: v.text, fam: 'tesseract', by: 'tesseract', seen: v.text, prep: prep.join(' ') });
    }
    // deux moyens indépendants qui se contredisent : pas de valeur sûre
    for (const { reads } of Object.values(out)) {
      const other = reads.filter((r) => r.by === 'tesseract').map((r) => r.seen);
      for (const r of reads) if (r.by === 'formes' && denied(r.seen.replace('-', ''), other)) r.v = null;
    }
  }
  return out;
}

/**
 * Photo de l'écran vidéo lue. orig : canevas de la photo telle que prise (image.loadCanvas). o : { stale(),
 * onStep(étape, état, texte, mesures) }, étapes 'level' (sens et redressement), 'sharp', 'laser', 'read'.
 * Retour : null si la photo a changé entre-temps ; sinon { fail : null ou { id, msg, det }, turn : quart de tour
 * appliqué (0, 90, 180, 270), angle : rotation totale en degrés, img : la photo droite, values : { rng, alt, lat, lon,
 * asl, dist, tilt, cap, height : { reads : [{ v, fam, by, seen }], box : { x, y, w, h } en fractions de img, px } },
 * times (ms) }. Une valeur absente de values n'a pas été trouvée sur la photo.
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
    },
    // laisse la page s'afficher entre deux calculs
    breathe = () => new Promise((r) => setTimeout(r, 0));

  step('level', 'run', 'recherche de l’écran sur la photo…');
  const engine = Promise.race([getWorker(ENGINE), new Promise((r) => setTimeout(r, ENGINE_WAIT, null))]).catch(
    () => null
  );
  if (!(await loadFont())) return fail('font', 'level', 'police Roboto Condensed non chargée');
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
    for (const m of ['alt', 'asl']) s.places[m] = locate(s, m);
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
  for (const m of ['alt', 'asl'])
    if ((S.places[m]?.note ?? 0) < (lone ? FOUND : m === 'alt' ? CLEAR : MARK_NOTE))
      S.places[m] = locate(S, m) || S.places[m];
  tune(S);
  if (S.score || !lone) S.places.rng = locate(S, 'rng');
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
  for (const m of ['pos', 'dist', 'tilt', 'cap', 'height']) places[m] = locate(S, m);
  lap('places');
  const worker = await engine;
  lap('engine');
  if (stale()) return null;
  for (const [name, p] of Object.entries(places)) {
    if (p) Object.assign(out.values, await readAt(S, name, p, worker));
    if (stale()) return null;
    await breathe();
  }
  const size = rotDimsOf(S.img, f.angle);
  for (const v of Object.values(out.values)) {
    delete v.top;
    delete v.forms;
    if (v.box) v.box = { x: v.box.x / size.w, y: v.box.y / size.h, w: v.box.w / size.w, h: v.box.h / size.h };
  }
  lap('read');
  out.engine = !!worker;
  return out;
}
