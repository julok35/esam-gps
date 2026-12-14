/* Relais des liens courts Google Maps (maps.app.goo.gl, goo.gl/maps) pour GPS ESAM : Cloudflare Worker, fichier unique.
   Un lien court ne contient pas la position : il faut suivre ses redirections, ce qu'une page web ne peut pas faire
   (Google n'autorise pas les requêtes d'autres sites). Ce relais les suit et renvoie le lien complet, que l'appli lit
   comme un lien collé ; quand ce lien complet ne porte pas de position (lieu désigné par son nom), il lit la position
   dans la page Google Maps et la renvoie aussi.

   GET /?u=<lien court>  ->  200 { url, lat?, lon? }  |  400 / 502 { error }
   Seuls les liens courts Google Maps sont suivis (pas un relais ouvert), seules les pages de GPS ESAM peuvent lire la
   réponse (CORS), rien n'est enregistré. Installation : README.md, « Relais des liens courts ». */

// Sites autorisés à lire la réponse : l'appli en ligne, et le serveur local des tests
const ORIGINS = ['https://julok35.github.io', 'http://localhost:8765'];
const SHORT = /^https:\/\/(?:maps\.app\.goo\.gl\/[\w-]+|goo\.gl\/maps\/[\w-]+)(?:\?[\w=&.%-]*)?$/;
// hôtes que le relais accepte de suivre : Google et sa page de consentement aux cookies (Europe)
const FOLLOW = /^(?:maps\.app\.goo\.gl|goo\.gl|(?:www\.|maps\.)?google\.[a-z.]+|consent\.google\.[a-z.]+)$/;
// lien complet qui porte déjà une position : repère, recherche par coordonnées, ou centre de la carte
const HAS_POS = /!3d-?\d|[?&](?:q|query|ll|destination|daddr)=(?:loc:)?-?\d+\.\d+(?:,|%2C)|\/@-?\d+\.\d+,-?\d+\.\d+/i;
const HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36',
  'Accept-Language': 'fr-FR,fr;q=0.9',
  // consentement aux cookies déjà donné : sinon, en Europe, Google répond par sa page de consentement
  Cookie: 'SOCS=CAESEwgDEgk0ODE3Nzk3MjQaAmZyIAEaBgiA_LyaBg; CONSENT=YES+'
};

function json(body, status, origin) {
  const h = { 'Content-Type': 'application/json; charset=utf-8', Vary: 'Origin' };
  if (ORIGINS.includes(origin)) {
    h['Access-Control-Allow-Origin'] = origin;
    h['Access-Control-Allow-Methods'] = 'GET';
  }
  if (status === 200) h['Cache-Control'] = 'public, max-age=86400';
  return new Response(status === 204 ? null : JSON.stringify(body), { status, headers: h });
}

// Position dans une page Google Maps : image d'aperçu (center=lat%2Clon), sinon état initial de la carte
// ([[[distance, lon, lat]...)
function posInPage(html) {
  const c = html.match(/center=(-?\d+\.\d+)(?:%2C|,)(-?\d+\.\d+)/);
  if (c) return { lat: +c[1], lon: +c[2] };
  const s = html.match(/APP_INITIALIZATION_STATE=\[\[\[-?[\d.]+,(-?\d+\.\d+),(-?\d+\.\d+)\]/);
  if (s) return { lat: +s[2], lon: +s[1] };
  return null;
}

async function resolve(short) {
  let url = short;
  for (let i = 0; i < 8; i++) {
    const r = await fetch(url, { redirect: 'manual', headers: HEADERS });
    const loc = r.headers.get('Location');
    if (r.status >= 300 && r.status < 400 && loc) {
      let next = new URL(loc, url);
      // page de consentement : le lien visé est dans « continue »
      if (/^consent\./.test(next.hostname) && next.searchParams.get('continue'))
        next = new URL(next.searchParams.get('continue'));
      if (next.protocol !== 'https:' || !FOLLOW.test(next.hostname)) throw new Error('redirection inattendue');
      url = next.href;
      if (HAS_POS.test(url)) return { url };
      continue;
    }
    if (!r.ok) throw new Error(`Google a répondu ${r.status}`);
    if (HAS_POS.test(url)) return { url };
    const pos = posInPage((await r.text()).slice(0, 3000000));
    if (pos && Math.abs(pos.lat) <= 90 && Math.abs(pos.lon) <= 180) return { url, lat: pos.lat, lon: pos.lon };
    throw new Error('aucune position dans la page Google Maps');
  }
  throw new Error('trop de redirections');
}

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    if (request.method === 'OPTIONS') return json({}, 204, origin);
    if (request.method !== 'GET') return json({ error: 'méthode non prise en charge' }, 405, origin);
    const u = new URL(request.url).searchParams.get('u') || '';
    if (!SHORT.test(u)) return json({ error: 'lien court Google Maps attendu' }, 400, origin);
    try {
      return json(await resolve(u), 200, origin);
    } catch (e) {
      return json({ error: e.message }, 502, origin);
    }
  }
};
