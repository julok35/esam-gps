// Tests de la saisie DJI Pilot 2 (js/drone/pilot.js) : `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pilotDM } from '../js/drone/pilot.js';

test('Pilot 2 : degrés entiers et minutes à 4 décimales', () => {
  assert.deepEqual(pilotDM(5.9139), { d: '5', m: '54.8340' });
  assert.deepEqual(pilotDM(45.103317), { d: '45', m: '6.1990' });
});

test('Pilot 2 : signe porté par les degrés, minutes arrondies à 60 reportées sur le degré suivant', () => {
  assert.deepEqual(pilotDM(-1.5), { d: '-1', m: '30.0000' });
  assert.deepEqual(pilotDM(5.9999999999), { d: '6', m: '0.0000' });
});
