/* Écran vidéo de la radiocommande sur une photo, repérage : formes dessinées dans la police de l'appli, découpes de la
   photo, les deux nombres verts (sens, inclinaison, échelle), place de chaque valeur. Se sert du canevas ; les calculs
   sont dans hud.js (repères, places, formats), glyphs.js (comparaison de formes) et strokes.js (préparations de
   l'image). La lecture des valeurs trouvées est dans hud-read.js.

   S, l'état de la recherche sur une photo : { img : photo réduite, k : son échelle, f : cadre (hud.js), hs : hauteur des
   petits chiffres dans img, places : { champ : place (placed) ou null } }. */
import { rotDimsOf } from './image.js';
import { channel, prepare, blobs, centile } from './strokes.js';
import { GH, CELL, TOP, parseFormat, toGlyph, withSums, readLine, findShape } from './glyphs.js';
import { FIELDS, LINE, SMALL_SPAN, frames, onDigits, refit, turnPlace, windowOf } from './hud.js';

// ---------- Réglages ----------
const FIND_SIDE = 1500, // grand côté de l'image où les repères verts sont cherchés
  LH = GH / 2, // hauteur des petits chiffres dans l'image où les libellés sont cherchés
  MH = 28, // et relus de plus près
  PAIR_NOTE = 0.6, // ressemblance moyenne des deux nombres verts, ou du seul visible
  LONE_NOTE = 0.65,
  MARKS = 4, // places de libellé essayées
  LABEL_NOTE = 0.5; // ressemblance du libellé seul
export const MARK_NOTE = 0.55, // ressemblance d'une valeur avec son libellé, au-dessous de laquelle il n'est pas reconnu
  FOUND = 0.62, // valeur trouvée avec son libellé : les autres places ne sont plus essayées
  CLEAR = 0.75; // place assez nette pour s'en tenir à la première préparation de l'image
// tailles essayées pour un nombre vert, par rapport à sa tache : le halo et l'unité (ALT m) la grandissent
const BIG = [0.7, 0.76, 0.82, 0.88, 0.94, 1, 1.06];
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

// ---------- Police et formes ----------
const FONT = "'Roboto Condensed'",
  CAP = 0.711, // hauteur d'un chiffre ou d'une capitale, en corps de police
  shapes = new Map();
/** Police des formes chargée ? Sans elle, le navigateur dessinerait dans une autre, sans le dire. */
export async function loadFont() {
  try {
    const faces = await document.fonts.load(`700 40px ${FONT}`, '0123456789');
    return faces.length > 0 && faces.every((f) => f.status === 'loaded');
  } catch (e) {
    return false;
  }
}
// Forme d'un caractère ou d'un libellé entier, chiffres de px pixels de haut ; lined : cerné de noir sur fond clair, comme
// l'incrustation paraît sur de la neige ou une image infrarouge claire
function glyphOf(text, px, lined) {
  const key = `${text}|${px.toFixed(2)}|${lined ? 1 : 0}`;
  if (shapes.has(key)) return shapes.get(key);
  const c = document.createElement('canvas'),
    g = c.getContext('2d', { willReadFrequently: true }),
    font = `700 ${px / CAP}px ${FONT}`;
  g.font = font;
  c.width = Math.max(3, Math.round(g.measureText(text).width));
  c.height = Math.round(px * CELL);
  g.font = font;
  if (lined) {
    g.fillStyle = '#aaa';
    g.fillRect(0, 0, c.width, c.height);
    g.lineWidth = 0.22 * px;
    g.lineJoin = 'round';
    g.strokeText(text, 0, px * (1 + TOP));
    g.fillStyle = '#fff';
  }
  g.fillText(text, 0, px * (1 + TOP));
  const d = g.getImageData(0, 0, c.width, c.height).data,
    a = new Float32Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = lined ? d[i * 4] : d[i * 4 + 3];
  const f = toGlyph(a, c.width, c.height, Math.round(px / 11));
  shapes.set(key, f);
  return f;
}

// ---------- Découpes ----------
// Copie réduite par moitiés : pas de pixels sautés, quel que soit le navigateur
export function shrink(img, k) {
  let c = img;
  while (k < 1) {
    const s = Math.max(0.5, k),
      n = document.createElement('canvas');
    n.width = Math.max(1, Math.round(c.width * s));
    n.height = Math.max(1, Math.round(c.height * s));
    const g = n.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, 0, 0, n.width, n.height);
    c = n;
    k /= s;
    if (k > 0.99) break;
  }
  return c;
}
// Morceau b { x, y, w, h (pixels du repère droit), deg : penché de deg degrés } de img tournée de angle, agrandi k fois,
// pris directement dans img : l'image n'est rééchantillonnée qu'une fois
export function cut(img, angle, b, k) {
  const c = document.createElement('canvas'),
    r = rotDimsOf(img, angle);
  c.width = Math.max(8, Math.round(b.w * k));
  c.height = Math.max(8, Math.round(b.h * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2);
  g.scale(k, k);
  g.rotate((-(b.deg || 0) * Math.PI) / 180);
  g.translate(r.w / 2 - b.x - b.w / 2, r.h / 2 - b.y - b.h / 2);
  g.rotate((angle * Math.PI) / 180);
  g.drawImage(img, -img.width / 2, -img.height / 2);
  return { rgba: g.getImageData(0, 0, c.width, c.height).data, w: c.width, h: c.height };
}
export const glyphs = ([, kind]) => (kind === 'lined' ? (t, px) => glyphOf(t, px, true) : glyphOf);
export const view = (cutout, [color, kind], hd) => prepare(channel(cutout.rgba, cutout.w, cutout.h, color), kind, hd);
// ---------- Repères verts : sens, inclinaison, échelle ----------
// Nombre vert du cadre f (field : 'speed' ou 'height') : { x, w : place des chiffres lus, sans l'unité que le halo leur
// colle parfois, note } ou null. Lu petit, dans un cadre un peu plus large que lui
function readBig(img, f, field) {
  const g = f[field],
    hd = LH * 1.2,
    k = hd / f.h,
    b = { x: g.x - g.w / 2 - 0.7 * f.h, y: g.y - 0.95 * f.h, w: g.w + 1.4 * f.h, h: 1.9 * f.h },
    l = readLine(withSums(view(cut(img, f.angle, b, k), GREEN[0], LH)), parseFormat(FIELDS[field].format), {
      glyphOf,
      hd,
      scales: BIG,
      slopes: f.speed && f.height ? [0] : [-0.05, 0, 0.05]
    });
  return l && { x: b.x + (l.x0 + l.x1) / 2 / k, w: (l.x1 - l.x0) / k, note: l.note };
}
/**
 * Repères verts de la photo, dans ses quatre sens. Retour : { pairs, singles } (hud.frames), réduits aux cadres dont les
 * nombres se lisent, note : ressemblance ; k : échelle de l'image où ils sont mesurés.
 */
export function findFrames(orig) {
  const k = Math.min(1, FIND_SIDE / Math.max(orig.width, orig.height)),
    img = shrink(orig, k),
    all = cut(img, 0, { x: 0, y: 0, w: img.width, h: img.height }, 1),
    green = channel(all.rgba, all.w, all.h, 'green'),
    top = centile(green.a, 0.998);
  // le seuil suit la photo ; second essai plus bas : chiffres pâlis, ou végétation d'un vert plus vif qu'eux
  const F = [Math.max(40, 0.5 * top), Math.max(30, 0.28 * top)].map((t) =>
    frames(blobs(green, t), img.width, img.height)
  );
  for (const { pairs } of F) {
    const ok = [];
    for (const f of pairs.slice(0, 12)) {
      const s = readBig(img, f, 'speed'),
        h = s && s.note >= PAIR_NOTE && readBig(img, f, 'height');
      if (h && h.note >= PAIR_NOTE) ok.push({ ...onDigits(f, s, h), note: (s.note + h.note) / 2 });
    }
    if (ok.length) return { img, k, list: [ok.sort((a, b) => b.note - a.note)[0]] };
  }
  for (const { singles } of F) {
    const lone = [];
    for (const f of singles.slice(0, 24)) {
      const s = f.speed && readBig(img, f, 'speed'),
        l = f.speed ? s : readBig(img, f, 'height');
      if (l && l.note >= LONE_NOTE) lone.push({ ...onDigits(f, s, !s && l), note: l.note, loose: true });
    }
    if (lone.length) return { img, k, list: lone.sort((a, b) => b.note - a.note).slice(0, 4) };
  }
  return { img, k, list: [] };
}
// Cadre f mesuré dans une image, ramené à la même image à l'échelle k
export function scaled(f, k) {
  const p = (q) => q && { x: q.x * k, y: q.y * k, w: q.w * k };
  return { ...f, h: f.h * k, span: f.span * k, mid: p({ ...f.mid, w: 0 }), speed: p(f.speed), height: p(f.height) };
}

// ---------- Place de chaque valeur ----------
// Places possibles d'un libellé dans la fenêtre b : [{ x, y : milieu de la ligne, w, hs : hauteur des chiffres, n }]
function findMark(S, field, b, hd = LH) {
  const F = FIELDS[field],
    k = hd / S.hs,
    c = cut(S.img, S.f.angle, b, k),
    out = [];
  for (const prep of [WHITE[0], WHITE[4], WHITE[6]]) {
    const im = withSums(view(c, prep, hd));
    for (const s of [0.86, 0.93, 1, 1.07]) {
      const f = glyphs(prep)(F.mark, hd * s);
      for (const p of findShape(im, f, 3))
        out.push({
          n: p.n,
          x: b.x + p.x / k,
          y: b.y + (p.y + hd * s * (TOP + 0.5)) / k,
          w: f.w / k,
          hs: S.hs * s,
          prep
        });
    }
  }
  const best = [];
  for (const p of out.sort((p, q) => q.n - p.n))
    if (best.every((q) => Math.abs(q.x - p.x) > S.hs || Math.abs(q.y - p.y) > S.hs / 2)) best.push(p);
  return best.slice(0, MARKS);
}
// Lecture l d'une découpe b (échelle k) ramenée au repère droit : { x0, x1, y : milieu de la ligne à mi-longueur, slope,
// deg : pente, hs : hauteur des chiffres, note }
function placed(l, b, k, hs) {
  const mx = (l.x0 + l.x1) / 2;
  return {
    x0: b.x + l.x0 / k,
    x1: b.x + l.x1 / k,
    y: b.y + (l.cy + l.slope * (mx - (b.w * k) / 2)) / k,
    slope: l.slope,
    deg: (Math.atan(l.slope) * 180) / Math.PI,
    hs: hs * l.scale,
    note: l.note
  };
}
// Libellé m (findMark) relu de près : sa hauteur, sa ligne et sa pente exactes, sans quoi la suite de la ligne échappe
function settle(S, text, m) {
  const b = { x: m.x - 0.7 * m.hs, y: m.y - 1.2 * m.hs, w: m.w + 1.4 * m.hs, h: 2.4 * m.hs },
    k = MH / m.hs,
    im = withSums(view(cut(S.img, S.f.angle, b, k), m.prep, MH)),
    o = { glyphOf: glyphs(m.prep), hd: MH, bare: true },
    states = parseFormat(text),
    far = readLine(im, states, { ...o, scales: [0.93, 1, 1.07], slopes: [-0.08, -0.04, 0, 0.04, 0.08], step: 2 }),
    l =
      far &&
      readLine(im, states, {
        ...o,
        y: [far.cy, 1],
        scales: [far.scale - 0.03, far.scale, far.scale + 0.03],
        slopes: [far.slope - 0.02, far.slope, far.slope + 0.02]
      });
  return l && placed(l, b, k, m.hs);
}
// Valeur cherchée dans b, à grands pas puis de près : sa place (placed), ou null. o : { scales, slopes : tailles et
// pentes essayées à grands pas, fine : [écarts de pente] ensuite, y : hauteur de la ligne déjà connue }
function spot(S, field, b, hs, o) {
  const hd = o.y === undefined ? LH : MH,
    k = hd / hs,
    c = cut(S.img, S.f.angle, b, k),
    states = parseFormat(FIELDS[field].format),
    fine = o.fine || 0.02;
  let best = null;
  const preps = FIELDS[field].green ? [GREEN[0], GREEN[1]] : [WHITE[0], WHITE[4], WHITE[6]];
  // celle qui a montré le libellé d'abord
  for (const prep of o.prep ? [o.prep, ...preps.filter((p) => p !== o.prep)] : preps) {
    const im = withSums(view(c, prep, hd)),
      base = { glyphOf: glyphs(prep), hd },
      far =
        o.y === undefined
          ? readLine(im, states, { ...base, scales: o.scales, slopes: o.slopes, step: 2 })
          : { cy: (o.y - b.y) * k, scale: 1, slope: o.slopes[0] },
      l =
        far &&
        readLine(im, states, {
          ...base,
          y: [far.cy, 1],
          scales: [0.96, 1, 1.04].map((m) => m * far.scale),
          slopes: [far.slope - fine, far.slope, far.slope + fine]
        });
    if (l && (!best || l.note > best.note)) best = l;
    if (best && best.note >= (o.prep ? FOUND : CLEAR)) break;
  }
  return best && best.note >= MARK_NOTE ? placed(best, b, k, hs) : null;
}
// Place p trouvée quand la photo était tournée de old degrés, dans le repère droit d'aujourd'hui
function replace(S, p, old) {
  const { width: w, height: h } = S.img,
    a = turnPlace({ x: p.x0, y: p.y }, w, h, old, S.f.angle),
    z = turnPlace({ x: p.x1, y: p.y }, w, h, old, S.f.angle);
  return { ...p, x0: a.x, x1: z.x, y: (a.y + z.y) / 2, deg: p.deg + S.f.angle - old };
}
// Cadre recalé sur les libellés déjà trouvés
export function tune(S) {
  const { angle } = S.f;
  S.f = refit(S.f, S.places, S.img.width, S.img.height);
  if (S.f.fixed) S.hs = SMALL_SPAN * S.f.span;
  for (const m of ['alt', 'asl']) if (S.places[m]) S.places[m] = replace(S, S.places[m], angle);
}
export function locate(S, field) {
  const F = FIELDS[field],
    hs = S.hs;
  if (!F.win) {
    const g = S.f[field],
      H = S.f.h;
    if (!g) return null;
    return spot(S, field, { x: g.x - g.w / 2 - 0.7 * H, y: g.y - 0.95 * H, w: g.w + 1.4 * H, h: 1.9 * H }, H, {
      scales: BIG,
      slopes: [0]
    });
  }
  // coordonnées : la ligne sous l'altitude du point visé
  if (field === 'pos') {
    const a = S.places.alt;
    if (!a) return null;
    const y = a.y + LINE * S.f.span;
    return spot(S, field, { x: a.x0 - 1.5 * hs, y: y - 1.5 * hs, w: 19 * hs, h: 3 * hs }, a.hs, {
      scales: [0.95, 1.03],
      slopes: [-0.045, -0.015, 0.015, 0.045],
      fine: 0.01
    });
  }
  if (!F.mark) return spot(S, field, windowOf(field, S.f, S.f.loose), hs, { scales: [0.92, 1.02, 1.13], slopes: [0] });
  // aux places habituelles d'abord (cherché de plus près), puis dans toute la fenêtre
  const wide = field !== 'rng' || !S.f.fixed || S.places.alt ? [null] : []; // sans MSL, le télémètre est éteint
  for (const win of [...((S.f.fixed && F.usual) || []), ...wide]) {
    let best = null;
    for (const m of findMark(S, field, windowOf(field, S.f, S.f.loose, win), win ? 1.5 * LH : LH)) {
      const p = settle(S, F.mark, m);
      if (!p || p.note < LABEL_NOTE) continue;
      const b = {
          x: p.x0 - F.reach[0] * p.hs,
          y: p.y - 1.5 * p.hs,
          w: p.x1 - p.x0 + (F.reach[0] + F.reach[1]) * p.hs,
          h: 3 * p.hs
        },
        mid = p.y + p.slope * (b.x + b.w / 2 - (p.x0 + p.x1) / 2),
        l = spot(S, field, b, p.hs, { y: mid, slopes: [p.slope], prep: m.prep });
      if (l && (!best || l.note > best.note)) best = l;
      if (best && best.note >= FOUND) break;
    }
    if (best) return best;
  }
  return null;
}
