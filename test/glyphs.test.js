import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  GH,
  CELL,
  TOP,
  SOUND,
  parseFormat,
  toGlyph,
  withSums,
  readLine,
  findShape,
  confirm,
  denied
} from '../js/photo/glyphs.js';

// ---------- Une police de 5 x 7 points, à la place de celle de l'écran (il faut un canevas pour la dessiner) ----------
const FONT = {
  0: '01110 10001 10011 10101 11001 10001 01110',
  1: '00100 01100 00100 00100 00100 00100 01110',
  2: '01110 10001 00001 00110 01000 10000 11111',
  3: '11110 00001 00001 01110 00001 00001 11110',
  4: '00010 00110 01010 10010 11111 00010 00010',
  5: '11111 10000 11110 00001 00001 10001 01110',
  6: '00110 01000 10000 11110 10001 10001 01110',
  7: '11111 00001 00010 00100 01000 01000 01000',
  8: '01110 10001 10001 01110 10001 10001 01110',
  9: '01110 10001 10001 01111 00001 00010 01100',
  '.': '0 0 0 0 0 1 1',
  M: '10001 11011 10101 10101 10001 10001 10001',
  S: '01111 10000 10000 01110 00001 00001 11110',
  L: '10000 10000 10000 10000 10000 10000 11111',
  m: '00000 00000 11010 10101 10101 10101 10101'
};
// Dessin d'un caractère, chiffres de px pixels de haut : { a, w, h }
const draw = (c, px) => {
    const rows = FONT[c].split(' '),
      u = px / 7,
      w = Math.round((rows[0].length + 1) * u),
      h = Math.round(px * CELL),
      a = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const r = Math.floor((y - TOP * px) / u),
          k = Math.floor((x - u / 2) / u);
        if (rows[r]?.[k] === '1') a[y * w + x] = 255;
      }
    return { a, w, h };
  },
  shapes = new Map(),
  glyphOf = (c, px) => {
    const key = `${c}${px}`;
    if (!shapes.has(key)) {
      const d = draw(c, px);
      shapes.set(key, toGlyph(d.a, d.w, d.h));
    }
    return shapes.get(key);
  },
  // Texte écrit sur un fond gris, au milieu d'une image de 40 pixels de marge ; espace : un demi-chiffre
  written = (text, level = 220, ground = 40) => {
    const D = [...text].map((c) => (c === ' ' ? { w: GH / 2 } : draw(c, GH))),
      w = D.reduce((s, d) => s + d.w, 80),
      h = 60,
      a = new Float32Array(w * h).fill(ground);
    let x0 = 40;
    for (const d of D) {
      if (d.a)
        for (let y = 0; y < d.h; y++)
          for (let x = 0; x < d.w; x++) if (d.a[y * d.w + x]) a[(y + 12) * w + x0 + x] = level;
      x0 += d.w;
    }
    return withSums({ a, w, h });
  },
  read = (im, format, o) => readLine(im, parseFormat(format), { glyphOf, scales: [1], ...o });

test('format : chiffres, caractère parmi, facultatif', () => {
  const f = parseFormat('-?##[.,]#');
  assert.deepEqual(
    f.map((s) => [s.set.length, s.opt]),
    [
      [1, true],
      [10, false],
      [10, false],
      [2, false],
      [10, false]
    ]
  );
  const gaps = parseFormat('M #').map((s) => s.gap);
  assert.ok(gaps[1] > gaps[0], 'une espace admet un blanc plus large');
});

test('forme uniforme ou texte : une forme est ramenée à une énergie de 1', () => {
  const f = glyphOf('8', GH);
  assert.ok(f.w > 10 && f.h === Math.round(GH * CELL));
});

test('ligne lue : libellé, chiffres facultatifs, décimale', () => {
  const l = read(written('MSL 1354 m'), 'MSL ##?#?#?[.]?#? m');
  assert.equal(l.text, 'MSL1354m');
  assert.ok(l.note > 0.9, `ressemblance ${l.note}`);
  assert.equal(read(written('MSL 85 m'), 'MSL ##?#?#?[.]?#? m').text, 'MSL85m');
  assert.equal(read(written('MSL 652.6 m'), 'MSL ##?#?#?[.]?#? m').text, 'MSL652.6m');
});

test('ligne lue : place du texte, et force des chiffres', () => {
  const im = written('159'),
    l = read(im, '###', { base: im });
  assert.ok(Math.abs(l.x0 - 40) <= 2 && Math.abs(l.cy - (12 + GH * (TOP + 0.5))) <= 2, `${l.x0} ${l.cy}`);
  for (const c of l.chars) assert.ok(c.s > 0.8, `force de ${c.c} : ${c.s}`);
});

test('ligne lue : un chiffre oublié au bord se voit', () => {
  const im = written('1354');
  assert.ok(read(im, '###').edge > SOUND.edge);
  assert.ok(read(im, '####').edge < SOUND.edge);
});

test('ligne lue : l’écart se mesure entre les chiffres que le format permet', () => {
  const im = written('041'),
    m = (format) => read(im, format).chars[0].m;
  assert.equal(read(im, '[0123]##').text, '041');
  assert.ok(m('[0123]##') > m('###'), `${m('[0123]##')} contre ${m('###')}`);
});

test('ligne lue : rien sur un fond uni', () => {
  assert.equal(read(withSums({ a: new Float32Array(200 * 60).fill(90), w: 200, h: 60 }), '###'), null);
});

test('forme cherchée dans une image', () => {
  const [p] = findShape(written('4 8 1'), glyphOf('8', GH), 3);
  assert.ok(p.n > 0.8 && Math.abs(p.x - 78) <= 4 && Math.abs(p.y - 12) <= 2, JSON.stringify(p));
});

// ---------- Lectures qui se confirment ----------
// Une lecture : text, famille, écarts de ses chiffres (0,1 par défaut), et ce qui change
const one = (text, fam, margins = [], over = {}) => ({
    text,
    fam,
    rest: [],
    edge: 0,
    chars: [...text].map((c, i) => ({ c, n: 0.8, m: margins[i] ?? 0.1, s: 1 })),
    ...over
  }),
  same = (text, over) => ['raw', 'flat', 'thin', 'raw'].map((f) => one(text, f, [], over)),
  firm = (reads, px) => confirm(reads, px).filter(Boolean).length;

test('confirmation : quatre lectures nettes de trois familles', () => {
  assert.equal(firm(same('1354')), 4);
  assert.equal(firm(same('1354').slice(0, 2)), 0, 'deux lectures ne suffisent pas');
  assert.equal(firm(['raw', 'raw', 'raw', 'raw'].map((f) => one('1354', f))), 0, 'une seule famille non plus');
});

test('confirmation : chaque chiffre doit être net, pas forcément dans les mêmes lectures', () => {
  const fams = ['raw', 'flat', 'thin', 'raw'];
  // chaque lecture hésite sur un chiffre différent
  assert.equal(
    firm(
      fams.map((f, i) =>
        one(
          '1354',
          f,
          [0, 1, 2, 3].map((k) => (k === i ? 0 : 0.1))
        )
      )
    ),
    4
  );
  // toutes hésitent sur le même
  assert.equal(firm(fams.map((f) => one('1354', f, [0.1, 0.1, 0, 0.1]))), 0);
});

test('confirmation : une autre lecture presque aussi fréquente, ou un nombre plus long, écarte la valeur', () => {
  assert.equal(firm([...same('1354'), one('1854', 'flat')]), 4, 'une voix contre quatre');
  assert.equal(firm([...same('1354'), one('1854', 'flat'), one('1854', 'thin')]), 0);
  assert.equal(firm([...same('6'), one('61', 'thin')]), 0, 'le 1 caché par une goutte est vu une fois');
  // un chiffre différent, mais à égalité avec un autre, ne contredit rien
  assert.equal(firm([...same('1354'), ...[1, 2].map(() => one('1854', 'flat', [0.1, 0.01]))]), 4);
});

test('confirmation : libellé abîmé, bord douteux, chiffres trop petits', () => {
  assert.equal(firm(same('1354', { rest: [{ c: 'L', n: 0.3 }] })), 0);
  assert.equal(firm(same('1354', { edge: 0.7 })), 0);
  const close = ['raw', 'flat', 'thin'].map((f) => one('1354', f, [0.04, 0.1, 0.1, 0.1]));
  assert.equal(firm(close, 20), 3);
  assert.equal(firm(close, 10), 0);
});

test('démenti : deux lectures contraires de plus que d’accords', () => {
  assert.equal(denied('1354', []), false);
  assert.equal(denied('1354', ['1854']), false);
  assert.equal(denied('1354', ['1854', '1354', '1854']), false);
  assert.equal(denied('1354', ['1854', '1854']), true);
});
