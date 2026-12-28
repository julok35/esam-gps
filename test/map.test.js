import { test } from 'node:test';
import assert from 'node:assert/strict';
import { groupPins, pinLabel, focusView, bothView, lidarUrl, placeTags } from '../js/map/map-calc.js';
import { demUrl, fillVoids, terrarium, blend, ring, strip } from '../js/map/map3d-calc.js';
import { distM } from '../js/core/parser.js';

test('pastilles proches à l’écran regroupées, éloignées séparées', () => {
  const g = groupPins(
    [
      { x: 0, y: 0 },
      { x: 300, y: 50 },
      { x: 305, y: 52 }
    ],
    26
  );
  assert.deepEqual(
    g.map((x) => x.ids),
    [[0], [1, 2]]
  );
});
test('regroupement non consécutif (retour au même endroit)', () => {
  const g = groupPins(
    [
      { x: 0, y: 0 },
      { x: 200, y: 0 },
      { x: 3, y: 4 }
    ],
    26
  );
  assert.deepEqual(
    g.map((x) => x.ids),
    [[0, 2], [1]]
  );
});
test('étiquette des pastilles regroupées', () => {
  assert.equal(pinLabel([0]), '1');
  assert.equal(pinLabel([1, 2]), '2-3');
  assert.equal(pinLabel([1, 2, 3]), '2-4');
  assert.equal(pinLabel([0, 2]), '1,3');
});

test('lot lu : plusieurs points → centrage sur eux seuls, sans ma position', () => {
  const me = { lat: 45.2, lon: 5.8 };
  assert.deepEqual(
    focusView(
      [
        { lat: 45.1, lon: 5.9 },
        { lat: 45.11, lon: 5.91 }
      ],
      me
    ),
    [
      [45.1, 5.9],
      [45.11, 5.91]
    ]
  );
});
test('lot lu : un seul point → centrage sur lui et moi', () => {
  assert.deepEqual(focusView([{ lat: 45.1, lon: 5.9 }], { lat: 45.2, lon: 5.8 }), [
    [45.1, 5.9],
    [45.2, 5.8]
  ]);
  assert.deepEqual(focusView([{ lat: 45.1, lon: 5.9 }], null), [[45.1, 5.9]]);
});

test('« Les deux » : moi, le point affiché et tous les points, sans doublon', () => {
  const me = { lat: 45.2, lon: 5.8 },
    cur = { lat: 45.1, lon: 5.9 };
  assert.deepEqual(bothView(me, cur, [cur, { lat: 45.11, lon: 5.91 }, { lat: 45.12, lon: 5.92 }]), [
    [45.2, 5.8],
    [45.1, 5.9],
    [45.11, 5.91],
    [45.12, 5.92]
  ]);
  assert.deepEqual(bothView(null, null, [{ lat: 45.1, lon: 5.9 }]), [[45.1, 5.9]]);
  assert.deepEqual(bothView(null, null, []), []);
});

// noms publiés par la Géoplateforme (GetCapabilities) ; la grille PM_0_18 de ces couches s'arrête au zoom 18
test('relief LiDAR HD : couches sol (MNT) et sursol (MNS) de l’IGN, gardées hors ligne comme les autres tuiles', () => {
  for (const k of ['MNT', 'MNS']) {
    const u = lidarUrl(k);
    assert.ok(u.startsWith('https://data.geopf.fr/wmts?'), u);
    assert.ok(u.includes(`LAYER=IGNF_LIDAR-HD_${k}_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW&`), u);
    assert.ok(u.includes('TILEMATRIXSET=PM_0_18&'), u);
  }
});

test('3D : emprise d’une tuile d’altitude, trous comblés, codage relu à l’identique', () => {
  // monde entier en z0 ; en z1, la tuile 1/0 est le quart nord-est
  assert.ok(demUrl('X', 0, 0, 0).includes('BBOX=-20037508.343,-20037508.343,20037508.343,20037508.343&'));
  assert.ok(demUrl('X', 1, 1, 0).includes('BBOX=0.000,0.000,20037508.343,20037508.343&'));
  const N = -99999;
  assert.deepEqual([...fillVoids([1200, N, N], [1, 900, N])], [1200, 900, 900]);
  assert.deepEqual([...fillVoids([1200, N], null)], [1200, 1200], 'jamais de trou à 0 m');
  assert.equal(fillVoids([N, N], null), null);
  const px = terrarium([1009.5, -3, 4808.25]),
    read = (i) => px[i] * 256 + px[i + 1] + px[i + 2] / 256 - 32768;
  assert.deepEqual([read(0), read(4), read(8)], [1009.5, -3, 4808.25]);
});

test('3D : relief fondu dans le fond, transparent ou absent sans effet', () => {
  const base = () => Uint8ClampedArray.from([200, 100, 50, 255]);
  assert.deepEqual([...blend(base(), [0, 0, 0, 0], false, 1)], [200, 100, 50, 255]);
  const full = blend(base(), [0, 0, 0, 255], false, 1),
    half = blend(base(), [0, 0, 0, 255], false, 0.5);
  assert.ok(full[0] < half[0] && half[0] < 200, 'ombre, deux fois moins forte à mi-force');
  assert.deepEqual([...blend(base(), [255, 255, 255, 255], false, 1)].slice(0, 3), [200, 100, 50], 'versant éclairé');
  assert.deepEqual([...blend(base(), [255, 255, 255, 255], true, 1)].slice(0, 3), [255, 255, 255]);
});

test('3D : cercle de précision au bon rayon, fermé', () => {
  const p = { lat: 45.2, lon: 5.6 },
    r = ring(p, 100);
  assert.deepEqual(r[0], r[r.length - 1]);
  for (const [lon, lat] of r) assert.ok(Math.abs(distM(p, { lat, lon }) - 100) < 1);
});

test('étiquettes : à droite, sinon ailleurs autour du point, jamais sur un point, une autre étiquette ou hors carte', () => {
  const box = { left: 0, top: 0, right: 300, bottom: 200 },
    pin = ([x, y]) => ({ left: x - 15, top: y - 15, right: x + 15, bottom: y + 15 }),
    hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
    lay = (pts, busy = []) => {
      const pins = pts.map(pin),
        out = placeTags(
          pins.map((p) => ({ pin: p, w: 100, h: 20 })),
          box,
          [...pins, ...busy]
        );
      out.forEach((r, i) => {
        if (!r) return;
        assert.ok(r.left >= 0 && r.right <= 300 && r.top >= 0 && r.bottom <= 200, 'dans la carte');
        for (const o of [...pins, ...busy, ...out.filter((q, k) => q && k !== i)])
          assert.ok(!hit(r, o), 'rien de couvert');
      });
      return out;
    };
  assert.equal(lay([[50, 100]])[0].left, 70, 'à droite');
  assert.equal(lay([[250, 100]])[0].right, 230, 'bord droit : à gauche');
  assert.equal(
    lay([
      [150, 100],
      [200, 100],
      [100, 100]
    ])[0].top,
    120,
    'un point de chaque côté : dessous'
  );
  assert.ok(
    lay([
      [100, 80],
      [110, 100],
      [120, 120],
      [90, 130]
    ]).every(Boolean),
    'points serrés'
  );
  assert.equal(lay([[150, 100]], [{ left: 0, top: 0, right: 300, bottom: 200 }])[0], null, 'tout est pris');
  assert.equal(lay([[-200, 100]])[0], null, 'point hors de la vue');
});

test('3D : trait en l’air, d’épaisseur constante à l’écran, coupé derrière l’œil', () => {
  // projection simple : x, y divisés par la profondeur z
  const m = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0],
    px = (v) => [(v[0] / v[3]) * 50, (v[1] / v[3]) * 50], // dessin de 100 × 100
    gap = (u, v) => Math.hypot(px(u)[0] - px(v)[0], px(u)[1] - px(v)[1]),
    s = strip(m, [-0.5, 0, 1], [2, 0, 4], 3, 100, 100);
  assert.equal(s.length, 6);
  assert.ok(Math.abs(gap(s[0], s[1]) - 8) < 1e-9, 'près : 2 × 3 px et le bord adouci');
  assert.ok(Math.abs(gap(s[2], s[5]) - 8) < 1e-9, 'loin : pareil');
  assert.deepEqual([s[0][3], s[2][3]], [1, 4], 'profondeur gardée');
  assert.deepEqual(strip(m, [0, 0, -1], [1, 0, -2], 3, 100, 100), [], 'derrière l’œil');
  const half = strip(m, [0, 0, -1], [1, 0, 2], 3, 100, 100);
  assert.ok(half.length === 6 && half.every((v) => v[3] > 0 && v.every(isFinite)), 'à cheval : partie visible seule');
});
