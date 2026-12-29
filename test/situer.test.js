import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  LIMITS,
  wallCap,
  delta,
  locate,
  checks,
  announce,
  roundM,
  cardinal,
  headline,
  phrase
} from '../js/situer/situer-calc.js';

// Exemple de référence : secouriste et animal visés depuis le drone, paroi face au cap 159
const NOW = 1_800_000_000_000,
  dm = (d, m) => d + m / 60,
  SEC = { alt: 1354, lat: dm(45, 13.243), lon: dm(5, 37.348), cap: 159, dist: 34, t: NOW, read: true },
  ANI = { alt: 1339, lat: dm(45, 13.245), lon: dm(5, 37.339), cap: 179, dist: 28, t: NOW, read: true },
  QUI = { to: 'Corde 1', from: 'Drone', animal: 'Chien' },
  PHRASE = 'Corde 1 de Drone. Chien plus bas, environ 15 mètres. À ta droite, environ 10 mètres. Répète.',
  fiche = (over) => ({ how: 'coord', sec: SEC, ani: ANI, wall: 159, moved: null, far: false, ...over }),
  polar = (over) => fiche({ how: 'polar', moved: false, ...over }),
  near = (a, b, tol = 0.05) => assert.ok(Math.abs(a - b) <= tol, `${a} au lieu de ${b}`),
  // points fabriqués à la main, en polaire : distances et caps ronds
  pt = (dist, cap, alt = 1000) => ({ alt, dist, cap, t: NOW, read: true }),
  made = (sec, ani, wall = 0) => polar({ sec, ani, wall }),
  ids = (f, now = NOW) => checks(f, now).map((c) => `${c.id}:${c.level}${c.who ? `:${c.who}` : ''}`);

test('exemple de référence, en coordonnées', () => {
  const l = locate(fiche());
  assert.equal(l.dz, -15);
  near(l.right, 9.64);
  near(l.wall, -7.67);
  near(l.flat, 12.32);
  near(l.direct, 19.41);
  near(l.n, 3.71);
  near(l.e, -11.75);
  const h = headline(l);
  assert.deepEqual(h.v, { dir: 'down', text: '15 m plus bas' });
  assert.deepEqual(h.h, { dir: 'right', text: '10 m à droite' });
  assert.deepEqual(h.more, ['8 m côté vide', '12 m à plat', '19 m en ligne directe']);
  assert.equal(phrase(l, QUI), PHRASE);
  assert.equal(announce(fiche(), NOW).ok, true);
});

test('exemple de référence, en distance à plat et cap : proche des coordonnées', () => {
  const l = locate(polar()),
    c = locate(fiche());
  near(l.right, 9.58, 0.01);
  near(l.wall, -7.69, 0.01);
  near(l.n, c.n, 0.2);
  near(l.e, c.e, 0.2);
  assert.equal(phrase(l, QUI), PHRASE);
});

test('cap face à la paroi : celui de la fiche, à défaut celui de la visée du secouriste', () => {
  assert.equal(wallCap(fiche({ wall: null })), 159);
  near(locate(fiche({ wall: null })).right, 9.64);
  near(locate(fiche({ wall: 179 })).right, 11.68);
  assert.equal(wallCap(fiche({ wall: 360 })), 0);
  assert.equal(wallCap(fiche({ wall: -90 })), 270);
  assert.equal(wallCap(fiche({ wall: NaN })), 159);
  assert.equal(wallCap(fiche({ wall: null, sec: null })), null);
});

test('écarts : null dès qu’une valeur de la variante manque', () => {
  assert.equal(delta(fiche({ ani: null })), null);
  assert.equal(delta(fiche({ sec: { ...SEC, lat: undefined } })), null);
  assert.equal(delta(polar({ ani: { ...ANI, dist: NaN } })), null);
  assert.equal(delta(polar({ sec: { ...SEC, cap: null } })), null);
  assert.equal(locate(fiche({ sec: null })), null);
  // les coordonnées ne servent pas en polaire, ni la distance et le cap en coordonnées
  assert.ok(delta(polar({ sec: { ...SEC, lat: null, lon: null } })));
  assert.ok(delta(fiche({ sec: { ...SEC, dist: null, cap: null } })));
});

test('droite et gauche, face au nord, à l’est, au sud', () => {
  const at = (cap, wall) => locate(made(pt(20, wall), pt(Math.hypot(20, 10), wall + cap), wall));
  // animal à 20 m devant et 10 m de côté : l'angle vaut atan(10 / 20)
  const a = (Math.atan2(10, 20) * 180) / Math.PI;
  for (const wall of [0, 90, 180]) {
    near(at(a, wall).right, 10, 1e-9);
    near(at(-a, wall).right, -10, 1e-9);
    assert.equal(headline(at(a, wall)).h.text, '10 m à droite');
    assert.deepEqual(headline(at(-a, wall)).h, { dir: 'left', text: '10 m à gauche' });
  }
  assert.match(phrase(at(-a, 90), QUI), /À ta gauche, environ 10 mètres\. Répète\.$/);
});

test('côté paroi ou côté vide ; animal plus haut ; cap 360 comme 0', () => {
  const back = locate(made(pt(20, 0, 1000), pt(30, 0, 1015)));
  near(back.wall, 10, 1e-9);
  assert.deepEqual(headline(back).more, ['10 m côté paroi', '10 m à plat', '18 m en ligne directe']);
  assert.deepEqual(headline(back).v, { dir: 'up', text: '15 m plus haut' });
  assert.equal(phrase(back, QUI), 'Corde 1 de Drone. Chien plus haut, environ 15 mètres. Dans ton axe. Répète.');
  const a = locate(made(pt(20, 360), pt(30, 360), 360)),
    b = locate(made(pt(20, 0), pt(30, 0), 0));
  near(a.n, b.n, 1e-9);
  near(a.e, b.e, 1e-9);
  near(a.right, b.right, 1e-9);
  near(a.wall, b.wall, 1e-9);
});

test('seuil de 2 m : en dessous, à ta hauteur et dans ton axe ; à 2 m, chiffré', () => {
  const l = (dz, right) => ({ ...locate(fiche()), dz, right, wall: 0 });
  for (const s of [1, -1]) {
    assert.deepEqual(headline(l(1.9 * s, 1.9 * s)).v, { dir: 'level', text: 'À ta hauteur' });
    assert.deepEqual(headline(l(1.9 * s, 1.9 * s)).h, { dir: 'axis', text: 'Dans ton axe' });
  }
  assert.equal(phrase(l(1.9, 1.9), QUI), 'Corde 1 de Drone. Chien à ta hauteur. Dans ton axe. Répète.');
  assert.equal(headline(l(2, 2)).v.text, '2 m plus haut');
  assert.equal(headline(l(-2, -2)).v.text, '2 m plus bas');
  assert.equal(headline(l(2, 2)).h.text, '2 m à droite');
  assert.equal(headline(l(2, -2)).h.text, '2 m à gauche');
  assert.equal(headline({ ...l(5, 5), wall: 1.9 }).more[0], '12 m à plat', 'écart côté paroi trop petit : tu');
  assert.equal(headline({ ...l(5, 5), wall: 2 }).more[0], '2 m côté paroi');
});

test('arrondi : au mètre sous 100 m, à 5 m au-delà', () => {
  assert.equal(LIMITS.step5, 100);
  assert.deepEqual([99.4, -99.4, 102, 103, -103, 148].map(roundM), [99, 99, 100, 105, 105, 150]);
});

test('sans cap face à la paroi : direction en toutes lettres', () => {
  const nocap = (p) => ({ ...p, cap: undefined }),
    f = fiche({ wall: null, sec: nocap(SEC), ani: nocap(ANI) }),
    l = locate(f);
  assert.equal(wallCap(f), null);
  assert.equal(l.right, null);
  assert.equal(l.wall, null);
  assert.deepEqual(headline(l).h, { dir: 'card', text: "12 m vers l'ouest" });
  assert.deepEqual(headline(l).more, ['12 m à plat', '19 m en ligne directe']);
  assert.equal(
    phrase(l, QUI),
    "Corde 1 de Drone. Chien plus bas, environ 15 mètres. Vers l'ouest, environ 12 mètres. Répète."
  );
  assert.equal(announce(f, NOW).ok, true);
  const same = locate({ ...f, ani: { ...f.sec } });
  assert.deepEqual(headline(same).h, { dir: 'axis', text: 'Dans ton axe' });
  assert.match(phrase(same, QUI), /Dans ton axe\. Répète\.$/);
});

test('les huit directions, en secteurs de 45° centrés', () => {
  assert.deepEqual([0, 45, 90, 135, 180, 225, 270, 315].map(cardinal), [
    'le nord',
    'le nord-est',
    "l'est",
    'le sud-est',
    'le sud',
    'le sud-ouest',
    "l'ouest",
    'le nord-ouest'
  ]);
  assert.deepEqual([22, 23, 337, 338, 360].map(cardinal), [
    'le nord',
    'le nord-est',
    'le nord-ouest',
    'le nord',
    'le nord'
  ]);
});

test('phrase : en-tête seulement avec les deux noms, animal par défaut, rien sans dénivelé', () => {
  const l = locate(fiche()),
    fin = 'plus bas, environ 15 mètres. À ta droite, environ 10 mètres. Répète.';
  assert.equal(phrase(l, { to: ' Corde 1 ', from: ' Drone ', animal: ' Chien ' }), PHRASE);
  assert.equal(phrase(l, { to: 'Corde 1', from: '  ', animal: '' }), `Animal ${fin}`);
  assert.equal(phrase(l, {}), `Animal ${fin}`);
  assert.equal(phrase(null, QUI), '');
  assert.equal(phrase(locate(fiche({ ani: { ...ANI, alt: 0 } })), QUI), '');
});

test('fiche vide : les deux points manquent, porte fermée', () => {
  for (const how of ['coord', 'polar']) {
    const f = { how, sec: null, ani: null, wall: null, moved: null, far: false },
      a = announce(f, NOW);
    assert.deepEqual(ids(f), ['missing:stop:sec', 'missing:stop:ani']);
    assert.equal(a.ok, false);
    assert.equal(a.loc, null);
  }
});

test('position incomplète : un seul « manquant » par point, ni « moved » ni « far »', () => {
  const f = polar({ moved: true, sec: { ...SEC, dist: null, cap: null } });
  assert.deepEqual(ids(f), ['missing:stop:sec']);
});

test('altitude absente, à 0 ou hors limites : porte fermée, pas de phrase', () => {
  for (const alt of [0, undefined, null, NaN]) {
    const f = fiche({ ani: { ...ANI, alt } }),
      a = announce(f, NOW);
    assert.deepEqual(ids(f), ['alt:stop:ani'], String(alt));
    assert.equal(a.ok, false);
    assert.equal(a.loc.dz, null);
    assert.equal(a.loc.direct, null);
    assert.equal(phrase(a.loc, QUI), '');
    // jamais « à ta hauteur » pour une altitude inconnue
    assert.equal(headline(a.loc).v, null);
    assert.deepEqual(headline(a.loc).more, ['8 m côté vide', '12 m à plat']);
  }
  for (const alt of [-10, 0.5, 5000]) {
    const f = fiche({ sec: { ...SEC, alt } });
    assert.deepEqual(ids(f).slice(0, 1), ['alt:stop:sec'], String(alt));
    assert.equal(announce(f, NOW).ok, false);
  }
  for (const alt of [1, 4999]) assert.deepEqual(ids(fiche({ sec: { ...SEC, alt }, ani: { ...ANI, alt } })), []);
});

test('valeurs impossibles : portée, cap, latitude, longitude', () => {
  for (const over of [{ dist: 0 }, { dist: -5 }, { dist: 1201 }, { cap: -1 }, { cap: 361 }])
    assert.ok(ids(polar({ ani: { ...ANI, ...over } })).includes('range:stop:ani'), JSON.stringify(over));
  for (const over of [{ dist: 1200 }, { cap: 0 }, { cap: 360 }])
    assert.ok(!ids(polar({ ani: { ...ANI, ...over } })).includes('range:stop:ani'), JSON.stringify(over));
  for (const over of [{ lat: 91 }, { lon: -181 }])
    assert.ok(ids(fiche({ sec: { ...SEC, ...over } })).includes('range:stop:sec'), JSON.stringify(over));
});

test('point non relu : à confirmer', () => {
  const f = fiche({ sec: { ...SEC, read: false } });
  assert.deepEqual(ids(f), ['read:ask:sec']);
  assert.equal(announce(f, NOW).ok, false);
});

test('en distance et cap : la question « le drone a-t-il bougé ? »', () => {
  assert.deepEqual(ids(polar({ moved: null })), ['moved:ask']);
  assert.deepEqual(ids(polar({ moved: undefined })), ['moved:ask']);
  assert.deepEqual(ids(polar({ moved: true })), ['moved:stop']);
  assert.match(checks(polar({ moved: true }), NOW)[0].text, /refaire les deux mesures/);
  assert.equal(announce(polar({ moved: null }), NOW).ok, false);
  assert.equal(announce(polar({ moved: true }), NOW).ok, false);
  assert.equal(announce(polar({ moved: false }), NOW).ok, true);
  assert.deepEqual(ids(fiche({ moved: true })), [], 'sans objet en coordonnées');
});

test('plus de 300 m entre les deux points : à confirmer', () => {
  const f = made(pt(100, 0), pt(401, 0));
  assert.deepEqual(ids(f), ['far:ask']);
  assert.equal(announce(f, NOW).ok, false);
  assert.equal(announce({ ...f, far: true }, NOW).ok, true);
  assert.deepEqual(ids(made(pt(100, 0), pt(399, 0))), []);
  // l'écart compté est celui en ligne directe ; sans altitude, celui à plat
  assert.deepEqual(ids(made(pt(100, 0, 1000), pt(350, 0, 1200))), ['far:ask']);
  assert.deepEqual(ids(made(pt(100, 0, 0), pt(401, 0))), ['alt:stop:sec', 'far:ask']);
});

test('mesure de 11 minutes : alerte, la porte reste ouverte', () => {
  const f = fiche({ ani: { ...ANI, t: NOW - 11 * 60000 } }),
    a = announce(f, NOW);
  assert.deepEqual(ids(f), ['old:warn:ani']);
  assert.match(a.checks[0].text, /11 minutes.*a pu bouger/);
  assert.equal(a.ok, true);
  assert.deepEqual(ids(fiche({ ani: { ...ANI, t: NOW - LIMITS.old } })), []);
});

test('photo ancienne choisie dans la galerie : l’âge se dit en heures, puis en jours', () => {
  const old = (h) =>
    checks({ how: 'coord', sec: { alt: 1354, lat: 45, lon: 5, t: NOW - h * 3600000, read: true } }, NOW).find(
      (c) => c.id === 'old'
    ).text;
  assert.match(old(1), /date de 60 minutes/);
  assert.match(old(5.5), /date de plus de 5 heures/);
  assert.match(old(80), /date de plus de 3 jours/);
});

test('ordre : stop, puis ask, puis warn', () => {
  const old = NOW - 20 * 60000,
    f = polar({ moved: null, sec: { ...SEC, t: old, read: false }, ani: { ...ANI, alt: 0 } });
  assert.deepEqual(ids(f), ['alt:stop:ani', 'read:ask:sec', 'moved:ask', 'old:warn:sec']);
  for (const c of checks(f, NOW)) assert.ok(c.text.length > 10);
});
