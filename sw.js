/* Service worker GPS ESAM : appli en cache, moteur de lecture gardé une fois téléchargé, tuiles de carte gardées une fois vues. */
const V = 'esam-gps-v1.65';
const TILES = 'esam-tiles';
const LIBS = 'esam-libs';
const SHELL = [
  './',
  'index.html',
  'app.css',
  'manifest.webmanifest',
  'logo.png',
  'icon-192.png',
  'icon-512.png',
  'icon-maskable-192.png',
  'icon-maskable-512.png',
  'js/app.js',
  'js/core/formats.js',
  'js/core/geo.js',
  'js/core/gmaps.js',
  'js/core/go.js',
  'js/core/kinds.js',
  'js/core/nav.js',
  'js/core/parser.js',
  'js/core/trust.js',
  'js/core/util.js',
  'js/core/wheels.js',
  'js/drone/pilot.js',
  'js/situer/direct.js',
  'js/situer/rafale-calc.js',
  'js/situer/relire-calc.js',
  'js/situer/relire.js',
  'js/situer/saisie-calc.js',
  'js/situer/saisie.js',
  'js/situer/situer-calc.js',
  'js/situer/situer.js',
  'js/situer/visee-calc.js',
  'js/situer/visee.js',
  'js/map/compass.js',
  'js/map/los-calc.js',
  'js/map/los.js',
  'js/map/map-calc.js',
  'js/map/map-full.js',
  'js/map/map-overlays.js',
  'js/map/map-pins.js',
  'js/map/map-tags.js',
  'js/map/map.js',
  'js/map/map3d-calc.js',
  'js/map/map3d.js',
  'js/map/mark-move.js',
  'js/map/measure-calc.js',
  'js/map/measure.js',
  'js/map/place.js',
  'js/map/profile.js',
  'js/photo/auto.js',
  'js/photo/batch.js',
  'js/photo/enhance.js',
  'js/photo/exif.js',
  'js/photo/gestures.js',
  'js/photo/glyphs.js',
  'js/photo/hud-find.js',
  'js/photo/hud-font.js',
  'js/photo/hud-forms.js',
  'js/photo/hud-next.js',
  'js/photo/hud-pool.js',
  'js/photo/hud-read.js',
  'js/photo/hud-spots.js',
  'js/photo/hud-worker.js',
  'js/photo/hud.js',
  'js/photo/image.js',
  'js/photo/ocr.js',
  'js/photo/pipeline.js',
  'js/photo/prep.js',
  'js/photo/reader.js',
  'js/photo/shot.js',
  'js/photo/skew.js',
  'js/photo/strokes.js',
  'js/photo/warp.js',
  'js/photo/zone.js',
  'js/point/fix.js',
  'js/point/geocode.js',
  'js/point/goblock.js',
  'js/point/history.js',
  'js/point/intrack.js',
  'js/point/lookup.js',
  'js/point/point-calc.js',
  'js/point/point.js',
  'js/point/shortlink.js',
  'js/share/favori-code.js',
  'js/share/favori.js',
  'js/share/share.js',
  'js/track/track-calc.js',
  'js/track/track.js',
  'vendor/leaflet/leaflet.js',
  'vendor/leaflet/leaflet.css',
  'vendor/leaflet/images/layers.png',
  'vendor/leaflet/images/layers-2x.png',
  'vendor/qrcode/qrcode.js',
  'vendor/tesseract/tesseract.min.js',
  'vendor/tesseract/worker.min.js',
  'vendor/fonts/fonts.css',
  'vendor/fonts/anton-latin.woff2',
  'vendor/fonts/anton-latin-ext.woff2',
  'vendor/fonts/montserrat-latin.woff2',
  'vendor/fonts/montserrat-latin-ext.woff2',
  'vendor/fonts/roboto-condensed-latin.woff2',
  'vendor/fonts/roboto-condensed-latin-ext.woff2'
];
const TILE_MAX = 3000;
const NET_WAIT = 3000; // au-delà, sur un réseau qui traîne, l'appli est servie depuis le cache
function noop() {}

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(V)
      .then((c) => Promise.all(SHELL.map((u) => c.add(new Request(u, { cache: 'reload' })).catch(noop))))
      .then(() => self.skipWaiting())
  );
});

// Moteur et langue de Tesseract autrefois pris sur un CDN (désormais dans vendor/) : retirés du cache
function dropUnused(name) {
  return caches
    .open(name)
    .then((c) => c.keys().then((ks) => Promise.all(ks.filter((k) => !isLib(k.url)).map((k) => c.delete(k)))));
}
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k !== V && k !== TILES && k !== LIBS).map((k) => caches.delete(k))))
      .then(() => dropUnused(LIBS).catch(noop))
      .then(() => self.clients.claim())
  );
});

function isTile(u) {
  return /data\.geopf\.fr\/wm(ts|s-r)|tile\.opentopomap\.org|tile\.openstreetmap\.org/.test(u);
}
// Moteur et langue de Tesseract (7 Mo), carte 3D (1,5 Mo) : fichiers qui ne changent pas, pris au premier usage,
// hors du cache de l'appli pour ne pas être téléchargés à nouveau à chaque version
function isLib(u) {
  return (
    u.startsWith(`${self.registration.scope}vendor/tesseract/core-7/`) ||
    u.startsWith(`${self.registration.scope}vendor/tesseract/lang/`) ||
    u.startsWith(`${self.registration.scope}vendor/maplibre-5.24.2/`)
  );
}

function trim(cache) {
  return cache.keys().then((ks) => {
    const extra = ks.length - TILE_MAX;
    return Promise.all(ks.slice(0, Math.max(0, extra)).map((k) => cache.delete(k)));
  });
}

// Ressource externe en cache d'abord ; à défaut, téléchargée en CORS (réponse lisible, taille réelle dans le quota)
// et gardée ; si le serveur refuse le CORS, requête d'origine servie telle quelle, sans la garder.
function cacheFirst(e, name, onStore) {
  const req = e.request;
  return caches.open(name).then((c) =>
    c.match(req, { ignoreVary: true }).then((hit) => {
      if (hit && !(hit.type === 'opaque' && req.mode === 'cors')) return hit;
      return fetch(req.url, { mode: 'cors', credentials: 'omit' }).then(
        (r) => {
          if (r.ok) e.waitUntil(c.put(req.url, r.clone()).then(onStore).catch(noop));
          return r;
        },
        (err) => {
          if (req.mode === 'cors') throw err;
          return fetch(req);
        }
      );
    })
  );
}

// Fichiers de l'appli : réseau d'abord pour avoir la dernière version, cache si le réseau échoue ou traîne.
// Quand la page vient du cache, ses fichiers suivent aussitôt (pas d'attente en chaîne, versions cohérentes).
let cacheUntil = 0;
function networkFirst(e) {
  const req = e.request,
    nav = req.mode === 'navigate';
  const fromCache = function () {
    return caches
      .match(req, { ignoreSearch: true })
      .then((hit) => hit || (nav ? caches.match('index.html') : undefined));
  };
  const net = function () {
    return fetch(req).then((r) => {
      if (r.ok) {
        const cl = r.clone();
        e.waitUntil(
          caches
            .open(V)
            .then((c) => c.put(req, cl))
            .catch(noop)
        );
      }
      return r;
    });
  };
  if (nav) cacheUntil = 0;
  else if (Date.now() < cacheUntil) return fromCache().then((hit) => hit || net());
  const p = net();
  e.waitUntil(p.catch(noop));
  const slow = new Promise((res) => {
    setTimeout(res, NET_WAIT);
  })
    .then(fromCache)
    .then((hit) => {
      if (!hit) return p;
      if (nav) cacheUntil = Date.now() + 30000;
      return hit;
    });
  return Promise.race([p, slow]).catch(() =>
    fromCache().then((hit) => {
      if (hit && nav) cacheUntil = Date.now() + 30000;
      return hit || Response.error();
    })
  );
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = req.url;
  if (isTile(u)) {
    e.respondWith(
      cacheFirst(e, TILES, () => {
        if (Math.random() < 0.05) return caches.open(TILES).then(trim);
      })
    );
    return;
  }
  if (isLib(u)) {
    e.respondWith(cacheFirst(e, LIBS, noop));
    return;
  } // versions figées
  if (new URL(u).origin === location.origin) e.respondWith(networkFirst(e));
});
