import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  value,
  vote,
  judge,
  pointFrom,
  READ,
  within,
  triangle,
  drop,
  altSure,
  suspect,
  droneAt,
  sameDrone,
  photoChecks
} from '../js/situer/visee-calc.js';
import { LIMITS, checks, announce } from '../js/situer/situer-calc.js';
import { distM } from '../js/core/geo.js';

// Exemple de référence : deux photos du même drone immobile. Secouriste : valeurs d'une vraie photo ; animal : RNG et
// nacelle calculés avec le même ASL
const NOW = 1_800_000_000_000,
  dm = (d, m) => d + m / 60,
  PH = { rng: 74.1, asl: 1420.8, tilt: 63, doubt: [], seen: [] },
  SEC = { alt: 1354, lat: dm(45, 13.243), lon: dm(5, 37.348), cap: 159, dist: 34, t: NOW, read: true, photo: PH },
  ANI = {
    alt: 1339,
    lat: dm(45, 13.245),
    lon: dm(5, 37.339),
    cap: 179,
    dist: 28,
    t: NOW,
    read: true,
    photo: { ...PH, rng: 86.5, tilt: 71 }
  },
  fiche = (over) => ({ how: 'coord', sec: SEC, ani: ANI, wall: null, moved: null, far: false, ...over }),
  // point avec d'autres valeurs, dont celles de la photo
  with_ = (p, over, photo) => ({ ...p, ...over, photo: { ...p.photo, ...photo } }),
  typed = (p) => ({ ...p, photo: undefined }),
  // l'animal vu d'un drone qui a fait 20 m vers le nord
  AWAY = with_(ANI, { lat: ANI.lat + 20 / 111195 }),
  near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} au lieu de ${b}`),
  ids = (f) => checks(f, NOW).map((c) => `${c.id}:${c.level}${c.who ? `:${c.who}` : ''}`),
  eyes = (f) =>
    Object.fromEntries(
      photoChecks(f)
        .filter((c) => c.id === 'eye')
        .map((c) => [c.who, c.fields])
    );

test('valeur lue : format et bornes de chaque champ', () => {
  const ok = (field, pairs) => {
    for (const [text, n] of pairs) assert.equal(value(field, text), n, `${field} « ${text} »`);
  };
  ok('alt', [
    ['1354', 1354],
    [' 1 ', 1],
    ['4999', 4999],
    ['0', null],
    ['5000', null],
    // l'altitude du point visé porte parfois une décimale
    ['652.6', 652.6],
    ['652,6', 652.6],
    ['652.61', null],
    ['652.', null],
    ['-12', null]
  ]);
  ok('rng', [
    ['74,1', 74.1],
    ['74.1', 74.1],
    ['3.0', 3],
    ['1200.0', 1200],
    ['2.9', null],
    ['1200.1', null],
    ['741', null],
    ['74.12', null]
  ]);
  ok('dist', [
    ['0', 0],
    ['34', 34],
    ['1200', 1200],
    ['1201', null],
    ['34.0', null]
  ]);
  ok('cap', [
    ['0', 0],
    ['059', 59],
    ['359', 359],
    ['360', null]
  ]);
  ok('asl', [
    ['1420,8', 1420.8],
    ['1.0', 1],
    // zéros de tête, comme à l'écran
    ['0683.4', 683.4],
    ['9999.0', 9999],
    ['0.9', null],
    ['1420', null]
  ]);
  ok('tilt', [
    ['-63', 63],
    ['−63', 63],
    ['63', 63],
    ['0', 0],
    ['-90', 90],
    ['91', null],
    ['-6.3', null]
  ]);
  ok('height', [
    ['-50.5', -50.5],
    ['0317.7', 317.7],
    ['317', null]
  ]);
  ok('lat', [
    ["45°13.243'N", dm(45, 13.243)],
    ["45°60.000'N", null],
    ["45°13.243'E", null],
    ["5°37.348'N", null]
  ]);
  ok('lon', [
    ["5°37.348'E", dm(5, 37.348)],
    ["05°37.348'E", dm(5, 37.348)],
    ["45°13.243'N", null]
  ]);
  for (const text of ['', 'abc', '1 354', null, undefined]) assert.equal(value('alt', text), null, String(text));
  assert.equal(value('inconnu', '12'), null);
});

test('bornes d’une valeur de photo : un nombre, et dans la plage', () => {
  for (const [f, n, ok] of [
    ['rng', 3, true],
    ['rng', 2.9, false],
    ['alt', 0, false],
    ['cap', 359, true],
    ['cap', 360, false],
    ['asl', '1420', false],
    ['tilt', NaN, false],
    ['lat', 45, false]
  ])
    assert.equal(within(f, n), ok, `${f} ${n}`);
});

test('vote : ferme avec 3 lectures, 2 familles et 2 d’avance', () => {
  const reads = (...l) => l.map(([v, fam]) => ({ v, fam }));
  assert.deepEqual(vote(reads([1354, 'a'], [1354, 'b'], [1354, 'a'], [1854, 'b'])), {
    v: 1354,
    n: 3,
    total: 4,
    fams: 2,
    rival: { v: 1854, n: 1 },
    firm: true
  });
  assert.equal(vote(reads([7, 'a'], [7, 'a'], [7, 'a'])).firm, false, 'une seule famille');
  assert.equal(vote(reads([7, 'a'], [7, 'b'])).firm, false, 'deux lectures');
  assert.equal(vote(reads([7, 'a'], [7, 'b'], [7, 'a'], [1, 'a'], [1, 'b'])).firm, false, 'une seule d’avance');
  assert.deepEqual(vote(reads([1, 'a'], [7, 'b'], [7, 'a'])).rival, { v: 1, n: 1 });
  assert.equal(vote(reads([null, 'a'], [null, 'b'], [7, 'a'])).total, 1, 'rien lu : ne compte pas');
  assert.deepEqual(vote([]), { v: null, n: 0, total: 0, fams: 0, rival: null, firm: false });
});

test('triangle : exemple réel, seuil de 2 m, valeur manquante', () => {
  near(triangle(SEC).gap, 0.85, 0.005);
  assert.equal(triangle(SEC).ok, true);
  assert.equal(triangle(ANI).ok, true);
  const flat = (rng) => triangle(with_(SEC, { dist: 30, alt: 1380.8 }, { rng }));
  assert.equal(LIMITS.triangle, 2);
  assert.deepEqual(flat(52), { gap: 2, ok: true });
  assert.equal(flat(52.1).ok, false);
  for (const p of [
    with_(SEC, {}, { rng: null }),
    with_(SEC, {}, { asl: null }),
    with_(SEC, { dist: null }),
    with_(SEC, { alt: null }),
    typed(SEC)
  ])
    assert.equal(triangle(p), null);
});

test('valeur mise en cause, sur l’exemple réel', () => {
  assert.equal(suspect(SEC), null, 'triangle juste');
  assert.equal(suspect(with_(SEC, { alt: 1854 })), 'alt');
  assert.equal(suspect(with_(SEC, { dist: 94 })), 'dist');
  assert.equal(suspect(with_(SEC, {}, { rng: 24.1 })), 'rng');
  // 2 m d'écart sur l'altitude : le triangle le voit (2,6 m), la nacelle ne sait pas trancher
  near(triangle(with_(SEC, { alt: 1352 })).gap, 2.64, 0.01);
  assert.equal(suspect(with_(SEC, { alt: 1352 })), null);
  assert.equal(suspect(with_(SEC, { alt: 1854 }, { tilt: null })), null);
  assert.equal(suspect(with_(SEC, { alt: 1854 }, { tilt: -63 })), 'alt', 'signe de la nacelle ignoré');
});

test('place du drone : à l’opposé du cap, la même pour les deux photos', () => {
  const d = droneAt(SEC);
  near(distM(d, SEC), 34, 0.05);
  assert.ok(d.lat > SEC.lat, 'visée vers le sud : le drone est au nord');
  assert.ok(d.lon < SEC.lon);
  near(sameDrone(SEC, ANI).gap, 0, 0.1);
  assert.equal(sameDrone(SEC, ANI).ok, true);
  near(sameDrone(SEC, AWAY).gap, 20, 0.1);
  assert.equal(sameDrone(SEC, AWAY).ok, false);
  // tolérance : 4 m et l'arrondi des caps, soit 4,54 m ici
  const north = (m) => sameDrone(SEC, with_(ANI, { lat: ANI.lat + m / 111195 }));
  assert.equal(north(4.4).ok, true);
  assert.equal(north(4.7).ok, false);
  for (const k of ['lat', 'lon', 'dist', 'cap']) {
    assert.equal(droneAt({ ...SEC, [k]: null }), null, k);
    assert.equal(sameDrone(SEC, { ...ANI, [k]: undefined }), null, k);
  }
});

test('porte : deux photos qui se recoupent et lectures nettes, rien à comparer', () => {
  const a = announce(fiche(), NOW);
  assert.deepEqual(a.checks, []);
  assert.equal(a.ok, true);
  for (const who of ['sec', 'ani']) {
    const f = fiche({ [who]: { ...fiche()[who], read: false } });
    assert.deepEqual(ids(f), [`read:ask:${who}`]);
    assert.equal(announce(f, NOW).ok, false);
  }
});

test('porte : lecture douteuse, fermée jusqu’à la comparaison à la photo', () => {
  for (const [field, word] of [
    ['pos', 'les coordonnées'],
    ['alt', "l'altitude"],
    ['cap', 'le cap']
  ]) {
    const f = fiche({ ani: with_(ANI, {}, { doubt: [field] }) });
    assert.deepEqual(ids(f), ['eye:ask:ani']);
    assert.deepEqual(eyes(f), { ani: [field] });
    assert.equal(checks(f, NOW)[0].text, `Comparer à la photo ${word} de l'animal.`);
    assert.equal(announce(f, NOW).ok, false);
    const seen = fiche({ ani: with_(ANI, {}, { doubt: [field], seen: [field] }) });
    assert.deepEqual(ids(seen), []);
    assert.equal(announce(seen, NOW).ok, true);
  }
});

test('porte : triangle faux, fermée même une fois l’altitude comparée ; sans triangle, à comparer seulement', () => {
  const bad = with_(SEC, { alt: 1854 }),
    f = fiche({ sec: bad });
  assert.deepEqual(ids(f), ['triangle:stop:sec', 'far:ask', 'eye:ask:sec']);
  assert.deepEqual(eyes(f), { sec: ['alt'] });
  assert.match(checks(f, NOW)[0].text, /360 m d'écart.*d'abord les altitudes.*visez à nouveau/);
  const seen = fiche({ sec: with_(bad, {}, { seen: ['alt'] }), far: true });
  assert.deepEqual(ids(seen), ['triangle:stop:sec']);
  assert.equal(announce(seen, NOW).ok, false);
  // triangle impossible : à comparer aussi, sans alerte
  const blind = fiche({ ani: with_(ANI, {}, { rng: null }) });
  assert.deepEqual(ids(blind), ['eye:ask:ani']);
  assert.deepEqual(eyes(blind), { ani: ['alt'] });
});

test('visée presque à l’horizontale : le triangle ne voit pas une altitude fausse, la nacelle si', () => {
  // drone 3 m au-dessus du point, à 80 m : nacelle à 2°
  const flat = with_(SEC, { alt: 1417.8 - 0.8, dist: 80 }, { rng: 80.1, asl: 1420, tilt: 2 }),
    wrong = with_(flat, { alt: flat.alt + 15 });
  assert.equal(altSure(flat), true);
  assert.equal(triangle(wrong).ok, true, 'le triangle seul laisse passer 15 m');
  near(drop(wrong).gap, 9.2, 0.2);
  assert.equal(drop(wrong).ok, false);
  assert.equal(altSure(wrong), false);
  const f = fiche({ sec: wrong, wall: 159, moved: true, far: true });
  assert.deepEqual(eyes(f).sec.includes('alt'), true);
  // le triangle passe, la nacelle non : une alerte, la porte reste ouverte une fois tout comparé
  const c = checks(f, NOW).find((x) => x.id === 'triangle');
  assert.match(c.text, /nacelle : 9 m d'écart/);
  assert.equal(c.level, 'warn');
  const all = { seen: ['alt', 'pos', 'cap'] };
  assert.equal(announce({ ...f, sec: with_(wrong, {}, all), ani: with_(ANI, {}, all) }, NOW).ok, true);
  // nacelle non lue : rien ne tient l'altitude, elle se compare à l'œil, sans alerte
  const blind = fiche({ sec: with_(flat, {}, { tilt: null }), wall: 159, moved: true, far: true });
  assert.equal(drop(blind.sec), null);
  assert.equal(eyes(blind).sec.includes('alt'), true);
  assert.equal(
    checks(blind, NOW).some((c) => c.id === 'triangle'),
    false
  );
  // exemple réel : 0,8 m d'écart, sous la tolérance (2 m et un degré de nacelle)
  near(drop(SEC).gap, 0.78, 0.05);
  assert.equal(drop(SEC).ok, true);
});

test('porte : places du drone différentes, la question et ses trois réponses', () => {
  const f = (moved, over) => fiche({ ani: AWAY, moved, ...over });
  assert.deepEqual(ids(f(null)), ['moved:ask', 'eye:ask:sec', 'eye:ask:ani']);
  assert.deepEqual(eyes(f(null)), { sec: ['pos', 'cap'], ani: ['pos'] });
  assert.match(checks(f(null), NOW)[0].text, /a-t-il bougé/);
  assert.equal(checks(f(null), NOW)[1].text, 'Comparer à la photo les coordonnées et le cap du secouriste.');
  assert.deepEqual(ids(f(undefined)), ids(f(null)));
  assert.deepEqual(ids(f(false)), ['eye:ask:sec', 'eye:ask:ani', 'cross:warn']);
  assert.match(checks(f(false), NOW)[2].text, /ne se recoupent pas \(20 m/);
  assert.deepEqual(ids(f(true)), ['eye:ask:sec', 'eye:ask:ani']);
  for (const moved of [null, false, true]) assert.equal(announce(f(moved), NOW).ok, false, String(moved));
  // tout comparé à la photo : ouverte, sauf tant que la question reste sans réponse
  const seen = { sec: with_(SEC, {}, { seen: ['pos', 'cap'] }), ani: with_(AWAY, {}, { seen: ['pos'] }) };
  assert.equal(announce(f(null, seen), NOW).ok, false);
  assert.equal(announce(f(false, seen), NOW).ok, true);
  assert.equal(announce(f(true, seen), NOW).ok, true);
  // cap face à la paroi donné à la main : le cap de la visée ne sert pas
  assert.deepEqual(eyes(f(true, { wall: 159 })), { sec: ['pos'], ani: ['pos'] });
  // pris sur cette photo même : il se compare comme le cap de la visée
  assert.deepEqual(eyes(f(true, { wall: 159, wallPhoto: true })), { sec: ['pos', 'cap'], ani: ['pos'] });
  assert.deepEqual(eyes(f(true, { wall: 120, wallPhoto: true })), { sec: ['pos'], ani: ['pos'] });
});

test('porte : un point photo et un point tapé, rien pour les recouper', () => {
  const f = fiche({ ani: typed(ANI) });
  assert.deepEqual(ids(f), ['eye:ask:sec']);
  assert.deepEqual(eyes(f), { sec: ['pos', 'cap'] });
  assert.deepEqual(eyes(fiche({ sec: typed(SEC) })), { ani: ['pos'] });
  // le point tapé sans distance ni cap, comme le pavé le rend
  const bare = { ...typed(ANI), dist: undefined, cap: undefined };
  assert.deepEqual(eyes(fiche({ ani: bare })), { sec: ['pos', 'cap'] });
  // une valeur manque à l'une des photos : recoupement impossible, pas de question sur le drone
  const nocap = fiche({ ani: with_(ANI, { cap: null }) });
  assert.deepEqual(ids(nocap), ['eye:ask:sec', 'eye:ask:ani']);
});

test('porte : un seul point, ni coordonnées ni cap demandés, sauf lecture douteuse', () => {
  assert.deepEqual(ids(fiche({ ani: null })), ['missing:stop:ani']);
  const f = fiche({ ani: null, sec: with_(SEC, {}, { doubt: ['cap', 'pos'] }) });
  assert.deepEqual(eyes(f), { sec: ['pos', 'cap'] });
});

test('fiche en distance et cap : lectures douteuses et triangle contrôlés, pas les places du drone', () => {
  const f = fiche({ how: 'polar', moved: false, ani: AWAY });
  assert.deepEqual(ids(f), []);
  assert.deepEqual(eyes({ ...f, sec: with_(SEC, {}, { doubt: ['cap'] }) }), { sec: ['cap'] });
  assert.deepEqual(ids({ ...f, moved: true }), ['moved:stop']);
});

// Vraie photo (test/photos/video-4.jpg, sous la pluie) : « RNG 3 m », le laser arrêté par une goutte ; les coordonnées
// affichées sont alors celles du drone, à 89 m du point visé
test('laser arrêté tout près du drone : rien n’est annoncé', () => {
  const drop3 = with_(
      ANI,
      { alt: 1431, lat: dm(45, 28.174), lon: dm(5, 55.984), cap: 236, dist: 89 },
      { rng: 3, asl: 1431.9, tilt: 1 }
    ),
    f = fiche({ how: 'polar', ani: drop3 }),
    c = checks(f, NOW).find((x) => x.id === 'near');
  assert.equal(c.level, 'stop');
  assert.equal(c.who, 'ani');
  assert.match(c.text, /3 m sur la photo de l'animal/);
  assert.equal(announce(f, NOW).ok, false);
  // juste au-dessus du seuil, ou sans distance laser lue : pas ce contrôle
  for (const rng of [LIMITS.near, 86.5, null])
    assert.ok(!ids(fiche({ ani: with_(ANI, {}, { rng }) })).some((x) => x.startsWith('near')));
});

test('points tapés à la main : aucun contrôle de photo', () => {
  for (const moved of [null, false, true])
    assert.deepEqual(photoChecks(fiche({ sec: typed(SEC), ani: typed(AWAY), moved })), []);
});

// ---------- Lectures d'une photo vers point ----------
// Lectures : texte vu par trois préparations de deux familles ; weak : une seule lecture
const TEXTS = {
    rng: '74.1',
    alt: '1354',
    lat: "45°13.243'N",
    lon: "5°37.348'E",
    asl: '1420.8',
    dist: '34',
    tilt: '-63',
    cap: '159',
    height: '-50.5'
  },
  shot = (over = {}, weak = []) =>
    Object.fromEntries(
      Object.entries({ ...TEXTS, ...over })
        .filter(([, v]) => v !== null)
        .map(([f, v]) => [
          f,
          {
            reads: (weak.includes(f) ? ['thin'] : ['thin', 'flat', 'thin']).map((fam) => ({ v, fam })),
            box: { x: 0, y: 0, w: 1, h: 1 },
            px: 20
          }
        ])
    );

test('photo bien lue : le point de la fiche, sans doute, nacelle sans signe', () => {
  const v = judge(shot()),
    { point, missing } = pointFrom(v, NOW);
  assert.ok(READ.every((f) => v[f].firm));
  assert.equal(v.lat.text, "45°13.243'N");
  assert.deepEqual(missing, []);
  assert.deepEqual(point, {
    ...SEC,
    read: false,
    photo: { rng: 74.1, asl: 1420.8, tilt: 63, doubt: [], seen: [] }
  });
});

test('photo : valeur pas ferme en doute, valeur absente à taper, rien de deviné', () => {
  const { point, missing } = pointFrom(judge(shot({ cap: null }, ['alt', 'lon', 'rng', 'dist'])), NOW);
  assert.deepEqual(point.photo.doubt, ['pos', 'alt', 'cap']);
  assert.equal(point.alt, 1354, 'montrée, à comparer');
  assert.equal(point.cap, null);
  assert.equal(point.photo.rng, null, 'ce que l’appli ne montre pas doit être sûr');
  assert.deepEqual(missing, ['cap', 'dist']);
});

test('photo : une coordonnée sans l’autre ne fait pas une position', () => {
  const { point, missing } = pointFrom(judge(shot({ lon: null })), NOW);
  assert.deepEqual([point.lat, point.lon], [null, null]);
  assert.ok(missing.includes('pos') && point.photo.doubt.includes('pos'));
});

test('photo : lectures qui ne votent pas (null), ou hors du format', () => {
  const v = judge({ cap: { reads: ['a', 'b', 'c'].map((fam) => ({ v: null, fam })), box: null, px: 9 } });
  assert.equal(v.cap.v, null);
  assert.equal(v.cap.firm, false);
  assert.equal(judge(shot({ rng: '741' })).rng.v, null);
});
