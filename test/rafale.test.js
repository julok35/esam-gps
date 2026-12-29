// Vote entre les images d'une rafale (js/situer/rafale-calc.js) : ce qu'une autre image rattrape, et ce qu'elle ne peut
// pas rendre sûr
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { KEPT, NEED, TAKEN, BUDGET, near, keepSharp, inTime, join, unsettled } from '../js/situer/rafale-calc.js';
import { judge, READ } from '../js/situer/visee-calc.js';

const FAMS = ['thin', 'flat', 'raw', 'lined'],
  // lectures d'un champ sur une image : [[texte, nombre]]
  field = (...l) => ({
    reads: l.flatMap(([v, n]) => Array.from({ length: n }, (_, i) => ({ v, fam: FAMS[i % 4], seen: v }))),
    box: { x: 0.5, y: 0.5, w: 0.1, h: 0.1 },
    px: 18
  }),
  // image où tous les champs se lisent, sauf ceux de over
  FULL = {
    lat: field(["45°13.243'N", 6]),
    lon: field(["05°37.348'E", 6]),
    alt: field(['1354', 6]),
    rng: field(['74.1', 6]),
    cap: field(['159', 6]),
    dist: field(['34', 6]),
    asl: field(['1420.8', 6]),
    tilt: field(['63', 6]),
    height: field(['656.5', 6])
  },
  image = (over) => judge({ ...FULL, ...over }),
  none = field(),
  // valeur d'un champ après une rafale où ses lectures sont celles-ci, image par image
  voted = (f, ...images) => join(images.map((x) => image({ [f]: x })))[f];

test('une seule image : le vote d’une photo seule, inchangé', () => {
  const one = image({ alt: field(['1354', 2]), cap: none }),
    out = join([one]);
  for (const f of READ) assert.deepEqual([out[f].v, out[f].firm, out[f].at], [one[f].v, one[f].firm, 0], f);
  assert.equal(out.lat.firm, true);
  assert.equal(out.alt.firm, false);
  assert.equal(out.cap.v, null);
});

test('des lectures incertaines ne s’additionnent jamais, même toutes d’accord', () => {
  // deux lectures par image, quatre images : huit lectures d'accord, aucune image sûre à elle seule
  const x = voted('alt', ...Array(4).fill(field(['1354', 2])));
  assert.deepEqual([x.v, x.firm, x.sure, x.clash], [1354, false, 0, false]);
});

test('valeur cachée sur la référence : deux autres images sûres la rattrapent, une seule la propose', () => {
  assert.equal(NEED, 2);
  const two = voted('rng', none, field(['74.1', 6]), field(['74.1', 4]));
  assert.deepEqual([two.v, two.firm, two.at, two.sure], [74.1, true, 1, 2]);
  const one = voted('rng', none, field(['74.1', 6]), none, none);
  assert.deepEqual([one.v, one.firm, one.at, one.sure], [74.1, false, 1, 1]);
  // une troisième image incertaine mais du même avis ne fait pas le compte
  assert.equal(voted('rng', none, field(['74.1', 6]), field(['74.1', 2])).firm, false);
});

test('rattrapage : identique au dernier chiffre près, et aucune autre lecture ailleurs, même incertaine', () => {
  // un décimètre d'écart, le drone a pu bouger : pas un désaccord, mais pas une confirmation
  const moved = voted('rng', none, field(['74.1', 6]), field(['74.2', 6]));
  assert.deepEqual([moved.v, moved.firm, moved.clash], [74.1, false, false]);
  // la référence lisait 14,1 une seule fois : elle avait une raison de douter
  const doubt = voted('rng', field(['14.1', 1]), field(['74.1', 6]), field(['74.1', 6]));
  assert.deepEqual([doubt.v, doubt.firm, doubt.clash], [74.1, false, true]);
  assert.equal(voted('rng', none, field(['74.1', 6]), field(['74.1', 6]), field(['14.1', 1])).firm, false);
});

test('valeur sûre sur la référence : elle le reste, sauf si une autre image lit autre chose', () => {
  const sure = field(['1354', 6]);
  for (const other of [none, field(['1354', 6]), field(['1355', 6])]) {
    const x = voted('alt', sure, other);
    assert.deepEqual([x.v, x.firm, x.at], [1354, true, 0]);
  }
  const x = voted('alt', sure, field(['1854', 6]), sure);
  assert.deepEqual([x.v, x.firm, x.clash], [1354, false, true]);
});

test('écart naturel d’une valeur pendant la rafale : le cap passe par 0, la latitude ne prend pas 9 m', () => {
  assert.ok(near('cap', 359, 1));
  assert.ok(!near('cap', 350, 1));
  assert.ok(near('lat', 45 + 13.243 / 60, 45 + 13.244 / 60));
  assert.ok(!near('lat', 45 + 13.243 / 60, 45 + 13.248 / 60));
  assert.ok(!near('rng', 74.1, 14.1));
});

test('image qui n’a pas relu un champ : ni accord ni désaccord ; valeur prise sur une seule image', () => {
  const second = image({ lat: field(["45°13.243'N", 6]) });
  delete second.alt;
  const out = join([image({ alt: field(['1354', 6]), lat: none }), second]);
  assert.deepEqual([out.alt.firm, out.alt.at], [true, 0]);
  assert.deepEqual([out.lat.v !== null, out.lat.firm, out.lat.at, out.lat.reads.length], [true, false, 1, 6]);
});

test('ce qui reste à lire : ce qui n’est pas sûr, sans insister sur un désaccord', () => {
  const v = join([
    image({ cap: none, rng: field(['74.1', 6]), alt: field(['1354', 2]) }),
    image({ cap: none, rng: field(['14.1', 6]), alt: field(['1354', 2]) })
  ]);
  assert.deepEqual(unsettled(v), ['alt', 'cap']);
  assert.deepEqual(unsettled(join([image()])), []);
});

test('images gardées : les plus nettes, la plus nette d’abord ; le temps décide du nombre lu', () => {
  let list = [];
  const gone = [];
  for (const sharp of [0.4, 0.7, 0.5, 0.9, 0.3, 0.6]) {
    const r = keepSharp(list, { sharp });
    list = r.list;
    gone.push(...r.out.map((x) => x.sharp));
  }
  assert.deepEqual(
    list.map((x) => x.sharp),
    [0.9, 0.7, 0.6, 0.5]
  );
  assert.deepEqual(gone, [0.3, 0.4]);
  assert.ok(KEPT <= TAKEN);
  assert.ok(inTime(BUDGET - 1000, 900));
  assert.ok(!inTime(BUDGET - 1000, 1100));
});
