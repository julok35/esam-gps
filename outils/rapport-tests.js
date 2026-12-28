/* Compte rendu court de `npm test` : une ligne de bilan, et le détail des seuls tests en échec. Le compte rendu par
   défaut de Node écrit une ligne ou plus par test (40 Ko pour 200 tests) : `npm run test:detail` le donne encore. */
const rel = (f) => (f || '').replace(`${process.cwd()}/`, '');

function why(err) {
  const e = (err && err.cause) || err || {};
  const first = String(e.stack || '')
    .split('\n')
    .find((l) => /^\s+at /.test(l) && !l.includes('node:'));
  return `${String(e.message || e).trimEnd()}${first ? `\n${first.trim()}` : ''}`;
}

export default async function* rapport(source) {
  const n = { pass: 0, fail: 0, todo: 0, skip: 0 },
    said = {}; // ce qu'un fichier de tests a écrit sur la sortie d'erreur : montré s'il ne se charge pas
  for await (const { type, data } of source) {
    if (type === 'test:stderr' && !/^\s+at .*node:internal/.test(data.message))
      said[rel(data.file)] = (said[rel(data.file)] || '') + data.message;
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (data.details && data.details.type === 'suite') continue;
    if (data.skip !== undefined) n.skip++;
    else if (data.todo !== undefined) n.todo++;
    else if (type === 'test:pass') n.pass++;
    else {
      n.fail++;
      const whole = data.name === rel(data.file) && said[data.name]; // fichier entier : erreur de chargement
      yield `ÉCHEC ${data.name}\n  ${rel(data.file)}:${data.line}\n  ${(whole || why(data.details.error)).trimEnd().replace(/\n/g, '\n  ')}\n\n`;
    }
  }
  const more = [n.todo && `${n.todo} à faire`, n.skip && `${n.skip} sauté(s)`].filter(Boolean).join(', ');
  yield `${n.fail ? `${n.fail} test(s) en échec, ` : ''}${n.pass} test(s) réussi(s)${more ? ` (${more})` : ''}\n`;
}
