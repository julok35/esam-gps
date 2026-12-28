/* Fabrique js/CLAUDE.md, l'index des modules de js/ : rôle (première phrase de l'en-tête du fichier), fonctions
   exportées, tests. `npm run index`, après l'ajout, le retrait ou le déplacement d'un module ou d'une fonction
   exportée ; test/index.test.js refuse un index qui ne correspond plus au code. */
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const ROOT = new URL('../', import.meta.url),
  OUT = new URL('js/CLAUDE.md', ROOT);
// Domaines de js/, dans l'ordre de lecture : ce qu'on y trouve
const DOMAINS = {
  '': "point d'entrée",
  core: 'socle commun à tous les écrans : outils, coordonnées, confiance, types de points, écrans',
  photo: "écran Point, lecture d'une photo : photo affichée, chaîne de lecture, lot, traitement d'image",
  point:
    'écran Point, hors photo : tuile du point affiché, AirOps et itinéraire, correction aux molettes, liens Google Maps, historique',
  drone: 'écran Drone',
  situer: "écran Situer : l'animal par rapport au secouriste sur corde (dénivelé, gauche ou droite), phrase radio",
  map: 'écran Carte : carte à plat et en 3D, mesure, vue directe du drone, lieu, boussole',
  track: 'écran Suivi',
  share: "écrans Envoyer et Aide : partage, QR code, favori Pat'rouille"
};
const BIG = 600; // lignes : au-delà, le module se lit par morceaux
const ROLE_MAX = 150; // caractères : un rôle plus long est coupé

const flat = (t) => t.replace(/\s+/g, ' ').trim();
/** Première phrase du commentaire d'en-tête, coupée si elle est trop longue. */
export function roleOf(src) {
  const m = src.match(/^\/\*([\s\S]*?)\*\//);
  if (!m) return '';
  const t = flat(m[1]),
    end = t.search(/\.(\s|$)/),
    one = end < 0 ? t : t.slice(0, end);
  return one.length > ROLE_MAX ? `${one.slice(0, one.lastIndexOf(' ', ROLE_MAX))}…` : `${one}.`;
}
/** Noms exportés, dans l'ordre du fichier (déclarations à plusieurs noms comprises). */
export function exportsOf(src) {
  const out = [],
    lines = src.split('\n');
  lines.forEach((l, i) => {
    const f = l.match(/^export (?:async )?function\*? ([\w$]+)/),
      v = l.match(/^export (?:const|let) ([\w$]+)/);
    if (f) out.push(f[1]);
    if (!v) return;
    out.push(v[1]);
    // « export const A = 1,\n  B = 2; » : les noms suivants sont en retrait de deux espaces
    for (let k = i; !/;\s*(\/\/.*)?$/.test(lines[k]) && k + 1 < lines.length; k++) {
      const n = lines[k + 1].match(/^ {2}(\w+) = /);
      if (n) out.push(n[1]);
      else if (!/^ {2,}|^\}/.test(lines[k + 1])) break;
    }
  });
  return out;
}

export async function build() {
  const files = (await readdir(new URL('js/', ROOT), { recursive: true }))
      .map((f) => f.replace(/\\/g, '/'))
      .filter((f) => f.endsWith('.js'))
      .sort(),
    tests = (await readdir(new URL('test/', ROOT))).filter((f) => f.endsWith('.test.js')).sort(),
    testSrc = Object.fromEntries(
      await Promise.all(tests.map(async (t) => [t, await readFile(new URL(`test/${t}`, ROOT), 'utf8')]))
    ),
    by = {};
  for (const f of files) {
    const src = await readFile(new URL(`js/${f}`, ROOT), 'utf8'),
      dir = f.includes('/') ? f.slice(0, f.lastIndexOf('/')) : '',
      made = /ne pas modifier à la main/.test(src.slice(0, 300)),
      base = f.slice(f.lastIndexOf('/') + 1).replace(/(-calc)?\.js$/, ''),
      all = tests.filter((t) => testSrc[t].includes(`js/${f}'`)),
      own = all.filter((t) => t.startsWith(base)),
      used = own.length ? own : all.slice(0, 2), // les tests du module d'abord ; à défaut, deux qui s'en servent
      names = made ? [] : exportsOf(src),
      big = src.split('\n').length > BIG ? ' (gros : à lire par morceaux)' : '';
    (by[dir] = by[dir] || []).push(
      `- \`${f}\`${big} : ${roleOf(src)}${
        names.length ? `\n  Exporte : ${names.join(', ')}.` : ''
      }${used.length ? `\n  Tests : ${used.join(', ')}.` : ''}`
    );
  }
  const dirs = [...Object.keys(DOMAINS).filter((d) => by[d]), ...Object.keys(by).filter((d) => !(d in DOMAINS))];
  return `# Modules de js/

Index fabriqué par \`npm run index\` : ne pas le modifier à la main. Chaque module y a son rôle, ce qu'il exporte et ses
tests ; le chercher ici avant d'ouvrir des fichiers. Une fonction se lit sans lire tout le module :
\`grep -n "function nom" js/dossier/module.js\`, puis Read à partir de cette ligne (offset, limit).

« Sans DOM » : module importable sous Node, donc testé par \`npm test\`. Un calcul va dans un module sans DOM
(\`*-calc.js\` quand l'écran du même nom existe), jamais dans le module de l'écran.

${dirs.map((d) => `## ${d ? `${d}/` : 'js/'}${DOMAINS[d] ? ` (${DOMAINS[d]})` : ''}\n\n${by[d].join('\n')}`).join('\n\n')}
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = await build();
  await writeFile(OUT, text);
  console.log(`js/CLAUDE.md : ${text.split('\n').length} lignes`);
}
