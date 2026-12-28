// Favori Pat'rouille : l'adresse fournie par l'appli tient dans un favori de téléphone, et le script ne peut ni
// envoyer ni garder ce qu'il lit. Son comportement sur une fiche est vérifié dans un navigateur (e2e/favori.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { CODE } from '../js/share/favori-code.js';
import { favoriUrl, FAVORI_MAX } from '../js/share/favori.js';

const APP = 'https://julok35.github.io/esam-gps/',
  url = favoriUrl(APP);

test("l'adresse du favori tient dans le champ URL d'un favori de téléphone", () => {
  assert.ok(url.length < FAVORI_MAX, `${url.length} caractères`);
  // même installée sous une adresse plus longue (copie du dépôt dans l'organisation ESAM)
  assert.ok(favoriUrl('https://equipe-de-secours-animalier-en-montagne.github.io/esam-gps/').length < FAVORI_MAX);
});

test("l'adresse du favori est un script entier, que le navigateur décode tel quel", () => {
  assert.ok(url.startsWith('javascript:(()=%3E{'));
  assert.ok(url.endsWith('})()'), 'fin du script : repère donné à qui le colle dans un favori');
  // aucun caractère qu'un navigateur transforme ou refuse dans une adresse
  assert.doesNotMatch(url, /[#\s"<>`\\^|\u0080-\uffff]/);
  assert.equal(decodeURIComponent(url.slice('javascript:'.length)), CODE.replace('APPLI_URL', APP));
});

test('le favori renvoie vers cette appli, par un lien qui ne porte que le point', () => {
  assert.equal(CODE.split('APPLI_URL').length, 2, "une seule adresse d'appli");
  assert.ok(CODE.includes("'noreferrer'"), "l'appli ne sait pas de quelle fiche vient le point");
  assert.ok(!url.includes('APPLI_URL'));
});

test("le favori ne tourne que sur une fiche intervention de Pat'rouille", () => {
  assert.ok(CODE.includes('/^patrouille\\.esam-secours\\.fr\\/inter\\/\\d/.test(location.host+location.pathname)'));
});

test("le favori ne peut ni envoyer ni garder ce qu'il lit", () => {
  for (const interdit of [
    'fetch',
    'XMLHttpRequest',
    'sendBeacon',
    'WebSocket',
    'EventSource',
    'importScripts',
    'import(',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'cookie',
    'postMessage',
    'window.open',
    'location.href',
    'location.assign',
    'location.replace',
    '.src',
    'innerHTML',
    'insertAdjacentHTML',
    'document.write',
    'eval(',
    'Function('
  ])
    assert.ok(!CODE.includes(interdit), interdit);
  // une seule adresse dans tout le script : celle de l'appli, mise à la place d'APPLI_URL
  assert.doesNotMatch(CODE, /https?:|\/\/[a-z]/);
  // tout ce qui vient de la carte passe par enTexte (DOMParser, inerte) puis textContent
  assert.equal(CODE.split('.textContent=').length - 1 >= 4, true);
});

test('la version réduite du favori correspond à sa source', async (t) => {
  let build;
  try {
    build = await import('../favori/build.js');
  } catch (e) {
    t.skip('terser absent (npm install) : comparaison non faite');
    return;
  }
  assert.equal(
    readFileSync(new URL('../js/share/favori-code.js', import.meta.url), 'utf8'),
    await build.moduleText(),
    'favori/patrouille.js a changé : relancer `npm run favori`'
  );
});
