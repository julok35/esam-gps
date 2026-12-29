import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FIELDS,
  turnedSize,
  turnPoint,
  turnPlace,
  frames,
  onDigits,
  windowOf,
  refit,
  follow,
  valuesOf,
  looseValues
} from '../js/photo/hud.js';

const near = (a, b, tol = 0.01, what = '') => assert.ok(Math.abs(a - b) <= tol, `${what} ${a} au lieu de ${b}`),
  chars = (t) => [...t].map((c) => ({ c, n: 0.9 }));

// Écran droit de 1500 x 850 : nombre vert de n chiffres de 40 pixels de haut, centré en (cx, cy)
const W = 1500,
  H = 850,
  number = (cx, cy, n = 4) =>
    Array.from({ length: n }, (_, i) => ({ x: cx + (i - (n - 1) / 2) * 24 - 10, y: cy - 20, w: 20, h: 40, n: 400 })),
  SPEED = [500, 600],
  HEIGHT = [920, 600],
  // les mêmes taches sur la photo prise tournée : deg remet la photo droite
  taken = (list, deg) => {
    const T = turnedSize(W, H, -deg);
    return {
      w: T.w,
      h: T.h,
      list: list.map((b) => {
        const p = turnPoint({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, W, H, -deg),
          [w, h] = Math.round(deg / 90) % 2 ? [b.h, b.w] : [b.w, b.h];
        return { x: p.x - w / 2, y: p.y - h / 2, w, h, n: b.n };
      })
    };
  };

test('point suivi quand la photo tourne : quart de tour, aller et retour', () => {
  assert.deepEqual(
    Object.values(turnPoint({ x: 10, y: 20 }, 200, 100, 90)).map((v) => Math.round(v)),
    [80, 10]
  );
  const p = turnPlace(turnPlace({ x: 33, y: 71 }, 300, 200, 0, 12), 300, 200, 12, 0);
  near(p.x, 33);
  near(p.y, 71);
});

test('cadre : les deux nombres verts, dans chaque sens et photo penchée', () => {
  for (const deg of [0, 90, 180, 270, 6, 266]) {
    const p = taken([...number(...SPEED, 3), ...number(...HEIGHT)], deg),
      f = frames(p.list, p.w, p.h).pairs.find((x) => x.turn === (Math.round(deg / 90) * 90) % 360);
    assert.ok(f, `${deg}° : pas de cadre`);
    near(((f.angle - deg + 540) % 360) - 180, 0, 0.5, `${deg}° : angle`);
    near(f.span, 420, 3, `${deg}° : écart`);
    assert.ok(f.speed.x < f.height.x);
  }
});

test('cadre : un seul nombre vert donne deux cadres supposés, deux nombres trop loin pas de paire', () => {
  const { pairs, singles } = frames(number(...SPEED), W, H),
    here = singles.filter((f) => f.turn === 0);
  assert.equal(pairs.length, 0);
  assert.deepEqual(
    here.map((f) => [!!f.speed, !!f.height]),
    [
      [true, false],
      [false, true]
    ]
  );
  near(here[0].mid.x - here[1].mid.x, here[0].span, 0.5);
  assert.equal(frames([...number(100, 600), ...number(1400, 600)], W, H).pairs.length, 0);
  assert.deepEqual(frames([], W, H), { pairs: [], singles: [] });
});

test('cadre ramené sur les chiffres lus, sans l’unité que le halo leur colle', () => {
  const f = frames([...number(...SPEED), ...number(...HEIGHT)], W, H).pairs.find((x) => x.turn === 0),
    g = onDigits(f, { x: 490, w: 60 }, { x: 900, w: 80 });
  near(g.span, 410);
  near(g.mid.x, 695);
});

test('cadre recalé sur les libellés : inclinaison, échelle, champs plus justes ensuite', () => {
  const f = frames([...number(...SPEED), ...number(...HEIGHT)], W, H).pairs.find((x) => x.turn === 0),
    at = (x, y) => ({ x: f.mid.x + x * f.span, y: f.mid.y + y * f.span }),
    // libellés d'un écran photographié penché de 3 degrés autour du milieu des deux nombres
    lean = (x, y) => {
      const a = (3 * Math.PI) / 180;
      return at(x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a));
    },
    msl = lean(-1.815, -0.443),
    asl = lean(0.745, 0.119),
    [s, h] = [lean(-0.5, 0), lean(0.5, 0)],
    tilted = { ...f, speed: { ...f.speed, ...s }, height: { ...f.height, ...h } },
    g = refit(tilted, { alt: { x0: msl.x, x1: 0, y: msl.y }, asl: { x0: 0, x1: asl.x, y: asl.y } }, W, H);
  near(g.angle, f.angle - 3, 0.05, 'angle');
  near(g.span, f.span, 1, 'écart');
  near(g.speed.y, g.height.y, 0.5, 'ligne des nombres verts');
  assert.equal(g.fixed, true);
  assert.equal(refit(f, { alt: null, asl: null }, W, H), f, 'sans libellé, rien ne change');
  assert.ok(windowOf('dist', g, false).w < windowOf('dist', f, false).w);
  assert.ok(windowOf('dist', f, true).w > windowOf('dist', f, false).w, 'cadre supposé : fenêtre élargie');
});

test('lecture par les formes vers valeurs : libellé et unité à part, coordonnées une par une', () => {
  const v = (field, t) => valuesOf(field, chars(t)).map((x) => [x.field, x.text]);
  assert.deepEqual(v('rng', 'RNG74.1m'), [['rng', '74.1']]);
  assert.deepEqual(v('asl', '1420,8ASL'), [['asl', '1420.8']]);
  assert.deepEqual(v('tilt', '-63°'), [['tilt', '-63']]);
  assert.equal(
    valuesOf('alt', chars('MSL1354m'))[0]
      .rest.map((c) => c.c)
      .join(''),
    'MSLm'
  );
  assert.deepEqual(v('pos', "45°13.243'N,5°37.348'E"), [
    ['lat', "45°13.243'N"],
    ['lon', "5°37.348'E"]
  ]);
  // la longitude prise pour la première ligne ne devient pas une latitude
  assert.deepEqual(v('pos', "10°59.589'E,5°37.348'E"), [['lon', "5°37.348'E"]]);
  assert.deepEqual(v('pos', "45°13.243'"), []);
});

test('texte de Tesseract vers valeurs : le format exact, ou rien', () => {
  const v = (field, t) => looseValues(field, t).map((x) => x.text);
  assert.deepEqual(v('rng', 'RNG 74.1 m\n'), ['74.1']);
  assert.deepEqual(v('rng', 'RNG 741 m'), []);
  assert.deepEqual(v('alt', 'MSL 1354 m'), ['1354']);
  assert.deepEqual(v('alt', 'MSL 652.6 m'), ['652.6']);
  assert.deepEqual(v('asl', '0683.4 ASL'), ['0683.4']);
  assert.deepEqual(v('asl', '683.4 ASL'), [], 'l’ASL a toujours quatre chiffres : il en manque un');
  assert.deepEqual(v('cap', '159'), ['159']);
  assert.deepEqual(v('cap', '59'), []);
  assert.deepEqual(v('dist', '34 m'), ['34']);
  assert.deepEqual(v('tilt', '—63°'), ['63']);
  assert.deepEqual(v('height', '0317.7'), ['0317.7']);
  assert.deepEqual(looseValues('pos', "45°13.243' N, 5°37.348' E"), [
    { field: 'lat', text: "45°13.243'N" },
    { field: 'lon', text: "5°37.348'E" }
  ]);
  assert.deepEqual(looseValues('pos', 'illisible'), []);
});

test('chaque champ cherché a un format, et une fenêtre sauf les deux nombres verts', () => {
  for (const [name, F] of Object.entries(FIELDS)) {
    assert.ok(F.format, name);
    assert.equal(!F.win, ['speed', 'height'].includes(name), name);
    if (F.near) assert.ok(F.near[0] >= F.win[0] && F.near[1] <= F.win[1], `${name} : fenêtre juste plus large`);
  }
});

test('image suivante : cadre et places suivent le téléphone qui a bougé, tourné, avancé un peu', () => {
  const deg = (a) => (a * Math.PI) / 180,
    f = {
      turn: 0,
      angle: 2,
      h: 42,
      span: 420,
      mid: { x: 700, y: 600 },
      speed: { x: 490, y: 600, w: 90 },
      height: { x: 910, y: 600, w: 120 }
    },
    places = { alt: { x0: 100, x1: 220, y: 420, hs: 18, deg: 0.5, note: 0.8 }, rng: null },
    // mouvement : tour de 1,5° autour d'un point, agrandi de 2 %, déplacé
    go = (p) => ({
      x: 40 + 1.02 * (p.x * Math.cos(deg(1.5)) - p.y * Math.sin(deg(1.5))),
      y: -25 + 1.02 * (p.x * Math.sin(deg(1.5)) + p.y * Math.cos(deg(1.5)))
    }),
    pts = [f.speed, f.height].map((p) => ({ from: p, to: go(p) })),
    m = follow(f, places, pts, W, H);
  assert.ok(Math.abs(m.f.angle - 0.5) < 1e-6, 'la photo se redresse d’autant moins');
  assert.ok(Math.abs(m.f.span - 420 * 1.02) < 1e-6);
  assert.ok(Math.abs(m.places.alt.hs - 18 * 1.02) < 1e-6);
  assert.equal(m.places.rng, null);
  // même point de la nouvelle image, retrouvé dans l'ancien repère
  const old = turnPlace({ x: (m.places.alt.x0 + m.places.alt.x1) / 2, y: m.places.alt.y }, W, H, m.f.angle, f.angle),
    want = go({ x: 160, y: 420 });
  assert.ok(Math.hypot(old.x - want.x, old.y - want.y) < 1e-6);
  assert.ok(Math.abs(m.f.speed.y - m.f.height.y) < 1e-6, 'les deux nombres verts restent sur une ligne');

  // un seul repère : déplacement simple ; aucun, ou un trop grand mouvement : image écartée
  const one = follow(f, places, [{ from: f.speed, to: { x: 500, y: 590 } }], W, H);
  assert.deepEqual([one.f.angle, one.places.alt.x0, one.places.alt.y], [2, 110, 410]);
  assert.equal(follow(f, places, [], W, H), null);
  assert.equal(
    follow(f, places, [pts[0], { from: f.height, to: { x: pts[0].to.x + 420, y: pts[0].to.y + 90 } }], W, H),
    null
  );
});
