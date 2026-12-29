/* Écran vidéo de la radiocommande sur une photo, repérage : découpes de la photo, les deux nombres verts
   (sens, inclinaison, échelle), place de chaque valeur. Se sert du canevas ; les calculs sont dans hud.js (repères,
   places, formats) et hud-spots.js (recherche dans une découpe, dans des fils à part : hud-pool.js). La lecture des
   valeurs trouvées est dans hud-read.js.

   S, l'état de la recherche sur une photo : { img : photo réduite, k : son échelle, f : cadre (hud.js), hs : hauteur des
   petits chiffres dans img, places : { champ : place (placed) ou null } }. */
import { rotDimsOf } from './image.js';
import { channel, blobs, centile } from './strokes.js';
import { GREEN, view } from './hud-forms.js';
import { LH, MH, MARK_NOTE, FOUND, SEEK, bestMarks } from './hud-spots.js';
import { run } from './hud-pool.js';
import { glyphOf } from './hud-font.js';
import { GH, parseFormat, withSums, readLine } from './glyphs.js';
import { FIELDS, LINE, SMALL_SPAN, frames, onDigits, refit, turnPlace, windowOf } from './hud.js';

// ---------- Réglages ----------
const FIND_SIDE = 1500, // grand côté de l'image où les repères verts sont cherchés
  PAIR_NOTE = 0.6, // ressemblance moyenne des deux nombres verts, ou du seul visible
  LONE_NOTE = 0.65,
  LABEL_NOTE = 0.5; // ressemblance du libellé seul
// tailles essayées pour un nombre vert, par rapport à sa tache : le halo et l'unité (ALT m) la grandissent
const BIG = [0.7, 0.76, 0.82, 0.88, 0.94, 1, 1.06];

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
 * Milieu d'un nombre vert (field : 'speed' ou 'height') du cadre f dans img, au pixel près : { x, y }, ou null. L'image
 * peut être une autre que celle où f a été mesuré, prise juste après : le nombre est cherché un peu plus loin autour.
 */
export function pinBig(img, f, field) {
  const g = f[field],
    states = parseFormat(FIELDS[field].format),
    read = (x, y, w, h, hd, o) => {
      const k = hd / f.h,
        b = { x: x - w / 2, y: y - h / 2, w, h },
        l = readLine(withSums(view(cut(img, f.angle, b, k), GREEN[0], hd)), states, { glyphOf, hd, ...o(k, h) });
      return l && l.note >= PAIR_NOTE && { x: b.x + (l.x0 + l.x1) / 2 / k, y: b.y + l.cy / k, scale: l.scale };
    },
    far = g && read(g.x, g.y, g.w + 4 * f.h, 4 * f.h, LH * 1.2, () => ({ scales: BIG, step: 2 }));
  return (
    far &&
    read(far.x, far.y, g.w + 1.4 * f.h, 1.9 * f.h, GH * 1.2, (k, h) => ({
      scales: [far.scale],
      y: [(h * k) / 2, 4]
    }))
  );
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
// Ligne l d'une découpe b (échelle k) ramenée au repère droit : { x0, x1, y : milieu de la ligne à mi-longueur, slope,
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
// Places possibles d'un libellé dans la fenêtre b : [{ x, y : milieu de la ligne, w, hs : hauteur des chiffres, prep }]
async function findMark(S, field, b, hd) {
  const k = hd / S.hs,
    c = cut(S.img, S.f.angle, b, k),
    list = await Promise.all(SEEK.map((prep) => run('marks', { field, hd, prep, c })));
  return bestMarks(list.flat(), hd).map((m) => ({
    x: b.x + m.x / k,
    y: b.y + m.y / k,
    w: m.w / k,
    hs: S.hs * m.s,
    prep: m.prep
  }));
}
// Libellé m (findMark) relu de près : sa hauteur, sa ligne et sa pente exactes, sans quoi la suite de la ligne échappe
async function settle(S, field, m) {
  const b = { x: m.x - 0.7 * m.hs, y: m.y - 1.2 * m.hs, w: m.w + 1.4 * m.hs, h: 2.4 * m.hs },
    k = MH / m.hs,
    l = await run('settle', { field, prep: m.prep, c: cut(S.img, S.f.angle, b, k) });
  return l && placed(l, b, k, m.hs);
}
// Valeur cherchée dans b, à grands pas puis de près : sa place (placed), ou null. o : voir hud-spots.js, y dans le
// repère droit
async function spot(S, field, b, hs, o) {
  const hd = o.y === undefined ? LH : MH,
    k = hd / hs,
    l = await run('spot', {
      ...o,
      field,
      hd,
      ...(o.y !== undefined && { y: (o.y - b.y) * k }),
      c: cut(S.img, S.f.angle, b, k)
    });
  return l && l.note >= MARK_NOTE ? placed(l, b, k, hs) : null;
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
/** Place du champ field dans l'image de S, ou null. quick : aux places habituelles seulement. */
export async function locate(S, field, quick) {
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
  const wide = quick && F.usual ? [] : field !== 'rng' || !S.f.fixed || S.places.alt ? [null] : []; // sans MSL, le télémètre est éteint
  for (const win of [...((S.f.fixed && F.usual) || []), ...wide]) {
    const list = await findMark(S, field, windowOf(field, S.f, S.f.loose, win), win ? 1.5 * LH : LH),
      // libellé, puis la valeur à côté de lui
      follow = async (m) => {
        const p = await settle(S, field, m);
        if (!p || p.note < LABEL_NOTE) return null;
        const b = {
            x: p.x0 - F.reach[0] * p.hs,
            y: p.y - 1.5 * p.hs,
            w: p.x1 - p.x0 + (F.reach[0] + F.reach[1]) * p.hs,
            h: 3 * p.hs
          },
          mid = p.y + p.slope * (b.x + b.w / 2 - (p.x0 + p.x1) / 2);
        return spot(S, field, b, p.hs, { y: mid, slopes: [p.slope], prep: m.prep });
      };
    let best = null;
    // la première place est presque toujours la bonne ; sinon, les autres en même temps
    for (const some of [list.slice(0, 1), list.slice(1)])
      for (const l of best?.note >= FOUND ? [] : await Promise.all(some.map(follow))) {
        if (best && best.note >= FOUND) break;
        if (l && (!best || l.note > best.note)) best = l;
      }
    if (best) return best;
  }
  return null;
}
