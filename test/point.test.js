// Point affiché, partie calcul (js/point/point-calc.js) : ce que la tuile montre pour comparer, prévenir et transmettre.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from '../js/core/parser.js';
import { checkPoint } from '../js/core/go.js';
import { confidence } from '../js/core/trust.js';
import { srcLines, goStop, warnings, eqRows, eqText, undoable } from '../js/point/point-calc.js';

// lecture d'un texte saisi, avec sa confiance comme la calcule js/app.js (render)
const read = (t) => {
  const r = parse(t);
  assert.ok(r.ok, t);
  r.trust = confidence({ manual: true, notes: r.best.notes.length, alts: r.alts.length });
  return r;
};

test('srcLines : la lecture se compare dans le format de sa source', () => {
  assert.deepEqual(srcLines(read('45.1033, 5.9139').best), [
    ['Latitude', '45.1033'],
    ['Longitude', '5.9139']
  ]);
  assert.deepEqual(srcLines(read("N 45°06.199' E 005°54.834'").best), [
    ['Latitude', "N 45°06.199'"],
    ['Longitude', "E 005°54.834'"]
  ]);
  assert.deepEqual(srcLines(read('45°06\'11.9"N 5°54\'50.0"E').best), [
    ['Latitude', 'N 45°06\'11.9"'],
    ['Longitude', 'E 005°54\'50.0"']
  ]);
  assert.deepEqual(srcLines(read('31T 714000 4998000').best), [
    ['Zone', '31T'],
    ['Est', '714000'],
    ['Nord', '4998000']
  ]);
});

test('srcLines : longitude d’abord quand la source l’écrit ainsi (format DJI)', () => {
  const c = { ...read('45.1033, 5.9139').best, lonFirst: true };
  assert.deepEqual(
    srcLines(c).map((x) => x[0]),
    ['Longitude', 'Latitude']
  );
});

test('goStop : rien ne ferme AirOps pour un point en France, une raison sinon', () => {
  assert.equal(goStop(checkPoint(45.1033, 5.9139)), null);
  assert.match(goStop(checkPoint(40.4168, -3.7038)), /hors de France/);
  assert.match(goStop({ ok: false, swap: true }), /inversées/);
});

test('warnings : rien pour une lecture nette, chaque doute dit une fois', () => {
  const ok = read('45.1033, 5.9139');
  assert.deepEqual(warnings(ok, ok.best), []);
  const two = read('48.8566, 2.3522 puis 45.1, 5.9');
  assert.deepEqual(warnings(two, two.best), ['Plusieurs lectures possibles : comparez avec votre source.']);
  assert.match(warnings({ ...two, ocr: true }, two.best)[0], /la photo/);
  // hors de France : la note de la lecture laisse la place à ce qui reste fermé
  const far = read('40.4168, -3.7038'),
    w = warnings(far, far.best);
  assert.equal(w.length, 1);
  assert.match(w[0], /AirOps et Itinéraire restent fermés/);
});

test('warnings : confiance d’une photo dite quand elle n’est pas bonne', () => {
  const r = { ...read('45.1033, 5.9139'), ocr: true, trust: { pct: 62, level: 'check', why: ['photo floue'] } };
  assert.deepEqual(warnings(r, r.best), ['Confiance 62 % : photo floue.']);
  r.trust.level = 'ok';
  assert.deepEqual(warnings(r, r.best), []);
});

test('eqRows, eqText : autres formats, lieu ajouté au message s’il est connu', () => {
  const c = { lat: 45.1033, lon: 5.9139 };
  assert.deepEqual(
    eqRows(c).map((x) => x[0]),
    ['DD', 'Lat', 'Lon', 'DMM', 'DMS', 'UTM']
  );
  assert.deepEqual(eqRows(c)[0][1], ['45.103300, 5.913900']);
  const t = eqText(c, 'Vizille (38)').split('\n');
  assert.equal(t[0], 'Point ESAM');
  assert.equal(t[1], 'DD : 45.103300, 5.913900');
  assert.equal(t.length, 6); // Lat et Lon seuls ne sont pas répétés
  assert.equal(t[5], 'Vizille (38)');
  assert.equal(eqText(c, '').split('\n').length, 5);
});

test('undoable : la vérification ne s’annule que si la lecture d’origine était douteuse', () => {
  const ok = { ...read('45.1033, 5.9139'), verified: true },
    doubt = { ...read('5.9139, 45.1033'), verified: true };
  assert.equal(undoable(ok, null), false);
  assert.equal(undoable(doubt, null), true);
  // photo corrigée aux molettes : c'est sa lecture d'origine qui compte
  const fixed = (p) => ({ fix: {}, r: { res: { p } } });
  assert.equal(undoable(ok, fixed(read('5.9139, 45.1033'))), true);
  assert.equal(undoable(doubt, fixed(read('45.1033, 5.9139'))), false);
  assert.equal(undoable(ok, { fix: {}, r: null }), false);
});
