import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channel, centile, extreme, thin, prepare, blobs } from '../js/photo/strokes.js';

// Image w x h d'un fond uni, avec des rectangles clairs [x, y, largeur, hauteur, valeur]
const image = (w, h, ground, ...rects) => {
  const a = new Float32Array(w * h).fill(ground);
  for (const [x, y, rw, rh, v] of rects)
    for (let j = y; j < y + rh; j++) for (let i = x; i < x + rw; i++) a[j * w + i] = v;
  return { a, w, h };
};

test('couleurs : le vert des chiffres se détache d’un feuillage, d’un turquoise et du blanc', () => {
  const px = [
      [40, 230, 70], // chiffre
      [110, 140, 60], // feuillage
      [40, 220, 200], // turquoise
      [250, 250, 250] // blanc
    ],
    rgba = Uint8ClampedArray.from(px.flatMap((p) => [...p, 255])),
    [digit, ...others] = channel(rgba, 4, 1, 'green').a;
  for (const v of others) assert.ok(digit > 3 * v, `${digit} contre ${v}`);
  assert.deepEqual([...channel(rgba, 4, 1, 'white').a], [40, 60, 40, 250]);
  assert.deepEqual([...channel(rgba, 4, 1, 'lime').a], [190, 30, 180, 0]);
});

test('centile et extrêmes', () => {
  const a = Float32Array.from({ length: 101 }, (_, i) => 100 - i);
  assert.equal(centile(a, 0), 0);
  assert.equal(centile(a, 0.5), 50);
  assert.equal(centile(a, 1), 100);
  const one = image(5, 5, 0, [2, 2, 1, 1, 9]);
  assert.equal(extreme(one.a, 5, 5, 1, false).filter((v) => v === 9).length, 9);
  assert.equal(Math.max(...extreme(one.a, 5, 5, 1, true)), 0);
});

test('traits fins : un trait reste, une grande plage claire s’efface', () => {
  const im = image(80, 40, 20, [10, 5, 4, 28, 200], [40, 0, 40, 40, 200]),
    t = thin(im, 28);
  assert.equal(t[20 * 80 + 12], 180);
  assert.equal(t[20 * 80 + 60], 0);
});

test('préparations : un trait pâle ressort dans chaque famille, valeurs de 0 à 255', () => {
  const im = image(120, 40, 100, [20, 6, 4, 28, 130], [80, 6, 4, 28, 240]);
  for (const kind of ['raw', 'flat', 'lined', 'thin']) {
    const p = prepare(im, kind, 28),
      at = (x) => p.a[20 * 120 + x];
    assert.ok(Math.min(...p.a) >= 0 && Math.max(...p.a) <= 255, kind);
    assert.ok(at(21) > at(50) + 20, `${kind} : ${at(21)} contre ${at(50)}`);
  }
  // 'thin' : le trait pâle pèse autant que le trait vif
  const p = prepare(im, 'thin', 28);
  assert.ok(p.a[20 * 120 + 21] > 0.8 * p.a[20 * 120 + 81]);
});

test('taches : d’un seul tenant, poussières écartées', () => {
  const im = image(40, 20, 0, [2, 3, 5, 10, 90], [20, 4, 6, 6, 90], [35, 2, 2, 2, 90]);
  assert.deepEqual(blobs(im, 50), [
    { x: 2, y: 3, w: 5, h: 10, n: 50 },
    { x: 20, y: 4, w: 6, h: 6, n: 36 }
  ]);
});
