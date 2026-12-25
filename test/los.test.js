import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toGrid,
  fromGrid,
  tilesOf,
  mosaic,
  ground,
  needed,
  survey,
  verdict,
  says,
  OK,
  HID,
  FAR,
  UNK
} from '../js/los.js';

const C = { lat: 45.22129, lon: 5.623978 },
  M = (40075016.68 / (2 ** 15 * 128)) * Math.cos((C.lat * Math.PI) / 180), // mètres par pas de grille
  // point à dx, dy mètres de C (dy vers le sud, comme la grille)
  off = (dx, dy) => {
    const q = toGrid(C);
    return fromGrid({ x: q.x + dx / M, y: q.y + dy / M });
  },
  // terrain f(dx, dy) autour du décollage a et de la zone de rayon r
  land = (a, r, f) => {
    const b = tilesOf(a, C, r),
      q = toGrid(C),
      tiles = Array.from({ length: b.nx * b.ny }, (_, i) =>
        Float32Array.from({ length: 128 * 128 }, (_v, k) => {
          const x = (b.x0 + (i % b.nx)) * 128 + (k % 128) + 0.5,
            y = (b.y0 + Math.floor(i / b.nx)) * 128 + Math.floor(k / 128) + 0.5;
          return f((x - q.x) * M, (y - q.y) * M);
        })
      );
    return mosaic(b, tiles);
  };

test('grille : aller et retour, altitude entre les points', () => {
  const p = fromGrid(toGrid(C));
  assert.ok(Math.abs(p.lat - C.lat) < 1e-9 && Math.abs(p.lon - C.lon) < 1e-9);
  const g = land(C, 300, (x, y) => 1000 + x / 10 - y / 5),
    q = toGrid(off(123, -57));
  assert.ok(Math.abs(ground(g, q.x, q.y) - (1000 + 12.3 + 11.4)) < 0.05);
  assert.ok(isNaN(ground(g, 0, 0)), 'hors du terrain');
});

test('terrain plat ou versant régulier vu d’en bas : toute la zone est en vue', () => {
  const a = off(0, 800);
  for (const f of [() => 1000, (x, y) => 1500 - y / 2]) {
    const v = verdict(survey(land(a, 300, f), a, C, 300), 50);
    assert.equal(v.ok, 1);
    assert.equal(says(v, 50).good, true);
  }
});

test('crête : la hauteur demandée suit le calcul à la main, marge radio comprise', () => {
  // crête de 100 m à 200 m du décollage, point visé à 400 m : la ligne passe à 101,5 m au double, soit environ 200 m
  const a = off(0, 400),
    g = land(a, 100, (x, y) => (Math.abs(y - 200) < 8 ? 1100 : 1000)),
    h = needed(g, toGrid(a), 1001.5, toGrid(C), M),
    fresnel = 0.6 * Math.sqrt(0.125 * 100);
  assert.ok(h > 2 * (98.5 + fresnel) - 2 && h < 2 * (98.5 + fresnel) * 1.05 + 2, `${h}`);
});

test('zone derrière une crête : masquée ; plus haut, en vue ; la hauteur annoncée suffit et pas moins', () => {
  const a = off(0, 1000),
    s = survey(
      land(a, 300, (x, y) => (Math.abs(y - 600) < 15 ? 1030 : 1000)),
      a,
      C,
      300
    ),
    v = verdict(s, 20);
  assert.ok(v.hid > 0.9);
  assert.equal(says(v, 20).good, false);
  assert.ok(v.all > 60 && v.all < 120, `${v.all}`);
  assert.match(says(v, 20).more.join(' '), /à partir de \d+\sm du sol/);
  assert.equal(verdict(s, Math.ceil(v.all)).ok, 1);
  assert.ok(verdict(s, v.all - 1).hid > 0);
});

test('hors de portée : plus de 3 km, ou plus de 1 500 m au-dessus du décollage', () => {
  const far = off(0, 2900),
    v = verdict(
      survey(
        land(far, 300, () => 1000),
        far,
        C,
        300
      ),
      50
    );
  assert.ok(v.far > 0.2 && v.far < 0.9 && v.hid === 0, `${v.far}`);
  assert.equal(says(v, 50).good, false);
  const low = off(0, 2000),
    w = verdict(
      survey(
        land(low, 100, (x, y) => 3000 - 0.8 * y),
        low,
        C,
        100
      ),
      50
    );
  assert.equal(w.far, 1);
  assert.ok(w.map.includes(FAR) && !w.map.includes(OK));
});

test('altitudes manquantes : jamais « toute la zone »', () => {
  const a = off(0, 500),
    part = verdict(
      survey(
        land(a, 200, (x) => (x > 100 ? -99999 : 1000)),
        a,
        C,
        200
      ),
      50
    );
  assert.ok(part.unk > 0 && part.unk < 1 && part.all === null);
  assert.ok(part.map.includes(UNK));
  assert.equal(says(part, 50).good, false);
  const none = verdict(
    survey(
      land(a, 200, () => -99999),
      a,
      C,
      200
    ),
    50
  );
  assert.equal(none.unk, 1);
  assert.match(says(none, 50).head, /impossible à vérifier/);
  // un seul point inconnu sous le décollage suffit
  const q = verdict(
    survey(
      land(a, 200, (x, y) => (y > 480 ? -99999 : 1000)),
      a,
      C,
      200
    ),
    50
  );
  assert.equal(q.unk, 1);
  const rough = says({ ...part, ok: 1, unk: 0 }, 50, true);
  assert.equal(rough.good, false, 'relief approché : jamais validé');
  assert.match(rough.head, /à confirmer/);
  assert.ok(!part.map.includes(HID));
});
