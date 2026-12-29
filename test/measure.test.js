import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  sampleLine,
  measure,
  walk,
  measureLines,
  nextLetter,
  cleanMarks,
  moveLine,
  around
} from '../js/map/measure-calc.js';
import { distM } from '../js/core/geo.js';

// Piste 4×4 → Vanda, 25/12/2026 : 193 m à plat, de 900 à 1 009 m
const PISTE = { lat: 45.224253, lon: 5.623412 },
  VANDA = { lat: 45.222517, lon: 5.623517 },
  S = sampleLine(PISTE, VANDA),
  D = S[S.length - 1].d,
  even = S.map((q) => 900 + (109 * q.d) / D),
  row = (m, k) => (measureLines(m).rows.find((r) => r[0] === k) || [])[1];

test('mesure d’une pente régulière : les valeurs du cas Vanda', () => {
  const m = measure(S, even);
  assert.equal(Math.round(m.d), 193);
  assert.equal(Math.round(m.dz), 109);
  assert.equal(Math.round(m.pct), 56);
  assert.ok(Math.abs(m.deg - 29.4) < 0.1);
  assert.ok(Math.abs(m.real - 222) < 1);
  assert.equal(Math.round(m.b), 178);
  assert.ok(m.step > 9 && m.step < 11, 'tronçons de 10 m');
  assert.deepEqual(m.steep, []);
  assert.deepEqual(walk(m), [25, 30]);
  assert.equal(row(m, 'Azimut'), '178° S');
  assert.equal(row(m, 'Pente moyenne'), '56 %, soit 29,4°');
});

test('passages raides réunis, avertissement de neige ; à la descente aussi', () => {
  const zs = [0, 2, 10, 18, 20, 28].map((z) => z + 1000),
    s = zs.map((z, i) => ({ lat: 45 + i * 9e-5, lon: 5, d: i * 10 }));
  assert.deepEqual(measure(s, zs).steep, [
    [10, 30],
    [40, 50]
  ]);
  assert.match(measureLines(measure(s, zs)).notes.join(' '), /de 10 à 30 m, de 40 à 50 m.*avalanche/);
  assert.equal(measure(s, [...zs].reverse()).steep.length, 2);
});

test('falaise : signalée, sans temps à pied', () => {
  const zs = even.map((z, i) => (i > 9 ? z + 150 : z)),
    L = measureLines(measure(S, zs));
  assert.match(L.notes[0], /falaise/);
  assert.ok(!L.rows.some((r) => /pied/.test(r[0])));
});

test('sans altitudes, ou trop espacées : rien d’inventé', () => {
  for (const zs of [null, [], even.map((z, i) => (i === 3 ? null : z))]) {
    const m = measure(S, zs);
    assert.equal(m.dz, undefined);
    assert.equal(measureLines(m).rows.length, 2, 'distance et azimut seulement');
  }
  const m = measure(S, even, true);
  assert.equal(m.steep, undefined);
  assert.match(measureLines(m).notes.join(' '), /approchées/);
  assert.equal(measure(sampleLine(VANDA, VANDA), [900, 900]).dz, undefined, 'même endroit : pas de pente');
});

test('longue distance : 200 échantillons au plus, longueur des tronçons dite', () => {
  const s = sampleLine(PISTE, { lat: 45.3, lon: 5.7 });
  assert.ok(s.length <= 200);
  assert.match(
    measureLines(
      measure(
        s,
        s.map(() => 800)
      )
    ).notes.join(' '),
    /tronçons de \d+ m/
  );
});

test('repères : lettre libre, relecture du téléphone sans entrée abîmée', () => {
  assert.equal(nextLetter([{ id: 'A' }, { id: 'C' }]), 'B');
  const ok = { id: 'A', lat: 45, lon: 5, name: 'Piste' };
  assert.deepEqual(cleanMarks([ok, { ...ok }, { id: 'B', lat: 95, lon: 5 }, { id: '<b>', lat: 45, lon: 5 }, null]), [
    ok
  ]);
  assert.deepEqual(cleanMarks('x'), []);
});

test('repère déplacé : distance et direction dites avant de confirmer ; cadre autour de lui', () => {
  const a = { lat: 45, lon: 5 },
    said = (b) => moveLine(a, b).replace(/\s/g, ' ');
  assert.equal(said({ lat: 45 - 120 / 111195, lon: 5 }), '120 m (S)');
  assert.equal(said({ lat: 45, lon: 5.02 }), '1,57 km (E)');
  assert.equal(said(a), '0 m', 'même endroit : pas de direction');
  const [sw, ne] = around(a, 200).map(([lat, lon]) => ({ lat, lon }));
  assert.ok(Math.abs(distM(sw, { lat: sw.lat, lon: ne.lon }) - 400) < 2);
  assert.ok(Math.abs(distM(sw, { lat: ne.lat, lon: sw.lon }) - 400) < 2);
});
