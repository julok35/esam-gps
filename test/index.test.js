// L'index des modules (js/CLAUDE.md), lu par les agents à la place du code, suit le code : `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { build, exportsOf, roleOf } from '../outils/index.js';

test('index des modules à jour (sinon : npm run index)', async () => {
  const kept = readFileSync(new URL('../js/CLAUDE.md', import.meta.url), 'utf8');
  assert.ok(kept === (await build()), 'js/CLAUDE.md ne correspond plus aux modules de js/ : relancer `npm run index`');
});

test('index : noms exportés, déclarations à plusieurs noms comprises ; rôle = première phrase de l’en-tête', () => {
  const src = [
    '/* Rôle du module : ce qu’il fait (sans DOM).',
    '   Suite du commentaire. */',
    'export const A = 1, // premier',
    '  B = 2;',
    'const C = 3;',
    'export async function lire(x) {',
    '  const D = x;',
    '  return D;',
    '}',
    'export const f = (v) => v;'
  ].join('\n');
  assert.deepEqual(exportsOf(src), ['A', 'B', 'lire', 'f']);
  assert.equal(roleOf(src), 'Rôle du module : ce qu’il fait (sans DOM).');
});
