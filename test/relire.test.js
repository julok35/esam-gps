// Écran Situer, relecture d'une photo : état des valeurs, molettes, pavé, découpe, point validé.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { announce } from '../js/situer/situer-calc.js';
import { newFiche, withPoint } from '../js/situer/saisie-calc.js';
import { photoChecks } from '../js/situer/visee-calc.js';
import {
  ROWS,
  textFor,
  reviewOf,
  reviewAgain,
  askedRows,
  confirmRow,
  setRow,
  skipRow,
  stateOf,
  pending,
  reviewedPoint,
  clashes,
  wheelCells,
  fromWheels,
  newTyping,
  extraKey,
  typeKey,
  typedValue,
  checkTyping,
  typedText,
  cropRect
} from '../js/situer/relire-calc.js';

const NOW = 1_800_000_000_000,
  dm = (d, m) => d + m / 60,
  // exemple réel, toutes valeurs lues
  V = { lat: dm(45, 13.243), lon: dm(5, 37.348), alt: 1354, cap: 159, dist: 34, rng: 74.1, asl: 1420.8, tilt: 63 },
  // valeurs votées ; weak : lues sans certitude ; over : autres valeurs (null : non lue)
  read = (over = {}, weak = []) =>
    Object.fromEntries(
      Object.entries({ ...V, ...over }).map(([f, v]) => [f, { v, firm: v !== null && !weak.includes(f), box: null }])
    ),
  open = (over, weak) => reviewOf('sec', read(over, weak), NOW),
  states = (r) => Object.fromEntries(r.order.map((f) => [f, stateOf(r, f)])),
  type = (f, keys, deg) => [...keys].reduce((x, k) => typeKey(x, k === '<' ? 'back' : k), newTyping(f, deg)),
  wheels = (f, v) =>
    wheelCells(f, v)
      .map((c) => c.ch)
      .join('');

test('valeurs écrites comme sur l’écran vidéo', () => {
  for (const [f, v, t] of [
    ['lat', V.lat, "45°13.243' N"],
    ['lon', V.lon, "05°37.348' E"],
    ['lon', -dm(1, 5.04), "01°05.040' W"],
    ['lat', 44.99999999, "45°00.000' N"],
    ['alt', 1354, '1354'],
    ['alt', 471.1, '471,1'],
    ['rng', 3, '3'],
    ['rng', 74.1, '74,1'],
    ['rng', 80, '80,0'],
    ['cap', 41, '041'],
    ['dist', 34, '34'],
    ['asl', 1420, '1420,0'],
    ['asl', 622.7, '0622,7'],
    ['tilt', 1, '1'],
    ['rng', null, '']
  ])
    assert.equal(textFor(f, v), t, `${f} ${v}`);
});

test('tout est lu et se recoupe : rien à régler, le point est prêt', () => {
  const r = open();
  assert.deepEqual(new Set(Object.values(states(r))), new Set(['ok']));
  assert.deepEqual(pending(r), []);
  const { rng, asl, tilt, ...rest } = V;
  assert.deepEqual(reviewedPoint(r), {
    ...rest,
    t: NOW,
    read: true,
    photo: { rng, asl, tilt, doubt: [], seen: [] }
  });
  assert.deepEqual(clashes(r), []);
});

test('porte fermée tant qu’une valeur reste à comparer ou à taper ; ce qui reste à faire vient d’abord', () => {
  let r = open({ cap: null }, ['lon']);
  assert.deepEqual(r.order.slice(0, 2), ['lon', 'cap']);
  assert.deepEqual([stateOf(r, 'lon'), stateOf(r, 'cap')], ['compare', 'type']);
  assert.equal(reviewedPoint(r), null);
  assert.equal(confirmRow(r, 'cap'), r, 'une valeur absente ne se confirme pas');
  r = confirmRow(r, 'lon');
  assert.deepEqual([stateOf(r, 'lon'), pending(r), reviewedPoint(r)], ['seen', ['cap'], null]);
  const order = r.order;
  r = setRow(r, 'cap', 159);
  assert.deepEqual([stateOf(r, 'cap'), r.order], ['typed', order], 'une ligne réglée ne change pas de place');
  // latitude pas comparée : seul le cap l'est tout entier
  assert.deepEqual(reviewedPoint(r).photo.seen, ['cap']);
  assert.deepEqual(reviewedPoint(confirmRow(r, 'lat')).photo.seen, ['pos', 'cap']);
});

test('valeur corrigée, laissée telle quelle, tapée puis corrigée', () => {
  const r = open({}, ['alt']);
  assert.equal(stateOf(setRow(r, 'alt', 1355), 'alt'), 'fix');
  assert.equal(stateOf(setRow(r, 'alt', 1354), 'alt'), 'seen', 'molettes refermées sur la même valeur');
  assert.equal(setRow(r, 'alt', null), r);
  const t = setRow(setRow(open({ rng: null }), 'rng', 74), 'rng', 74.1);
  assert.deepEqual([stateOf(t, 'rng'), t.rows.rng.v], ['typed', 74.1]);
  assert.equal(r.rows.alt.by, '', 'la relecture reçue ne change pas');
});

test('altitude bien lue que les autres valeurs ne confirment pas : à comparer, une fois celles-ci réglées', () => {
  let r = open({ asl: null });
  assert.equal(stateOf(r, 'alt'), 'ok', 'pas encore : l’altitude du drone reste à taper');
  assert.equal(stateOf(setRow(r, 'asl', 1420.8), 'alt'), 'ok');
  r = skipRow(r, 'asl');
  assert.deepEqual([stateOf(r, 'asl'), pending(r)], ['none', ['alt']]);
  const p = reviewedPoint(confirmRow(r, 'alt'));
  assert.deepEqual([p.photo.asl, p.photo.seen], [null, ['alt']]);
  assert.deepEqual(photoChecks({ how: 'coord', sec: p }), []);
  assert.equal(skipRow(r, 'rng'), r, 'la distance laser est obligatoire');
  assert.deepEqual(pending(open({ rng: 90 })), ['alt']);
});

test('valeurs qui ne vont pas ensemble, laser tout près : dit avant de valider', () => {
  assert.match(clashes(confirmRow(open({ rng: 90 }), 'alt'))[0], /ne se recoupent pas/);
  assert.match(clashes(confirmRow(open({ rng: 3 }), 'alt'))[0], /3 m sur la photo/);
  assert.deepEqual(clashes(open({}, ['alt'])), [], 'pas tant qu’il reste une valeur à régler');
});

test('point de la fiche comparé à nouveau : les champs demandés seulement, l’heure et le reste gardés', () => {
  const p = reviewedPoint(confirmRow(skipRow(open({ tilt: null }), 'tilt'), 'alt'));
  let r = reviewAgain('sec', p, askedRows({ id: 'eye', fields: ['pos'] }, p));
  assert.deepEqual(pending(r), ['lat', 'lon']);
  assert.equal(stateOf(r, 'tilt'), 'none');
  r = confirmRow(setRow(r, 'lat', dm(45, 13.244)), 'lon');
  const q = reviewedPoint(r);
  assert.deepEqual([q.t, q.lat, q.photo.seen], [NOW, dm(45, 13.244), ['alt', 'pos']]);
  assert.equal(pending(reviewAgain('sec', p)).length, 7, 'sans champ demandé : toutes, sauf la nacelle pas visible');
});

test('lignes à montrer pour chaque contrôle', () => {
  const p = (over, photo) => {
      const q = reviewedPoint(open());
      return { ...q, ...over, photo: { ...q.photo, ...photo } };
    },
    of = (id, q) => askedRows({ id }, q);
  assert.deepEqual(of('near', p()), ['rng']);
  assert.deepEqual(of('cross', p()), ['lat', 'lon', 'cap', 'dist']);
  assert.deepEqual(of('triangle', p({ alt: 1854 })), ['alt', 'asl']);
  assert.deepEqual(of('triangle', p({}, { rng: 174.1 })), ['rng']);
  assert.deepEqual(of('triangle', p({}, { rng: 174.1, tilt: null })), ['alt', 'dist', 'rng', 'asl']);
  assert.deepEqual(of('triangle', p({ alt: 1417, dist: 80 }, { rng: 80.1, tilt: 30 })), ['alt', 'asl', 'tilt']);
  assert.deepEqual(of('read', p()), Object.keys(ROWS));
});

test('molettes : un chiffre par molette, et retour à la même valeur', () => {
  assert.deepEqual(
    [
      ['lat', V.lat],
      ['alt', 1354],
      ['alt', 471.1],
      ['rng', 3],
      ['cap', 41],
      ['dist', 34],
      ['asl', 622.7],
      ['tilt', 1]
    ].map(([f, v]) => wheels(f, v)),
    ["45°13.243' N", '1354,0', '0471,1', '0003,0', '041', '0034', '0622,7', '01']
  );
  for (const [f, v] of [
    ...Object.entries(V),
    ['alt', 471.1],
    ['rng', 3],
    ['rng', 80],
    ['asl', 1420],
    ['lon', -dm(1, 5)]
  ])
    assert.equal(textFor(f, fromWheels(f, wheels(f, v))), textFor(f, v), `${f} ${v}`);
  for (let m = 0; m < 60000; m += 7) {
    const v = 45 + m / 60000;
    assert.equal(textFor('lat', fromWheels('lat', wheels('lat', v))), textFor('lat', v));
  }
  // la lettre de la longitude tourne, celle de la latitude non
  assert.deepEqual([wheelCells('lon', V.lon).at(-1).opts, wheelCells('lat', V.lat).at(-1).opts], ['EW', null]);
  assert.equal(fromWheels('lon', "01°05.040' W"), -dm(1, 5.04));
  for (const [f, t] of [
    ['lat', "45°73.243' N"],
    ['lat', "95°13.243' N"],
    ['cap', '360'],
    ['alt', '0000,0'],
    ['alt', '5000,0'],
    ['rng', '0002,0'],
    ['dist', '1201'],
    ['tilt', '91']
  ])
    assert.equal(fromWheels(f, t), null, `${f} ${t}`);
});

test('pavé : chaque format, degrés préremplis, lettre de la longitude', () => {
  for (const [f, keys, v] of [
    ['rng', '330,7', 330.7],
    ['rng', '3', 3],
    ['rng', '3,', 3],
    ['cap', '041', 41],
    ['cap', '41', 41],
    ['alt', '1354', 1354],
    ['alt', '471,1', 471.1],
    ['asl', '1585,4', 1585.4],
    ['dist', '158', 158],
    ['tilt', '61', 61],
    ['lat', '4513243', V.lat]
  ]) {
    const x = checkTyping(type(f, keys));
    assert.deepEqual([x.err, typedValue(x)], ['', v], `${f} ${keys}`);
  }
  assert.equal(typedValue(type('lon', '37348', { lonD: '5', lonH: 'E' })), V.lon);
  const west = type('lon', '05040', { lonD: '1', lonH: 'E' });
  assert.deepEqual([typedValue(west), typedValue(typeKey(west, 'EW'))], [dm(1, 5.04), -dm(1, 5.04)]);
  assert.equal(newTyping('lon', { lonD: '1', lonH: 'O' }).h, 'W');
  assert.deepEqual([newTyping('lat', { latD: '45' }).s, newTyping('lat', { latD: '' }).s], ['45', '']);
  assert.deepEqual(['lat', 'lon', 'rng', 'cap'].map(extraKey), ['', 'EW', ',', '']);
  assert.deepEqual(typedText(type('lat', '45132')), { head: '45°13.2', tail: "––'", end: 'N' });
  assert.deepEqual(typedText(type('lat', '45')), { head: '45', tail: "°––.–––'", end: 'N' });
  assert.deepEqual(typedText(type('rng', '')), { head: '', tail: '–', end: 'm' });
});

test('pavé : ce qui cloche est dit, rien n’est pris d’une valeur incomplète ou impossible', () => {
  for (const [f, keys] of [
    ['rng', ''],
    ['rng', '330'], // virgule oubliée : « 330,7 » ne deviendrait pas 3307
    ['rng', '1300,0'],
    ['rng', '2'],
    ['asl', '1585'],
    ['alt', '0'],
    ['cap', '400'],
    ['lat', '451324'],
    ['lat', '9913243'],
    ['tilt', '95']
  ])
    assert.ok(checkTyping(type(f, keys)).err, `${f} ${keys}`);
  assert.equal(typedValue(type('lat', '451324')), null);
  assert.equal(type('lat', '456').s, '45', 'minutes de 60 ou plus : refusées');
  assert.equal(type('rng', ',').s, '');
  assert.equal(type('rng', '12345,67<').s, '1234,');
  assert.equal(type('dist', '34,5').s, '345');
  assert.equal(type('lat', '45132439').s, '4513243');
});

test('découpe : la valeur avec de la marge, toujours dans la photo', () => {
  const box = { x: 0.2, y: 0.6, w: 0.05, h: 0.02 },
    c = cropRect('alt', { alt: { v: 1354, box } }, 2000, 1000);
  assert.equal(c.sure, true);
  assert.ok(c.x < 400 && c.x + c.w > 500 && c.y < 600 && c.y + c.h > 620);
  const edge = cropRect('alt', { alt: { v: 1354, box: { ...box, x: 0, y: 0.99 } } }, 2000, 1000);
  assert.ok(edge.x === 0 && edge.y + edge.h <= 1000);
  const none = cropRect('alt', { alt: { v: null, box } }, 2000, 1000);
  assert.ok(!none.sure && none.w > c.w && none.h > c.h, 'rien de lu : plus de place autour');
});

test('découpe d’une valeur non trouvée : sa place d’après celle des autres ; sinon la photo entière', () => {
  // vraie photo (video-12.jpg) : milieux relevés à l'œil, écart entre les nombres verts 400 pixels
  const W = 2576,
    H = 1450,
    at = {
      alt: [646, 940],
      lat: [637, 970],
      lon: [768, 968],
      cap: [1307, 952],
      dist: [1408, 980],
      tilt: [1145, 1050],
      asl: [1535, 1135],
      rng: [1408, 752]
    },
    h = 32,
    box = ([x, y]) => ({ x: (x - 50) / W, y: (y - h / 2) / H, w: 100 / W, h: h / H });
  for (const lost of Object.keys(at)) {
    const values = Object.fromEntries(
        Object.entries(at).map(([f, p]) => [f, f === lost ? { v: null, box: null } : { v: 1, box: box(p) }])
      ),
      c = cropRect(lost, values, W, H),
      [x, y] = at[lost];
    assert.ok(!c.sure && x - 50 > c.x && x + 50 < c.x + c.w && y - 16 > c.y && y + 16 < c.y + c.h, lost);
    assert.ok(c.w < W / 3, 'un morceau, pas la photo');
  }
  assert.equal(cropRect('rng', { rng: { v: null } }, W, H), null);
});

test('deux photos relues : jusqu’à la porte de la phrase radio', () => {
  const sec = reviewedPoint(open()),
    ani = reviewedPoint(
      reviewOf(
        'ani',
        read({ lat: dm(45, 13.245), lon: dm(5, 37.339), alt: 1339, cap: 179, dist: 28, rng: 86.5, tilt: 71 }),
        NOW
      )
    ),
    f = withPoint(withPoint(newFiche(), 'sec', sec), 'ani', ani);
  assert.deepEqual([announce(f, NOW).ok, announce(f, NOW).checks, f.wall], [true, [], 159]);
});
