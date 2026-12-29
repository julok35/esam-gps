/* Écran vidéo de la radiocommande, lecture d'une valeur par ses formes (sans DOM, testée sous Node) : préparations de
   l'image essayées, lecture de chacune, chiffres confirmés d'une préparation à l'autre. Du calcul seul, sur une découpe
   déjà prise dans la photo : il se fait aussi bien dans la page que dans un fil à part (hud-worker.js, hud-pool.js). */
import { channel, prepare } from './strokes.js';
import { GH, parseFormat, withSums, readLine, confirm } from './glyphs.js';
import { FIELDS, valuesOf } from './hud.js';

// Préparations lues : [couleur, famille (strokes.prepare)]
export const WHITE = [
    ['gray', 'thin'],
    ['gray', 'flat'],
    ['g', 'raw'],
    ['white', 'thin'],
    ['white', 'flat'],
    ['white', 'raw'],
    ['gray', 'lined'],
    ['white', 'lined']
  ],
  GREEN = [
    ['lime', 'raw'],
    ['g', 'flat'],
    ['lime', 'thin'],
    ['g', 'thin'],
    ['lime', 'flat'],
    ['g', 'raw']
  ];
/** Préparations d'un champ. */
export const prepsOf = (field) => (FIELDS[field].green ? GREEN : WHITE);
/** Découpe { rgba, w, h } préparée ; hd : hauteur des chiffres. */
export const view = (c, [color, kind], hd) => prepare(channel(c.rgba, c.w, c.h, color), kind, hd);

export const SCALES = [0.96, 1, 1.04]; // tailles essayées autour de celle du repérage
/** Nom d'une forme : caractère, hauteur, cernée de noir ou non. */
export const shapeKey = (text, px, lined) => `${text}|${px.toFixed(2)}|${lined ? 1 : 0}`;
/** Caractères d'un format (glyphs.parseFormat), plus ceux de more : les chiffres, que readLine cherche toujours. */
export const charsOf = (format, more = [...'0123456789']) => [
  ...new Set([...parseFormat(format).flatMap((s) => s.set), ...more])
];

/**
 * Une valeur lue par ses formes. o : { field, c : découpe { rgba, w, h } où les chiffres font GH pixels, px : leur
 * hauteur sur la photo, drift : écart en hauteur admis avec le milieu de la découpe (2 pixels par défaut) }.
 * glyphs(préparation) : (caractère, hauteur) -> forme.
 * Retour : { champ : { reads : [{ v : texte, ou null si la lecture ne vote pas, fam, by, prep, seen, note, low, margin,
 * force }], at : [début, fin] des chiffres de la lecture la plus ressemblante, dans la découpe } }.
 */
export function readForms({ field, c, px, drift = 2 }, glyphs) {
  const states = parseFormat(FIELDS[field].format),
    out = {};
  // place et taille ajustées sur les deux premières préparations ; les suivantes lisent là où c'était le plus net
  let at = null;
  for (const [i, prep] of prepsOf(field).entries()) {
    const im = withSums(view(c, prep, GH)),
      base = channel(c.rgba, c.w, c.h, prep[0]),
      wide =
        i < 2 ? { scales: SCALES, y: [im.h / 2, drift] } : { scales: [at?.scale ?? 1], y: [at?.cy ?? im.h / 2, 1] },
      l = readLine(im, states, { glyphOf: glyphs(prep), base, ...wide });
    if (l && i < 2 && (!at || l.note > at.note)) at = l;
    for (const v of l ? valuesOf(field, l.chars) : []) {
      const s = (out[v.field] = out[v.field] || { reads: [], forms: [], at: null, top: 0 }),
        a = v.chars[0],
        z = v.chars[v.chars.length - 1],
        nums = v.chars.filter((x) => /\d/.test(x.c)),
        read = {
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
      if (!s.at || read.note > s.top) {
        s.top = read.note;
        s.at = [a.x, z.x + z.w];
      }
    }
  }
  for (const [name, { reads, forms, at }] of Object.entries(out)) {
    const ok = confirm(forms, px);
    forms.forEach((f, i) => (f.read.v = ok[i] ? f.read.seen : null));
    out[name] = { reads, at };
  }
  return out;
}
