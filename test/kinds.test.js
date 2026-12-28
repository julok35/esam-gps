// Types de points (js/core/kinds.js) et leur place dans le suivi : trajet, message, lien, GPX, repères.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { KINDS, cleanKind, kindName, kindFrom, isAnimal, kindPin, kindSelect } from '../js/core/kinds.js';
import {
  legs,
  stats,
  trackText,
  encodeTrack,
  decodeTrack,
  toGPX,
  parseGPX,
  mergeTracks,
  placePoint
} from '../js/track/track-calc.js';
import { cleanMarks } from '../js/map/measure-calc.js';

const H = 3600000,
  // collier le matin, requérant sur place à midi, animal aperçu le soir
  pts = [
    { lat: 45.2, lon: 6.2, t: 8 * H, label: 'collier', kind: 'garmin' },
    { lat: 45.3, lon: 6.3, t: 12 * H, label: '', kind: 'req' },
    { lat: 45.21, lon: 6.214, t: 17.5 * H, label: 'près du lac', kind: 'vu' }
  ];

test('types : nom et clé se retrouvent, un type inconnu est écarté, chacun a sa couleur', () => {
  const css = readFileSync(new URL('../app.css', import.meta.url), 'utf8');
  for (const x of KINDS) {
    assert.equal(kindFrom(kindName(x.k)), x.k);
    assert.ok(css.includes(`.k-${x.k} {`), x.k);
  }
  assert.equal(cleanKind('"><b>'), '');
  assert.equal(cleanKind(undefined), '');
  assert.equal(kindPin('', 1), '');
  assert.match(kindSelect('vu', 'data-tp="0"', 'du point 1'), /value="vu" selected/);
});

test('personnes : hors du trajet ; un point sans type est une position de l’animal', () => {
  assert.ok(isAnimal({}) && isAnimal({ kind: 'ent' }));
  assert.ok(!isAnimal({ kind: 'req' }) && !isAnimal({ kind: 'sec' }));
  const L = legs(pts);
  assert.equal(L.length, 1);
  assert.deepEqual([L[0].from, L[0].i], [0, 2]);
  assert.ok(Math.abs(L[0].d - 1555) < 30, `distance ${L[0].d}`);
  assert.equal(stats(pts).total, stats([pts[0], pts[2]]).total);
  assert.equal(stats([pts[1]]).total, 0);
});

test('message : type et étiquette de chaque point, étape comptée depuis la dernière position de l’animal', () => {
  const t = trackText(pts, 'Pirate', [1000, 1500, 1100]);
  assert.match(t, /1\. .* Garmin confirmé, collier : 45\.2/);
  assert.match(t, /2\. .* Requérant : 45\.3.*\n3\. .* Animal aperçu, près du lac : /);
  assert.match(t, /depuis le point 1, .*dénivelé \+100 m/);
  assert.doesNotMatch(trackText([pts[1]]), /Total/);
});

test('lien : type gardé, absent s’il n’est pas précisé, inconnu ignoré', () => {
  const back = decodeTrack(`#${encodeTrack('Pirate', pts)}`);
  assert.deepEqual(
    back.points.map((p) => p.kind),
    ['garmin', 'req', 'vu']
  );
  assert.match(encodeTrack('', [{ lat: 1, lon: 2, t: 0 }]), /,0,$/);
  const odd = decodeTrack('#s=Rex~45.2,6.2,100,a,autre').points[0];
  assert.equal(odd.label, 'a');
  assert.ok(!('kind' in odd));
});

test('GPX : type dans le nom et dans <type>, relu sans polluer l’étiquette ; trace de l’animal seul', () => {
  const g = toGPX('Pirate', pts);
  assert.match(g, /<name>1 · Garmin confirmé · collier<\/name><type>Garmin confirmé<\/type>/);
  assert.match(g, /<name>2 · Requérant<\/name>/);
  assert.equal((g.match(/<trkpt /g) || []).length, 2);
  assert.deepEqual(
    parseGPX(g).points.map((p) => [p.kind, p.label]),
    [
      ['garmin', 'collier'],
      ['req', ''],
      ['vu', 'près du lac']
    ]
  );
  // une seule position : repère tracé autour d'elle
  assert.ok((toGPX('', pts.slice(0, 2)).match(/<trkpt lat="45\.2/g) || []).length > 20);
  assert.doesNotMatch(toGPX('', []), /<trk>/);
});

test('fusion et ajout : type gardé ; reçu pour un point qui n’en avait pas, jamais remplacé', () => {
  const bare = { ...pts[0], kind: undefined };
  assert.equal(mergeTracks([bare], [pts[0]])[0].kind, 'garmin');
  assert.equal(bare.kind, undefined, 'suivi d’entrée intact');
  assert.equal(mergeTracks([{ ...pts[0], kind: 'ancien' }], [pts[0]])[0].kind, 'ancien');
  assert.equal(placePoint([], pts[1]).p.kind, 'req');
  const moved = placePoint([{ ...pts[0], k: 'p1' }], { lat: 45.25, lon: 6.2, t: 0, key: 'p1' });
  assert.equal(moved.p.kind, 'garmin', 'photo corrigée : type gardé');
});

test('repères gardés sur le téléphone : type relu, inconnu écarté', () => {
  const m = cleanMarks([
    { id: 'A', lat: 45, lon: 6, name: 'Paul', kind: 'sec' },
    { id: 'B', lat: 45, lon: 6, name: '', kind: 'x' }
  ]);
  assert.equal(m[0].kind, 'sec');
  assert.ok(!('kind' in m[1]));
});
