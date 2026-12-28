/* Scénario de bout en bout du favori Pat'rouille, dans un vrai navigateur : l'appli fournit le favori, le favori lancé
   sur une fausse fiche intervention (servie sous l'adresse de Pat'rouille, avec la carte Leaflet du dépôt) liste les
   points de sa carte sans rien envoyer ni garder, et son lien ouvre le point dans l'appli.
   `npm run e2e` (option : --shots dossier). Comme e2e/parcours.js, il se lance là où Playwright est installé. */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdirSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { favoriUrl } from '../js/share/favori.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch (e) {
  console.error(
    'Playwright introuvable : installez-le hors du dépôt (npm i -g playwright), puis relancez npm run e2e.'
  );
  process.exit(1);
}
const at = process.argv.indexOf('--shots'),
  SHOTS = at > 0 ? process.argv[at + 1] : '';
if (SHOTS) mkdirSync(SHOTS, { recursive: true });

// ---------- Le dépôt servi tel quel ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json'
};
const served = []; // ce que le serveur de l'appli reçoit vraiment : adresse demandée et page d'origine annoncée
const server = createServer((req, res) => {
  served.push({ url: req.url, referer: req.headers.referer || '' });
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
  readFile(join(ROOT, path || 'index.html')).then(
    (b) => {
      res.writeHead(200, { 'Content-Type': MIME[extname(path || '.html')] || 'application/octet-stream' });
      res.end(b);
    },
    () => {
      res.writeHead(404);
      res.end();
    }
  );
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const APP = `http://127.0.0.1:${server.address().port}/index.html`,
  FAVORI = favoriUrl(APP);

// ---------- Fausse fiche intervention ----------
// Données personnelles hors de la carte (appelant), dans une bulle (téléphone) et dans un champ que le favori ne lit
// pas (auteur) : aucune ne doit sortir. L'image de la bulle prouverait un chargement si son HTML était inséré.
const PATROUILLE = 'https://patrouille.esam-secours.fr',
  SAVED = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: [6.57567, 46.19187] } },
      {
        type: 'Feature',
        properties: { text: 'Position chien', auteur: 'MARTIN Paul' },
        geometry: { type: 'Point', coordinates: [6.565891, 46.194187] }
      },
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [6.5, 46.1],
            [6.6, 46.2]
          ]
        }
      },
      {
        type: 'Feature',
        properties: { name: 'Zone A' },
        geometry: { type: 'Polygon', coordinates: [ring(6.5, 46.2)] }
      },
      {
        type: 'Feature',
        properties: { name: 'Creux' },
        // un U : son centre de gravité tombe dans le creux, hors de la zone
        geometry: {
          type: 'Polygon',
          coordinates: [
            [
              [6.6, 46.2],
              [6.64, 46.2],
              [6.64, 46.24],
              [6.63, 46.24],
              [6.63, 46.21],
              [6.61, 46.21],
              [6.61, 46.24],
              [6.6, 46.24],
              [6.6, 46.2]
            ]
          ]
        }
      },
      {
        type: 'Feature',
        properties: { name: 'Multi' },
        geometry: { type: 'MultiPolygon', coordinates: [[ring(6.4, 46.1, 0.02)], [ring(6.3, 46.1, 0.02)]] }
      }
    ]
  };
function ring(lon, lat, h = 0.04) {
  return [
    [lon, lat],
    [lon + 0.02, lat],
    [lon + 0.02, lat + h],
    [lon, lat + h],
    [lon, lat]
  ];
}
const fiche = (carte) => `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Pat'rouille | ESAM</title>
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css"><script src="/vendor/leaflet/leaflet.js"></script></head><body>
<h1>Intervention 999</h1><p>Appelant : DUPONT Jeanne Tel : 0600000000</p>
<div id="map" style="height:500px"></div>
<script>
${
  carte
    ? `const map = L.map('map').setView([46.2, 6.57], 11);
L.marker([46.209322, 6.576669]).addTo(map).bindPopup("<b>Position d'alerte</b><br>Tel 06 12 34 56 78<img src='https://espion.example/x.png'>");
L.marker([46.209322, 6.576669]).addTo(map);
L.circle([46.209322, 6.576669], { radius: 50 }).addTo(map);
const requerant = L.marker([46.194187, 6.565891]).addTo(map).bindPopup('Position requérant');
L.marker([46.194187, 6.565891]).addTo(map).bindPopup('Position requérant');
L.circleMarker([46.2, 6.6], { radius: 8 }).addTo(map).bindTooltip('Patloc Position 2026-11-28 15:08:12');
L.rectangle([[46.3, 6.7], [46.32, 6.74]]).addTo(map).bindTooltip('Rectangle');
L.geoJSON(${JSON.stringify(SAVED)}, {
  pointToLayer: (f, ll) => L.marker(ll, f.properties.text ? { text: f.properties.text } : {})
}).addTo(map);
requerant.openPopup();`
    : ''
}
</script></body></html>`;
const ATTENDU = [
  ['46.209322, 6.576669', "Position d'alerte Tel [tél. masqué]", 'Même endroit : 1 sur 2'],
  ['46.209322, 6.576669', 'Centre du cercle (rayon 50 m)', 'Même endroit : 2 sur 2'],
  ['46.194187, 6.565891', 'Position requérant', 'Même endroit : 1 sur 2'],
  ['46.194187, 6.565891', 'Position chien', 'Même endroit : 2 sur 2'],
  ['46.200000, 6.600000', 'Patloc Position 2026-11-28 15:08:12'],
  ['46.310000, 6.720000', 'Centre de la zone / Rectangle'],
  ['46.191870, 6.575670', 'Sans description'],
  ['46.220000, 6.510000', 'Centre de la zone / Zone A'],
  ['46.217000, 6.620000', 'Centre de la zone (tombe hors de la zone) / Creux'],
  ['46.110000, 6.410000', 'Centre de la zone / Multi'],
  ['46.110000, 6.310000', 'Centre de la zone / Multi']
];

// ---------- Navigateur : tout ce qui part sur le réseau est noté ----------
const browser = await chromium.launch(),
  seen = [];
async function context(viewport) {
  const ctx = await browser.newContext({ viewport, permissions: ['clipboard-read', 'clipboard-write'] });
  await ctx.route('**/*', (route) => {
    const req = route.request(),
      u = new URL(req.url());
    seen.push(req.url());
    if (u.hostname === '127.0.0.1') return route.continue();
    if (u.origin === PATROUILLE && u.pathname.startsWith('/vendor/leaflet/'))
      return readFile(join(ROOT, u.pathname)).then(
        (body) => route.fulfill({ body, contentType: MIME[extname(u.pathname)] }),
        () => route.abort()
      );
    if (u.origin === PATROUILLE && /^\/inter(\/\d+)?$/.test(u.pathname))
      return route.fulfill({ contentType: MIME['.html'], body: fiche(u.pathname !== '/inter/1000') });
    if (u.hostname === 'autre.example' && req.isNavigationRequest())
      return route.fulfill({ contentType: MIME['.html'], body: fiche(false) });
    return route.abort();
  });
  return ctx;
}
const launch = (page) =>
  page.evaluate((u) => {
    location.href = u;
  }, FAVORI);
const panel = (page) =>
  page.evaluate(() => {
    const host = document.getElementById('esam-points-gps');
    if (!host) return null;
    const box = host.shadowRoot.firstChild;
    return {
      title: box.querySelector('b').textContent,
      text: box.innerText,
      rows: [...box.querySelectorAll('a')].map((a) => {
        const row = a.parentNode.parentNode;
        return {
          lines: [...row.children].filter((e) => e !== a.parentNode).map((e) => e.textContent),
          href: a.href,
          rel: a.rel,
          target: a.target
        };
      })
    };
  });
const kept = (page) =>
  page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie]));
let step = '';
function ok(name) {
  console.log(`ok  ${step} : ${name}`);
}

try {
  // ---------- 1. L'appli fournit le favori ----------
  step = 'appli';
  const ctx = await context({ width: 390, height: 844 }),
    app = await ctx.newPage(),
    errors = [];
  app.on('pageerror', (e) => errors.push(e.message));
  // les tuiles de carte, hors du réseau de ce scénario, ne se chargent pas : ce refus n'est pas une erreur de l'appli
  app.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await app.goto(APP);
  await app.locator('#favCard > summary').click();
  assert.equal(await app.locator('#favLink').getAttribute('href'), FAVORI);
  ok('le bouton à glisser porte le favori');
  await app.locator('#favLink').click();
  assert.match(await app.locator('#favMsg').innerText(), /faites-le glisser/);
  assert.equal(app.url(), APP);
  ok("touché, le bouton explique qu'il se glisse, et rien ne se lance dans l'appli");
  await app.locator('#favCopy').click();
  assert.equal(await app.evaluate(() => navigator.clipboard.readText()), FAVORI);
  assert.match(await app.locator('#favMsg').innerText(), /Script copié/);
  ok('« Copier le script » copie le favori entier');
  if (SHOTS) await app.locator('#favCard').screenshot({ path: join(SHOTS, 'favori-tuile.png') });
  assert.deepEqual(errors, []);

  // ---------- 2. Le favori sur une fiche ----------
  step = 'fiche';
  const page = await ctx.newPage(),
    dialogs = [];
  page.on('dialog', (d) => {
    dialogs.push(d.message());
    d.accept();
  });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`${PATROUILLE}/inter/999`);
  await page.waitForLoadState('networkidle');
  const before = seen.length,
    keptBefore = await kept(page),
    bodyBefore = await page.evaluate(() => document.body.children.length);
  await launch(page);
  await page.waitForSelector('#esam-points-gps');
  let p = await panel(page);
  assert.equal(p.title, '11 positions GPS');
  assert.deepEqual(
    p.rows.map((r) => r.lines),
    ATTENDU
  );
  assert.match(p.text, /Tracés non repris : 1/);
  ok('points, zones, cercle et points superposés listés ; doublons fusionnés ; tracé signalé');
  for (const secret of ['DUPONT', '0600000000', '06 12 34 56 78', 'MARTIN', 'espion'])
    assert.ok(!p.text.includes(secret));
  ok("ni l'appelant, ni un téléphone, ni un champ non prévu ne sortent");
  for (const r of p.rows) {
    assert.equal(r.href, `${APP}#${r.lines[0].replace(' ', '')}`);
    assert.equal(r.rel, 'noreferrer');
    assert.equal(r.target, '_blank');
  }
  ok('chaque lien ne porte que « lat,lon », sans la page d’origine');
  await page.waitForTimeout(500);
  assert.equal(seen.length, before, `requêtes : ${JSON.stringify(seen.slice(before))}`);
  assert.equal(await kept(page), keptBefore);
  assert.equal(await page.evaluate(() => document.body.children.length), bodyBefore + 1);
  ok('aucune requête, aucun stockage, la fiche intacte');
  const copyBtn = page.locator('#esam-points-gps button').nth(1); // le premier bouton est la croix
  await copyBtn.click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), '46.209322, 6.576669');
  assert.equal(await copyBtn.innerText(), 'Copié');
  await page.locator('#esam-points-gps button', { hasText: 'Tout copier' }).click();
  const all = (await page.evaluate(() => navigator.clipboard.readText())).split('\n');
  assert.equal(all.length, 11);
  assert.equal(all[3], '46.194187, 6.565891 - Position chien');
  assert.equal(all[6], '46.191870, 6.575670');
  ok('« Copier » et « Tout copier »');
  if (SHOTS) await page.screenshot({ path: join(SHOTS, 'favori-panneau.png') });
  // relancé : un seul panneau
  await launch(page);
  await page.waitForTimeout(300);
  assert.equal(await page.locator('#esam-points-gps').count(), 1);
  ok('relancé, le panneau est remplacé');

  // ---------- 3. Le lien ouvre le point dans l'appli ----------
  step = 'retour';
  const from = served.length,
    [opened] = await Promise.all([
      ctx.waitForEvent('page'),
      page.locator('#esam-points-gps a').nth(3).click() // « Position chien »
    ]);
  await opened.waitForLoadState();
  assert.equal(opened.url(), `${APP}#46.194187,6.565891`);
  await opened.waitForFunction(() => document.getElementById('src').value === '46.194187, 6.565891');
  await opened.waitForFunction(() => document.getElementById('result').innerText.includes('46.194187'));
  ok("le point s'affiche dans GPS ESAM");
  assert.equal(await opened.evaluate(() => document.referrer), '');
  assert.equal(await opened.evaluate(() => window.opener), null);
  await opened.waitForLoadState('networkidle');
  for (const r of served.slice(from)) {
    assert.doesNotMatch(r.url, /46\.194|6\.5658/, 'ce qui suit le # ne part pas vers le serveur');
    assert.doesNotMatch(r.referer, /patrouille/);
  }
  ok("l'appli ne reçoit ni l'adresse de la fiche ni un accès à son onglet");
  await page.locator('#esam-points-gps button', { hasText: '×' }).click();
  assert.equal(await page.locator('#esam-points-gps').count(), 0);
  assert.equal(await page.evaluate(() => document.body.children.length), bodyBefore);
  ok('fermé, le panneau ne laisse rien');

  // ---------- 4. Hors d'une fiche avec carte : un message, rien d'autre ----------
  step = 'refus';
  for (const [url, said] of [
    [`${PATROUILLE}/inter`, /Ouvrez d'abord une fiche intervention/],
    ['https://autre.example/inter/999', /Ouvrez d'abord une fiche intervention/],
    [`${PATROUILLE}/inter/1000`, /Carte introuvable/]
  ]) {
    dialogs.length = 0;
    await page.goto(url);
    await launch(page);
    await page.waitForTimeout(300);
    assert.equal(dialogs.length, 1, url);
    assert.match(dialogs[0], said);
    assert.equal(await page.locator('#esam-points-gps').count(), 0);
  }
  ok('liste des interventions, autre site, fiche sans carte');
  assert.deepEqual(errors, []);

  // ---------- 5. Sur ordinateur : le panneau garde sa largeur ----------
  step = 'ordinateur';
  const wide = await (await context({ width: 1280, height: 800 })).newPage();
  await wide.goto(`${PATROUILLE}/inter/999`);
  await launch(wide);
  await wide.waitForSelector('#esam-points-gps');
  p = await panel(wide);
  assert.equal(p.rows.length, 11);
  assert.equal(
    await wide.evaluate(() => document.getElementById('esam-points-gps').getBoundingClientRect().width),
    380
  );
  ok('même liste, panneau de 380 px');
  if (SHOTS) await wide.screenshot({ path: join(SHOTS, 'favori-ordinateur.png') });
  console.log('\nFavori Pat’rouille : scénario complet réussi.');
} catch (e) {
  console.error(`\nÉCHEC à l'étape « ${step} »\n`, e);
  process.exitCode = 1;
} finally {
  await browser.close();
  server.close();
}
