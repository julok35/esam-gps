/* eslint no-console: off */
/* Essai de lecture de photos d'écran de radiocommande dans un vrai navigateur : `npm run essai`. Outil de
   développement, hors de l'appli : il dit si une photo se lit, avec les modules de l'appli et son moteur Tesseract, et
   par comparaison de formes (essai-page.js, essai-formes.js, exécutés dans la page).
   Options : --photos <dossier> (défaut test/photos), --seule <mot> (photos dont le nom le contient), --abimer (chaque
   photo vidéo relue floue, avec reflet, penchée, réduite), --detail (toutes les lectures), --images <dossier> (garde
   les découpes lues). Valeurs justes : verite.json du dossier, lu ici seulement, jamais transmis à la page.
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
    const i = process.argv.indexOf(nom);
    return i > 0 ? process.argv[i + 1] || '' : '';
  },
  DOSSIER = resolve(arg('--photos') || join(ROOT, 'test/photos')),
  IMAGES = arg('--images'),
  DETAIL = process.argv.includes('--detail'),
  VARIANTES = process.argv.includes('--abimer') ? ['', 'floue', 'reflet', 'penchee', 'reduite'] : [''];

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
const NOMS = {
  coordonnees: 'coordonnées',
  msl: 'MSL point visé',
  rng: 'RNG distance',
  cap: 'cap',
  plat: 'distance à plat',
  hauteur: 'hauteur ALT',
  asl: 'altitude ASL',
  nacelle: 'nacelle (chiffres)',
  signe: 'nacelle (signe)'
};
const point = (t) => {
  const p = parse(t);
  return p.ok ? `${p.best.lat.toFixed(6)}, ${p.best.lon.toFixed(6)}` : null;
};
const s1 = (ms) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;
let dangers = 0;
// « juste 8/12 (3) » : lectures d'accord sur le total, familles de préparation. « ! » : fausse et pourtant confirmée
function bilan(v, juste) {
  if (!v || !v.total) return 'non cherchée';
  const autres = v.autres.length ? ` ; aussi ${v.autres.map((a) => `${a.val} x${a.n}`).join(', ')}` : '';
  if (v.val === null) return `non lue 0/${v.total}`;
  const ok = v.val === juste;
  if (!ok && v.sur) dangers++;
  const etat = ok
    ? v.sur
      ? 'juste'
      : 'juste, sans accord'
    : v.sur
      ? `! FAUSSE ${v.val}`
      : `fausse ${v.val}, sans accord`;
  return `${etat} ${v.n}/${v.total} (${v.familles})${autres}`;
}
function montre(nom, variante, v, r) {
  const sens = r.sens.sens === null ? 'non trouvé' : `${r.sens.sens}° ${r.sens.sens === v.sens ? 'juste' : 'FAUX'}`;
  console.log(`\n${nom}${variante ? ` (${variante})` : ''} ${r.taille.join(' x ')}`);
  if (v.ecran === 'video' || r.sens.sens !== null) console.log(`  sens : ${sens} en ${s1(r.sens.ms)}`);
  const V = r.video.valeurs;
  if (V) {
    const L = [['valeur', 'px', 'libellé', 'Tesseract', 'formes']];
    for (const n of Object.keys(NOMS)) {
      const x = V[n] || {},
        juste = n === 'coordonnees' ? point(v.valeurs[n] || '') : v.valeurs[n];
      L.push([
        NOMS[n],
        x.px ? String(x.px) : '',
        typeof x.libelle === 'number'
          ? `${x.libelle}/4${x.place ? ` · ${String(x.place.note).replace('.', ',')}` : ''}`
          : '',
        bilan(x, juste),
        bilan(x.formes, juste)
      ]);
    }
    const larg = L[0].map((_, i) => Math.max(...L.map((l) => l[i].length)));
    for (const l of L) console.log(`  ${l.map((c, i) => c.padEnd(larg[i])).join('  ')}`.trimEnd());
    const t = r.video.temps;
    console.log(
      `  temps : ${s1(r.ms)} (repères ${s1(t.reperes)}, libellés ${s1(t.libelles)}, Tesseract ${s1(t.tesseract)}, formes ${s1(t.formes)})`
    );
  } else if (v.ecran === 'video') console.log(`  ${r.video.echec}`);
  const juste = point(v.valeurs.coordonnees || ''),
    dit = (c) =>
      !c || !c.point
        ? `aucun point (${c && c.zone === false ? 'zone non trouvée' : `${c ? c.total : 0} lectures`})`
        : `${c.point === juste ? 'juste' : `${c.fiable ? '! ' : ''}FAUX ${c.point}`}, ${c.n}/${c.total}, confiance ${c.pct} %`;
  if (r.video.chaine) console.log(`  appli, cadre donné (reader.readBox) : ${dit(r.video.chaine)}`);
  if (r.chaine) {
    console.log(`  appli, photo droite (pipeline.readPhoto) : ${dit(r.chaine)}, ${s1(r.chaine.ms)}`);
    const T = v.textes || ['MSL', 'RNG', 'ASL', 'ALT'],
      vus = T.filter((t) => r.chaine.vues.some((x) => x.includes(t)));
    console.log(
      `  appli, lus sur la photo entière (recognizeFull) : ${vus.join(', ') || 'aucun'} (${vus.length}/${T.length})`
    );
  }
  if (DETAIL && V)
    for (const n of Object.keys(V))
      for (const [quoi, x] of [
        ['Tesseract', V[n]],
        ['formes', V[n].formes]
      ])
        if (x && x.lus) console.log(`    ${n}, ${quoi} : ${x.lus.map((l) => `${l.prep} « ${l.txt} »`).join(' ; ')}`);
}

// ---------- Essai ----------
const verite = JSON.parse(await readFile(join(DOSSIER, 'verite.json'), 'utf8').catch(() => '{}')),
  photos = (await readdir(DOSSIER)).filter((f) => /\.(webp|jpe?g|png)$/i.test(f) && f.includes(arg('--seule'))).sort(),
  browser = await chromium.launch(),
  page = await browser.newPage({ serviceWorkers: 'block' });
page.on('pageerror', (e) => console.error('Erreur dans la page :', e.message));
await page.route(
  (u) => !u.href.startsWith(BASE) && /^http/.test(u.protocol),
  (r) => r.abort()
);
await page.goto(`${BASE}/index.html`);
console.log('n/t : lectures d’accord sur le total ; entre parenthèses, familles de préparation d’accord (sur 3)');
console.log('libellé : recherches de Tesseract qui le trouvent (sur 4) · ressemblance par les formes (0 à 1)');
try {
  for (const f of photos)
    for (const abime of VARIANTES) {
      const v = verite[f] || { valeurs: {} };
      if (abime && v.ecran !== 'video') continue;
      const r = await page.evaluate(
        async ([url, o]) => (await import('/outils/essai-page.js')).lisPhoto(url, o),
        [`/photos-essai/${encodeURIComponent(f)}`, { abime, images: !!IMAGES, chaine: !abime }]
      );
      montre(f, abime, v, r);
      if (IMAGES && r.images) {
        const d = join(resolve(IMAGES), f.replace(/\.\w+$/, '') + (abime && `-${abime}`));
        await mkdir(d, { recursive: true });
        for (const [n, u] of Object.entries(r.images))
          await writeFile(join(d, `${n}.png`), Buffer.from(u.split(',')[1], 'base64'));
      }
    }
  console.log(
    `\n${dangers} valeur${dangers > 1 ? 's' : ''} fausse${dangers > 1 ? 's' : ''} et pourtant confirmée${dangers > 1 ? 's' : ''} par le vote`
  );
} finally {
  await browser.close();
  server.close();
}
