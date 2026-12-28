// Liens courts Google Maps : relais (relais/worker.js, Google simulé) et lecture de sa réponse par l'appli.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from '../relais/worker.js';
import { RELAY, relayText } from '../js/point/shortlink.js';
import { parse } from '../js/core/parser.js';
import { distM } from '../js/core/geo.js';
import { shortLinks } from '../js/core/gmaps.js';

const APP = 'https://julok35.github.io';
const SHORT = 'https://maps.app.goo.gl/9CbwJ6hP7Qx3abcd8';
const REF = { lat: 45.271283, lon: 5.9342 };

// Google simulé : chaque adresse demandée répond par une redirection ou une page ; asked garde l'ordre des appels
function fakeGoogle(routes) {
  const asked = [];
  globalThis.fetch = async (url, o) => {
    asked.push(String(url));
    assert.equal(o.redirect, 'manual');
    const r = routes[String(url)];
    if (!r) return new Response('', { status: 404 });
    if (r.to) return new Response(null, { status: 302, headers: { Location: r.to } });
    return new Response(r.page, { status: 200 });
  };
  return asked;
}
async function ask(u, origin = APP) {
  const r = await worker.fetch(
    new Request(`https://relais.exemple/?u=${encodeURIComponent(u)}`, { headers: { Origin: origin } })
  );
  return { status: r.status, cors: r.headers.get('Access-Control-Allow-Origin'), body: await r.json() };
}

test('relais : repère posé, page de consentement européenne contournée', async () => {
  const full =
    "https://www.google.com/maps/place/45%C2%B016'16.6%22N/@45.2712834,5.9316251,17z/data=!3d45.271283!4d5.9342";
  const asked = fakeGoogle({
    [SHORT]: { to: `https://consent.google.com/ml?continue=${encodeURIComponent(full)}&gl=FR` }
  });
  const r = await ask(SHORT);
  assert.equal(r.status, 200);
  assert.equal(r.cors, APP);
  assert.equal(r.body.url, full);
  assert.deepEqual(asked, [SHORT]); // la page complète n'est pas téléchargée : le lien suffit
  const t = relayText(r.body);
  assert.equal(t, full);
  assert.ok(distM(parse(t).best, REF) < 1);
});

test('relais : lieu désigné par son nom, position lue dans la page', async () => {
  const named = 'https://maps.google.com/maps?q=Refuge+de+la+Pra&ftid=0x478a:0x408a&entry=gps';
  fakeGoogle({
    [SHORT]: { to: named },
    [named]: {
      page: '<meta content="https://maps.google.com/maps/api/staticmap?center=45.271283%2C5.9342&amp;zoom=15" property="og:image">'
    }
  });
  const r = await ask(SHORT);
  assert.equal(r.status, 200);
  assert.equal(r.body.lat, 45.271283);
  assert.equal(r.body.lon, 5.9342);
  assert.equal(relayText(r.body), '45.271283, 5.934200');
});

test('relais : état initial de la carte (longitude avant latitude)', async () => {
  const named = 'https://www.google.com/maps/place/Refuge';
  fakeGoogle({
    [SHORT]: { to: named },
    [named]: { page: 'window.APP_INITIALIZATION_STATE=[[[1523.4,5.9342,45.271283],[0,0,0]]]' }
  });
  const r = await ask(SHORT);
  assert.equal(r.body.lat, 45.271283);
  assert.equal(r.body.lon, 5.9342);
});

test('relais : partage de l\u2019appli Google Maps (/maps/search/lat,+lon), page non téléchargée', async () => {
  const full =
    'https://www.google.com/maps/search/45.223486,+5.130588/data=!18m1!1e1?entry=tts&g_ep=EgoyMDI2MTIxMA&skid=abc';
  const asked = fakeGoogle({
    [SHORT]: { to: full },
    [full]: { to: `https://www.google.com/sorry/index?continue=${encodeURIComponent(full)}` }
  });
  const r = await ask(SHORT);
  assert.equal(r.status, 200);
  assert.equal(r.body.url, full);
  assert.deepEqual(asked, [SHORT]);
  const p = parse(relayText(r.body));
  assert.ok(p.ok);
  assert.equal(p.best.lat.toFixed(6), '45.223486');
  assert.equal(p.best.lon.toFixed(6), '5.130588');
});

// Cas réel du 14/12/2026 (« Repère placé ») : Google redirige parfois vers son domaine national, google.fr
test('relais : redirection vers www.google.fr, page non téléchargée', async () => {
  const full =
    'https://www.google.fr/maps/search/45.242088,+5.784632/data=!18m1!1e1?entry=tts&g_ep=EgoyMDI2MTIwOS4wIPu8ASoASAFQAw%3D%3D&skid=8d571452-613f-4a0e-81b2-a630750cd83b';
  const asked = fakeGoogle({
    [SHORT]: { to: full },
    [full]: { to: `https://www.google.fr/sorry/index?continue=${encodeURIComponent(full)}` }
  });
  const r = await ask(SHORT);
  assert.equal(r.status, 200);
  assert.equal(r.body.url, full);
  assert.deepEqual(asked, [SHORT]);
  const p = parse(relayText(r.body));
  assert.ok(p.ok);
  assert.equal(p.best.lat.toFixed(6), '45.242088');
  assert.equal(p.best.lon.toFixed(6), '5.784632');
});

test('relais : autres chemins à coordonnées reconnus, lieu nommé non', async () => {
  for (const full of [
    'https://www.google.com/maps/place/45.223486,5.130588/data=!4m2',
    'https://www.google.com/maps/dir//45.223486,5.130588/data=!4m2',
    'https://www.google.com/maps/search/45.223486,%2B5.130588'
  ]) {
    const asked = fakeGoogle({ [SHORT]: { to: full } });
    const r = await ask(SHORT);
    assert.equal(r.body.url, full, full);
    assert.equal(asked.length, 1, full);
  }
  const named = 'https://www.google.com/maps/search/Mairie+de+Biviers/data=!4m2';
  const asked = fakeGoogle({
    [SHORT]: { to: named },
    [named]: { to: `https://www.google.com/sorry/index?continue=${encodeURIComponent(named)}` }
  });
  const r = await ask(SHORT);
  // lieu nommé bloqué par Google : le lien sans position est renvoyé, l'appli cherchera l'adresse du lieu
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { url: named });
  assert.deepEqual(asked, [SHORT, named]); // la page /sorry/ n'est pas demandée
});

// Cas réel du 14/12/2026 : partage d'un lieu dans l'appli Google Maps (?g_st=ac), page bloquée depuis Cloudflare
test('relais : lieu partagé depuis l\u2019appli Google Maps, lien renvoyé avec nom et adresse', async () => {
  const named =
    'https://www.google.com/maps/place/Auberge+de+Cl%C3%A9ment,+80+route+du+Grand-Serre,+26350+Valherbasse/data=!4m2!3m1!1s0x478acb6ab8d8a559:0xda7ecaf359f20174!18m1!1e1?entry=gps&coh=192189&skid=80f18c55&g_st=ac';
  fakeGoogle({ [SHORT]: { to: named } });
  globalThis.fetch = ((f) => async (u, o) => (String(u) === named ? new Response('', { status: 429 }) : f(u, o)))(
    globalThis.fetch
  );
  const r = await ask(SHORT);
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { url: named });
  assert.equal(relayText(r.body), named);
  assert.equal(parse(named).place, 'Auberge de Clément, 80 route du Grand-Serre, 26350 Valherbasse');
});

test('relais : contrôle anti-robot de Google dit clairement', async () => {
  fakeGoogle({ [SHORT]: { to: 'https://www.google.com/sorry/index?continue=https%3A%2F%2Fmaps.app.goo.gl%2Fx' } });
  let r = await ask(SHORT);
  assert.equal(r.status, 502);
  assert.equal(r.body.error, 'Google bloque le relais (contrôle anti-robot)');
  globalThis.fetch = async () => new Response('', { status: 429 });
  r = await ask(SHORT);
  assert.equal(r.body.error, 'Google bloque le relais (contrôle anti-robot)');
});

test('relais : pas un relais ouvert', async () => {
  fakeGoogle({});
  for (const u of ['https://exemple.fr/x', 'https://goo.gl/abc', 'http://maps.app.goo.gl/abc', 'maps.app.goo.gl/abc'])
    assert.equal((await ask(u)).status, 400, u);
  // redirection vers un autre site : refusée
  fakeGoogle({ [SHORT]: { to: 'https://exemple.fr/piege' } });
  assert.equal((await ask(SHORT)).status, 502);
});

test('relais : réponse lisible par l’appli seulement', async () => {
  fakeGoogle({ [SHORT]: { to: 'https://www.google.com/maps?q=45.271283,5.9342' } });
  assert.equal((await ask(SHORT, 'https://autre-site.fr')).cors, null);
  const pre = await worker.fetch(
    new Request('https://relais.exemple/', { method: 'OPTIONS', headers: { Origin: APP } })
  );
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get('Access-Control-Allow-Origin'), APP);
});

test('relais : page sans position', async () => {
  const named = 'https://www.google.com/maps/place/Inconnu';
  fakeGoogle({ [SHORT]: { to: named }, [named]: { page: '<html></html>' } });
  const r = await ask(SHORT);
  // page lue mais sans position : le lien est renvoyé, l'appli cherche l'adresse du lieu
  assert.equal(r.status, 200);
  assert.deepEqual(r.body, { url: named });
});

test('appli : réponse du relais vérifiée avant de remplacer le lien', () => {
  assert.equal(relayText({ lat: 45.271283, lon: 5.9342 }), '45.271283, 5.934200');
  assert.equal(
    relayText({ url: 'https://www.google.com/maps?q=45.271283,5.9342' }),
    'https://www.google.com/maps?q=45.271283,5.9342'
  );
  // lieu désigné par son nom : gardé, son adresse sera cherchée
  assert.equal(
    relayText({ url: 'https://www.google.com/maps/place/Refuge' }),
    'https://www.google.com/maps/place/Refuge'
  );
  assert.equal(
    relayText({ url: 'https://www.google.com/maps/@45.1,5.2,14z' }),
    'https://www.google.com/maps/@45.1,5.2,14z'
  );
  assert.equal(relayText({ url: 'https://exemple.fr/' }), null); // rien à lire
  assert.equal(relayText({ url: 'javascript:alert(1)' }), null);
  assert.equal(relayText({ lat: 200, lon: 5 }), null);
  assert.equal(relayText({ error: 'x' }), null);
  assert.equal(relayText(null), null);
});

test('appli : liens courts repérés dans le texte', () => {
  assert.deepEqual(shortLinks(`Repère placé\n${SHORT}`), [SHORT]);
  assert.deepEqual(shortLinks('https://www.google.com/maps?q=45.27,5.93'), []);
});

test('appli : le relais configuré est autorisé par la Content-Security-Policy', () => {
  if (!RELAY) return;
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const csp = html.match(/connect-src ([^;]+)/)[1].split(/\s+/);
  assert.ok(csp.includes(new URL(RELAY).origin), `ajouter ${new URL(RELAY).origin} au connect-src de index.html`);
});
