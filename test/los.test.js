import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  toGrid,
  fromGrid,
  tilesOf,
  mosaic,
  ground,
  sight,
  obstacles,
  section,
  saysCut,
  saysLine,
  openSide,
  cutSvg,
  survey,
  verdict,
  says,
  OK,
  HID,
  FAR,
  UNK
} from '../js/map/los-calc.js';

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
    h = sight(g, toGrid(a), 1001.5, toGrid(C), M).need,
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

test('obstacles : la crête est trouvée à sa place, deux buttes séparées en font deux', () => {
  const a = off(0, 1000),
    ridge = land(a, 300, (x, y) => (Math.abs(y - 600) < 15 ? 1060 : 1000)),
    s = survey(ridge, a, C, 300),
    v = verdict(s, 20),
    all = obstacles(ridge, s, v.map);
  assert.equal(all.length, 1);
  assert.ok(Math.abs(all[0].share - v.hid) < 1e-9);
  const q = toGrid(C);
  assert.ok(Math.abs((all[0].y - q.y) * M - 600) < 25, 'sur la crête');
  assert.ok(Math.abs(all[0].z - 1060) < 5);
  // butte de l'ouest plus large que celle de l'est : elle masque davantage, elle vient en premier
  const two = land(a, 300, (x, y) =>
      Math.abs(y - 600) < 15 && (Math.abs(x + 90) < 60 || Math.abs(x - 110) < 25) ? 1100 : 1000
    ),
    s2 = survey(two, a, C, 300),
    o2 = obstacles(two, s2, verdict(s2, 20).map);
  assert.equal(o2.length, 2);
  assert.ok(o2[0].x < q.x && o2[1].x > q.x && o2[0].share > o2[1].share);
  // rien de masqué : aucun obstacle
  const flat = land(a, 300, () => 1000),
    s3 = survey(flat, a, C, 300);
  assert.deepEqual(obstacles(flat, s3, verdict(s3, 50).map), []);
});

test('coupe : distance de l’obstacle, dépassement et hauteur à prendre ; frôlement dit autrement', () => {
  const a = off(0, 1000),
    g = land(a, 300, (x, y) => (Math.abs(y - 600) < 15 ? 1060 : 1000)),
    u = section(g, a, C, 20);
  assert.equal(u.hid, true);
  assert.ok(Math.abs(u.by.d - 400) < 25, `${u.by.d}`);
  // à 400 m sur 1 000, la ligne de 1 001,5 à 1 020 m est à 1 009 m environ : 51 m sous la crête
  assert.ok(Math.abs(u.by.over - 51) < 2, `${u.by.over}`);
  assert.match(
    saysCut(u, 20)[0],
    /^Masqué ici : à \d+ m du décollage, le terrain \(1\s060 m\) dépasse la ligne de vue de 5\d m/
  );
  assert.ok(u.stop < 0.4 && u.stop > 0.35, 'ligne coupée au pied de la crête');
  assert.match(saysCut(u, 20)[1], /décollez ailleurs/);
  assert.match(cutSvg(u), /cut-no/);
  const up = section(g, a, C, Math.ceil(u.need));
  assert.equal(up.hid, false);
  assert.equal(up.stop, 1);
  assert.match(saysCut(up, 160)[0], /^Vue directe ici/);
  assert.doesNotMatch(cutSvg(up), /cut-no|obstacle/);
  const graze = section(g, a, C, u.need - 1);
  assert.ok(graze.hid && graze.by.over < 0);
  assert.match(saysCut(graze, 140)[0], /trop près de la ligne de vue pour la radio/);
  assert.equal(
    section(
      land(a, 300, (x, y) => (y < 0 ? -99999 : 1000)),
      a,
      off(0, -100),
      50
    ),
    null
  );
});

test('coupe : hauteur conseillée quand elle reste raisonnable', () => {
  const a = off(0, 1000),
    u = section(
      land(a, 300, (x, y) => (Math.abs(y - 600) < 15 ? 1030 : 1000)),
      a,
      C,
      20
    );
  assert.match(saysCut(u, 20)[1], new RegExp(`^Vue directe à partir de ${Math.ceil(u.need / 5) * 5}\\sm du sol`));
});

test('ligne droite entre deux points : dite en une phrase, vue depuis le côté le plus bas', () => {
  const a = off(0, 1000),
    line = (f, h) => saysLine('Moi', 'A', section(land(a, 300, f), a, C, h), h),
    ridge = (x, y) => (Math.abs(y - 600) < 15 ? 1060 : 1000);
  assert.match(
    line(() => 1000, 50),
    /^De Moi à A, drone à 50\sm du sol : ligne dégagée \(relief seul\)\.$/
  );
  assert.match(line(ridge, 20), /ligne coupée par le relief à (39|40|41)\d\sm \(relief seul\)/);
  // ligne vers le nord ; terrain qui descend vers l'est : regard depuis l'est, donc vers l'ouest ; et l'inverse
  assert.ok(
    Math.abs(
      openSide(
        land(a, 600, (x) => 1000 - x / 2),
        a,
        C
      ) - 270
    ) < 1
  );
  assert.ok(
    Math.abs(
      openSide(
        land(a, 600, (x) => 1000 + x / 2),
        a,
        C
      ) - 90
    ) < 1
  );
});
