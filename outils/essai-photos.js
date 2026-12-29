/* eslint no-console: off */
/* Essai de lecture de l'écran vidéo de la radiocommande dans un vrai navigateur : `npm run essai`. Outil de
   développement, hors de l'appli : il mesure la lecture de l'appli elle-même (js/situer/visee.js), appelée dans la page
   par essai-page.js, et compte les valeurs justes, douteuses et surtout fausses et pourtant fermes.
   Options : --photos <dossier> (défaut test/photos), --seule <mot> (photos dont le nom le contient), --abimer (chaque
   photo vidéo relue floue, avec reflet, penchée, réduite, agrandie à 3000 pixels ; --abimer <mot> : une seule de ces
   façons, dont floue2, floue3...), --dessines <n> (n écrans dessinés, essai-ecrans.js, au lieu des photos ; --graine <g> :
   le premier numéro), --detail (toutes les lectures), --chaine (pour mémoire, la
   lecture de l'écran Point sur la photo droite : 10 s par photo), --images <dossier> (garde la photo droite et le morceau de chaque
   valeur), --rafale (chaque photo vidéo lue seule, puis en rafale SIMULÉE : images dérivées de la photo, voir
   essai-page.lisRafale ; --rafale <n> : n tirages par photo ; --cote <pixels> : grand côté des images, 1920 pour une
   vidéo ordinaire ; --images-lues <n> : images de la rafale ; --reflets <n> : reflets par image). Sans option, les
   photos puis cette comparaison. Valeurs justes : verite.json du dossier, lu ici seulement, jamais transmis à la page.
   Playwright n'est pas une dépendance du dépôt (voir e2e/parcours.js). */
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { join, extname, normalize, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '../js/core/parser.js';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch (e) {
  console.error('Playwright introuvable : installez-le hors du dépôt (npm i -g playwright), puis relancez.');
  process.exit(1);
}
const arg = (nom) => {
    const i = process.argv.indexOf(nom),
      v = i > 0 ? process.argv[i + 1] || '' : '';
    return v.startsWith('--') ? '' : v;
  },
  DOSSIER = resolve(arg('--photos') || join(ROOT, 'test/photos')),
  IMAGES = arg('--images'),
  CHAINE = process.argv.includes('--chaine'),
  DETAIL = process.argv.includes('--detail'),
  DESSINES = parseInt(arg('--dessines'), 10) || 0,
  GRAINE = parseInt(arg('--graine'), 10) || 1,
  RAFALE = process.argv.includes('--rafale'),
  TOUT = process.argv.length === 2, // sans option : les photos, puis la comparaison des rafales
  TIRAGES = parseInt(arg('--rafale'), 10) || 1,
  FACONS = ['floue', 'reflet', 'penchee', 'reduite', 'grande'],
  VARIANTES = process.argv.includes('--abimer') ? (arg('--abimer') ? [arg('--abimer')] : ['', ...FACONS]) : [''];

// ---------- Le dépôt et le dossier de photos servis tels quels ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp'
};
const server = createServer((req, res) => {
  const path = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, ''),
    fichier = path.startsWith('photos-essai/') ? join(DOSSIER, path.slice(13)) : join(ROOT, path || 'index.html');
  readFile(fichier).then(
    (b) => {
      res.writeHead(200, { 'Content-Type': MIME[extname(fichier).toLowerCase()] || 'application/octet-stream' });
      res.end(b);
    },
    () => {
      res.writeHead(404);
      res.end();
    }
  );
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const BASE = `http://127.0.0.1:${server.address().port}`;

// ---------- Comparaison ----------
// champ de l'appli : [nom, clé de verite.json]
const NOMS = {
  lat: ['latitude'],
  lon: ['longitude'],
  alt: ['MSL point visé', 'msl'],
  rng: ['RNG distance laser', 'rng'],
  cap: ['cap', 'cap'],
  dist: ['distance à plat', 'plat'],
  asl: ['altitude ASL', 'asl'],
  tilt: ['nacelle (sans signe)', 'nacelle'],
  height: ['hauteur ALT', 'hauteur']
};
const s1 = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`,
  pareil = (a, b) => Math.abs(a - b) < 1e-6;
// Valeurs justes d'une photo, par champ de l'appli ; undefined : illisible à l'œil, ni juste ni faux
function justes(v = {}) {
  const p = parse(v.coordonnees || ''),
    axe = (t) => {
      const m = /^(\d+)°([\d.]+)' N$/.exec(t || '');
      return m ? Number(m[1]) + Number(m[2]) / 60 : undefined;
    },
    out = p.ok ? { lat: p.best.lat, lon: p.best.lon } : { lat: axe(v.latitude) };
  for (const [f, [, cle]] of Object.entries(NOMS)) if (cle && v[cle] !== undefined) out[f] = Number(v[cle]);
  return out;
}
const compte = { justes: 0, douteuses: 0, douteusesFausses: 0, absentes: 0, fausses: [], inconnues: [] };
// Une valeur votée (v) contre la juste : texte du tableau, et compte. « ! » : fausse et pourtant ferme. attendu null :
// photo où rien ne doit être lu
function bilan(champ, v, attendu, ou) {
  const juste = attendu ? attendu[champ] : null,
    nom = `${ou}, ${NOMS[champ][0]} : ${v.text}`;
  if (juste === undefined) {
    if (v.firm) compte.inconnues.push(nom);
    return v.v === null ? 'illisible à l’œil, non lue' : `illisible à l’œil, lue ${v.text}${v.firm ? ', FERME' : ''}`;
  }
  if (v.v === null) {
    if (juste !== null) compte.absentes++;
    return 'non lue';
  }
  const ok = juste !== null && pareil(v.v, juste);
  if (!v.firm) compte[ok ? 'douteuses' : 'douteusesFausses']++;
  else if (ok) compte.justes++;
  else compte.fausses.push(`${nom} au lieu de ${juste === null ? 'rien' : juste}`);
  return v.firm ? (ok ? 'juste' : `! FAUSSE ${v.text}`) : `${ok ? 'juste' : `fausse ${v.text}`}, à comparer`;
}
function lectures(v, par) {
  const L = v.reads.filter((x) => x.by === par);
  return `${L.filter((x) => x.v !== null && x.v === v.text).length}/${L.length}`;
}
function montre(titre, r, attendu, sens) {
  console.log(`\n${titre} ${r.taille.join(' x ')}, ${s1(r.ms)}`);
  const quart =
    r.turn === null ? 'non trouvé' : `${r.turn}° ${sens === undefined ? '' : r.turn === sens ? 'juste' : 'FAUX'}`;
  if (r.fail) console.log(`  refusée : « ${r.fail.msg} » (${r.fail.det})`);
  else {
    const L = [['valeur', 'px', 'résultat', 'formes', 'Tesseract', 'familles', 'autre valeur']];
    for (const f of Object.keys(NOMS)) {
      const v = r.values[f];
      L.push([
        NOMS[f][0],
        v.px ? String(Math.round(v.px)) : '',
        bilan(f, v, attendu, titre),
        lectures(v, 'formes'),
        lectures(v, 'tesseract'),
        String(v.vote.fams),
        v.vote.rival ? `${v.vote.rival.v} x${v.vote.rival.n}` : ''
      ]);
    }
    const larg = L[0].map((_, i) => Math.max(...L.map((l) => l[i].length)));
    for (const l of L) console.log(`  ${l.map((c, i) => c.padEnd(larg[i])).join('  ')}`.trimEnd());
    console.log(
      `  sens ${quart}, rotation ${r.angle.toFixed(1)}° ; douteux : ${r.point.photo.doubt.join(', ') || 'rien'} ; à taper : ${r.missing.join(', ') || 'rien'}`
    );
  }
  if (DETAIL) {
    for (const e of r.etapes) console.log(`    ${e.e} ${e.etat} : ${e.msg}${e.det ? ` (${e.det})` : ''}`);
    console.log(
      `    temps : ${Object.entries(r.times)
        .map(([k, v]) => `${k} ${v} ms`)
        .join(', ')}`
    );
    const n = (x) => (typeof x === 'number' ? x.toFixed(2) : '');
    for (const [f, v] of Object.entries(r.values))
      for (const x of v.reads)
        console.log(
          `    ${f.padEnd(6)} ${x.by} ${x.prep.padEnd(11)} ${x.v === null ? '(' : ' '}${x.seen}${x.v === null ? ')' : ''}  ${n(x.note)} mini ${n(x.low)} écart ${n(x.margin)} force ${n(x.force)}`
        );
  }
}
function chaine(c, attendu) {
  const juste = c.point && attendu.lat && pareil(c.point[0], attendu.lat) && pareil(c.point[1], attendu.lon),
    dit = !c.point
      ? `aucun point (${c.zone ? `${c.total} lectures` : 'zone non trouvée'})`
      : `${juste ? 'juste' : `${c.fiable ? '! ' : ''}FAUX ${c.point.map((x) => x.toFixed(6)).join(', ')}`}, ${c.n}/${c.total}, confiance ${c.pct} %`;
  console.log(`  pour mémoire, écran Point (pipeline.readPhoto) sur la photo droite : ${dit}, ${s1(c.ms)}`);
}
async function garde(nom, vues) {
  const d = join(resolve(IMAGES), nom);
  await mkdir(d, { recursive: true });
  for (const [n, u] of Object.entries(vues))
    await writeFile(join(d, `${n}.png`), Buffer.from(u.split(',')[1], 'base64'));
}

// ---------- Essai ----------
const browser = await chromium.launch(),
  page = await browser.newPage({ serviceWorkers: 'block' }),
  dans = (f, ...a) =>
    page.evaluate(async ([nom, args]) => (await import('/outils/essai-page.js'))[nom](...args), [f, a]),
  temps = [],
  refus = {};
page.on('pageerror', (e) => console.error('Erreur dans la page :', e.message));
await page.route(
  (u) => !u.href.startsWith(BASE) && /^http/.test(u.protocol),
  (r) => r.abort()
);
await page.goto(`${BASE}/index.html`);

// Issue d'une image (lue, refusée et pourquoi) et durée, comptées par sorte
function note(sorte, r, sens) {
  const quoi = r.fail ? r.fail.id : sens === undefined || r.turn === sens ? 'lu' : 'lu de travers';
  refus[sorte] = refus[sorte] || {};
  refus[sorte][quoi] = (refus[sorte][quoi] || 0) + 1;
  temps.push(r.ms);
}
function issues() {
  const mots = {
    screen: 'refus « écran non reconnu »',
    laser: 'refus « visez au laser »',
    blur: 'refus « photo floue »'
  };
  console.log('');
  for (const [s, l] of Object.entries(refus)) {
    const dit = Object.entries(l).map(([k, n]) => `${n} ${mots[k] || k}`);
    console.log(`${s} : ${dit.join(', ')}`);
  }
  temps.sort((a, b) => a - b);
  console.log(`temps par image : ${s1(temps[temps.length >> 1])} en médiane, ${s1(temps[temps.length - 1])} au plus`);
}
async function photos() {
  const verite = JSON.parse(await readFile(join(DOSSIER, 'verite.json'), 'utf8').catch(() => '{}')),
    liste = (await readdir(DOSSIER)).filter((f) => /\.(webp|jpe?g|png)$/i.test(f) && f.includes(arg('--seule'))).sort();
  for (const f of liste)
    for (const abime of VARIANTES) {
      const v = verite[f] || {},
        video = v.ecran === 'video',
        nom = f + (abime && ` (${abime})`);
      if (abime && !video) continue;
      const r = await dans('lisPhoto', `/photos-essai/${encodeURIComponent(f)}`, {
          abime,
          images: !!IMAGES,
          sens: CHAINE && !abime ? (v.sens ?? 0) : null
        }),
        attendu = !v.ecran || video ? justes(v.valeurs) : null;
      montre(nom, r, attendu, v.sens);
      if (v.note) console.log(`  ${v.note}`);
      note(video ? 'écran vidéo' : v.ecran === 'inactif' ? 'télémètre inactif' : 'autre photo', r, v.sens);
      if (r.chaine) chaine(r.chaine, justes(v.valeurs));
      if (IMAGES) await garde(nom.replace(/\.\w+/, '').replace(/[ ()]+/g, '-'), r.vues);
    }
}
// Image seule contre rafale simulée. Deux sortes : la photo et ses voisines tremblées ; puis des images qui ont chacune
// leurs reflets, à d'autres endroits. L'image seule est la plus nette, celle que la rafale prend pour référence
async function rafales() {
  const verite = JSON.parse(await readFile(join(DOSSIER, 'verite.json'), 'utf8').catch(() => '{}')),
    liste = (await readdir(DOSSIER)).filter((f) => verite[f]?.ecran === 'video' && f.includes(arg('--seule'))).sort(),
    fausses = [],
    vide = () => ({ fermes: 0, douteuses: 0, absentes: 0, fausses: 0 }),
    // valeurs d'une lecture : justes et fermes, à comparer, non lues, fausses et fermes
    juge = (r, vrai, ou) => {
      const n = vide(),
        fermes = [];
      for (const f of Object.keys(NOMS)) {
        const v = r.values[f];
        if (!v || v.v === null) n.absentes++;
        else if (!v.firm) n.douteuses++;
        else if (vrai[f] === undefined)
          fausses.push(`? ${ou}, ${NOMS[f][0]} : ${v.text}, illisible à l’œil et pourtant ferme`);
        else if (pareil(v.v, vrai[f])) {
          n.fermes++;
          fermes.push(f);
        } else {
          n.fausses++;
          fausses.push(`! ${ou}, ${NOMS[f][0]} : ${v.text} au lieu de ${vrai[f]}`);
        }
      }
      return { n, fermes };
    };
  console.log(
    '\nRafales SIMULÉES : images dérivées d’une seule photo (déplacement, pente, flou, reflets), pas de vraies rafales.'
  );
  for (const [sorte, reflets] of [
    ['tremblée', 0],
    ['reflets', parseInt(arg('--reflets'), 10) || 3]
  ]) {
    const total = { seule: vide(), rafale: vide() },
      durees = { seule: [], rafale: [] },
      L = [['photo', 'image seule', 'rafale', 'durées', 'images lues', 'en plus', 'en moins']];
    let moins = 0;
    for (const f of liste)
      for (let g = 1; g <= TIRAGES; g++) {
        const r = await dans('lisRafale', `/photos-essai/${encodeURIComponent(f)}`, {
            graine: g * 100 + liste.indexOf(f),
            reflets,
            n: parseInt(arg('--images-lues'), 10) || 0,
            cote: parseInt(arg('--cote'), 10) || 0
          }),
          vrai = justes(verite[f].valeurs),
          a = juge(r.seule, vrai, `${f} (${sorte} ${g}), image seule`),
          b = juge(r.rafale, vrai, `${f} (${sorte} ${g}), rafale`),
          perdu = a.fermes.filter((x) => !b.fermes.includes(x)),
          mots = (n, x) => (x.fail ? `refusée (${x.fail.id})` : `${n.fermes} fermes, ${n.douteuses} à comparer`);
        for (const [k, x] of [
          ['seule', a],
          ['rafale', b]
        ]) {
          for (const c of Object.keys(total[k])) total[k][c] += x.n[c];
          durees[k].push(r[k].ms);
        }
        moins += perdu.length;
        L.push([
          TIRAGES > 1 ? `${f} ${g}` : f,
          mots(a.n, r.seule),
          mots(b.n, r.rafale),
          `${s1(r.seule.ms)} / ${s1(r.rafale.ms)}`,
          String(r.rafale.read || 0),
          b.fermes.filter((x) => !a.fermes.includes(x)).join(' ') || '-',
          perdu.join(' ') || '-'
        ]);
        if (DETAIL)
          for (const [k, v] of Object.entries(r.rafale.values))
            if (v.clash) console.log(`  ${f} ${g} ${k} : désaccord, ${v.text}`);
      }
    const larg = L[0].map((_, i) => Math.max(...L.map((l) => l[i].length))),
      med = (l) => s1(l.sort((p, q) => p - q)[l.length >> 1]);
    console.log(`\nSorte « ${sorte} »`);
    for (const l of L) console.log(`  ${l.map((c, i) => c.padEnd(larg[i])).join('  ')}`.trimEnd());
    for (const [k, t] of Object.entries(total))
      console.log(
        `  ${k === 'seule' ? 'image seule' : 'rafale     '} : ${t.fermes} justes et fermes, ${t.douteuses} à comparer, ${t.absentes} non lues, ${t.fausses} FAUSSES ET FERMES ; ${med(durees[k])} en médiane, ${s1(Math.max(...durees[k]))} au plus`
      );
    console.log(`  valeurs fermes perdues par la rafale : ${moins}`);
  }
  for (const f of fausses) console.log(`  ${f}`);
}
async function dessins() {
  for (let g = GRAINE; g < GRAINE + DESSINES; g++) {
    const r = await dans('lisDessin', g, !!IMAGES),
      { sorte, verts, sens, abime, valeurs } = r.vrai,
      nom = `écran ${g}, ${sorte}${verts === 'deux' ? '' : `, seul nombre vert : ${verts}`}`;
    montre(nom, r, sorte.startsWith('écran') ? valeurs : null, sens);
    note(sorte, r, sens);
    console.log(`  ${abime}`);
    if (DETAIL) console.log(`    dessiné : ${JSON.stringify(valeurs)}`);
    if (IMAGES) await garde(`ecran-${g}`, r.vues);
  }
  console.log(
    '\nÉcrans DESSINÉS, pas des photos : ils disent ce qui casse la lecture, pas ce qu’elle vaut sur le terrain.'
  );
}

// Bilan des valeurs lues, une photo à la fois
function total() {
  issues();
  const n = compte.fausses.length;
  console.log(
    `\nValeurs : ${compte.justes} justes et fermes ; ${compte.douteuses} justes et ${compte.douteusesFausses} fausses à comparer (non fermes) ; ${compte.absentes} non lues ; ${n} FAUSSE${n > 1 ? 'S' : ''} ET FERME${n > 1 ? 'S' : ''}`
  );
  for (const f of compte.fausses) console.log(`  ! ${f}`);
  if (compte.inconnues.length) console.log('Illisibles à l’œil et pourtant fermes :');
  for (const f of compte.inconnues) console.log(`  ? ${f}`);
}

try {
  if (!RAFALE) {
    await (DESSINES ? dessins() : photos());
    total();
  }
  if (RAFALE || TOUT) await rafales();
} finally {
  await browser.close();
  server.close();
}
