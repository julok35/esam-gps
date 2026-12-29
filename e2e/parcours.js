/* Scénario de bout en bout dans un vrai navigateur : la même photo, lue seule puis dans un lot, doit donner la même
   chose à chaque étape (point, étapes, zone lue, date, suivi), et les règles de sécurité tenir dans les deux parcours.
   Il suit aussi les écrans de l'appli : pictogrammes du bas, glissement du doigt, écrans vides, aide.
   `npm run e2e` (option : --shots dossier, pour garder des captures au format téléphone). Une partie seulement :
   `npm run e2e:parcours -- --only carte` ne joue que les scénarios dont le titre contient « carte ».
   Playwright n'est pas une dépendance du dépôt : le scénario se lance là où il est installé (il n'est pas dans la CI).
   Les photos sont dessinées dans la page, sauf la vraie photo d'écran Garmin de test/. */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { mkdtempSync, writeFileSync, utimesSync, rmSync, mkdirSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { tmpdir } from 'node:os';
import { join, extname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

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
const only = process.argv.indexOf('--only'),
  ONLY = only > 0 ? String(process.argv[only + 1] || '').toLowerCase() : '';

// ---------- Le dépôt servi tel quel ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.gz': 'application/gzip'
};
const server = createServer((req, res) => {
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
const URL0 = `http://127.0.0.1:${server.address().port}/index.html`;

// ---------- Photos de test : des fichiers datés, dans un dossier temporaire ----------
const DIR = mkdtempSync(join(tmpdir(), 'esam-e2e-')),
  browser = await chromium.launch(),
  A = ["N 45°06.199'", "E005°54.834'"], // 45.103317, 5.913900
  B = ["N 45°08.500'", "E005°58.100'"], // 45.141667, 5.968333
  C = ["N 45°03.250'", "E005°50.400'"], // 45.054167, 5.840000
  WEST = ["N 45°06.199'", "O 001°54.834'"], // longitude ouest : avertissement, donc lecture douteuse
  NONE = ['Batterie 80 %', 'Menu principal'];
// Écran de GPS dessiné : deux lignes de texte ; avec la photo Garmin, les niveaux de gris bruts de test/
async function images() {
  const page = await browser.newPage(),
    gray = gunzipSync(await readFile(join(ROOT, 'test/garmin-ecran-560x525.gray.gz')));
  const out = await page.evaluate(
    ({ sets, gray }) => {
      const c = document.createElement('canvas'),
        g = c.getContext('2d'),
        res = {};
      for (const [name, lines, type] of sets) {
        c.width = 900;
        c.height = 700;
        g.fillStyle = '#ebebeb';
        g.fillRect(0, 0, 900, 700);
        g.strokeStyle = '#282828';
        g.lineWidth = 6;
        g.strokeRect(20, 20, 860, 660);
        g.fillStyle = '#0f0f0f';
        g.font = 'bold 64px sans-serif';
        g.textBaseline = 'top';
        lines.forEach((l, i) => g.fillText(l, 90, 220 + i * 104));
        res[name] = c.toDataURL(type || 'image/png');
      }
      // la dernière photo dessinée (a3), appareil tenu de côté : un quart de tour à gauche
      const t = document.createElement('canvas'),
        gt = t.getContext('2d');
      t.width = 700;
      t.height = 900;
      gt.translate(0, 900);
      gt.rotate(-Math.PI / 2);
      gt.drawImage(c, 0, 0);
      res.couchee = t.toDataURL('image/png');
      c.width = 560;
      c.height = 525;
      const d = g.createImageData(560, 525);
      for (let i = 0; i < gray.length; i++) {
        d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = gray[i];
        d.data[i * 4 + 3] = 255;
      }
      g.putImageData(d, 0, 0);
      res.garmin = c.toDataURL('image/png');
      return res;
    },
    {
      sets: [
        ['a', A],
        ['a2', A],
        ['b', B],
        ['c', C],
        ['west', WEST],
        ['none', NONE],
        ['none2', NONE],
        ['exif', B, 'image/jpeg'],
        ['a3', A]
      ],
      gray: Array.from(gray)
    }
  );
  await page.close();
  return out;
}
// JPEG : la date EXIF DateTime (IFD0) est insérée après l'en-tête
function withExif(jpg, date) {
  const tiff = Buffer.alloc(26 + 20);
  tiff.write('II*\0', 0, 'latin1');
  tiff.writeUInt32LE(8, 4);
  tiff.writeUInt16LE(1, 8);
  tiff.writeUInt16LE(0x0132, 10);
  tiff.writeUInt16LE(2, 12);
  tiff.writeUInt32LE(20, 14);
  tiff.writeUInt32LE(26, 18);
  tiff.write(`${date}\0`, 26, 'latin1');
  const app1 = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]),
    head = Buffer.from([0xff, 0xe1, (app1.length + 2) >> 8, (app1.length + 2) & 255]);
  return Buffer.concat([jpg.subarray(0, 2), head, app1, jpg.subarray(2)]);
}
const IMG = {};
{
  const urls = await images(),
    // dates des fichiers (heure locale) ; la photo « exif » a été prise le 02/11 à 17:45, son fichier date du 05/11
    when = {
      a: '08:00',
      a2: '08:05',
      b: '09:00',
      west: '09:30',
      none: '10:00',
      none2: '10:10',
      c: '07:00',
      garmin: '06:00',
      couchee: '09:40',
      a3: '08:10'
    };
  for (const [name, url] of Object.entries(urls)) {
    let buf = Buffer.from(url.slice(url.indexOf(',') + 1), 'base64');
    if (name === 'exif') buf = withExif(buf, '2026:11:02 17:45:00');
    IMG[name] = join(DIR, `${name}.${name === 'exif' ? 'jpg' : 'png'}`);
    writeFileSync(IMG[name], buf);
    const d = name === 'exif' ? new Date(2026, 10, 5, 12, 0) : new Date(`2026-11-01T${when[name]}:00`);
    utimesSync(IMG[name], d, d);
  }
  IMG.bad = join(DIR, 'abimee.jpg');
  writeFileSync(IMG.bad, Buffer.from([0xff, 0xd8, 0xff, 1, 2, 3, 4, 5, 6, 7, 8, 9]));
}

// ---------- Outils ----------
// Appli ouverte sur un téléphone neuf (stockage vide), sans réseau extérieur. track : suivi déjà sur le téléphone ;
// tiles : état des tuiles gardé par une version précédente
async function open(geo, track, tiles) {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    serviceWorkers: 'block',
    ...(geo ? { geolocation: geo, permissions: ['geolocation'] } : {})
  });
  if (track)
    await ctx.addInitScript((t) => {
      localStorage.setItem('esam-gps-track', JSON.stringify(t.points));
      localStorage.setItem('esam-gps-track-name', t.name);
    }, track);
  if (tiles)
    await ctx.addInitScript((t) => {
      localStorage.setItem('esam-gps-tiles', JSON.stringify(t));
    }, tiles);
  const page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => failures.push(`erreur dans la page : ${e.message}`));
  await page.route(
    (u) => !u.href.startsWith('http://127.0.0.1'),
    (r) => r.abort()
  );
  await page.goto(URL0);
  await page.waitForSelector('#ver:not(:empty)');
  page.close0 = () => ctx.close();
  return page;
}
const tap = (page, sel) => page.$eval(sel, (e) => e.click());
// Menus sous la carte : un outil, ou le centrage sur le point
const tool = async (page, sel) => {
    await page.click('#mapMore');
    await page.click(sel);
  },
  centre = async (page, sel = '#goTarget') => {
    await page.click('#mapCtr');
    await page.click(sel);
  };
// Écran choisi par son pictogramme, dans la barre du bas ; attend la fin du glissement
async function goTab(page, name) {
  await tap(page, `#tabs .tab[data-nav="${name}"]`);
  await settled(page, name);
}
// L'écran name est affiché, à sa place (glissement fini), et son onglet marqué
const settled = (page, name) =>
  page.waitForFunction((n) => {
    const r = document.getElementById(`scr-${n}`).getBoundingClientRect(),
      p = document.getElementById('pager').getBoundingClientRect(),
      t = document.querySelector('#tabs .tab[aria-current]');
    return Math.abs(r.left - p.left) < 1 && t && t.dataset.nav === n;
  }, name);
// Écran Situer : touches du pavé (« > » : Suivant, « < » : Effacer), et une mesure entière, relue
const pave = async (page, keys) => {
    for (const k of keys) await page.click(`#sitPave [data-key="${{ '>': 'next', '<': 'back' }[k] || k}"]`);
  },
  mesure = async (page, who, keys) => {
    await tap(page, `#sitPts [data-sit="measure"][data-v="${who}"]`);
    await pave(page, keys);
    await page.click('#sitOk');
  };
// Écran Situer, photo : vraie photo de test/photos/ prise par le bouton sel, datée de maintenant ; attend la relecture
// (ou le refus)
const VISEE = (n) => join(ROOT, 'test/photos', n),
  // sans caméra simulée (filmer), la vue en direct dit qu'il n'y en a pas : l'appareil photo du téléphone, un bouton plus
  // loin la première fois
  prendre = async (page, sel, name) => {
    const file = page.waitForEvent('filechooser');
    await page.click(sel);
    if (await page.isVisible('#sitLive')) await page.click('#sitLivePh');
    const c = await file;
    await c.setFiles({ name, mimeType: 'image/jpeg', buffer: await readFile(VISEE(name)) });
  },
  lireVisee = async (page, sel, name) => {
    await prendre(page, sel, name);
    await page.waitForSelector('#sitPhB .st-list li');
    await page.waitForFunction(() => document.querySelector('#sitPhB .rl, #sitPhB .hold'), null, { timeout: 90000 });
  },
  // caméra simulée : la photo name filmée par une main qui tremble, à la définition d'une vidéo ordinaire. Les pistes sont
  // gardées dans window.pistes, pour voir si la caméra est arrêtée
  filmer = (page, name) =>
    page.evaluate(async (src) => {
      const img = await createImageBitmap(await (await fetch(src)).blob()),
        c = document.createElement('canvas'),
        g = c.getContext('2d'),
        k = 1920 / Math.max(img.width, img.height);
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      let n = 0;
      const draw = () => {
        n++;
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.fillStyle = '#444';
        g.fillRect(0, 0, c.width, c.height);
        g.translate(c.width / 2 + 9 * Math.sin(n / 3), c.height / 2 + 7 * Math.cos(n / 4));
        g.rotate(0.006 * Math.sin(n / 5));
        g.scale(k, k);
        g.drawImage(img, -img.width / 2, -img.height / 2);
      };
      draw();
      clearInterval(window.film);
      window.film = setInterval(draw, 100);
      window.pistes = window.pistes || [];
      navigator.mediaDevices.getUserMedia = async (o) => {
        window.demande = o;
        const s = c.captureStream(10);
        window.pistes.push(...s.getTracks());
        return s;
      };
    }, `/test/photos/${name}`),
  // états des caméras ouvertes depuis le début : « live » ou « ended »
  pistes = (page) => page.evaluate(() => window.pistes.map((t) => t.readyState)),
  // relecture : { champ : [état, valeur écrite] }
  relu = (page) =>
    page.$$eval('#sitPhB .rl', (l) =>
      Object.fromEntries(
        l.map((e) => [
          e.dataset.row,
          [e.querySelector('.rl-st').textContent, e.querySelector('.rl-v').textContent.trim()]
        ])
      )
    ),
  agir = (page, f, act) => page.click(`#sitPhB [data-row="${f}"] [data-ph="${act}"]`),
  // valeur non lue, tapée au pavé
  taper = async (page, f, keys) => {
    await agir(page, f, 'type');
    for (const k of keys) await page.click(`#sitPhB [data-key="${k}"]`);
    await page.click('#sitPhB [data-ph="typed"]');
  },
  // valeur mal lue, refaite aux molettes : chiffres avant et après la virgule de chaque champ
  corriger = async (page, f, juste) => {
    const [i, d] = { alt: [4, 1], rng: [4, 1], asl: [4, 1], dist: [4, 0], cap: [3, 0], tilt: [2, 0] }[f] || [0, 0],
      [a, b = ''] = juste.split(',');
    await agir(page, f, 'fix');
    await page.locator('#sitPhW .wh').first().focus();
    await page.keyboard.type(a.padStart(i, '0') + b.padEnd(d, '0'));
    await page.click('#sitPhB [data-ph="set"]');
  },
  // tout ce qui reste à régler, réglé avec les valeurs justes ; puis validé
  valider = async (page, juste) => {
    for (;;) {
      const [f, [st, lue]] = Object.entries(await relu(page)).find(([, [s]]) => /^À/.test(s)) || ['', ['', '']];
      if (!f) break;
      // comparée avec l'image : corrigée si la valeur juste est connue et diffère, confirmée sinon
      const n = (s) => Number(s.replace(/\D/g, ''));
      if (st === 'À taper') await taper(page, f, juste[f]);
      else if (!juste[f] || n(lue) === n(juste[f])) await agir(page, f, 'yes');
      else await corriger(page, f, juste[f]);
    }
    await page.waitForSelector('#sitPhOk:enabled');
    await page.click('#sitPhOk');
  },
  // tuile du résultat : lignes en gros, phrase, ce qui la ferme
  dit = (page) =>
    page.evaluate(() => {
      const out = document.getElementById('sitOut'),
        t = (sel) => [...out.querySelectorAll(sel)].map((e) => e.textContent);
      return {
        big: t('.sit-big'),
        phrase: t('.sit-say-t').join(''),
        hold: t('.hold').join(''),
        warn: t('.sit-warn').join(''),
        text: document.getElementById('sitRes').hidden ? '' : out.textContent
      };
    }),
  gardee = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('esam-gps-situer'))?.fiche),
  // valeurs justes des photos (test/photos/verite.json), telles qu'elles se tapent
  JUSTE = {
    'video-11.jpg': {
      lat: '4518092',
      lon: '0549118',
      alt: '1294',
      cap: '041',
      dist: '158',
      rng: '330,7',
      asl: '1585,4',
      tilt: '61'
    },
    'video-12.jpg': {
      lat: '4518095',
      lon: '0549122',
      alt: '1282',
      cap: '041',
      dist: '164',
      rng: '344,9',
      asl: '1585,5',
      tilt: '61'
    }
  };
const pause = (page, ms) => page.waitForTimeout(ms || 400);
// Fin de lecture d'une photo seule : un point, ou « Aucun point » (plus « Lecture en cours »)
async function readOne(page, name, input) {
  await page.setInputFiles(input || '#gal', IMG[name]);
  await page.waitForFunction(() => /Lecture en cours/.test(document.getElementById('result').textContent));
  await page.waitForFunction(() => !/Lecture en cours/.test(document.getElementById('result').textContent), null, {
    timeout: 120000
  });
  await pause(page);
}
async function addLot(page, names) {
  const before = await page.$$eval('#batchList li', (l) => l.length);
  await page.setInputFiles(
    '#gal',
    names.map((n) => IMG[n])
  );
  await page.waitForFunction((n) => document.querySelectorAll('#batchList li').length >= n, before + names.length);
  await pause(page, 600); // vignettes
}
async function readLot(page, names) {
  if (names) await addLot(page, names);
  await tap(page, '#batchGo');
  await page.waitForFunction(() => document.getElementById('batchGo').textContent === 'Arrêter');
  await page.waitForFunction(() => document.getElementById('batchGo').textContent === 'Lire tout', null, {
    timeout: 300000
  });
  await pause(page, 800);
}
// Ligne du lot dont le texte contient part : son numéro (à partir de 1)
const rowOf = (page, part) =>
  page.evaluate(
    (p) => [...document.querySelectorAll('#batchList li')].findIndex((l) => l.textContent.includes(p)) + 1,
    part
  );
async function openRow(page, part) {
  const n = await rowOf(page, part);
  assert.ok(n, `ligne « ${part} » absente du lot`);
  await tap(page, `#batchList li:nth-child(${n}) .bb`);
  await pause(page, 900);
}
// Molettes : dernier chiffre de la latitude + 1, puis Valider (45°06.199' devient 45°06.190' : 45.103167)
async function fixLat(page) {
  await tap(page, '#result button[data-fix]');
  await page.locator('#fixRows .fix-row').first().locator('.wh').last().focus();
  await page.keyboard.press('ArrowUp');
  await tap(page, '#fixOk');
  await pause(page);
}
// Ce que l'écran dit du point affiché, de la photo ouverte, du lot, du suivi et de l'historique
const view = (page) =>
  page.evaluate(() => {
    const txt = (e) => (e ? e.textContent.replace(/\s+/g, ' ').trim() : ''),
      $ = (id) => document.getElementById(id),
      shownEl = (id) => !$(id).hidden && $(id).getClientRects().length > 0,
      big = document.querySelector('#result .big1'),
      zone = $('zoneCv');
    let sig = 0;
    // zone lue : gardée avec la lecture ; après une lecture fiable, elle se montre avec le détail des étapes
    const zoneOn = !$('cropBox').hidden && !$('zoneView').hidden;
    if (zoneOn) for (const ch of zone.toDataURL()) sig = (sig * 31 + ch.charCodeAt(0)) | 0;
    return {
      point: big ? big.firstChild.textContent : '',
      copy: !!document.querySelector('#result button.big1[data-copy]'),
      pills: [...document.querySelectorAll('#result .status .pill')].map(txt),
      lines: [...document.querySelectorAll('#result .seg1')].map(txt),
      result: txt($('result')),
      track: txt($('trk')),
      steps: $('steps').hidden ? [] : [...document.querySelectorAll('#stepsList li .st-t')].map(txt),
      // résumé des étapes, replié (une ligne) ou non ; pourcentages lus au premier niveau des étapes
      sum: $('steps').hidden ? '' : txt($('stepsSum')),
      fold: !$('steps').hidden && $('stepsList').hidden && !shownEl('zoneView'),
      pcts: [...document.querySelectorAll('#stepsList .st-msg')].map(txt).join(' ').split('%').length - 1,
      zone: zoneOn ? `${zone.width}x${zone.height}:${sig}` : '',
      pilot: shownEl('pilotCard'),
      share: shownEl('shareCard'),
      hash: location.hash,
      rows: [...document.querySelectorAll('#batchList li')].map(
        (l) => `${l.className.replace('bp ', '')} | ${txt(l.querySelector('.bb'))}`
      ),
      msg: $('batchMsg').hidden ? '' : txt($('batchMsg')),
      points: [...document.querySelectorAll('#trackList li')].map(
        (l) => `${txt(l.querySelector('.tp-c'))} @ ${l.querySelector('input[type=datetime-local]').value.slice(5)}`
      ),
      hist: [...document.querySelectorAll('#hist li span')].map(txt),
      photoMsg: $('photoMsg').hidden ? '' : txt($('photoMsg')),
      top: Math.round($('resCard').getBoundingClientRect().top),
      // même mesure, l'écran Point remis en haut : ce qu'on voit sans défiler
      top0: Math.round($('resCard').getBoundingClientRect().top + $('scr-point').scrollTop),
      // écran affiché (onglet marqué dans la barre du bas) et pastilles des onglets
      scr: (document.querySelector('#tabs .tab[aria-current]') || { dataset: {} }).dataset.nav,
      badges: Object.fromEntries(
        [...document.querySelectorAll('#tabs .tab-b:not([hidden])')].map((b) => [b.id.slice(3), b.textContent])
      )
    };
  });
// Bloc de retenue d'un point douteux : vignette de la zone lue, lecture au format de la source, boutons
const held = (page) =>
  page.evaluate(() => {
    const h = document.querySelector('#result .hold'),
      z = document.getElementById('holdZone');
    return {
      text: h ? h.textContent : '',
      zone: z ? z.width * z.height : 0,
      lines: h ? [...h.querySelectorAll('.sl')].map((l) => l.lastChild.textContent) : [],
      fix: document.querySelectorAll('#result [data-fix]').length,
      go: [...document.querySelectorAll('#result .go-row .btn')].map((b) => b.disabled),
      recrop: !!document.querySelector('#result [data-recrop]'),
      state: document.getElementById('resCard').dataset.state
    };
  });
// Rien de transmissible à l'écran : ni copie, ni drone, ni partage, ni lien
function nothingToSend(v, what) {
  assert.equal(v.point, '', `${what} : aucun point affiché`);
  assert.ok(!v.copy && !v.pilot && !v.share && v.hash === '', `${what} : rien de transmissible`);
}
const failures = [];
let shotNo = 0,
  played = 0;
async function shot(page, name) {
  if (SHOTS) await page.screenshot({ path: join(SHOTS, `${String(++shotNo).padStart(2, '0')}-${name}.png`) });
}
async function scene(title, fn) {
  if (ONLY && !title.toLowerCase().includes(ONLY)) return;
  played++;
  const pages = [],
    op = async (geo, track, tiles) => {
      const p = await open(geo, track, tiles);
      pages.push(p);
      return p;
    };
  try {
    await fn(op);
    console.log(`ok   ${title}`);
  } catch (e) {
    failures.push(`${title}\n     ${String(e.message).split('\n').slice(0, 6).join('\n     ')}`);
    console.log(`ÉCHEC ${title}`);
  }
  for (const p of pages) await p.close0();
}
const PA = '45.103317, 5.913900',
  PA_FIXED = '45.103167, 5.913900',
  PB = '45.141667, 5.968333',
  PC = '45.054167, 5.840000';

// ---------- Scénarios ----------
for (const [name, point] of [
  ['a', PA],
  ['garmin', '45.271283, 5.934200']
])
  await scene(`équivalence : la photo « ${name} » lue seule et dans un lot donne la même chose`, async (op) => {
    const one = await op();
    await readOne(one, name);
    await pause(one, 1700); // l'historique attend que le point reste affiché 1,5 s
    const s = await view(one);
    await shot(one, `seule-${name}`);
    const lot = await op();
    await readLot(lot, [name, 'b']);
    await openRow(lot, point);
    const l = await view(lot);
    await shot(lot, `lot-${name}`);
    assert.equal(s.point, point);
    for (const k of [
      'point',
      'copy',
      'pills',
      'lines',
      'steps',
      'sum',
      'fold',
      'zone',
      'pilot',
      'share',
      'hash',
      'track'
    ])
      assert.deepEqual(l[k], s[k], `« ${k} » diffère entre la photo seule et le lot`);
    assert.ok(s.zone, 'zone lue gardée');
    // lecture fiable : les étapes et la zone lue se replient en une ligne, une seule note de confiance
    assert.equal(s.sum, 'Photo lue · fiable');
    assert.ok(s.fold, 'lecture fiable : étapes repliées');
    assert.equal(s.pcts, 1, 'une seule note en pourcentage au premier niveau des étapes');
    assert.ok(s.top0 < 844 - 160, `« Point de l’animal » à l’écran sans défilement (${s.top0})`);
    // « Détail » déplie les étapes, leurs mesures et la zone lue
    await tap(one, '#stepsMore');
    assert.ok(await one.$eval('#zoneView', (e) => e.getClientRects().length > 0), 'Détail : zone lue visible');
    assert.ok(await one.$$eval('#stepsList .st-det', (l) => l.length >= 4), 'Détail : mesures des étapes');
    assert.match(s.lines.join(' '), /Photo du 01\/11 0[68]:00 \(date du fichier\)/);
    // même point du suivi, à la même date ; au même endroit de l'écran en fin de lecture
    assert.deepEqual(s.points, [`${point} @ 11-01T${name === 'a' ? '08' : '06'}:00`]);
    assert.ok(l.points.includes(s.points[0]));
    assert.ok(s.top < 300 && s.top > -50, `photo seule : l'écran est au point (${s.top})`);
    assert.deepEqual(s.hist, [point]);
  });

await scene('date : EXIF d’abord, sinon date du fichier, dans les deux parcours', async (op) => {
  const one = await op();
  await readOne(one, 'exif');
  const s = await view(one);
  assert.match(s.lines.join(' '), /Photo du 02\/11 17:45 \(date de prise de vue\)/);
  assert.deepEqual(s.points, [`${PB} @ 11-02T17:45`]);
  const lot = await op();
  await readLot(lot, ['exif', 'a']);
  assert.deepEqual((await view(lot)).points, [`${PA} @ 11-01T08:00`, `${PB} @ 11-02T17:45`]);
});

await scene(
  'sécurité : photo sans coordonnées, photo illisible, lecture en cours : plus aucun point affiché',
  async (op) => {
    const one = await op();
    await readOne(one, 'a');
    assert.ok((await view(one)).copy);
    // pendant la lecture suivante, puis à la fin : le point de la photo d'avant a disparu
    await one.setInputFiles('#gal', IMG.none);
    await one.waitForFunction(() => /Lecture en cours/.test(document.getElementById('result').textContent));
    nothingToSend(await view(one), 'pendant la lecture');
    await one.waitForFunction(() => /Aucun point/.test(document.getElementById('result').textContent));
    await pause(one);
    let v = await view(one);
    await shot(one, 'seule-sans-coordonnees');
    nothingToSend(v, 'photo seule sans coordonnées');
    assert.match(v.result, /Coordonnées non trouvées/);
    assert.ok(!v.fold && v.sum === 'Coordonnées non trouvées', 'sans coordonnées : étapes visibles');
    assert.deepEqual(v.points, [`${PA} @ 11-01T08:00`], 'le suivi ne reçoit rien');
    await readOne(one, 'a');
    await one.setInputFiles('#gal', IMG.bad);
    await one.waitForFunction(() => /Photo illisible/.test(document.getElementById('result').textContent));
    v = await view(one);
    nothingToSend(v, 'photo seule illisible');
    assert.match(v.photoMsg, /Photo illisible/);
    // lot sans aucun point sûr, après une photo seule lue
    const lot = await op();
    await readOne(lot, 'a');
    await addLot(lot, ['none', 'none2', 'bad']);
    await tap(lot, '#batchGo');
    await lot.waitForFunction(() => document.getElementById('batchGo').textContent === 'Arrêter');
    nothingToSend(await view(lot), 'pendant la lecture du lot');
    await lot.waitForFunction(() => document.getElementById('batchGo').textContent === 'Lire tout', null, {
      timeout: 120000
    });
    await pause(lot, 800);
    v = await view(lot);
    await shot(lot, 'lot-sans-point-sur');
    nothingToSend(v, 'lot sans point sûr');
    assert.match(v.msg, /Aucun point sûr/);
    assert.equal(v.rows.filter((r) => /^st-none/.test(r)).length, 2);
    assert.ok(v.rows.some((r) => /^st-bad.*photo illisible/.test(r)));
    // ouvrir une photo sans coordonnées, puis l'illisible : toujours aucun point, et le suivi n'a que la photo seule
    await tap(lot, '#batchList li:nth-child(1) [data-chk]');
    await pause(lot, 900);
    v = await view(lot);
    nothingToSend(v, 'photo du lot sans coordonnées, ouverte');
    assert.match(v.rows[0], /affiché/);
    await openRow(lot, 'photo illisible');
    nothingToSend(await view(lot), 'photo du lot illisible, ouverte');
    assert.deepEqual((await view(lot)).points, [`${PA} @ 11-01T08:00`]);
  }
);

await scene(
  'sécurité : lecture douteuse non transmise, ni par l’historique ni après une frappe ; confirmée, elle va au suivi',
  async (op) => {
    for (const mode of ['seule', 'lot']) {
      const page = await op();
      if (mode === 'seule') await readOne(page, 'west');
      else {
        await readLot(page, ['west', 'none']);
        await tap(page, '#batchList li:nth-child(1) [data-chk]');
        await pause(page, 900);
      }
      let v = await view(page);
      assert.match(v.pills.join(' '), /À vérifier/, mode);
      // lecture douteuse : étapes dépliées, la reprise proposée là où est le doute
      assert.ok(!v.fold && v.sum === 'Photo lue · à vérifier', `${mode} : étapes visibles (${v.sum})`);
      assert.equal(
        await page.$eval('#stepsList .chip.go', (b) => b.textContent),
        'Vérifier le point',
        `${mode} : reprise proposée`
      );
      assert.ok(!v.copy && !v.pilot && !v.share && v.hash === '', `${mode} : douteux, rien de transmissible`);
      assert.deepEqual(v.points, [], `${mode} : rien au suivi`);
      // la preuve à côté de la confirmation : zone lue de la photo, lecture dans le format de l'écran, un seul « Corriger »
      const hold = await held(page);
      assert.ok(hold.zone > 0, `${mode} : zone lue de la photo dans le bloc de retenue`);
      assert.deepEqual(hold.lines, ["N 45°06.199'", "O 001°54.834'"], `${mode} : lecture au format de l'écran`);
      assert.match(hold.text, /la photo/);
      assert.equal(hold.fix, 1, `${mode} : un seul bouton Corriger`);
      assert.deepEqual(hold.go, [true, true], `${mode} : AirOps et Itinéraire grisés`);
      assert.equal(hold.state, 'check');
      // l'appli passe en arrière-plan, puis une espace est tapée dans le texte
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
        document.dispatchEvent(new Event('visibilitychange'));
        Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
        document.dispatchEvent(new Event('visibilitychange'));
      });
      assert.deepEqual((await view(page)).hist, [], `${mode} : un point douteux n'entre pas dans l'historique`);
      if (mode === 'seule') {
        await page.focus('#src');
        await page.keyboard.press('End');
        await page.keyboard.type(' ');
        await pause(page);
        v = await view(page);
        assert.ok(!v.copy && /À vérifier/.test(v.pills.join(' ')), 'texte retouché : toujours à vérifier');
        await readOne(page, 'west');
      }
      await tap(page, '#result button[data-verify]');
      await pause(page);
      v = await view(page);
      if (mode === 'lot') await shot(page, 'lot-douteuse-confirmee');
      assert.ok(v.copy && /Vérifié à la main/.test(v.pills.join(' ')), `${mode} : confirmé, transmissible`);
      assert.deepEqual(v.points, ['45.103317, -1.913900 @ 11-01T09:30'], `${mode} : confirmé, versé au suivi`);
      if (mode === 'lot') assert.match(v.rows[0], /^st-ok.*confirmée à la main/);
      assert.match(
        v.result,
        /Confirmé à la main\. Signalé à la lecture : Longitude Ouest/,
        `${mode} : alerte rappelée`
      );
      // retour possible : la vérification annulée, le point redevient douteux et sort du suivi
      await tap(page, '#result button[data-unverify]');
      await pause(page);
      v = await view(page);
      assert.ok(!v.copy && !v.pilot && !v.share && /À vérifier/.test(v.pills.join(' ')), `${mode} : annulé, retenu`);
      assert.deepEqual(v.points, [], `${mode} : annulé, retiré du suivi`);
      if (mode === 'lot') assert.match(v.rows[0], /^st-check.*vérification annulée/);
      assert.ok((await held(page)).zone > 0, `${mode} : annulé, la zone lue revient`);
    }
  }
);

await scene(
  'texte saisi : pas d’erreur pendant la frappe, rien sans point, un texte douteux se compare à sa source',
  async (op) => {
    const page = await op(),
      result = () => page.$eval('#result', (e) => e.textContent);
    // frappe en cours : pas d'erreur ; une fois la saisie posée, l'erreur, sans conseil de recadrage
    await page.focus('#src');
    await page.keyboard.type('45.18');
    assert.match(await result(), /Saisie en cours/);
    assert.ok(!/Aucune coordonnée/.test(await result()), 'pas d’erreur pendant la frappe');
    await pause(page, 1600);
    assert.match(await result(), /Aucune coordonnée trouvée/);
    assert.ok(!/recadr/i.test(await result()), 'pas de recadrage pour un texte tapé');
    // aucun point : ni AirOps ni Itinéraire
    await page.fill('#src', 'bonjour');
    await page.dispatchEvent('#src', 'change');
    await pause(page);
    assert.equal(await page.$$eval('#result .go', (l) => l.length), 0, 'sans point : pas de AirOps ni Itinéraire');
    // texte douteux : comparé à « votre source », sans photo ni recadrage
    await page.fill('#src', "N 45°06.199' O 001°54.834'");
    await page.dispatchEvent('#src', 'change');
    await pause(page);
    let v = await view(page);
    const h = await held(page);
    nothingToSend({ ...v, point: '' }, 'texte douteux');
    assert.match(h.text, /votre source/);
    assert.ok(!/photo/i.test(h.text) && h.zone === 0 && !h.recrop, 'texte : ni photo ni recadrage');
    assert.deepEqual(h.lines, ["N 45°06.199'", "O 001°54.834'"]);
    await tap(page, '#result button[data-verify]');
    await pause(page);
    assert.ok((await view(page)).copy, 'confirmé : transmissible');
    await tap(page, '#result button[data-unverify]');
    await pause(page);
    v = await view(page);
    assert.ok(!v.copy && /À vérifier/.test(v.pills.join(' ')), 'vérification annulée : de nouveau retenu');
    // copie : la valeur et sa légende restent affichées, la hauteur ne bouge pas
    await page.fill('#src', '45.103317, 5.913900');
    await page.dispatchEvent('#src', 'change');
    await pause(page);
    const before = await page.$eval('#result .big1', (b) => b.offsetHeight);
    await tap(page, '#result button.big1');
    await pause(page, 200);
    const during = await page.$eval('#result .big1', (b) => ({
      text: b.textContent,
      h: b.offsetHeight,
      flash: b.dataset.flash || ''
    }));
    assert.match(during.text, /45\.103317, 5\.913900.*Toucher pour copier/);
    assert.ok(during.flash, 'retour « Copié » affiché');
    assert.equal(during.h, before, 'hauteur inchangée');
    // tuile Pilot 2 : chaque valeur porte un nom complet ; copiée, elle reste lisible
    const names = await page.$$eval('#pilot .pv', (l) => l.map((b) => b.getAttribute('aria-label')));
    assert.deepEqual(names.slice(0, 4), [
      'Longitude, degrés : 5',
      'Longitude, minutes : 54.8340',
      'Latitude, degrés : 45',
      'Latitude, minutes : 6.1990'
    ]);
    await tap(page, '#pilot .pv');
    assert.match(await page.$eval('#pilot .pv', (b) => b.textContent), /^5/, 'valeur Pilot lisible pendant « Copié »');
    await shot(page, 'texte-copie');
  }
);

await scene('correction : le point de la photo est corrigé sur place au suivi, dans les deux parcours', async (op) => {
  const one = await op();
  await readOne(one, 'a');
  await fixLat(one);
  let v = await view(one);
  assert.equal(v.point, PA_FIXED);
  assert.deepEqual(v.points, [`${PA_FIXED} @ 11-01T08:00`], 'photo seule : un seul point, corrigé');
  assert.match(v.track, /Point 1 du suivi/);
  // lot : deux photos au même endroit à cinq minutes d'écart ; corriger la seconde ne touche pas la première
  const lot = await op();
  await readLot(lot, ['a', 'a2', 'b']);
  assert.deepEqual((await view(lot)).points, [`${PA} @ 11-01T08:00`, `${PA} @ 11-01T08:05`, `${PB} @ 11-01T09:00`]);
  await tap(lot, '#batchList li:nth-child(2) .bb');
  await pause(lot, 900);
  await fixLat(lot);
  v = await view(lot);
  await shot(lot, 'lot-corrigee');
  assert.deepEqual(v.points, [`${PA} @ 11-01T08:00`, `${PA_FIXED} @ 11-01T08:05`, `${PB} @ 11-01T09:00`]);
  assert.match(v.rows[1], /^st-ok on.*45\.103167.*corrigée à la main/);
  assert.match(v.pills.join(' '), /DMM/, 'format lu gardé');
  // rouverte après une autre : même point, même format, zone lue toujours là
  await openRow(lot, PB);
  await tap(lot, '#batchList li:nth-child(2) .bb');
  await pause(lot, 900);
  const again = await view(lot);
  assert.equal(again.point, PA_FIXED);
  assert.deepEqual(again.pills, v.pills);
  assert.ok(again.zone, 'zone lue de la photo corrigée');
  // lot vidé : la photo encore affichée, corrigée à nouveau, garde son point du suivi
  await tap(lot, '#batchClear');
  await fixLat(lot);
  assert.equal((await view(lot)).points.length, 3, 'après « Vider » : toujours trois points');
});

await scene(
  'reprise à la main : une photo du lot pivotée puis relue va au suivi et se rouvre telle quelle',
  async (op) => {
    const page = await op();
    await readLot(page, ['b', 'couchee']);
    assert.match((await view(page)).rows[1], /^st-none/, 'texte couché : coordonnées non trouvées');
    await tap(page, '#batchList li:nth-child(2) [data-chk]');
    await pause(page, 900);
    nothingToSend(await view(page), 'photo couchée ouverte');
    // Pivoter d'un quart, Toute la photo, Lire les coordonnées
    await tap(page, '#rot');
    await tap(page, '#cropAll');
    await tap(page, '#ocrGo');
    await page.waitForFunction(() => /Lecture en cours/.test(document.getElementById('result').textContent));
    await page.waitForFunction(() => !/Lecture en cours/.test(document.getElementById('result').textContent), null, {
      timeout: 120000
    });
    await pause(page);
    const v = await view(page);
    assert.equal(v.point, PA);
    assert.match(v.rows[1], /^st-ok on.*45\.103317.*fiable/, 'la ligne du lot suit la lecture reprise');
    assert.deepEqual(v.points, [`${PB} @ 11-01T09:00`, `${PA} @ 11-01T09:40`]);
    // une autre photo, puis retour : la reprise est gardée (étapes, zone lue, point), « Corriger » montre la zone
    await openRow(page, PB);
    await tap(page, '#batchList li:nth-child(2) .bb');
    await pause(page, 900);
    const again = await view(page);
    await shot(page, 'lot-reprise-rouverte');
    assert.equal(again.point, PA);
    assert.deepEqual(again.steps, v.steps);
    assert.equal(again.zone, v.zone);
    await tap(page, '#result button[data-fix]');
    assert.ok(await page.$eval('#fixZone', (e) => !e.hidden), 'zone lue sous les molettes');
  }
);

await scene('relance du lot : ni doublon ni point revenu ; photo déplacée : sa date suit au suivi', async (op) => {
  const page = await op();
  await readLot(page, ['a', 'b', 'none']);
  // le suivi reçoit les points sans que l'écran change (la pastille de son onglet les compte) : sur son écran,
  // la tuile est ouverte, prête à être reprise à la main
  const v0 = await view(page);
  assert.equal(v0.scr, 'point', 'lot lu : l’écran reste au point');
  assert.equal(v0.badges.track, '2', 'pastille du suivi : deux points');
  assert.match(await page.$eval('#trackSum', (e) => e.textContent), /2 pts/);
  await goTab(page, 'track');
  assert.ok(await page.$eval('#trackCard', (e) => e.open), 'suivi ouvert sur son écran');
  // date du point 1 changée dans le suivi, photo 1 descendue, point de la photo b retiré à la main
  await page.fill('#trackList input[data-tt="0"]', '2026-11-01T07:30');
  await page.dispatchEvent('#trackList input[data-tt="0"]', 'change');
  // photo 1 descendue au clavier, par sa poignée
  await page.focus('#batchList .bh[data-h="0"]');
  await page.keyboard.press('ArrowDown');
  let v = await view(page);
  assert.match(v.rows[1], /date déplacée/);
  assert.deepEqual(v.points, [`${PB} @ 11-01T09:00`, `${PA} @ 11-01T09:30`], 'la date déplacée est celle du suivi');
  await tap(page, '#trackList button[data-tdel="0"]');
  // deux photos de plus, dont une au même endroit que la photo a, à une autre heure : seules ces deux-là s'ajoutent
  await readLot(page, ['c', 'a2']);
  v = await view(page);
  assert.deepEqual(v.points, [`${PC} @ 11-01T07:00`, `${PA} @ 11-01T08:05`, `${PA} @ 11-01T09:30`]);
  assert.match(v.msg, /2 points ajoutés au suivi/);
  assert.ok(!/à relire/.test(v.msg), 'la photo sans coordonnées n’est pas relue');
});

await scene('texte tapé par-dessus une lecture : un point à part, celui de la photo reste', async (op) => {
  const page = await op();
  await readLot(page, ['a', 'b']);
  await page.fill('#src', '45.200000, 5.700000');
  await page.dispatchEvent('#src', 'change');
  await pause(page);
  let v = await view(page);
  assert.ok(!v.rows.some((r) => /affiché/.test(r)), 'plus aucune photo du lot marquée affichée');
  assert.ok(!v.lines.some((l) => /Photo du/.test(l)), 'pas de date de photo sous un texte saisi');
  await tap(page, '#result button[data-track]');
  await pause(page);
  v = await view(page);
  assert.equal(v.points.length, 3);
  assert.ok(v.points.includes(`${PA} @ 11-01T08:00`) && v.points.includes(`${PB} @ 11-01T09:00`));
  assert.match(v.rows[1], /45\.141667.*fiable/);
});

await scene(
  'un lot existe : une photo choisie ou prise est lue tout de suite et inscrite au lot ; arrêt ; file',
  async (op) => {
    const page = await op();
    await readLot(page, ['a', 'b']);
    await readOne(page, 'c');
    let v = await view(page);
    assert.equal(v.point, PC);
    assert.equal(v.rows.length, 3);
    assert.match(v.rows[0], /^st-ok on.*45\.054167/);
    await readOne(page, 'exif', '#cam');
    v = await view(page);
    assert.equal(v.rows.length, 4);
    assert.match(v.rows[3], /^st-ok on.*02\/11 17:45 photo/);
    await shot(page, 'lot-photo-seule-inscrite');
    // « Ajouter des photos » : un bouton qui ouvre le sélecteur de photos
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#batchAdd')]);
    assert.ok(chooser.isMultiple(), 'Ajouter : plusieurs photos à la fois');
    // pendant la lecture d'un lot : tout est grisé sauf « Arrêter », une photo prise entre dans la file
    const run = await op();
    await addLot(run, ['a', 'garmin', 'none']);
    await tap(run, '#batchGo');
    await run.waitForFunction(() => document.getElementById('batchGo').textContent === 'Arrêter');
    const off = await run.evaluate(() =>
      ['batchClear', 'ocrGo']
        .map((id) => document.getElementById(id).disabled)
        .concat([...document.querySelectorAll('#batchList button')].every((b) => b.disabled))
    );
    assert.deepEqual(off, [true, true, true], 'pendant la lecture : Vider, Lire et les boutons de la liste grisés');
    await run.setInputFiles('#cam', IMG.b);
    await run.waitForFunction(() => document.getElementById('batchGo').textContent === 'Lire tout', null, {
      timeout: 120000
    });
    await pause(run, 800);
    v = await view(run);
    assert.equal(v.rows.length, 4);
    assert.ok(
      v.rows.some((r) => /^st-ok.*45\.141667/.test(r)),
      'la photo prise pendant le lot a été lue'
    );
    assert.equal(v.point, PB, 'point de l’animal : le plus récent des points sûrs');
    // arrêt demandé dès le début : rien n'est lu de travers, les photos restent à lire
    const stop = await op();
    await addLot(stop, ['a', 'b', 'c']);
    await tap(stop, '#batchGo');
    await stop.waitForFunction(() => document.getElementById('batchGo').textContent === 'Arrêter');
    await tap(stop, '#batchGo');
    await stop.waitForFunction(() => /Lecture arrêtée/.test(document.getElementById('batchMsg').textContent), null, {
      timeout: 60000
    });
    v = await view(stop);
    assert.ok(
      v.rows.some((r) => /^st-wait/.test(r)),
      'des photos restent en attente'
    );
    assert.equal(v.points.length, v.rows.filter((r) => /^st-ok/.test(r)).length);
  }
);

await scene(
  'suivi déjà sur le téléphone : rien n’y entre avant la réponse « continuer ou repartir de zéro »',
  async (op) => {
    const old = {
        name: 'Pirate',
        points: [{ lat: 45.2, lon: 6.2, t: new Date(2026, 9, 30, 10, 0).getTime(), label: '' }]
      },
      OLD = '45.200000, 6.200000 @ 10-30T10:00';
    // photo seule, puis lot : les points sûrs attendent, et restent transmissibles
    const go = await op(null, old);
    await readOne(go, 'a');
    let v = await view(go);
    assert.ok(v.copy && v.pilot && v.share, 'le point reste copiable et transmissible');
    assert.match(v.track, /le continuer ou repartir de zéro/, 'la question est posée sous le point');
    assert.deepEqual(v.points, [OLD], 'photo seule : rien au suivi avant la réponse');
    await readLot(go, ['b', 'c']);
    v = await view(go);
    await shot(go, 'suivi-en-attente');
    assert.deepEqual(v.points, [OLD], 'lot : rien au suivi avant la réponse');
    assert.match(v.msg, /2 points sûrs en attente/);
    // « Continuer ce suivi », répondu sous le point : les trois points lus y entrent, à leur date
    await tap(go, '#trk button[data-resume="go"]');
    await pause(go);
    v = await view(go);
    assert.deepEqual(v.points, [OLD, `${PC} @ 11-01T07:00`, `${PA} @ 11-01T08:00`, `${PB} @ 11-01T09:00`]);
    assert.match(v.track, /Point \d du suivi · Pirate/);
    assert.ok(await go.$eval('#dogCard', (e) => e.hidden), 'question répondue : elle disparaît du haut de la page');
    // « Repartir de zéro » : l'ancien suivi est effacé, le point lu entre dans le nouveau
    const fresh = await op(null, old);
    await readOne(fresh, 'a');
    await tap(fresh, '#resumeNew');
    await pause(fresh);
    v = await view(fresh);
    assert.deepEqual(v.points, [`${PA} @ 11-01T08:00`]);
    assert.match(v.track, /Point 1 du suivi/);
  }
);

await scene('carte : après un lot, tous ses points sont à l’écran, avec ou sans position du téléphone', async (op) => {
  for (const geo of [null, { latitude: 45.19, longitude: 5.72 }]) {
    const page = await op(geo);
    if (geo) await pause(page, 1200);
    await readLot(page, ['a', 'b', 'c']);
    await pause(page, 1200);
    const pins = await page.evaluate(() => {
      const m = document.getElementById('map').getBoundingClientRect();
      return [...document.querySelectorAll('.pin-n')].map((p) => {
        const r = p.getBoundingClientRect();
        return r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom;
      });
    });
    assert.deepEqual(pins, [true, true, true], geo ? 'avec position' : 'sans position');
    assert.ok((await view(page)).top < 300, 'fin du lot : l’écran est au point de l’animal');
    if (!geo) await shot(page, 'lot-lu');
  }
});

await scene(
  'page : transmettre juste après le point, rien de rouge à l’ouverture, titres et zones annoncées',
  async (op) => {
    // téléphone qui avait gardé « Transmettre », le suivi et la carte repliés, l'historique ouvert (ancienne version)
    const page = await op(null, null, { _v: 2, shareCard: false, trackCard: false, mapCard: false, histCard: true });
    const first = await page.evaluate(() => {
      const $ = (id) => document.getElementById(id),
        red = [...document.querySelectorAll('main *')].filter((e) => {
          if (!e.getClientRects().length) return false;
          const c = getComputedStyle(e);
          return [c.color, c.borderTopColor, c.backgroundColor].includes('rgb(230, 51, 42)');
        });
      return {
        red: red.map((e) => e.id || e.className),
        dog: $('dogCard').hidden,
        h2: document.querySelectorAll('main h2').length,
        live: ['geoMsg', 'prepMsg', 'trackMsg', 'shareDone'].map((id) => $(id).getAttribute('role')),
        zoom: $('mapIn').title,
        layers: document.querySelector('.leaflet-control-layers').getAttribute('aria-label'),
        tiles: JSON.parse(localStorage.getItem('esam-gps-tiles')),
        clear: getComputedStyle($('clear')).visibility
      };
    });
    assert.deepEqual(first.red, [], 'écran vide : aucun rouge');
    assert.ok(first.dog, 'aucun suivi enregistré : pas de question en tête de page');
    assert.ok(first.h2 >= 10, `une structure de titres (${first.h2} h2)`);
    assert.deepEqual(first.live, ['status', 'status', 'status', 'status']);
    assert.equal(first.zoom, 'Zoomer');
    assert.equal(first.layers, 'Fond de carte et relief LiDAR');
    assert.deepEqual(first.tiles, { _v: 3, histCard: true }, 'anciens défauts oubliés, choix gardé pour l’historique');
    assert.equal(first.clear, 'hidden', 'champ vide : pas de bouton Effacer');
    // point douteux : rien à transmettre, signalé sur l'onglet Point ; point sûr : l'onglet Envoyer le dit prêt,
    // et son écran s'ouvre sur « Transmettre », le partage visible sans défiler
    await page.fill('#src', '5.73412, 45.18756');
    await pause(page);
    let tabs = await view(page);
    nothingToSend({ ...tabs, point: '' }, 'point douteux');
    assert.deepEqual(tabs.badges, { point: '!' }, 'point douteux : pastille sur l’onglet Point, rien de prêt');
    await page.fill('#src', '45.18756, 5.73412');
    await pause(page);
    tabs = await view(page);
    assert.equal(tabs.scr, 'point', 'point sûr : l’écran ne change pas tout seul');
    assert.deepEqual(tabs.badges, { send: '✓', drone: '✓' }, 'point sûr : Envoyer et Drone prêts');
    await goTab(page, 'send');
    const sure = await page.evaluate(() => {
      const $ = (id) => document.getElementById(id),
        sh = $('shareBtn').getBoundingClientRect(),
        gpx = $('gpxBtn').getBoundingClientRect(),
        bar = $('tabs').getBoundingClientRect();
      return {
        open: $('shareCard').open,
        first: document.querySelector('#scr-send > :not([hidden])').id,
        seen: sh.left >= 0 && sh.right <= innerWidth && sh.top > 0 && gpx.bottom <= bar.top,
        pin: document.querySelector('.leaflet-marker-icon').getAttribute('aria-label')
      };
    });
    assert.ok(sure.open, '« Transmettre le point » ouvert');
    assert.equal(sure.first, 'shareCard', 'la transmission en tête de l’écran Envoyer');
    assert.ok(sure.seen, 'partage, WhatsApp, QR code, copie et GPX à l’écran sans défiler');
    assert.match(sure.pin, /Point de l’animal/);
    // transmis : la fin du parcours est dite
    await tap(page, '#copyMsg');
    await page.waitForFunction(() => !document.getElementById('shareDone').hidden);
    assert.match(await page.$eval('#shareDone', (e) => e.textContent), /Message copié/);
    await shot(page, 'point-transmis');
    // autre point : le « transmis » du précédent disparaît
    await page.fill('#src', '45.20000, 5.70000');
    await pause(page);
    assert.ok(await page.$eval('#shareDone', (e) => e.hidden), 'nouveau point : pas encore transmis');
  }
);

await scene('vue directe du drone : crête entre le décollage et la zone, puis relief non reçu', async (op) => {
  const page = await op({ latitude: 45.224253, longitude: 5.623412 });
  // relief simulé : plaine à 1 000 m, crête de 60 m tout le long d'un parallèle, entre le point et le bas de la carte
  const HALF = 20037508.342789244,
    ridge = (Math.log(Math.tan(Math.PI / 4 + (45.2205 * Math.PI) / 360)) * HALF) / Math.PI;
  let down = false,
    asked = 0;
  await page.route('https://data.geopf.fr/**', (r) => {
    const u = new URL(r.request().url());
    if (u.pathname !== '/wms-r' || down) return r.abort();
    asked++;
    const [, y0, , y1] = u.searchParams.get('BBOX').split(',').map(Number),
      a = new Float32Array(128 * 128);
    for (let i = 0; i < a.length; i++)
      a[i] = Math.abs(y1 - ((Math.floor(i / 128) + 0.5) * (y1 - y0)) / 128 - ridge) < 20 ? 1060 : 1000;
    return r.fulfill({ headers: { 'access-control-allow-origin': '*' }, body: Buffer.from(a.buffer) });
  });
  await page.fill('#src', '45.222517, 5.623517');
  await page.dispatchEvent('#src', 'change');
  await goTab(page, 'map');
  await centre(page);
  await pause(page, 600);
  const head = () => page.textContent('.los-h'),
    takeoff = async (fy) => {
      await tool(page, '#mapDeco');
      const b = await page.locator('#map').boundingBox();
      await page.mouse.click(b.x + b.width * 0.4, b.y + b.height * fy);
      await page.waitForSelector('.los-h');
      await pause(page, 600);
    };
  // depuis ma position, au nord : rien ne gêne la zone de 100 m
  await page.selectOption('#losR', '100');
  await tap(page, '#losGo');
  await page.waitForSelector('.los-h.ok');
  assert.match(await head(), /^Vue directe sur toute la zone, drone à 50\sm du sol\.$/);
  assert.equal(await page.locator('.leaflet-zone-pane img').count(), 1);
  assert.equal(await page.locator('.pin-o').count(), 0, 'rien ne bloque');
  assert.match(await page.textContent('#losOut'), /arbres, bâtiments et lignes électriques ne sont pas comptés/);
  // derrière la crête : masqué, dit sur la carte ; plus haut, la zone se découvre sans nouvelle demande d'altitudes
  await centre(page);
  await pause(page, 600);
  await takeoff(0.93);
  assert.match(await head(), /relief masque/);
  assert.match(await page.textContent('.m3d-say'), /relief masque/);
  assert.equal(await page.locator('.los-h.ok').count(), 0);
  assert.equal(await page.inputValue('.mk-name'), 'Décollage');
  // ce qui bloque : obstacle numéroté sur la carte et dans la liste, coupe ; un toucher dans la zone refait la coupe
  assert.equal(await page.locator('#map .pin-o').count(), await page.locator('.los-o li').count());
  assert.match(
    await page.textContent('.los-o li'),
    /Relief à \d+ m du décollage, vers .*altitude 1\s0[56]\d m : masque/
  );
  assert.equal(await page.locator('#losOut .cut-o').count(), 1);
  const mid = await page.locator('#map .pin-t').boundingBox();
  await page.mouse.click(mid.x + mid.width / 2 + 30, mid.y + mid.height + 4);
  await pause(page);
  assert.match(await page.textContent('#losOut'), /Coupe jusqu'à l'endroit touché/);
  assert.match(await page.textContent('.m3d-say'), /^Masqué ici : à \d+ m du décollage/);
  // rayon changé : la carte se recadre, le décollage n'est pas sous les boutons
  const scale = () => page.textContent('.leaflet-control-scale-line'),
    near = await scale();
  await page.selectOption('#losR', '1000');
  await page.waitForFunction((t) => document.querySelector('.leaflet-control-scale-line').textContent !== t, near);
  await page.selectOption('#losR', '100');
  await page.waitForFunction((t) => document.querySelector('.leaflet-control-scale-line').textContent === t, near);
  const pin = await page.locator('.pin-l').boundingBox(),
    row = await page.locator('.maptools').boundingBox();
  assert.ok(pin.y + pin.height <= row.y, 'décollage au-dessus des boutons');
  await shot(page, 'vue-directe');
  const before = asked;
  await page.selectOption('#losH', '20');
  assert.match(await head(), /drone à 20\sm/);
  assert.equal(asked, before, 'altitudes gardées');
  // un second décollage remplace le premier
  await centre(page);
  await pause(page, 600);
  await takeoff(0.1);
  assert.equal(await page.locator('#markList li').count(), 1);
  // relief non reçu pour une autre zone : rien n'est affirmé, l'ancien résultat est retiré
  down = true;
  await page.fill('#src', '45.9, 6.9');
  await page.dispatchEvent('#src', 'change');
  await goTab(page, 'map');
  await pause(page, 600);
  assert.equal(await page.locator('.los-h').count(), 0);
  assert.match(await page.textContent('#losOut'), /hors de portée radio/);
  await page.selectOption('#losA', 'cur');
  await page.fill('#src', '45.23, 5.64');
  await page.dispatchEvent('#src', 'change');
  await goTab(page, 'map');
  await page.selectOption('#losC', 'cur');
  await page.selectOption('#losA', 'me');
  await page.selectOption('#losR', '1000');
  await page.waitForFunction(() => /non vérifiée/.test(document.getElementById('losOut').textContent));
  assert.equal(await page.locator('.leaflet-zone-pane img').count(), 0);
  await tap(page, '#losClear');
  assert.equal(await page.textContent('#losOut'), '');
});

await scene('carte en grand : tout l’écran, puis retour ; relief LiDAR sol ou sursol, jamais les deux', async (op) => {
  const page = await op({ latitude: 45.19, longitude: 5.72 });
  await page.fill('#src', '45.18756, 5.73412');
  await page.dispatchEvent('#src', 'change');
  await goTab(page, 'map');
  // refusé ou absent (iPhone), le plein écran du navigateur n'empêche pas la carte d'occuper la page
  await page.evaluate(() => {
    Element.prototype.requestFullscreen = undefined;
  });
  const look = () =>
      page.evaluate(() => {
        const r = document.getElementById('map').getBoundingClientRect(),
          seen = (id) => {
            const e = document.getElementById(id).getBoundingClientRect();
            return (
              e.width > 0 &&
              e.left >= 0 &&
              e.right <= innerWidth &&
              (e.top >= r.bottom || e.left >= r.right) &&
              e.bottom <= innerHeight
            );
          };
        return {
          w: r.width / innerWidth,
          h: r.height / innerHeight,
          tools: ['mapCtr', 'mapMore', 'dD', 'dA'].every(seen),
          tabs: document.getElementById('tabs').getClientRects().length > 0,
          btn: document.querySelector('#mapFull').getAttribute('aria-label')
        };
      }),
    lidar = () =>
      page.evaluate(() => ({
        on: [...document.querySelectorAll('.leaflet-control-layers-overlays input')].map((i) => i.checked),
        layers: document.querySelectorAll('.leaflet-lidar-pane > .leaflet-layer').length
      })),
    pick = async (group, i) => {
      await page.$$eval(`.leaflet-control-layers-${group} input`, (l, n) => l[n].click(), i);
      await pause(page);
    };
  const small = await look();
  assert.equal(small.btn, 'Agrandir la carte');
  assert.ok(small.w === 1 && small.h > 0.6 && small.tools, `carte bord à bord, boutons dehors (${small.h})`);
  assert.equal(await page.locator('#map button:visible').count(), 0, 'aucun bouton sur la carte');
  // un seul menu à la fois ; un toucher sur la carte le referme sans rien poser
  await page.click('#mapCtr');
  await page.click('#mapMore');
  assert.deepEqual([await page.isVisible('#ctrMenu'), await page.isVisible('#toolMenu')], [false, true]);
  const top = await page.locator('#map').boundingBox();
  await page.mouse.click(top.x + 200, top.y + 60);
  assert.ok(!(await page.isVisible('#toolMenu')), 'menu refermé');
  await page.click('#mapFull');
  await pause(page);
  let v = await look();
  assert.equal(v.w, 1, 'carte sur toute la largeur');
  assert.ok(v.h > 0.8, `carte sur presque toute la hauteur (${v.h})`);
  assert.ok(v.tools, 'boutons et mesures à l’écran, sous la carte');
  assert.ok(!v.tabs, 'pictogrammes effacés');
  assert.equal(v.btn, 'Réduire la carte');
  await shot(page, 'carte-en-grand');
  assert.deepEqual(await lidar(), { on: [false, false], layers: 0 }, 'aucun relief par défaut');
  await pick('overlays', 0);
  assert.deepEqual(await lidar(), { on: [true, false], layers: 1 }, 'sol');
  await pick('overlays', 1);
  assert.deepEqual(await lidar(), { on: [false, true], layers: 1 }, 'sursol à la place du sol');
  await pick('base', 2);
  assert.deepEqual(await lidar(), { on: [false, true], layers: 1 }, 'relief gardé quand le fond change');
  await pick('overlays', 1);
  assert.deepEqual(await lidar(), { on: [false, false], layers: 0 }, 'relief retiré');
  // téléphone à l'horizontale, puis carte réduite : toujours l'écran Carte
  await page.setViewportSize({ width: 844, height: 390 });
  await pause(page, 600);
  v = await look();
  assert.ok(v.w > 0.8 && v.h > 0.8 && v.tools, 'à l’horizontale aussi');
  await page.click('#mapFull');
  await pause(page, 600);
  await settled(page, 'map');
  await page.setViewportSize({ width: 390, height: 844 });
  await pause(page, 600);
  await settled(page, 'map');
  v = await look();
  assert.ok(v.tabs, 'pictogrammes revenus');
  assert.deepEqual([v.w, v.h], [small.w, small.h], 'carte revenue à sa taille');
  // touche Échap
  await page.click('#mapFull');
  await page.keyboard.press('Escape');
  await pause(page);
  assert.equal((await look()).btn, 'Agrandir la carte');
});

await scene('carte en 3D, repère posé à la main (à plat et en 3D), mesure entre deux points', async (op) => {
  const page = await op({ latitude: 45.224253, longitude: 5.623412 });
  // IGN simulé : tuiles d'un pixel, terrain qui monte de 0,5 m par mètre vers le sud depuis 900 m à la piste
  const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64'
    ),
    asked = { dem: 0, lidar: 0 };
  await page.route('https://data.geopf.fr/**', (r) => {
    const u = new URL(r.request().url()),
      headers = { 'access-control-allow-origin': '*' };
    if (u.pathname.startsWith('/altimetrie/')) {
      const z = u.searchParams
        .get('lat')
        .split('|')
        .map((l) => 900 + (45.224253 - l) * 111195 * 0.5);
      return r.fulfill({ headers, json: { elevations: z } });
    }
    if (u.pathname === '/wms-r') {
      asked.dem++;
      return r.fulfill({ headers, body: Buffer.from(new Float32Array(128 * 128).fill(900).buffer) });
    }
    if (u.pathname !== '/wmts') return r.abort();
    if (/LIDAR/.test(u.search)) asked.lidar++;
    return r.fulfill({ headers, contentType: 'image/png', body: png });
  });
  await page.fill('#src', '45.222517, 5.623517');
  await page.dispatchEvent('#src', 'change');
  await goTab(page, 'map');
  const meas = () =>
      page.$$eval('#measOut dt', (l) =>
        Object.fromEntries(l.map((e) => [e.textContent, e.nextSibling.textContent.replace(/\s/g, ' ')]))
      ),
    say = () => page.textContent('.m3d-say'),
    // touche la carte à fx, fy de sa largeur et de sa hauteur
    touch = async (fx, fy) => {
      const b = await page.locator('#map').boundingBox();
      await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
      await pause(page, 600);
    };
  await page.waitForFunction(() => document.querySelectorAll('#measOut dt').length > 5);
  const m = await meas();
  assert.equal(m['Distance à plat'], '193 m');
  assert.match(m['Dénivelé'], /^\+97 m \(de 900 m à 997 m\)/);
  assert.match(m['Pente moyenne'], /^50 %, soit 26,[56]°/);
  // un toucher sans « + » ne pose rien ; avec, un seul repère
  await touch(0.4, 0.5);
  assert.equal(await page.locator('#markList li').count(), 0);
  await tool(page, '#mapAdd');
  await touch(0.4, 0.5);
  await touch(0.6, 0.5);
  assert.equal(await page.locator('#markList li').count(), 1);
  assert.match(await say(), /Repère A posé\. De A à Point affiché/);
  await page.fill('.mk-name', 'Piste <4×4>');
  await page.dispatchEvent('.mk-name', 'change');
  assert.equal(await page.textContent('.pin-l i'), 'Piste <4×4>');
  // fond « Plan IGN relief » : le LiDAR du sol est demandé, aucune case de relief cochée
  await page.$$eval('.leaflet-control-layers-base input', (l) => l[1].click());
  await pause(page);
  assert.ok(asked.lidar > 0, 'LiDAR demandé');
  // 3D : altitudes demandées, repères présents, repère posé en 3D
  await page.click('#map3d');
  await page.waitForSelector('.m3d[data-ready]', { state: 'attached', timeout: 60000 });
  assert.ok(asked.dem > 0, 'altitudes demandées');
  const marks3d = () => page.$$eval('.m3d-mk.hit', (l) => l.map((e) => e.getAttribute('aria-label').split(' :')[0]));
  assert.deepEqual((await marks3d()).sort(), ['Point de l’animal', 'Repère A, Piste <4×4>']);
  await shot(page, 'carte-3d');
  // ligne droite en l'air entre les deux points mesurés : terrain plat simulé, donc dégagée ; hauteur de vol partagée
  await page.waitForFunction(() => /Vue directe ici, drone à 50/.test(document.getElementById('sightOut').textContent));
  await page.selectOption('#measH', '80');
  await page.waitForFunction(() =>
    /drone à 80\sm du sol : ligne dégagée/.test(document.querySelector('.m3d-say').textContent)
  );
  assert.equal(await page.inputValue('#losH'), '80');
  await page.click('#mapCtr');
  await page.click('#goSight');
  await pause(page, 900);
  await shot(page, 'ligne-de-cote');
  await centre(page);
  await pause(page, 900);
  await tool(page, '#mapAdd');
  await touch(0.5, 0.7);
  assert.equal(await page.locator('#markList li').count(), 2);
  assert.equal((await marks3d()).length, 3);
  await page.click('#mapIn');
  await pause(page);
  await page.click('#map3d');
  assert.equal(await page.locator('.m3d').count(), 0, 'retour à plat');
  // de A à B, inversé, puis B retiré ; A gardé au rechargement
  await page.selectOption('#measB', 'mA');
  const there = (await meas())['Azimut'];
  await tap(page, '#measSwap');
  assert.notEqual((await meas())['Azimut'], there, 'sens inversé');
  await tap(page, '[data-mdel="B"]');
  assert.equal(await page.locator('#markList li').count(), 1);
  assert.equal(await page.locator('#map .pin-l').count(), 1);
  await page.reload();
  await page.waitForSelector('#ver:not(:empty)');
  assert.equal(await page.inputValue('.mk-name'), 'Piste <4×4>');
  assert.match(await page.textContent('#sightOut'), /Bouton « 3D »/, 'ligne proposée dès l’ouverture');
  // bibliothèque 3D impossible à charger : dit, et la carte à plat reste
  await goTab(page, 'map');
  await page.route('**/vendor/maplibre*/**', (r) => r.abort());
  await page.click('#map3d');
  await page.waitForFunction(() => /3D indisponible/.test(document.querySelector('.m3d-say').textContent));
  assert.equal(await page.textContent('#map3d'), '3D');
});

await scene(
  'points du suivi : repris sans photo pour le drone et l’envoi ; types, pictogrammes et étiquettes sur la carte',
  async (op) => {
    const T = Date.parse('2026-12-20T08:12:00'),
      page = await op(null, {
        name: 'Pirate',
        points: [
          { lat: 45.103317, lon: 5.9139, t: T, label: 'collier' },
          { lat: 45.109, lon: 5.92, t: T + 3600000, label: '' },
          { lat: 45.112, lon: 5.905, t: T + 7200000, label: 'sous <la> barre' }
        ]
      });
    await tap(page, '#resumeGo');
    await goTab(page, 'track');
    const kind = async (i, k) => {
        await page.selectOption(`[data-tp="${i}"]`, k);
        await pause(page, 100);
      },
      txt = (sel) => page.$eval(sel, (e) => e.textContent),
      pilot = () => page.$$eval('#pilot .pr:not(#pilotAlt) .pv', (l) => l.map((b) => b.dataset.copy));
    const all = await txt('#trackSum');
    await kind(0, 'garmin');
    await kind(1, 'req');
    await kind(2, 'vu');
    assert.notEqual(await txt('#trackSum'), all, 'le requérant sort de la distance parcourue');
    assert.match(await txt('#trackList li:nth-child(3) .tp-l'), /depuis le point 1/);
    assert.equal(await page.locator('#trackList li:nth-child(2) .tp-l').count(), 0);
    await shot(page, 'suivi-types');

    // depuis la liste : saisie Pilot 2 du point choisi, qui se nomme
    await page.click('#trackList li:nth-child(3) [data-use="drone"]');
    await settled(page, 'drone');
    assert.deepEqual(await pilot(), ['5', '54.3000', '45', '6.7200']);
    assert.match(await txt('#pilotCtx'), /Pirate · Point 3 du suivi · Animal aperçu, sous <la> barre · 20\/12 10:12/);
    await shot(page, 'drone-depuis-suivi');
    await goTab(page, 'point');
    assert.match(await txt('#trk'), /Point 3 du suivi · Pirate/, 'pas proposé une seconde fois au suivi');
    // type changé sous le point : suit partout
    await page.selectOption('[data-pk]', 'ent');
    assert.match(await txt('#fromTxt'), /Animal entendu/);
    assert.match(await txt('#pilotCtx'), /Animal entendu/);

    // envoi : le message dit de quel point il s'agit
    await goTab(page, 'track');
    await page.click('#trackList li:nth-child(2) [data-use="send"]');
    await settled(page, 'send');
    await page.evaluate(() => {
      window.open = (u) => (window.sentTo = decodeURIComponent(u));
    });
    await page.click('#waBtn');
    assert.match(
      await page.evaluate(() => window.sentTo),
      /Point ESAM\nPirate · Point 2 du suivi · Requérant · 20\/12 09:12\n45\.109000, 5\.920000/
    );

    // carte : pictogrammes, étiquettes, masquées au toucher et gardées masquées
    await goTab(page, 'map');
    await centre(page, '#trackFit');
    await pause(page, 800);
    const tags = () => page.$$eval('.pin-tag', (l) => l.filter((e) => e.offsetWidth > 0).map((e) => e.innerText));
    assert.deepEqual(await tags(), ['collier\n20/12 08:12', 'Requérant\n20/12 09:12', 'sous <la> barre\n20/12 10:12']);
    assert.equal(await page.locator('#map .pin-n.k-garmin use[href="#i-k-garmin"]').count(), 1);
    const clash = await page.evaluate(() => {
      const r = (q) => [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()),
        m = r('#map')[0],
        hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
      return r('.pin-tag:not(.off)').filter(
        (t) => t.right > m.right || t.left < m.left || r('.pin-n, #map .leaflet-control').some((o) => hit(t, o))
      ).length;
    });
    assert.equal(clash, 0, 'aucune étiquette coupée ni posée sur un point ou un bouton');
    assert.equal(await page.locator('.pin-tag.off').count(), 0, 'toutes ont trouvé leur place');
    await shot(page, 'carte-types');
    await tool(page, '#mapTags');
    assert.deepEqual(await tags(), []);

    // depuis la bulle, carte en grand : la carte se réduit et la saisie s'affiche
    await page.click('#mapFull');
    await pause(page);
    await page.click('#map .pin-n.k-garmin');
    await pause(page);
    await shot(page, 'bulle-point');
    await page.click('.leaflet-popup [data-use="drone"]');
    await settled(page, 'drone');
    assert.equal(await page.evaluate(() => document.body.classList.contains('map-full')), false);
    assert.deepEqual(await pilot(), ['5', '54.8340', '45', '6.1990']);

    // le point affiché quitte le suivi : il ne s'y rattache plus
    await goTab(page, 'track');
    await tap(page, '[data-tdel="0"]');
    assert.match(await txt('#fromTxt'), /Point retiré du suivi/);
    // texte modifié : ce n'est plus un point repris
    await goTab(page, 'point');
    await page.fill('#src', '45.203417, 6.203417');
    await pause(page);
    assert.equal(await page.locator('#fromTxt').count(), 0);
    assert.doesNotMatch(await txt('#pilotCtx'), /du suivi/);

    await page.reload();
    await page.waitForSelector('#ver:not(:empty)');
    await goTab(page, 'map');
    assert.deepEqual(await tags(), [], 'étiquettes toujours masquées');
  }
);

await scene(
  'écrans : pictogrammes du bas, glissement du doigt, écran vide expliqué, suivi reçu par lien, aide',
  async (op) => {
    const page = await op(),
      // doigt glissé à l'horizontale, depuis le point (x, y), de dx pixels (négatif : vers la gauche) : de vrais
      // événements tactiles, que le navigateur traite comme ceux d'un téléphone
      cdp = await page.context().newCDPSession(page),
      swipe = async (x, y, dx) => {
        const at = (px) => ({ touchPoints: [{ x: Math.round(px), y }] });
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', ...at(x) });
        for (let i = 1; i <= 12; i++) {
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', ...at(x + (dx * i) / 12) });
          await pause(page, 16);
        }
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await pause(page, 900);
      },
      seen = (id) =>
        page.$eval(`#${id}`, (e) => {
          const r = e.getBoundingClientRect();
          return !e.hidden && r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.top < innerHeight;
        });
    // ouverture : écran Point, sept pictogrammes nommés, aucune pastille
    let v = await view(page);
    assert.equal(v.scr, 'point');
    assert.deepEqual(v.badges, {});
    assert.deepEqual(
      await page.$$eval('#tabs .tab', (l) =>
        l.map((t) => `${t.textContent.trim()}:${t.querySelectorAll('svg use').length}`)
      ),
      ['Point:1', 'Envoyer:1', 'Drone:1', 'Situer:1', 'Carte:1', 'Suivi:1', 'Aide:1']
    );
    // sans point : Envoyer, Drone et Suivi disent ce qui manque, et leur bouton ramène à la lecture
    for (const [name, id] of [
      ['send', 'sendEmpty'],
      ['drone', 'droneEmpty'],
      ['track', 'trackEmpty']
    ]) {
      await goTab(page, name);
      assert.ok(await seen(id), `écran ${name} vide : explication à l’écran`);
      await tap(page, `#${id} [data-nav="point"]`);
      await settled(page, 'point');
    }
    // écran Suivi vide : un suivi s'importe quand même (fichier GPX ou lien)
    await goTab(page, 'track');
    const [chooser] = await Promise.all([page.waitForEvent('filechooser'), page.click('#trackEmpty label')]);
    assert.ok(chooser, 'Importer un suivi : le choix du fichier s’ouvre');
    await goTab(page, 'point');
    // un point sûr : les écrans se remplissent, les explications s'effacent
    await page.fill('#src', '45.18756, 5.73412');
    await page.dispatchEvent('#src', 'change');
    await pause(page);
    assert.deepEqual(await page.$$eval('#sendEmpty, #droneEmpty', (l) => l.map((e) => e.hidden)), [true, true]);
    // doigt glissé vers la gauche : écran suivant, son pictogramme marqué ; vers la droite : retour
    await swipe(300, 300, -260);
    assert.equal((await view(page)).scr, 'send', 'glissé vers la gauche : Envoyer');
    assert.ok(await seen('shareBtn'), 'Envoyer : le partage est à l’écran');
    await swipe(300, 300, -260);
    assert.equal((await view(page)).scr, 'drone', 'glissé encore : Drone');
    await swipe(100, 300, 260);
    assert.equal((await view(page)).scr, 'send', 'glissé vers la droite : retour à Envoyer');
    await shot(page, 'ecran-envoyer');
    // toutes les applis de carte au même endroit, « Autre appli GPS » comprise
    assert.deepEqual(await page.$$eval('#links a', (l) => l.map((a) => a.textContent)), [
      'Appli Cartes IGN',
      'cartes.gouv.fr',
      'Google Maps',
      'Autre appli GPS'
    ]);
    assert.match(await page.$eval('#links a:last-child', (a) => a.getAttribute('href')), /^geo:45\.187560,5\.734120/);
    // sur la carte, le doigt déplace la carte : l'écran ne change pas
    await goTab(page, 'map');
    const m = await page.$eval('#map', (e) => {
      const r = e.getBoundingClientRect();
      return {
        x: r.left + r.width / 2,
        y: r.top + r.height / 2,
        fits: r.bottom <= document.getElementById('tabs').getBoundingClientRect().top
      };
    });
    assert.ok(m.fits, 'la carte tient à l’écran sans défiler');
    await swipe(m.x, m.y, -150);
    assert.equal((await view(page)).scr, 'map', 'doigt glissé sur la carte : toujours l’écran Carte');
    await shot(page, 'ecran-carte');
    // téléphone tourné : le même écran reste affiché
    await page.setViewportSize({ width: 844, height: 390 });
    await pause(page, 600);
    await settled(page, 'map');
    await page.setViewportSize({ width: 390, height: 844 });
    await pause(page, 600);
    await settled(page, 'map');
    // aide : les écrans nommés, puis « quelle appli, où toucher » ; ses boutons mènent à l'écran dit
    await goTab(page, 'help');
    assert.ok(await page.$eval('#helpNav', (e) => e.open), 'aide : la liste des écrans est ouverte');
    assert.deepEqual(await page.$$eval('#helpNav .scr-go', (l) => l.map((b) => b.dataset.nav)), [
      'point',
      'send',
      'drone',
      'situer',
      'map',
      'track'
    ]);
    assert.match(await page.$eval('#helpSend', (e) => e.textContent), /Whympr.*Fichier GPX du point/s);
    await shot(page, 'ecran-aide');
    await tap(page, '#helpNav .scr-go[data-nav="drone"]');
    await settled(page, 'drone');
    assert.ok(await seen('pilot'), 'depuis l’aide : la saisie drone est à l’écran');
    // écran descendu, puis son pictogramme touché à nouveau : il revient en haut
    await goTab(page, 'send');
    await page.$eval('#scr-send', (e) => (e.scrollTop = 400));
    await tap(page, '#tabs .tab[data-nav="send"]');
    await page.waitForFunction(() => document.getElementById('scr-send').scrollTop === 0);
    // point de l'historique repris depuis un autre écran : retour au point
    await pause(page, 1700);
    await goTab(page, 'help');
    await tap(page, '#hist button');
    await settled(page, 'point');
    // suivi reçu par lien : l'appli s'ouvre sur l'écran Suivi, où le message d'installation est affiché
    const link = await page.evaluate(async () => {
      const t = await import('./js/track/track-calc.js');
      return t.encodeTrack('Pirate', [
        { lat: 45.2, lon: 6.2, t: Date.UTC(2026, 9, 30, 10, 0), label: '' },
        { lat: 45.21, lon: 6.21, t: Date.UTC(2026, 9, 30, 11, 0), label: '' }
      ]);
    });
    const got = await op();
    await got.goto(`${URL0}#${link}`);
    await got.reload();
    await got.waitForSelector('#ver:not(:empty)');
    await settled(got, 'track');
    v = await view(got);
    assert.equal(v.points.length, 2, 'suivi reçu : ses deux points');
    assert.equal(v.badges.track, '2');
    assert.ok(await got.$eval('#trackMsg', (e) => !e.hidden && e.textContent.length > 0), 'message du suivi reçu');
    await shot(got, 'ecran-suivi');
  }
);

await scene(
  'molettes : toucher choisit, − et + font tourner la molette choisie, ◀ ▶ changent de molette',
  async (op) => {
    const page = await op();
    await page.fill('#src', "N 45°06.199' O 001°54.834'");
    await page.dispatchEvent('#src', 'change');
    await pause(page);
    await tap(page, '#result button[data-fix]');
    await pause(page, 600);
    const wheels = () =>
      page.$$eval('#fixRows .wh', (l) =>
        l.map((w) => `${w.classList.contains('on') ? '*' : ''}${w.getAttribute('aria-valuetext')}`).join('')
      );
    // au départ : le premier chiffre de la latitude est choisi ; les lettres N et O sont des molettes à part
    assert.equal(await wheels(), 'N*4506199O00154834');
    assert.equal(await page.$$eval('#fixRows .wh.hemi', (l) => l.length), 2);
    await tap(page, '#fixPlus');
    assert.match(await wheels(), /^N\*55/);
    await tap(page, '#fixMinus');
    await tap(page, '#fixPrev');
    assert.equal(await wheels(), '*N4506199O00154834');
    await tap(page, '#fixNext');
    await tap(page, '#fixNext');
    assert.match(await wheels(), /^N4\*5/);
    // toucher une autre molette la choisit sans la faire tourner ; touchée à nouveau en haut : un cran
    const last = page.locator('#fixRows .fix-row').first().locator('.wh').last(),
      box = await last.boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 8);
    assert.equal(await wheels(), 'N450619*9O00154834');
    await page.mouse.click(box.x + box.width / 2, box.y + 8);
    assert.equal(await wheels(), 'N450619*8O00154834');
    assert.match(await page.textContent('#fixOut'), /45\.103300, -1\.913900/);
    // la valeur affichée reste douteuse tant que la correction n'est pas validée
    await tap(page, '#fixCancel');
    assert.ok(!(await view(page)).copy, 'correction annulée : toujours rien de transmissible');
  }
);

await scene('situer : deux mesures tapées au pavé, relues, puis la phrase radio ; rien avant', async (op) => {
  const page = await op(),
    said = () =>
      page.evaluate(() => {
        const out = document.getElementById('sitOut'),
          t = (sel) => [...out.querySelectorAll(sel)].map((e) => e.textContent);
        return {
          big: t('.sit-big'),
          phrase: t('.sit-say-t').join(''),
          hold: t('.hold-t').join(''),
          warn: t('.sit-warn').join(''),
          text: document.getElementById('sitRes').hidden ? '' : out.textContent
        };
      }),
    // porte fermée : ni phrase, ni ligne en gros, ni aucun chiffre dans la tuile du résultat
    closed = async (what) => {
      const v = await said();
      assert.deepEqual([v.phrase, v.big], ['', []], what);
      assert.doesNotMatch(v.text, /\d|Répète/, what);
      return v;
    },
    field = () => page.$eval('#sitFields .on', (b) => `${b.dataset.field}:${b.textContent}`),
    stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('esam-gps-situer'))),
    PHRASE = 'Corde 1 de Drone. Chien plus bas, environ 15 mètres. À ta droite, environ 10 mètres. Répète.',
    BIG = ['15 m plus bas', '10 m à droite'];
  // degrés préremplis d'après le point affiché
  await page.fill('#src', '45.18756, 5.73412');
  await page.dispatchEvent('#src', 'change');
  await goTab(page, 'situer');
  assert.match((await closed('fiche vide')).text, /position du secouriste/);
  await page.$eval('#sitWho', (d) => (d.open = true));
  await page.fill('#sitAnimal', 'Chien');

  // secouriste : champ après champ, le point décimal se place seul, passage seul au champ suivant
  await tap(page, '#sitPts [data-v="sec"]');
  assert.equal(await page.evaluate(() => document.activeElement.matches('input, textarea')), false, 'pas de clavier');
  assert.match(await field(), /^alt:/);
  await pave(page, '1354>');
  assert.match(await field(), /^latM:/, 'degrés préremplis : les minutes d’abord');
  // minutes de 60 ou plus : refusées sur le champ, sans avancer
  await pave(page, '63243>');
  assert.match(await field(), /^latM:63\.243/);
  assert.match(await page.textContent('#sitMsg'), /59\.999/);
  await pave(page, '<<<<<13243');
  assert.match(await field(), /^lonM:/);
  // le clavier physique agit aussi
  await page.keyboard.type('37349');
  assert.match(await field(), /^wall:/);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  assert.match(await field(), /^lonM:37\.34/, 'effacer dans un champ vide : retour au précédent');
  await page.keyboard.type('8159');
  await page.keyboard.press('Enter');
  // relecture : les valeurs comme sur la radiocommande ; rien n'est entré dans la fiche avant l'accord
  assert.deepEqual(await page.$$eval('#sitRead dd', (l) => l.map((d) => d.textContent)), [
    '1354 m',
    "45°13.243' N",
    "05°37.348' E",
    '159°'
  ]);
  assert.equal((await stored()).fiche.sec, null);
  await shot(page, 'situer-relecture');
  await page.click('#sitOk');
  assert.equal((await stored()).fiche.sec.read, true);
  assert.match((await closed('secouriste seul')).text, /position de l'animal/);

  // animal : annulé, rien ne change ; puis mesuré ; rien avant la relecture
  await tap(page, '#sitPts [data-v="ani"]');
  await pave(page, '1339>13245');
  await tap(page, '#sitForm [data-key="cancel"]');
  assert.equal((await stored()).fiche.ani, null, 'annulé : la fiche telle qu’elle était');
  await tap(page, '#sitPts [data-v="ani"]');
  await pave(page, '1339>1324537339');
  assert.equal(await page.$eval('#sitReview', (e) => e.hidden), false);
  assert.ok(await page.$eval('#sitOk', (b) => b.disabled), 'un rebond du doigt ne valide pas la relecture');
  await closed('animal pas encore relu');
  await page.click('#sitOk');
  let v = await said();
  assert.deepEqual([v.big, v.phrase, v.warn], [BIG, PHRASE, '']);
  await shot(page, 'situer-resultat');

  // page rechargée : la même fiche
  await page.clock.install();
  await page.reload();
  await page.waitForSelector('#ver:not(:empty)');
  await goTab(page, 'situer');
  v = await said();
  assert.deepEqual([v.big, v.phrase], [BIG, PHRASE], 'fiche retrouvée');
  // onze minutes plus tard, écran resté affiché : une alerte arrive seule, le résultat reste
  await page.clock.fastForward(11 * 60000);
  v = await said();
  assert.match(v.warn, /11 minutes/);
  assert.equal(v.phrase, PHRASE);

  // un nom tapé n'est jamais du HTML
  await page.$eval('#sitWho', (d) => (d.open = true));
  await page.fill('#sitTo', '<img src=x>');
  assert.match((await said()).phrase, /^<img src=x> de Drone\. /);
  assert.equal(await page.$$eval('#sitOut img', (l) => l.length), 0);
  await page.fill('#sitTo', 'Corde 1');

  // distance et cap (les deux mesures sont effacées) : la question du drone, posée à chaque nouvelle mesure
  await tap(page, '#sitList [data-v="polar"]');
  await closed('variante changée');
  await mesure(page, 'sec', '1354>34>159>');
  await mesure(page, 'ani', '1339>28>179>');
  assert.match((await closed('drone : pas de réponse')).hold, /drone a-t-il bougé/);
  await shot(page, 'situer-drone');
  await tap(page, '#sitOut [data-sit="moved"][data-v="0"]');
  v = await said();
  assert.deepEqual([v.big, v.phrase], [BIG, PHRASE]);
  await mesure(page, 'sec', '1354>34>159>');
  assert.match((await closed('nouvelle mesure')).hold, /drone a-t-il bougé/);
  await tap(page, '#sitOut [data-sit="moved"][data-v="1"]');
  assert.match((await closed('drone déplacé')).text, /refaire les deux mesures/i);
  await mesure(page, 'sec', '1354>34>159>');
  assert.match((await closed('une seule mesure refaite')).text, /position de l'animal/, 'l’autre est à refaire aussi');
  await mesure(page, 'ani', '1339>28>179>');
  await tap(page, '#sitOut [data-sit="moved"][data-v="0"]');
  assert.equal((await said()).phrase, PHRASE);

  // nouvelle intervention : tout est effacé, et le reste après rechargement
  await tap(page, '#sitWho [data-sit="new"]');
  await closed('nouvelle intervention');
  const s = await stored();
  assert.deepEqual([s.fiche.sec, s.fiche.ani, s.fiche.wall, s.names.animal], [null, null, null, null]);
});

await scene(
  'situer, deux photos du drone immobile : relues, corrigées aux molettes, puis la phrase radio',
  async (op) => {
    const page = await op();
    await goTab(page, 'situer');
    // secouriste : les étapes pendant la lecture, l'ancien résultat caché
    await prendre(page, '#sitPts [data-v="sec:cam"]', 'video-12.jpg');
    await page.waitForSelector('#sitPhB .st-run');
    assert.ok(await page.isHidden('#sitRes'));
    await page.waitForSelector('#sitPhB .rl', { timeout: 90000 });
    let v = await relu(page);
    assert.equal(Object.keys(v).length, 8);
    // jamais une valeur fausse sans demander : ce qui est dit « Lue » est juste
    assert.deepEqual(v.lat, ['Lue', "45°18.095' N"]);
    assert.deepEqual(v.lon, ['Lue', "05°49.122' E"]);
    assert.deepEqual(v.rng, ['Lue', '344,9 m']);
    assert.deepEqual(v.alt, ['À comparer', '1282 m']);
    // chaque valeur a son morceau de photo
    assert.equal(await page.$$eval('#sitPhB .rl .rl-c canvas', (l) => l.filter((c) => c.width > 100).length), 8);
    assert.ok(await page.isDisabled('#sitPhOk'), 'une valeur reste à comparer');
    assert.equal((await gardee(page))?.sec, undefined);
    await shot(page, 'situer-photo-relecture');

    // molettes : valeur impossible refusée, « Retour » ne garde rien, puis une correction
    await agir(page, 'alt', 'fix');
    const molette = (n) => page.locator('#sitPhW .wh').nth(n);
    assert.equal(await page.locator('#sitPhW .wh').count(), 5);
    await molette(0).focus();
    await page.keyboard.type('00000');
    assert.ok(await page.isDisabled('#sitPhS'));
    assert.match(await page.textContent('#sitPhV'), /entre 1 et 4999/);
    await page.click('#sitPhX');
    assert.deepEqual((await relu(page)).alt, ['À comparer', '1282 m']);
    await agir(page, 'alt', 'fix');
    await molette(3).click();
    await page.click('#sitPhB [data-ph="plus"]');
    assert.equal(await page.textContent('#sitPhV'), '1283 m');
    // toute la photo : les molettes restent où elles sont
    await page.click('#sitPhB [data-ph="whole"]');
    assert.ok(await page.$eval('#sitPhB .whole', (e) => e.scrollWidth > e.clientWidth));
    assert.equal(await page.textContent('#sitPhV'), '1283 m');
    await shot(page, 'situer-photo-molettes');
    await page.click('#sitPhB [data-ph="set"]');
    assert.deepEqual((await relu(page)).alt, ['Corrigée', '1283 m']);
    assert.ok(await page.isDisabled('#sitPhOk'), 'un rebond du doigt ne valide pas');
    await page.waitForSelector('#sitPhOk:enabled');
    await agir(page, 'alt', 'fix');
    await molette(3).click();
    await page.click('#sitPhB [data-ph="minus"]');
    await page.click('#sitPhB [data-ph="set"]');
    await page.waitForSelector('#sitPhOk:enabled');
    await page.click('#sitPhOk');
    let f = await gardee(page);
    assert.deepEqual([f.sec.alt, f.sec.photo.rng, f.sec.photo.seen, f.wall], [1282, 344.9, ['alt'], 41]);
    assert.match((await dit(page)).hold, /position de l'animal/);

    // animal : trois valeurs à taper, la porte fermée jusqu'à la dernière
    await lireVisee(page, '#sitPts [data-v="ani:gal"]', 'video-11.jpg');
    v = await relu(page);
    for (const [k, t] of Object.entries({ lat: "45°18.092' N", lon: "05°49.118' E", alt: '1294 m', dist: '158 m' }))
      assert.deepEqual(v[k], ['Lue', t]);
    for (const k of ['cap', 'rng', 'tilt']) assert.equal(v[k][0], 'À taper', k);
    await agir(page, 'rng', 'type');
    for (const k of '330') await page.click(`#sitPhB [data-key="${k}"]`);
    await page.click('#sitPhB [data-ph="typed"]');
    assert.match(await page.textContent('#sitPhB .sit-msg'), /après la virgule/);
    await page.keyboard.type(',7');
    await shot(page, 'situer-photo-taper');
    await page.click('#sitPhB [data-ph="typed"]');
    assert.deepEqual((await relu(page)).rng, ['Tapée', '330,7 m']);
    assert.ok(await page.isDisabled('#sitPhOk'));
    await valider(page, JUSTE['video-11.jpg']);
    const PHRASE = 'Corde 1 de Drone. Animal plus haut, environ 12 mètres. Dans ton axe. Répète.';
    const r = await dit(page);
    assert.deepEqual([r.big, r.phrase, r.warn], [['12 m plus haut', 'Dans ton axe'], PHRASE, '']);
    await shot(page, 'situer-photo-resultat');

    // page rechargée : deux points photo, avec tout ce que leurs contrôles attendent
    f = await gardee(page);
    await page.reload();
    await page.waitForSelector('#ver:not(:empty)');
    await goTab(page, 'situer');
    assert.equal((await dit(page)).phrase, PHRASE);
    assert.match(await page.textContent('#sitPts'), /photo de/);
    assert.deepEqual(await gardee(page), f);
  }
);

await scene('situer, caméra en direct : plusieurs images, relecture, puis la phrase radio', async (op) => {
  const page = await op();
  await goTab(page, 'situer');
  await filmer(page, 'video-12.jpg');
  const lue = async (sel) => {
    await page.click(sel);
    await page.waitForSelector('#sitLiveGo:enabled');
    const t = Date.now();
    await page.click('#sitLiveGo');
    await page.waitForFunction(() => document.getElementById('sitLiveM').textContent.includes('Image 2 sur'));
    await shot(page, 'situer-direct-rafale');
    await page.waitForSelector('#sitPhB .st-list li');
    // prise finie : la caméra est arrêtée, avant même la lecture
    assert.ok(await page.isHidden('#sitLive'));
    assert.ok((await pistes(page)).every((x) => x === 'ended'));
    await shot(page, 'situer-direct-lecture');
    await page.waitForFunction(() => document.querySelector('#sitPhB .rl, #sitPhB .hold'), null, { timeout: 90000 });
    return t;
  };
  await page.click('#sitPts [data-v="sec:cam"]');
  await page.waitForSelector('#sitLiveGo:enabled');
  assert.equal(await page.textContent('#sitLiveT'), 'Secouriste');
  // caméra arrière, la plus haute définition possible, sans le son
  assert.deepEqual(await page.evaluate(() => [window.demande.audio, window.demande.video.facingMode]), [
    false,
    { ideal: 'environment' }
  ]);
  await shot(page, 'situer-direct');
  // téléphone couché : l'image prend la hauteur, tous les boutons restent à l'écran
  const debout = page.viewportSize();
  await page.setViewportSize({ width: 740, height: 340 });
  await shot(page, 'situer-direct-couche');
  const vue = await page.$$eval('#sitLive .btn, #sitLive .live-v, #sitLive .live-m', (l) =>
    l.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.left, r.bottom, r.right, r.height])
  );
  for (const [t, l, b, r, h] of vue) assert.ok(t >= 0 && l >= 0 && b <= 340 && r <= 740 && h >= 48, vue.join(' | '));
  const [haut, bas] = await page
    .evaluate(() => ['sitLiveGo', 'sitLiveM'].map((id) => document.getElementById(id).getBoundingClientRect()))
    .then(([b, m]) => [b.top, m.bottom]);
  assert.ok(bas <= haut, `consigne sous le bouton : ${bas} > ${haut}`);
  await page.setViewportSize(debout);
  // « Annuler » : rien ne change
  await page.click('#sitLive [data-live="close"]');
  assert.deepEqual([await page.isHidden('#sitLive'), await page.isHidden('#sitPh')], [true, true]);
  assert.deepEqual(await pistes(page), ['ended']);

  const t = await lue('#sitPts [data-v="sec:cam"]');
  let v = await relu(page);
  // ce qui est dit « Lue » est juste ; le reste (la vidéo est moins fine que la photo) se compare ou se tape
  const vrai = { lat: "45°18.095' N", lon: "05°49.122' E", alt: '1282 m', cap: '041°', dist: '164 m', rng: '344,9 m' };
  for (const [k, x] of Object.entries(vrai)) if (v[k][0] === 'Lue') assert.equal(v[k][1], x, k);
  assert.ok(Object.values(v).filter(([st]) => st === 'Lue').length >= 4, JSON.stringify(v));
  assert.equal(await page.$$eval('#sitPhB .rl .rl-c canvas', (l) => l.filter((c) => c.width > 100).length), 8);
  await shot(page, 'situer-direct-relecture');
  await valider(page, JUSTE['video-12.jpg']);
  let f = await gardee(page);
  // heure de la mesure : celle de la prise, pas celle de la fin de lecture
  assert.ok(Math.abs(f.sec.t - t) < 1500, `${f.sec.t - t} ms`);
  assert.equal(f.sec.alt, 1282);

  // l'animal
  await filmer(page, 'video-11.jpg');
  await lue('#sitPts [data-v="ani:cam"]');
  v = await relu(page);
  if (v.alt[0] === 'Lue') assert.equal(v.alt[1], '1294 m');
  await valider(page, JUSTE['video-11.jpg']);
  f = await gardee(page);
  assert.equal(f.ani.alt, 1294);
  const r = await dit(page);
  assert.deepEqual(r.big, ['12 m plus haut', 'Dans ton axe'], r.hold);
  assert.equal(r.phrase, 'Corde 1 de Drone. Animal plus haut, environ 12 mètres. Dans ton axe. Répète.');
});

await scene('situer, caméra refusée ou absente : l’appareil photo du téléphone prend le relais', async (op) => {
  const page = await op();
  await goTab(page, 'situer');
  await page.evaluate(() => {
    window.demandes = 0;
    navigator.mediaDevices.getUserMedia = async () => {
      window.demandes++;
      throw new DOMException('refusé', window.refus || 'NotAllowedError');
    };
  });
  const panne = async (nom, re) => {
    await page.evaluate((n) => (window.refus = n), nom);
    await page.click('#sitPts [data-v="sec:cam"]');
    await page.waitForSelector('#sitLive[data-st="fail"]');
    assert.match(await page.textContent('#sitLiveM'), re);
    assert.ok(await page.isHidden('#sitLiveGo'));
  };
  // caméra prise par une autre appli : dit, puis réessayée la fois suivante
  await panne('NotReadableError', /prise par une autre appli.*appareil photo du téléphone/);
  await page.click('#sitLive [data-live="close"]');
  // refusée : dit une fois, avec le bouton qui ouvre l'appareil photo
  await panne('NotAllowedError', /non autorisée.*appareil photo du téléphone/);
  await shot(page, 'situer-direct-refusee');
  await page.setViewportSize({ width: 740, height: 340 });
  await shot(page, 'situer-direct-refusee-couche');
  await page.setViewportSize({ width: 390, height: 844 });
  const file = page.waitForEvent('filechooser');
  await page.click('#sitLivePh');
  assert.ok(await page.isHidden('#sitLive'));
  await (await file).setFiles(VISEE('video-12.jpg'));
  await page.waitForSelector('#sitPhB .rl', { timeout: 90000 });
  assert.deepEqual((await relu(page)).rng, ['Lue', '344,9 m']);
  // ensuite, « Reprendre la photo » ouvre l'appareil photo sans détour, et la caméra n'est plus redemandée
  await Promise.all([page.waitForEvent('filechooser'), page.click('#sitPhB [data-ph="cam"]')]);
  assert.ok(await page.isHidden('#sitLive'));
  assert.equal(await page.evaluate(() => window.demandes), 2);
  await page.click('#sitPhX');

  // navigateur sans caméra en direct : l'appareil photo tout de suite, comme avant
  await page.reload();
  await page.waitForSelector('#ver:not(:empty)');
  await goTab(page, 'situer');
  await page.evaluate(() => Object.defineProperty(navigator, 'mediaDevices', { value: undefined }));
  await Promise.all([page.waitForEvent('filechooser'), page.click('#sitPts [data-v="sec:cam"]')]);
  assert.ok(await page.isHidden('#sitLive'));
});

await scene('situer, caméra en direct : arrêtée dès qu’on quitte la vue, l’écran ou l’appli', async (op) => {
  const page = await op();
  await goTab(page, 'situer');
  await filmer(page, 'video-12.jpg');
  const ouvre = async () => {
      await page.click('#sitPts [data-v="sec:cam"]');
      await page.waitForSelector('#sitLiveGo:enabled');
      assert.equal((await pistes(page)).at(-1), 'live');
    },
    arretee = async (quoi) => {
      await page
        .waitForFunction(() => window.pistes.every((t) => t.readyState === 'ended'), null, { timeout: 5000 })
        .catch(() => assert.fail(`${quoi} : caméra encore allumée`));
      assert.ok(await page.isHidden('#sitLive'), quoi);
      assert.equal(await page.$eval('#sitLiveV', (v) => v.srcObject), null, quoi);
    };
  // touche retour du téléphone, ou Échap
  await ouvre();
  await page.keyboard.press('Escape');
  await arretee('retour');
  // de soi-même vers l'appareil photo du téléphone
  await ouvre();
  await Promise.all([page.waitForEvent('filechooser'), page.click('#sitLivePh')]);
  await arretee('appareil photo');
  // autre écran
  await ouvre();
  await tap(page, '#tabs .tab[data-nav="map"]');
  await arretee('écran quitté');
  await goTab(page, 'situer');
  // appli passée derrière
  await ouvre();
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
  });
  await arretee('appli derrière');
  // quittée pendant la prise : aucune lecture ne s'ouvre ensuite
  await ouvre();
  await page.click('#sitLiveGo');
  await page.keyboard.press('Escape');
  await arretee('prise en cours');
  await pause(page, 2500);
  assert.ok(await page.isHidden('#sitPh'));
  // caméra accordée après coup, vue déjà refermée : rendue aussitôt
  await page.evaluate(() => {
    const vite = navigator.mediaDevices.getUserMedia;
    navigator.mediaDevices.getUserMedia = async (o) => {
      await new Promise((ok) => (window.accorde = ok));
      return vite(o);
    };
  });
  await page.click('#sitPts [data-v="sec:cam"]');
  await page.waitForSelector('#sitLive[data-st="ask"]');
  await page.click('#sitLive [data-live="close"]');
  await page.evaluate(() => window.accorde());
  await pause(page, 300);
  await arretee('accordée trop tard');
  assert.equal(await page.evaluate(() => localStorage.getItem('esam-gps-situer')), null, 'rien n’est gardé');
});

await scene('situer, photo refusée : reprendre ou taper ; lecture abandonnée : rien ne change', async (op) => {
  const page = await op();
  await goTab(page, 'situer');
  await lireVisee(page, '#sitPts [data-v="sec:cam"]', 'inactif-1.jpg');
  assert.match(await page.textContent('#sitPhB .hold'), /Visez au laser, puis reprenez la photo/);
  assert.equal(await page.locator('#sitPhB .rl').count(), 0);
  await shot(page, 'situer-photo-refusee');
  // fichier abîmé, repris depuis ce même panneau
  const [c] = await Promise.all([page.waitForEvent('filechooser'), page.click('#sitPhB [data-ph="gal"]')]);
  await c.setFiles(IMG.bad);
  await page.waitForFunction(() => /Photo illisible/.test(document.getElementById('sitPhB').textContent));
  await page.click('#sitPhB [data-ph="manual"]');
  assert.ok(await page.isVisible('#sitForm'));
  await pave(page, '1354>');
  if (await page.$('#sitFields .on[data-field="latD"]')) await pave(page, '45');
  await pave(page, '13243');
  if (await page.$('#sitFields .on[data-field="lonD"]')) await pave(page, '5>');
  await pave(page, '37348159>');
  await page.click('#sitOk');
  let f = await gardee(page);
  assert.deepEqual([f.sec.alt, f.sec.photo, f.wall], [1354, undefined, 159]);

  // abandon pendant la lecture : elle ne s'ouvre pas plus tard, la mesure d'avant reste
  await prendre(page, '#sitPts [data-v="sec:cam"]', 'video-12.jpg');
  await page.waitForSelector('#sitPhB .st-run');
  await page.click('#sitPhX');
  await pause(page, 7000);
  assert.ok(await page.isHidden('#sitPh'));
  assert.deepEqual((await gardee(page)).sec, f.sec);

  // un point tapé et un point photo se mélangent
  await lireVisee(page, '#sitPts [data-v="ani:gal"]', 'video-11.jpg');
  await valider(page, JUSTE['video-11.jpg']);
  f = await gardee(page);
  assert.deepEqual([f.ani.photo.rng, f.sec.photo, f.wall], [330.7, undefined, 159], 'le cap saisi reste');
});

await scene(
  'situer, contrôles des photos : comparer, corriger, reprendre, drone déplacé, cap de la paroi',
  async (op) => {
    const page = await op();
    await goTab(page, 'situer');
    const fiche = (fiche) =>
        page.evaluate((x) => localStorage.setItem('esam-gps-situer', JSON.stringify({ fiche: x })), fiche),
      rouvrir = async () => {
        await page.reload();
        await page.waitForSelector('#ver:not(:empty)');
        await goTab(page, 'situer');
      },
      closed = async (re, what) => {
        const v = await dit(page);
        assert.deepEqual([v.big, v.phrase], [[], ''], what);
        assert.match(v.hold, re, what);
      },
      t = Date.now(),
      photo = { rng: 344.9, asl: 1585.5, tilt: 61, doubt: [], seen: [] },
      P = { alt: 1282, lat: 45 + 18.095 / 60, lon: 5 + 49.122 / 60, dist: 164, cap: 41, t, read: true, photo },
      Q = {
        ...P,
        alt: 1294,
        lat: 45 + 18.092 / 60,
        lon: 5 + 49.118 / 60,
        dist: 158,
        photo: { ...photo, rng: 330.7, asl: 1585.4 }
      },
      base = { how: 'coord', sec: P, ani: Q, wall: 41, wallPhoto: true, moved: null, far: false };

    // une photo relue avec une distance laser fausse : dit avant de valider, porte fermée après
    await lireVisee(page, '#sitPts [data-v="sec:cam"]', 'video-12.jpg');
    await agir(page, 'rng', 'fix');
    await page.locator('#sitPhW .wh').nth(1).focus();
    await page.keyboard.press('ArrowUp');
    await page.click('#sitPhB [data-ph="set"]');
    await valider(page, JUSTE['video-12.jpg']);
    await fiche({ ...(await gardee(page)), ani: Q });
    await closed(/position de l'animal/);
    await lireVisee(page, '#sitPts [data-v="ani:gal"]', 'video-11.jpg');
    await valider(page, JUSTE['video-11.jpg']);
    await closed(/ne se recoupent pas.*distance laser/, 'triangle');
    await shot(page, 'situer-photo-triangle');
    // corrigée : la photo est encore en mémoire, ses morceaux aussi
    await page.click('#sitOut [data-sit="see"]');
    assert.deepEqual((await relu(page)).rng, ['À comparer', '444,9 m']);
    assert.ok(await page.locator('#sitPhB [data-row="rng"] canvas').count());
    await agir(page, 'rng', 'fix');
    await page.locator('#sitPhW .wh').nth(1).focus();
    await page.keyboard.press('ArrowDown');
    await page.click('#sitPhB [data-ph="set"]');
    await valider(page, {});
    assert.match((await dit(page)).phrase, /environ 12 mètres/);

    // après rechargement, plus de photo : comparer à l'écran de la radiocommande, ou reprendre
    await fiche({ ...base, sec: { ...P, photo: { ...photo, doubt: ['alt', 'cap'] } } });
    await rouvrir();
    await closed(/Comparer à la photo l'altitude et le cap.*plus en mémoire/, 'à l’œil');
    await page.click('#sitOut [data-sit="see"]');
    assert.equal(await page.locator('#sitPhB canvas').count(), 0);
    const v = await relu(page);
    assert.deepEqual(
      Object.keys(v).filter((k) => v[k][0] === 'À comparer'),
      ['alt', 'cap']
    );
    await shot(page, 'situer-photo-sans-photo');
    await valider(page, {});
    assert.match((await dit(page)).phrase, /environ 12 mètres/);

    // laser arrêté tout près : à reprendre
    await fiche({ ...base, ani: { ...Q, photo: { ...Q.photo, rng: 3 } } });
    await rouvrir();
    await closed(/Distance laser de 3 m/);
    assert.ok(await page.isVisible('#sitOut [data-v="ani:cam"]'));

    // places du drone différentes : la question, puis les comparaisons ; la réponse n'est pas redemandée
    await fiche({ ...base, ani: { ...Q, lat: Q.lat + 0.0003 } });
    await rouvrir();
    await closed(/a-t-il bougé/);
    await tap(page, '#sitOut [data-sit="moved"][data-v="0"]');
    for (const re of [/coordonnées et le cap du secouriste/, /coordonnées de l'animal/]) {
      await closed(re);
      await page.click('#sitOut [data-sit="see"]');
      await valider(page, {});
    }
    const d = await dit(page);
    assert.ok(d.phrase);
    assert.match(d.warn, /ne se recoupent pas.*Revoir le secouriste.*Revoir l'animal/);

    // cap face à la paroi : le premier reste, le dernier se prend d'un bouton
    await fiche({ ...base, wall: 159 });
    await rouvrir();
    assert.match(await page.textContent('#sitPts'), /159°, cap d'une photo précédente/);
    await page.click('#sitPts [data-sit="lastCap"]:has-text("(41°)")');
    assert.equal((await gardee(page)).wall, 41);
    assert.equal(await page.locator('#sitPts [data-sit="lastCap"]').count(), 0);
  }
);

await scene('repère déplacé : rien ne bouge avant « Déplacer ici », à plat et en 3D', async (op) => {
  const page = await op();
  // IGN simulé : fond d'un pixel, terrain plat
  const png = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
  await page.route('https://data.geopf.fr/**', (r) => {
    const path = new URL(r.request().url()).pathname,
      headers = { 'access-control-allow-origin': '*' };
    if (path === '/wms-r')
      return r.fulfill({ headers, body: Buffer.from(new Float32Array(128 * 128).fill(900).buffer) });
    return path === '/wmts' ? r.fulfill({ headers, contentType: 'image/png', body: png }) : r.abort();
  });
  await page.fill('#src', '45.222517, 5.623517');
  await page.dispatchEvent('#src', 'change');
  await goTab(page, 'map');
  const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('esam-gps-marks'))[0]),
    put = (m) => `${m.lat.toFixed(6)}, ${m.lon.toFixed(6)}`,
    txt = () => page.$eval('#moveTxt', (e) => e.textContent.replace(/\s/g, ' ')),
    say = () => page.textContent('.m3d-say'),
    touch = async (fx, fy) => {
      const b = await page.locator('#map').boundingBox();
      await page.mouse.click(b.x + b.width * fx, b.y + b.height * fy);
      await pause(page, 600);
    };
  await tool(page, '#mapAdd');
  await touch(0.4, 0.4);
  const first = await kept();
  // depuis sa bulle : proposé tout près de lui, ajusté, puis abandonné
  await touch(0.4, 0.4);
  await page.click('.leaflet-popup [data-move="A"]');
  assert.equal(await txt(), 'Repère A : touchez son nouvel endroit sur la carte.');
  assert.ok(await page.isDisabled('#moveOk'), 'rien à confirmer encore');
  await pause(page); // la bulle s'efface en fondu
  assert.equal(await page.locator('.leaflet-popup').count(), 0);
  const c = await page.locator('#map .pin-l.going').boundingBox(),
    m = await page.locator('#map').boundingBox();
  await touch((c.x + c.width / 2 + 12 - m.x) / m.width, (c.y + c.height / 2 - m.y) / m.height);
  assert.match(await txt(), /^Repère A : le déplacer de \d+ m \(E\) \? Touchez ailleurs pour ajuster\.$/);
  await touch(0.6, 0.3);
  assert.equal(await page.locator('#map .pin-l').count(), 2, 'sa place, et l’endroit proposé');
  await shot(page, 'repere-deplace');
  assert.deepEqual(await kept(), first, 'pas encore confirmé');
  await page.click('#moveNo');
  assert.deepEqual(await kept(), first, 'abandonné');
  assert.equal(await page.locator('#map .pin-l').count(), 1);
  // un autre outil choisi : déplacement abandonné, l'outil sert
  await tap(page, '#markList [data-move="A"]');
  await tool(page, '#mapAdd');
  assert.ok(await page.isHidden('#moveBox'));
  await touch(0.7, 0.6);
  assert.equal(await page.locator('#markList li').count(), 2);
  await tap(page, '[data-mdel="B"]');
  // point affiché repris du repère : il le suit, une fois confirmé
  await tap(page, '#markList [data-use="send"]');
  await settled(page, 'send');
  await goTab(page, 'map');
  await tap(page, '#markList [data-move="A"]');
  await pause(page);
  await touch(0.6, 0.3);
  const shown = () => page.$eval('#src', (e) => e.value);
  assert.equal(await shown(), put(first));
  await page.click('#moveOk');
  const second = await kept();
  assert.notEqual(put(second), put(first));
  assert.equal(await shown(), put(second));
  assert.match(await say(), /^Repère A déplacé de .* Le point affiché suit\.$/);
  assert.equal(await page.textContent('#markList .tp-c'), put(second));
  // texte saisi depuis : le point affiché n'est plus celui du repère, il ne bouge pas
  await page.fill('#src', '45.222517, 5.623517');
  await page.dispatchEvent('#src', 'change');
  // en 3D
  await page.click('#map3d');
  await page.waitForSelector('.m3d[data-ready]', { state: 'attached', timeout: 20000 });
  await tap(page, '#markList [data-move="A"]');
  await pause(page, 900);
  await touch(0.6, 0.45);
  assert.equal(await page.locator('.m3d .pin-l.coming').count(), 1);
  await shot(page, 'repere-deplace-3d');
  assert.deepEqual(await kept(), second);
  await page.click('#moveOk');
  assert.notEqual(put(await kept()), put(second));
  assert.equal(await page.locator('.m3d .pin-l').count(), 1);
  assert.equal(await shown(), '45.222517, 5.623517');
  // retiré pendant son déplacement
  await tap(page, '#markList [data-move="A"]');
  await tap(page, '[data-mdel="A"]');
  assert.ok(await page.isHidden('#moveBox'));
  // décollage du drone déplacé : la vue directe est vérifiée depuis le nouvel endroit
  await tool(page, '#mapDeco');
  await touch(0.4, 0.4);
  const seen = () => page.waitForSelector('#losOut .los-h', { timeout: 10000 }),
    from = () => page.textContent('#losOut .los-h ~ .hint:last-child');
  await seen();
  const before = await from();
  await tap(page, '#markList [data-move="A"]');
  await pause(page, 900);
  await touch(0.7, 0.3);
  assert.equal(await from(), before, 'pas encore confirmé');
  await page.click('#moveOk');
  await pause(page, 900);
  await seen();
  assert.notEqual(await from(), before);
});

await scene('terrain : commandes de 48 px au moins, aucun texte sous 13 px, en 390 et 360 de large', async (op) => {
  const page = await op();
  await page.fill('#src', '45.18756, 5.73412');
  await page.dispatchEvent('#src', 'change');
  const openAll = () =>
      page.evaluate(() => document.querySelectorAll('details.tile:not([hidden])').forEach((d) => (d.open = true))),
    // écran Situer : mesures à faire, pavé ouvert, relecture, résultat
    steps = {
      'mesures à faire': () => {},
      'pavé ouvert': async () => {
        await goTab(page, 'situer');
        await tap(page, '#sitPts [data-v="sec"]');
        await pave(page, '1354>');
      },
      relecture: () => pave(page, '1324337348159>'),
      résultat: async () => {
        await page.click('#sitOk');
        await mesure(page, 'ani', '1339>1324537339');
      },
      'caméra en direct': async () => {
        await filmer(page, 'video-11.jpg');
        await page.click('#sitPts [data-v="ani:cam"]');
        await page.waitForSelector('#sitLiveGo:enabled');
      },
      'photo relue': async () => {
        await page.click('#sitLive [data-live="close"]');
        await lireVisee(page, '#sitPts [data-v="ani:cam"]', 'video-11.jpg');
      },
      'photo, pavé': () => agir(page, 'rng', 'type'),
      'photo, molettes': async () => {
        await page.click('#sitPhX');
        await agir(page, 'lon', 'fix');
      }
    };
  await openAll();
  for (const [step, go] of Object.entries(steps))
    for (const width of [390, 360]) {
      if (width === 390) await go();
      await openAll();
      await page.setViewportSize({ width, height: 800 });
      await pause(page);
      const bad = await page.evaluate(() => {
        const shown = (e) => !e.closest('[hidden]') && e.getClientRects().length && e.getBoundingClientRect().width > 2;
        const small = [
          ...document.querySelectorAll(
            'main button, main a[href], main summary, main input:not(.sr-only), main textarea, nav button'
          )
        ]
          .filter((e) => shown(e) && !e.closest('.leaflet-control-attribution') && e.type !== 'file')
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return Math.min(r.width, r.height) < 47.5;
          })
          .map((e) => `${e.id || e.className || e.tagName} ${e.textContent.trim().slice(0, 20)}`);
        const tiny = [...document.querySelectorAll('body *')]
          .filter((e) => shown(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.nodeValue.trim()))
          .filter((e) => !e.closest('svg') && parseFloat(getComputedStyle(e).fontSize) < 12.9)
          .map((e) => `${e.className || e.tagName} ${getComputedStyle(e).fontSize}`);
        // ni la page ni aucun de ses écrans ne défile de côté (seul le passage d'un écran à l'autre le fait)
        const wide =
          document.documentElement.scrollWidth > innerWidth ||
          [...document.querySelectorAll('.scr')].some((s) => s.scrollWidth > s.clientWidth);
        // texte d'un onglet plus large que son onglet
        const cut = [...document.querySelectorAll('#tabs .tab-t')]
          .filter((t) => t.scrollWidth > t.parentElement.clientWidth)
          .map((t) => t.textContent);
        return { small, tiny, wide, cut };
      });
      assert.deepEqual(bad, { small: [], tiny: [], wide: false, cut: [] }, `${step}, en ${width} de large`);
    }
});

// ---------- Bilan ----------
await browser.close();
server.close();
rmSync(DIR, { recursive: true, force: true });
if (failures.length) {
  console.error(`\n${failures.length} scénario(s) en échec :\n- ${failures.join('\n- ')}`);
  process.exit(1);
}
if (!played) {
  console.error(`\nAucun scénario dont le titre contient « ${ONLY} ».`);
  process.exit(1);
}
console.log(ONLY ? `\n${played} scénario(s) « ${ONLY} » : tout passe.` : '\nTous les scénarios passent.');
