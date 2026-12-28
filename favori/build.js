/* Fabrique js/share/favori-code.js, la version réduite de favori/patrouille.js : `npm run favori`, après toute modification
   de la source. test/favori.test.js refuse une version réduite qui ne correspond plus à la source. */
import { minify } from 'terser';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const SRC = new URL('patrouille.js', import.meta.url),
  OUT = new URL('../js/share/favori-code.js', import.meta.url);

// Guillemets simples partout : dans l'adresse du favori, un guillemet double coûte trois caractères (%22)
export async function reduce() {
  const { code } = await minify(await readFile(SRC, 'utf8'), {
    ecma: 2020,
    compress: { passes: 3 },
    mangle: true,
    format: { quote_style: 1, semicolons: true }
  });
  return code.replace(/;$/, '');
}
export async function moduleText() {
  return `/* Version réduite de favori/patrouille.js, fabriquée par \`npm run favori\` : ne pas modifier à la main. */
export const CODE = ${JSON.stringify(await reduce())};
`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await writeFile(OUT, await moduleText());
  console.log(`js/share/favori-code.js : ${(await reduce()).length} caractères`);
}
