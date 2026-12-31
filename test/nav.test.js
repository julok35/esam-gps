// Écrans de l'appli : l'écran affiché d'après le défilement, les pastilles de la barre, et la page elle-même (chaque
// écran a son onglet, chaque bouton mène à un écran qui existe, chaque pictogramme est dessiné).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { SCREENS, screenAt, badges, waiting } from '../js/core/nav.js';
import { KINDS } from '../js/core/kinds.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('écran affiché : le plus proche de la position de défilement, jamais hors des écrans', () => {
  assert.equal(screenAt(0, 390, 7), 0);
  assert.equal(screenAt(390, 390, 7), 1);
  assert.equal(screenAt(194, 390, 7), 0, 'moins de la moitié glissée : encore le premier');
  assert.equal(screenAt(196, 390, 7), 1, 'plus de la moitié glissée : le suivant');
  assert.equal(screenAt(6 * 390 + 40, 390, 7), 6, 'rebond en bout de course');
  assert.equal(screenAt(-30, 390, 7), 0);
  assert.equal(screenAt(800, 0, 7), 0, 'page pas encore mesurée');
});

test('écran sans rien à montrer : un point douteux est nommé, il n’est pas dit absent', () => {
  const none = waiting('empty'),
    doubt = waiting('check');
  for (const k of ['send', 'drone']) {
    assert.match(none[k].title, /^Pas encore de point/);
    assert.equal(none[k].go, 'Lire un point');
    assert.match(doubt[k].title, /^Point à vérifier/);
    assert.match(doubt[k].hint, /douteuse.*corrigez-la ou confirmez-la/, 'la cause, et comment en sortir');
    assert.equal(doubt[k].go, 'Vérifier le point');
  }
  assert.match(doubt.send.hint, /Rien n’est transmis/);
  assert.deepEqual(waiting('ok'), none, 'tout autre état : le texte du point absent');
  // la page porte ce que le module remplit
  for (const id of ['sendEmpty', 'droneEmpty']) {
    const at = html.indexOf(`id="${id}"`),
      part = html.slice(at, html.indexOf('</div>', at));
    for (const cls of ['class="tt"', 'class="hint flush"', 'class="none-go"'])
      assert.ok(part.includes(cls), `${id} : ${cls}`);
  }
});

test('pastilles : rien sans point, point prêt, point à vérifier, points du suivi', () => {
  assert.deepEqual(badges({ state: 'empty', send: false, drone: false, track: 0 }), {});
  const ok = badges({ state: 'ok', send: true, drone: true, track: 3 });
  assert.deepEqual(Object.keys(ok), ['send', 'drone', 'track']);
  assert.equal(ok.track.text, '3');
  assert.equal(ok.track.label, '3 points au suivi');
  assert.equal(badges({ state: 'ok', send: true, drone: true, track: 1 }).track.label, '1 point au suivi');
  // point douteux : signalé sur l'onglet Point, et rien n'est annoncé prêt à envoyer
  const doubt = badges({ state: 'check', send: false, drone: false, track: 0 });
  assert.deepEqual(Object.keys(doubt), ['point']);
  assert.equal(doubt.point.kind, 'warn');
});

test('page : un écran et un onglet par nom, dans le même ordre', () => {
  const scr = [...html.matchAll(/<section class="scr" id="scr-(\w+)"/g)].map((m) => m[1]),
    tabs = [...html.matchAll(/<button class="tab" type="button" data-nav="(\w+)" aria-controls="scr-(\w+)"/g)];
  assert.deepEqual(scr, SCREENS);
  assert.deepEqual(
    tabs.map((m) => m[1]),
    SCREENS
  );
  for (const m of tabs) assert.equal(m[1], m[2]);
  for (const k of SCREENS) assert.match(html, new RegExp(`id="tb-${k}"`), `pastille de l'onglet ${k}`);
});

test('page : chaque bouton « aller à » mène à un écran qui existe', () => {
  const go = [...html.matchAll(/data-nav="(\w+)"/g)].map((m) => m[1]);
  assert.ok(go.length > SCREENS.length, 'des boutons en plus des onglets');
  for (const k of go) assert.ok(SCREENS.includes(k), k);
});

test('pictogrammes : chaque symbole appelé (page et modules) est dans la planche', () => {
  const have = new Set([...html.matchAll(/<symbol id="i-([\w-]+)"/g)].map((m) => m[1])),
    used = [...html.matchAll(/href="#i-([\w-]+)"/g)].map((m) => m[1]),
    js = new URL('../js/', import.meta.url),
    // tous les modules, sauf le favori réduit (fabriqué, sans pictogramme)
    mods = readdirSync(js, { recursive: true }).filter((f) => f.endsWith('.js') && !f.endsWith('favori-code.js'));
  for (const f of mods)
    for (const m of readFileSync(new URL(f.replace(/\\/g, '/'), js), 'utf8').matchAll(/ico\(\s*'([\w-]+)'\s*\)/g))
      used.push(m[1]);
  for (const x of KINDS) used.push(`k-${x.k}`); // kinds.kindPin
  assert.ok(used.length > 20);
  for (const k of used) assert.ok(have.has(k), `symbole « ${k} » absent de la planche`);
  for (const k of have) assert.ok(used.includes(k), `symbole « ${k} » jamais appelé`);
});
