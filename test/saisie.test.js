// Écran Situer, saisie au pavé et fiche gardée : champs, relecture, degrés préremplis, changements de la fiche.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { announce, wallCap } from '../js/situer/situer-calc.js';
import {
  fieldError,
  shownDigits,
  newEntry,
  reviewEntry,
  pickField,
  flipHemi,
  nextField,
  typeDigit,
  eraseDigit,
  editAgain,
  textOf,
  reviewLines,
  degOf,
  presetDeg,
  newFiche,
  withHow,
  withPoint,
  withMoved,
  withPhotoCap,
  withReview,
  otherCap,
  pointOf,
  applyEntry,
  readStore
} from '../js/situer/saisie-calc.js';

const NOW = 1_800_000_000_000,
  DEG = { latH: 'N', latD: '45', lonH: 'E', lonD: '5' },
  // « > » : Suivant, « < » : Effacer
  type = (e, keys) =>
    [...keys].reduce((x, k) => (k === '>' ? nextField(x) : k === '<' ? eraseDigit(x) : typeDigit(x, k)), e),
  sec = (over) => newEntry({ who: 'sec', how: 'coord', wall: null, deg: DEG, ...over }),
  texts = (e) => reviewLines(e).map((l) => l.text),
  P = { alt: 1354, lat: 45 + 13.243 / 60, lon: 5 + 37.348 / 60, t: NOW, read: true },
  Q = { alt: 1339, lat: 45 + 13.245 / 60, lon: 5 + 37.339 / 60, t: NOW, read: true },
  R = { alt: 1354, dist: 34, cap: 159, t: NOW, read: true },
  S = { alt: 1339, dist: 28, cap: 179, t: NOW, read: true };

test('champs : vide, incomplet, impossible, et ce qui se dit pendant la frappe', () => {
  assert.equal(fieldError('alt', ''), '');
  assert.ok(fieldError('alt', '', true));
  assert.equal(fieldError('wall', '', true), '', 'le cap face à la paroi est facultatif');
  for (const [k, s] of [
    ['alt', '5000'],
    ['alt', '0'],
    ['latM', '1324'],
    ['latM', '60000'],
    ['lonM', '6'],
    ['latD', '90'],
    ['lonD', '180'],
    ['dist', '0'],
    ['dist', '1201'],
    ['cap', '361'],
    ['wall', '400']
  ])
    assert.ok(fieldError(k, s, true), `${k} ${s}`);
  for (const [k, s] of [
    ['alt', '4999'],
    ['alt', '1'],
    ['latM', '59999'],
    ['latM', '00000'],
    ['latD', '0'],
    ['lonD', '179'],
    ['dist', '1200'],
    ['cap', '360'],
    ['cap', '0']
  ])
    assert.equal(fieldError(k, s, true), '', `${k} ${s}`);
  // en cours de frappe : dès le premier chiffre qui ne peut pas convenir, pas avant
  assert.ok(fieldError('latM', '6'));
  assert.equal(fieldError('latM', '5'), '');
  assert.equal(fieldError('alt', '0'), '');
});

test('point décimal des minutes : après le deuxième chiffre', () => {
  assert.deepEqual(
    ['', '1', '13', '132', '13243'].map((s) => shownDigits('latM', s)),
    ['', '1', '13', '13.2', '13.243']
  );
  assert.equal(shownDigits('alt', '1354'), '1354');
});

test('exemple de référence tapé d’affilée : relecture telle que tapée, puis le point', () => {
  let e = type(sec(), '1354>');
  assert.equal(e.cur, 'latM', 'degrés préremplis passés');
  e = type(e, '13243');
  assert.equal(e.cur, 'lonM');
  e = type(e, '37348');
  assert.deepEqual([e.cur, e.step], ['wall', 'edit'], 'le cap face à la paroi est proposé à la fin');
  assert.equal(pointOf(e, NOW), null, 'pas de point avant la relecture');
  e = type(e, '159>');
  assert.equal(e.step, 'review');
  assert.deepEqual(texts(e), ['1354 m', "45°13.243' N", "05°37.348' E", '159°']);
  const f = applyEntry(newFiche(), e, NOW);
  assert.deepEqual(f, { ...newFiche(), sec: P, wall: 159 });
  // l'animal : pas de cap demandé, la relecture vient après le dernier chiffre
  const a = type(newEntry({ who: 'ani', how: 'coord', wall: 159, deg: DEG }), '1339>1324537339');
  assert.equal(a.step, 'review');
  assert.equal(announce(applyEntry(f, a, NOW), NOW).ok, true);
  assert.deepEqual(applyEntry(f, a, NOW).ani, Q);
});

test('zéros gardés à la relecture ; ouest et sud négatifs', () => {
  const e = type(flipHemi(flipHemi(sec(), 'lat'), 'lon'), '980>0050000040>');
  assert.equal(e.step, 'review');
  assert.deepEqual(texts(e), ['980 m', "45°00.500' S", "05°00.040' W", 'pas donné']);
  const p = pointOf(e, NOW);
  assert.ok(Math.abs(p.lat + 45 + 0.5 / 60) < 1e-12 && Math.abs(p.lon + 5 + 0.04 / 60) < 1e-12);
  assert.deepEqual(flipHemi(flipHemi(sec(), 'lon'), 'lon').hemi, sec().hemi);
});

test('distance et cap : trois champs ; le cap face à la paroi vient de la visée du secouriste', () => {
  const e = type(newEntry({ who: 'sec', how: 'polar', wall: null }), '1354>34>159>');
  assert.deepEqual(texts(e), ['1354 m', '34 m', '159°']);
  const f = applyEntry(newFiche('polar'), e, NOW);
  assert.deepEqual(f.sec, R);
  assert.equal(f.wall, null);
  assert.equal(wallCap(f), 159);
});

test('minutes de 60 ou plus : le champ ne passe pas, et ne se remplit pas en silence', () => {
  let e = type(sec(), '1354>6');
  assert.ok(e.err);
  e = type(e, '3243');
  assert.deepEqual([e.cur, e.v.latM], ['latM', '63243']);
  assert.ok(e.err);
  assert.equal(type(e, '3').v.latM, '63243', 'champ plein : chiffre ignoré');
  assert.equal(type(e, '>').cur, 'latM');
  assert.equal(type(e, '<<<<<13243').cur, 'lonM');
});

test('« Suivant » : jamais sur un champ vide ou incomplet', () => {
  assert.ok(type(sec(), '>').err);
  assert.equal(type(sec(), '>').cur, 'alt');
  assert.equal(type(sec(), '1354>1324>').cur, 'latM');
  assert.equal(type(sec(), '13545').v.alt, '1354', 'altitude : quatre chiffres au plus');
});

test('champ touché : le premier chiffre remplace, « Effacer » ôte le dernier', () => {
  const e = type(sec(), '1354>13243');
  assert.equal(type(pickField(e, 'alt'), '9').v.alt, '9');
  assert.equal(type(pickField(e, 'alt'), '<5').v.alt, '1355');
  assert.equal(pickField(e, 'dist'), e, 'champ absent de cette saisie');
  // champ vide : retour au dernier champ tapé, par-dessus les degrés préremplis
  assert.equal(e.cur, 'lonM');
  assert.deepEqual([type(e, '<').cur, type(e, '<<').v.latM], ['latM', '1324']);
  assert.equal(type(e, '<<5').cur, 'lonM');
  assert.equal(type(sec(), '<').cur, 'alt');
  // dernier chiffre corrigé depuis le cap face à la paroi : le cap est proposé à nouveau, pas sauté
  assert.equal(type(e, '37349<<8').cur, 'wall');
});

test('degrés vides : demandés dans l’ordre', () => {
  let e = type(sec({ deg: null }), '1354>');
  assert.equal(e.cur, 'latD');
  e = type(e, '4513243');
  assert.equal(e.cur, 'lonD');
  e = type(e, '5>');
  assert.equal(e.cur, 'lonM');
});

test('« Corriger » : une valeur reprise ramène à la relecture', () => {
  const e = type(sec(), '1354>1324337348159>'),
    b = editAgain(e);
  assert.deepEqual([b.step, b.cur, b.v.lonM], ['edit', 'alt', '37348']);
  assert.equal(typeDigit(e, '1'), e, 'à la relecture, plus aucun chiffre');
  const c = type(pickField(b, 'latM'), '13244');
  assert.equal(c.step, 'review');
  assert.equal(texts(c)[1], "45°13.244' N");
});

test('cap face à la paroi seul : modifié, vidé, refusé au-delà de 360', () => {
  const f = { ...newFiche(), sec: P, wall: 159 },
    w = newEntry({ who: 'wall', how: 'coord', wall: 159 });
  assert.equal(applyEntry(f, type(w, '95>'), NOW).wall, 95);
  assert.equal(applyEntry(f, type(w, '<<<>'), NOW).wall, null);
  assert.equal(type(w, '400>').step, 'edit');
  assert.equal(applyEntry(f, type(w, '95'), NOW), f, 'pas validé : fiche inchangée');
  assert.deepEqual(applyEntry(f, type(w, '95>'), NOW).sec, P);
});

test('texte d’un point : le même que celui tapé, pour toutes les minutes', () => {
  for (let m = 0; m < 60000; m += 7) {
    const s = String(m).padStart(5, '0'),
      e = type(newEntry({ who: 'ani', how: 'coord', deg: { ...DEG, lonH: 'O' } }), `1339>${s}${s}`),
      back = textOf(pointOf(e, NOW), 'coord');
    assert.deepEqual([back.v, back.hemi], [e.v, e.hemi], s);
  }
  assert.deepEqual(texts(textOf(S, 'polar')), ['1339 m', '28 m', '179°']);
});

test('point à relire tel quel : sa relecture d’abord, l’heure de sa mesure gardée', () => {
  const f = { ...newFiche(), sec: { ...P, read: false }, wall: 90 },
    e = reviewEntry('sec', 'coord', f.sec),
    g = applyEntry(f, e, NOW + 5000);
  assert.equal(e.step, 'review');
  assert.equal(g.sec.read, true);
  assert.equal(g.sec.t, NOW);
  assert.equal(g.wall, 90);
});

test('degrés préremplis : autre point, derniers saisis, point affiché, position du téléphone, sinon vides', () => {
  const at = (lat, lon) => ({ lat, lon }),
    all = { other: at(45.2, 5.6), last: { ...DEG, latD: '44' }, current: at(43.1, -1.5), me: at(46.9, 6.9) };
  assert.equal(presetDeg(all).latD, '45');
  assert.equal(presetDeg({ ...all, other: null }).latD, '44');
  assert.deepEqual(presetDeg({ ...all, other: null, last: null }), { latH: 'N', latD: '43', lonH: 'O', lonD: '1' });
  assert.equal(presetDeg({ me: all.me }).latD, '46');
  assert.deepEqual(presetDeg({ other: R }), { latH: 'N', latD: '', lonH: 'E', lonD: '' });
  assert.deepEqual(degOf(at(-0.5, 0.5)), { latH: 'S', latD: '0', lonH: 'E', lonD: '0' });
});

test('point refait : écart et drone à confirmer à nouveau', () => {
  const c = withPoint({ ...newFiche(), sec: P, ani: Q, far: true }, 'sec', P);
  assert.equal(c.far, false);
  assert.equal(c.ani, Q);
  const p = withPoint({ ...newFiche('polar'), sec: R, ani: S, far: true, moved: false }, 'ani', S);
  assert.deepEqual([p.far, p.moved, p.sec], [false, null, R]);
});

test('drone déplacé : les deux mesures sont à refaire, une seule ne rouvre rien', () => {
  const f = withMoved({ ...newFiche('polar'), sec: R, ani: S }, true);
  assert.equal(announce(f, NOW).ok, false);
  const one = withPoint(f, 'sec', R);
  assert.equal(one.ani, null, 'l’autre mesure, prise d’ailleurs, est effacée');
  assert.equal(announce(withMoved(one, false), NOW).ok, false);
  assert.equal(announce(withMoved(withPoint(one, 'ani', S), false), NOW).ok, true);
});

test('variante changée : mesures effacées, cap gardé ; une saisie d’une autre variante n’entre pas', () => {
  const f = { ...newFiche(), sec: P, ani: Q, wall: 159, far: true };
  assert.deepEqual(withHow(f, 'polar'), { ...newFiche('polar'), wall: 159 });
  const e = type(sec(), '1354>1324337348>');
  assert.equal(e.step, 'review');
  const g = newFiche('polar');
  assert.equal(applyEntry(g, e, NOW), g);
});

test('fiche gardée : relue à l’identique', () => {
  const s = {
    fiche: { ...newFiche('polar'), sec: R, ani: S, wall: 159, moved: false, far: true },
    last: DEG,
    names: { to: 'Corde 2', from: '', animal: 'Chien' }
  };
  assert.deepEqual(readStore(JSON.stringify(s)), s);
});

test('fiche gardée abîmée : nettoyée, jamais d’exception, porte fermée', () => {
  const vide = { fiche: newFiche(), last: null, names: { to: 'Corde 1', from: 'Drone', animal: null } };
  for (const t of [null, undefined, '', '{', 'null', '3', '"x"', '[]', '{"fiche":[],"last":[],"names":3}'])
    assert.deepEqual(readStore(t), vide, String(t));
  const f = (fiche) => readStore(JSON.stringify({ fiche })).fiche;
  for (const bad of [{ alt: '1354' }, { alt: null }, { lat: 'x' }, { lon: null }, { t: null }])
    assert.equal(f({ how: 'coord', sec: { ...P, ...bad }, ani: Q }).sec, null, JSON.stringify(bad));
  assert.equal(f({ how: 'coord', sec: { ...P, read: 'oui' } }).sec.read, false);
  assert.equal(f({ how: 'coord', sec: { ...P, x: '<b>' } }).sec.x, undefined);
  assert.equal(f({ how: 'polar', sec: P }).sec, null, 'coordonnées dans une fiche en distance et cap');
  for (const wall of ['159', -1, 361, null, 1.5]) assert.equal(f({ wall }).wall, null, String(wall));
  // réponses sans les deux mesures, ou d'une autre forme : à redonner
  assert.deepEqual(
    [f({ how: 'polar', sec: R, moved: false, far: true })].map((x) => [x.moved, x.far]),
    [[null, false]]
  );
  assert.equal(f({ how: 'polar', sec: R, ani: S, moved: 'non' }).moved, null);
  assert.equal(f({ how: 'autre' }).how, 'coord');
  const r = readStore(
    JSON.stringify({ last: { ...DEG, latD: '<b>' }, names: { to: 5, from: 'x'.repeat(99), animal: {} } })
  );
  assert.equal(r.last, null);
  assert.deepEqual([r.names.to, r.names.from.length, r.names.animal], ['Corde 1', 40, null]);
});

// ---------- Points lus sur photo ----------
const PH = { rng: 74.1, asl: 1420.8, tilt: 63, doubt: [], seen: ['alt'] },
  PP = { ...P, dist: 34, cap: 159, photo: PH },
  QP = { ...Q, dist: 28, cap: 179, photo: { ...PH, rng: 86.5, tilt: 71, seen: [] } },
  keep = (fiche) => readStore(JSON.stringify({ fiche })).fiche;

test('fiche gardée : un point photo revient entier, avec ses contrôles', () => {
  const f = { ...newFiche(), sec: PP, ani: QP, wall: 159, wallPhoto: true, moved: true };
  assert.deepEqual(keep(f), f);
  const far = { ...f, moved: null, ani: { ...QP, lat: QP.lat + 0.001 } };
  assert.deepEqual(
    announce(keep(far), NOW).checks.map((c) => c.id),
    announce(far, NOW).checks.map((c) => c.id)
  );
  assert.ok(announce(keep(far), NOW).checks.some((c) => c.id === 'moved'));
  // mélange photo et saisie ; distance et cap
  assert.deepEqual(keep({ ...newFiche(), sec: PP, ani: Q }).ani, Q);
  assert.deepEqual(keep({ ...newFiche('polar'), sec: PP }).sec, PP);
});

test('fiche gardée : photo nettoyée aussi strictement que le reste', () => {
  const sec = (over, photo) => keep({ ...newFiche(), sec: { ...PP, ...over, photo: { ...PH, ...photo } } }).sec;
  // sans distance laser possible, rien ne garde la visée : le point est à refaire, jamais pris pour un point tapé
  for (const rng of [null, '74.1', 0, 2, 1201, undefined]) assert.equal(sec({}, { rng }), null, String(rng));
  for (const photo of ['oui', 3, true, []]) assert.equal(keep({ ...newFiche(), sec: { ...PP, photo } }).sec, null);
  assert.equal(sec({ alt: 5200 }), null);
  assert.equal(sec({ lat: 95 }).lat, null);
  assert.deepEqual([sec({ dist: 1500 }).dist, sec({ cap: 360 }).cap, sec({ dist: '34' }).dist], [null, null, null]);
  assert.deepEqual(
    [
      [{ asl: 10000 }, 'asl'],
      [{ asl: '1420' }, 'asl'],
      [{ tilt: -63 }, 'tilt'],
      [{ tilt: 91 }, 'tilt']
    ].map(([o, k]) => sec({}, o).photo[k]),
    [null, null, null, null]
  );
  assert.deepEqual(sec({}, { doubt: ['cap', 'x', 'alt', 'alt'], seen: ['pos', '<b>'], z: 1 }).photo, {
    ...PH,
    doubt: ['alt', 'cap'],
    seen: ['pos']
  });
  // listes abîmées : tout est douteux, rien n'est comparé
  assert.deepEqual(
    [sec({}, { doubt: 'alt', seen: 'alt' }).photo].map((x) => [x.doubt, x.seen]),
    [[['alt', 'pos', 'cap'], []]]
  );
});

test('point photo relu au pavé : tel quel, ou corrigé, il garde ses autres valeurs', () => {
  const f = { ...newFiche(), sec: { ...PP, read: false, photo: { ...PH, doubt: ['alt', 'cap'], seen: [] } }, ani: QP },
    e = reviewEntry('sec', 'coord', f.sec),
    p = pointOf(e, NOW + 9);
  assert.deepEqual(p, { ...PP, photo: { ...PH, doubt: ['cap'], seen: ['alt', 'pos'] } });
  const c = pointOf(type(pickField(editAgain(e), 'latM'), '13244'), NOW);
  assert.ok(Math.abs(c.lat - (45 + 13.244 / 60)) < 1e-12);
  assert.deepEqual([c.dist, c.cap, c.photo.rng, c.alt], [34, 159, 74.1, 1354]);
  assert.equal(applyEntry({ ...f, moved: false }, e, NOW).moved, false, 'même mesure : la réponse donnée reste');
  const dec = pointOf(reviewEntry('ani', 'polar', { ...QP, alt: 471.1 }), NOW);
  assert.deepEqual([dec.alt, dec.lat, dec.photo.seen], [471.1, QP.lat, ['alt', 'cap']]);
  assert.equal(reviewLines(textOf({ ...QP, alt: 471.1 }, 'coord'))[0].text, '471,1 m');
});

test('nouvelle mesure : la question du drone revient aussi en coordonnées, l’autre point reste', () => {
  for (const moved of [true, false]) {
    const f = withPoint({ ...newFiche(), sec: PP, ani: QP, moved }, 'ani', QP);
    assert.deepEqual([f.moved, f.sec], [null, PP]);
  }
});

test('cap face à la paroi : celui de la première photo du secouriste, puis seulement à la demande', () => {
  const at = (cap) => ({ ...PP, cap });
  let f = withPoint(newFiche(), 'ani', QP);
  assert.equal(f.wall, null, 'la photo de l’animal ne le donne pas');
  f = withPoint(f, 'sec', at(159));
  assert.deepEqual([f.wall, f.wallPhoto, otherCap(f)], [159, true, null]);
  f = withPoint(f, 'sec', at(170));
  assert.deepEqual([f.wall, otherCap(f), wallCap(f)], [159, 170, 159]);
  f = withPhotoCap(f);
  assert.deepEqual([f.wall, otherCap(f)], [170, null]);
  // corrigé à la relecture : le cap pris sur cette photo suit ; un cap saisi ne bouge pas
  assert.equal(withReview(f, 'sec', at(171)).wall, 171);
  const typed = { ...f, wall: 90, wallPhoto: false };
  assert.deepEqual([withReview(typed, 'sec', at(171)).wall, withPoint(typed, 'sec', at(171)).wall], [90, 90]);
  assert.equal(withPoint(newFiche(), 'sec', P).wall, null, 'point tapé : pas de cap');
  // cap resaisi à la main, même valeur ou non
  const w = newEntry({ who: 'wall', how: 'coord', wall: 170 });
  assert.equal(applyEntry(f, type(w, '>'), NOW).wallPhoto, true);
  assert.equal(applyEntry(f, type(w, '95>'), NOW).wallPhoto, false);
});

test('même mesure comparée : réponses gardées ; valeur changée : l’écart est à confirmer à nouveau', () => {
  const f = { ...newFiche(), sec: PP, ani: QP, moved: false, far: true };
  assert.deepEqual(withReview(f, 'ani', { ...QP }), f);
  const g = withReview(f, 'ani', { ...QP, alt: 1340 });
  assert.deepEqual([g.moved, g.far], [false, false]);
});
