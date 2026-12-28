// Rangement de js/ (docs/architecture.md) : le sens des imports entre dossiers tient tout seul : `npm test`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';

const root = new URL('../js/', import.meta.url),
  files = readdirSync(root, { recursive: true })
    .map((f) => f.replace(/\\/g, '/'))
    .filter((f) => f.endsWith('.js')),
  // modules importés par un fichier, chemins depuis js/
  imports = (f) =>
    [...readFileSync(new URL(f, root), 'utf8').matchAll(/^(?:import|\} from|export .* from)[^'\n]*'(\.[^']+)'/gm)].map(
      (m) => posix.normalize(posix.join(posix.dirname(f), m[1]))
    );

test('le socle (js/core/) n’importe aucun autre dossier', () => {
  for (const f of files.filter((f) => f.startsWith('core/')))
    for (const i of imports(f)) assert.ok(i.startsWith('core/'), `${f} importe ${i}`);
});

test('un module de calcul (*-calc.js) n’importe pas son écran', () => {
  const calc = files.filter((f) => f.endsWith('-calc.js'));
  assert.ok(calc.length >= 5);
  for (const f of calc) assert.ok(!imports(f).includes(f.replace('-calc.js', '.js')), f);
});

test('la chaîne de lecture d’une photo n’importe pas la photo affichée (photo/ocr.js)', () => {
  // une photo d'un lot se lit sans être affichée (js/photo/CLAUDE.md)
  for (const f of ['image', 'prep', 'reader', 'pipeline', 'shot'].map((n) => `photo/${n}.js`))
    assert.ok(!imports(f).includes('photo/ocr.js'), f);
});

test('chaque module a un en-tête qui dit son rôle (repris par l’index, js/CLAUDE.md)', () => {
  for (const f of files) assert.match(readFileSync(new URL(f, root), 'utf8'), /^\/\* \S/, f);
});

test('aucun module ne dépasse 600 lignes : le découper par rôle avant d’y ajouter (CLAUDE.md, règle 3)', () => {
  // même seuil et même compte que l'index (BIG dans outils/index.js)
  for (const f of files) {
    const n = readFileSync(new URL(f, root), 'utf8').split('\n').length;
    assert.ok(n <= 600, `${f} : ${n} lignes`);
  }
});

test('aucun import relatif ne mène hors de js/ ni vers un fichier absent', () => {
  for (const f of files) for (const i of imports(f)) assert.ok(files.includes(i), `${f} importe ${i}`);
});
