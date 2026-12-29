/* Écran vidéo de la radiocommande, recherche d'un libellé ou d'une valeur dans une découpe de la photo (sans DOM, testée
   sous Node) : du calcul seul, qui se fait aussi bien dans la page que dans un fil à part (hud-worker.js). Les découpes à
   prendre, et ce qui en est retenu, sont décidés par hud-find.js.

   Une ligne trouvée : { x0, x1, cy : milieu des chiffres, scale, slope, note } en pixels de la découpe
   (glyphs.readLine). */
import { GH, TOP, parseFormat, withSums, readLine, findShape } from './glyphs.js';
import { FIELDS } from './hud.js';
import { WHITE, GREEN, SCALES, charsOf, readForms, view } from './hud-forms.js';

// ---------- Réglages ----------
export const LH = GH / 2, // hauteur des petits chiffres dans l'image où les libellés sont cherchés
  MH = 28, // et relus de plus près
  MARK_NOTE = 0.55, // ressemblance d'une valeur avec son libellé, au-dessous de laquelle il n'est pas reconnu
  FOUND = 0.62, // valeur trouvée avec son libellé : les autres places ne sont plus essayées
  CLEAR = 0.75; // place assez nette pour s'en tenir à la première préparation de l'image
// préparations où un libellé, puis une valeur, sont cherchés
export const SEEK = [WHITE[0], WHITE[4], WHITE[6]];
const MARKS = 4, // places de libellé essayées
  MARK_SCALES = [0.86, 0.93, 1, 1.07],
  SETTLE = [0.93, 1, 1.07],
  SETTLE_STEP = 0.03,
  same = (p, q) => p.join() === q.join(),
  line = (l) => l && { x0: l.x0, x1: l.x1, cy: l.cy, scale: l.scale, slope: l.slope, note: l.note };

// Places possibles du libellé d'un champ dans la découpe c, vues sur une préparation : [{ n : ressemblance, x, y : milieu
// de la ligne, w, s : taille, prep }]. hd : hauteur des chiffres dans c
function marks({ field, c, hd, prep }, glyphs) {
  const im = withSums(view(c, prep, hd));
  return MARK_SCALES.flatMap((s) => {
    const f = glyphs(prep)(FIELDS[field].mark, hd * s);
    return findShape(im, f, 3).map((p) => ({ n: p.n, x: p.x, y: p.y + hd * s * (TOP + 0.5), w: f.w, s, prep }));
  });
}
/** Places d'un libellé (op 'marks') vues sur toutes les préparations, réunies : les meilleures, séparées. */
export function bestMarks(list, hd) {
  const best = [];
  for (const p of [...list].sort((p, q) => q.n - p.n))
    if (best.every((q) => Math.abs(q.x - p.x) > hd || Math.abs(q.y - p.y) > hd / 2)) best.push(p);
  return best.slice(0, MARKS);
}
/** Libellé d'un champ relu de près dans c (chiffres de MH pixels), sur la préparation qui l'a montré : une ligne, ou
 * null. */
function settle({ field, c, prep }, glyphs) {
  const im = withSums(view(c, prep, MH)),
    o = { glyphOf: glyphs(prep), hd: MH, bare: true },
    states = parseFormat(FIELDS[field].mark),
    far = readLine(im, states, { ...o, scales: SETTLE, slopes: [-0.08, -0.04, 0, 0.04, 0.08], step: 2 });
  return line(
    far &&
      readLine(im, states, {
        ...o,
        y: [far.cy, 1],
        scales: [far.scale - SETTLE_STEP, far.scale, far.scale + SETTLE_STEP],
        slopes: [far.slope - 0.02, far.slope, far.slope + 0.02]
      })
  );
}
/**
 * Valeur d'un champ cherchée dans c, à grands pas puis de près : une ligne, ou null. hd : hauteur des chiffres dans c ;
 * scales, slopes : tailles et pentes essayées à grands pas ; fine : écarts de pente ensuite ; y : milieu de la ligne
 * dans c, déjà connu ; prep : préparation qui a montré le libellé, essayée d'abord.
 */
function spot({ field, c, hd, scales, slopes, fine = 0.02, y, prep: first }, glyphs) {
  const states = parseFormat(FIELDS[field].format),
    preps = FIELDS[field].green ? [GREEN[0], GREEN[1]] : SEEK;
  let best = null;
  for (const prep of first ? [first, ...preps.filter((p) => !same(p, first))] : preps) {
    const im = withSums(view(c, prep, hd)),
      base = { glyphOf: glyphs(prep), hd },
      far =
        y === undefined
          ? readLine(im, states, { ...base, scales, slopes, step: 2 })
          : { cy: y, scale: 1, slope: slopes[0] },
      l =
        far &&
        readLine(im, states, {
          ...base,
          y: [far.cy, 1],
          scales: SCALES.map((m) => m * far.scale),
          slopes: [far.slope - fine, far.slope, far.slope + fine]
        });
    if (l && (!best || l.note > best.note)) best = l;
    if (best && best.note >= (first ? FOUND : CLEAR)) break;
  }
  return line(best);
}

/** Calculs qu'un fil sait faire : nom -> fonction(travail, glyphs). glyphs(préparation) : (texte, hauteur) -> forme. */
export const OPS = { forms: readForms, marks, settle, spot };
/** Formes dont un travail peut avoir besoin : [[texte, hauteur, cernée]]. Une forme en trop ne coûte que son dessin. */
export function shapesFor(op, { field, hd, scales, y, prep }) {
  const F = FIELDS[field],
    cerne = prep?.[1] === 'lined',
    fine = (s) => SCALES.map((m) => m * s),
    [texts, sizes, lined] = {
      forms: () => [charsOf(F.format), SCALES.map((s) => GH * s), [false, true]],
      marks: () => [[F.mark], MARK_SCALES.map((s) => hd * s), [cerne]],
      settle: () => [
        charsOf(F.mark, []),
        SETTLE.flatMap((s) => [s, s - SETTLE_STEP, s + SETTLE_STEP]).map((s) => MH * s),
        [cerne]
      ],
      spot: () => [
        charsOf(F.format),
        (y === undefined ? scales.flatMap((s) => [s, ...fine(s)]) : fine(1)).map((s) => hd * s),
        [false, true]
      ]
    }[op]();
  return texts.flatMap((t) => sizes.flatMap((px) => (F.green ? [false] : lined).map((l) => [t, px, l])));
}
