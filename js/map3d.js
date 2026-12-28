/* Carte en 3D : le fond choisi (plan, topo, photo...) drapé sur le relief, à l'échelle (hauteurs non exagérées).
   Dessin par MapLibre (vendor/), téléchargé au premier passage en 3D seulement, puis gardé par le service worker.
   Altitudes : RGE ALTI de l'IGN en France, SRTM (servi aussi par l'IGN) ailleurs. js/map.js décide de ce qui est montré ;
   ce module ne fait que l'afficher. */

const LIB = 'vendor/maplibre-5.24.2/'; // dossier au numéro de version, comme Tesseract : voir isLib dans sw.js
const DEM_PX = 128; // points par côté d'une tuile d'altitude (64 Ko) : environ 7 m entre deux points au plus près
const DEM_MAX = 15;
const HALF = 20037508.342789244; // demi-côté du monde en Web Mercator, en mètres
const VOID = -1000; // en dessous : pas de donnée (l'IGN rend -99999)

// ---------- Calculs (sans DOM, testés sous Node) ----------
/** Adresse des altitudes d'une tuile z/x/y : grille de DEM_PX × DEM_PX nombres flottants. Service WMS de l'IGN. */
export function demUrl(layer, z, x, y) {
  const s = (2 * HALF) / 2 ** z,
    box = [-HALF + x * s, HALF - (y + 1) * s, -HALF + (x + 1) * s, HALF - y * s].map((v) => v.toFixed(3));
  return `https://data.geopf.fr/wms-r?SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=${
    layer
  }&STYLES=&CRS=EPSG:3857&BBOX=${box}&WIDTH=${DEM_PX}&HEIGHT=${DEM_PX}&FORMAT=image/x-bil;bits=32`;
}
/** Trous de a comblés par b (ou null), à défaut par le point le plus bas de a ; null si rien n'est connu. */
export function fillVoids(a, b) {
  let low = Infinity;
  const out = Float32Array.from(a, (v, i) => {
    const h = v > VOID ? v : b && b[i] > VOID ? b[i] : NaN;
    if (h < low) low = h;
    return h;
  });
  if (low === Infinity) return null;
  return out.map((v) => (isNaN(v) ? low : v));
}
/** Altitudes codées en couleurs (« terrarium ») : rouge × 256 + vert + bleu / 256 − 32768. */
export function terrarium(alts) {
  const px = new Uint8ClampedArray(alts.length * 4);
  alts.forEach((h, i) => {
    const v = Math.round((h + 32768) * 256);
    px[i * 4] = v >> 16;
    px[i * 4 + 1] = (v >> 8) & 255;
    px[i * 4 + 2] = v & 255;
    px[i * 4 + 3] = 255;
  });
  return px;
}
/**
 * Relief LiDAR fondu dans une tuile du fond, sur place ; mêmes calculs que la carte à plat (.leaflet-lidar-pane dans
 * app.css), que MapLibre ne sait pas faire. base, relief : pixels RVBA ; photo : fond photo aérienne ; k : force, 0 à 1.
 */
export function blend(base, relief, photo, k) {
  for (let i = 0; i < base.length; i += 4) {
    const a = (relief[i + 3] / 255) * k;
    for (let c = i; c < i + 3; c++) {
      const b = base[c] / 255;
      let l = relief[c] / 255;
      if (photo) l = l <= 0.5 ? 2 * l * b : 1 - 2 * (1 - l) * (1 - b);
      else l = b * Math.min(1, Math.max(0, (l - 0.5) * 0.75 + 0.5) * 1.2);
      base[c] = Math.round((b + (l - b) * a) * 255);
    }
  }
  return base;
}
/** Cercle de r mètres autour de p : anneau GeoJSON fermé. */
export function ring(p, r) {
  const out = [];
  for (let i = 0; i <= 48; i++) {
    const t = ((i % 48) / 24) * Math.PI;
    out.push([
      p.lon + (r * Math.cos(t)) / (111320 * Math.cos((p.lat * Math.PI) / 180)),
      p.lat + (r * Math.sin(t)) / 110574
    ]);
  }
  return out;
}

const NEAR = 1e-3; // devant l'œil : ce qui est derrière lui ne se projette pas
/**
 * Trait droit en l'air, d'épaisseur constante à l'écran : deux triangles, en coordonnées de découpe (la profondeur est
 * gardée, le relief le cache donc comme il faut). m : matrice 4 × 4 en colonnes ; a, b : [x, y, z] ; half : demi-épaisseur
 * en pixels ; W, H : taille du dessin. Retour : 6 sommets [x, y, z, w, écart à l'axe en pixels], [] si rien n'est visible.
 */
export function strip(m, a, b, half, W, H) {
  const put = (p) => [0, 1, 2, 3].map((i) => m[i] * p[0] + m[i + 4] * p[1] + m[i + 8] * p[2] + m[i + 12]);
  let p = put(a),
    q = put(b);
  if (p[3] < NEAR && q[3] < NEAR) return [];
  const clip = (u, v) => {
    const t = (NEAR - u[3]) / (v[3] - u[3]);
    return u.map((c, i) => c + (v[i] - c) * t);
  };
  if (p[3] < NEAR) p = clip(p, q);
  else if (q[3] < NEAR) q = clip(q, p);
  const dx = (q[0] / q[3] - p[0] / p[3]) * W,
    dy = (q[1] / q[3] - p[1] / p[3]) * H,
    len = Math.hypot(dx, dy);
  if (!(len > 0)) return [];
  const e = half + 1, // un pixel de plus, pour le bord adouci
    ox = (-dy / len) * ((2 * e) / W),
    oy = (dx / len) * ((2 * e) / H),
    at = (u, s) => [u[0] + ox * s * u[3], u[1] + oy * s * u[3], u[2], u[3], e * s];
  return [at(p, -1), at(p, 1), at(q, -1), at(q, -1), at(p, 1), at(q, 1)];
}

// ---------- Bibliothèque et tuiles ----------
let lib = null;
function load() {
  if (!lib)
    lib = new Promise((ok, ko) => {
      const css = document.createElement('link'),
        js = document.createElement('script');
      css.rel = 'stylesheet';
      css.href = `${LIB}maplibre-gl.css`;
      js.src = `${LIB}maplibre-gl-csp.js`;
      css.onload = () => document.head.append(js);
      js.onload = () => {
        const M = window.maplibregl;
        M.setWorkerUrl(new URL(`${LIB}maplibre-gl-csp-worker.js`, document.baseURI).href);
        M.addProtocol('esam-alt', altTile);
        M.addProtocol('esam-fond', fondTile);
        ok(M);
      };
      css.onerror = js.onerror = () => {
        css.remove();
        js.remove();
        lib = null; // nouvel essai au prochain toucher
        ko(new Error('bibliothèque 3D non chargée'));
      };
      document.head.append(css);
    });
  return lib;
}
const zxy = (url) => url.split('/').slice(-3).map(Number);
function get(url, ctl) {
  return fetch(url, { signal: ctl.signal, credentials: 'omit' }).then((r) => {
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  });
}
const bitmap = (px, w) => createImageBitmap(new ImageData(px, w, w), { premultiplyAlpha: 'none' });

async function alts(layer, t, ctl) {
  const b = await (await get(demUrl(layer, ...t), ctl)).arrayBuffer();
  if (b.byteLength !== DEM_PX * DEM_PX * 4) throw new Error('altitudes illisibles');
  return new Float32Array(b);
}
let altOk = false; // au moins une tuile d'altitude reçue
async function altTile(req, ctl) {
  const t = zxy(req.url),
    a = await alts('ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES', t, ctl),
    hole = a.some((v) => !(v > VOID)),
    full = fillVoids(a, hole ? await alts('ELEVATION.ELEVATIONGRIDCOVERAGE.SRTM3', t, ctl).catch(() => null) : null);
  if (!full) throw new Error('altitudes inconnues');
  altOk = true;
  return { data: await bitmap(terrarium(full), DEM_PX) };
}

const fonds = []; // fonds composés déjà montrés ; leur rang est dans l'adresse des tuiles
async function pixels(url, ctl) {
  const img = await createImageBitmap(await (await get(url, ctl)).blob()),
    c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, 256, 256);
  img.close();
  return g.getImageData(0, 0, 256, 256).data;
}
async function fondTile(req, ctl) {
  const [z, x, y] = zxy(req.url),
    f = fonds[Number(req.url.split('/')[2])],
    at = (u) => u.replace('{z}', z).replace('{x}', x).replace('{y}', y),
    // secteur sans relief publié (404) : le fond seul
    [base, relief] = await Promise.all([pixels(at(f.url), ctl), pixels(at(f.lidar), ctl).catch(() => null)]);
  return { data: await bitmap(relief ? blend(base, relief, f.photo, f.force) : base, 256) };
}
function fondSource(f) {
  let url = f.url;
  if (f.lidar) {
    let i = fonds.findIndex((g) => g.url === f.url && g.lidar === f.lidar && g.force === f.force);
    if (i < 0) i = fonds.push(f) - 1;
    url = `esam-fond://${i}/{z}/{x}/{y}`;
  }
  return { type: 'raster', tiles: [url], tileSize: 256, maxzoom: f.lidar ? Math.min(f.max, 18) : f.max };
}

// ---------- Carte ----------
let gl = null,
  M = null,
  box = null,
  marks = [],
  meMark = null,
  probeMark = null,
  lines = [], // lignes de vue montrées en l'air (sight3d)
  turn = 0; // un passage en 3D quitté pendant le téléchargement ne s'affiche pas

const line = (ll) => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: ll } });
const NONE = { type: 'FeatureCollection', features: [] };
const lonLat = (p) => [p.lon, p.lat];
const geo = () => ({ type: 'geojson', data: NONE });

export const in3d = () => !!gl;

/**
 * Affiche la carte 3D dans el. v : { center: { lat, lon }, zoom (celui de Leaflet), bearing (cap du regard),
 * fond (voir setFond3d) } ;
 * on : { tap({ lat, lon }) carte touchée, ready() première image, turned(cap) carte tournée, zoomed() zoom changé, moved() vue déplacée, flat() altitudes indisponibles }.
 * Rejette si la bibliothèque ne se charge pas ou si l'appareil ne sait pas dessiner en 3D.
 */
export async function open3d(el, v, on) {
  const me = ++turn;
  M = await load();
  if (me !== turn) return;
  box = document.createElement('div');
  box.className = 'm3d';
  el.append(box);
  altOk = false;
  try {
    gl = new M.Map({
      container: box,
      center: lonLat(v.center),
      zoom: v.zoom - 1, // tuiles de 512 chez MapLibre, de 256 chez Leaflet
      bearing: v.bearing || 0,
      pitch: 60,
      maxPitch: 75,
      minZoom: 5,
      maxZoom: 18,
      attributionControl: false, // les sources sont citées par la carte à plat, dont les boutons restent affichés
      style: {
        version: 8,
        sources: {
          fond: fondSource(v.fond),
          alt: {
            type: 'raster-dem',
            tiles: ['esam-alt://{z}/{x}/{y}'],
            encoding: 'terrarium',
            tileSize: 256,
            minzoom: 6,
            maxzoom: DEM_MAX
          },
          acc: geo(),
          zone: geo(),
          block: geo(),
          track: geo(),
          aim: geo(),
          mes: geo()
        },
        terrain: { source: 'alt', exaggeration: 1 },
        sky: {
          'sky-color': '#8FBBDD',
          'horizon-color': '#E4EDF3',
          'fog-color': '#E4EDF3',
          'sky-horizon-blend': 0.6,
          'horizon-fog-blend': 0.6,
          'fog-ground-blend': 0.85
        },
        layers: [
          { id: 'sol', type: 'background', paint: { 'background-color': '#DDE3DC' } },
          { id: 'fond', type: 'raster', source: 'fond' },
          { id: 'acc', type: 'fill', source: 'acc', paint: { 'fill-color': '#1E6FD9', 'fill-opacity': 0.18 } },
          {
            id: 'track',
            type: 'line',
            source: 'track',
            paint: { 'line-color': '#1E6FD9', 'line-width': 4, 'line-opacity': 0.8 }
          },
          {
            id: 'mes',
            type: 'line',
            source: 'mes',
            paint: { 'line-color': '#6B2A86', 'line-width': 4 }
          },
          {
            id: 'cut', // trace au sol de la ligne de vue de la coupe, elle-même en l'air (sight3d)
            type: 'line',
            source: 'block',
            filter: ['==', ['geometry-type'], 'LineString'],
            paint: { 'line-color': '#111111', 'line-width': 2, 'line-opacity': 0.45 }
          },
          {
            id: 'dots',
            type: 'circle',
            source: 'block',
            filter: ['==', ['geometry-type'], 'Point'],
            paint: {
              'circle-radius': 4,
              'circle-color': '#FF8A00',
              'circle-stroke-width': 1,
              'circle-stroke-color': '#111111'
            }
          },
          {
            id: 'aim',
            type: 'line',
            source: 'aim',
            paint: { 'line-color': '#E6332A', 'line-width': 3, 'line-dasharray': [2.6, 2.6] }
          }
        ]
      }
    });
  } catch (e) {
    close3d();
    throw e;
  }
  let missed = 0;
  // tuile absente (secteur jamais vu, sans réseau) : la carte montre ce qu'elle a
  gl.on('error', (e) => {
    if (e.sourceId === 'alt' && !altOk && ++missed === 1) on.flat();
  });
  gl.on('rotate', () => on.turned(gl.getBearing()));
  gl.on('zoomend', on.zoomed);
  // MapLibre 5 garde figée l'altitude de la caméra après un déplacement animé : parti avant que les altitudes n'arrivent,
  // il la laissait à 0 m, sous la montagne, et la vue restait vide
  gl.on('moveend', () => {
    gl._elevationFreeze = false;
    gl.triggerRepaint();
    on.moved();
  });
  gl.on('click', (e) => on.tap({ lat: e.lngLat.lat, lon: e.lngLat.lng }));
  // altitudes fines arrivées après les repères : chacun redescend (ou remonte) sur le terrain
  gl.on('idle', () => [...marks, meMark, probeMark].forEach((m) => m && m.setLngLat(m.getLngLat())));
  gl.once('idle', () => {
    if (box) box.dataset.ready = '1';
  });
  // en dernier, donc par-dessus le terrain ; reposé si l'appareil a repris sa mémoire graphique
  gl.on('style.load', () => gl.getLayer('sight') || gl.addLayer(sightLayer()));
  await new Promise((ok) => gl.once('style.load', ok));
  if (me === turn) on.ready();
}
/** Quitte la 3D (mémoire et carte graphique rendues) ; retour : où l'on regardait, pour la carte à plat. */
export function close3d() {
  turn++;
  let at = null;
  if (gl) {
    const c = gl.getCenter();
    at = { lat: c.lat, lon: c.lng, zoom: Math.round(gl.getZoom() + 1) };
    gl.remove();
  }
  if (box) box.remove();
  gl = box = meMark = probeMark = null;
  marks = [];
  return at;
}

/** Fond : { url, max (zoom natif), lidar (adresse du relief à fondre, ou null), force (0 à 1), photo }. */
export function setFond3d(f) {
  if (!gl) return;
  gl.removeLayer('fond');
  gl.removeSource('fond');
  gl.addSource('fond', fondSource(f));
  gl.addLayer({ id: 'fond', type: 'raster', source: 'fond' }, gl.getLayer('zone-img') ? 'zone-img' : 'acc');
}

function marker(html, p, o) {
  const el = document.createElement('div');
  el.className = 'm3d-mk';
  el.innerHTML = html;
  const m = new M.Marker({ element: el, anchor: 'center', ...o }).setLngLat(lonLat(p)).addTo(gl);
  return m;
}
/**
 * Points montrés. pins : [{ lat, lon, html (dessin), pop (bulle), label, tip (la pointe du dessin est en bas) }] ;
 * track : tracé du suivi ; mes : les deux points mesurés, ou null ; me : téléphone, ou null ; to : point visé depuis le téléphone, ou null.
 */
export function draw3d(d) {
  if (!gl) return;
  marks.forEach((m) => m.remove());
  marks = d.pins.map((p) => {
    const m = marker(p.html, p, p.tip ? { anchor: 'bottom' } : {}),
      el = m.getElement();
    const pop = new M.Popup({ offset: p.tip ? 36 : 20, closeButton: false, maxWidth: '260px' }).setHTML(p.pop);
    // le point descend dans la vue : la bulle, au-dessus, y tient
    pop.on('open', () =>
      gl.easeTo({ center: lonLat(p), offset: [0, gl.getContainer().clientHeight * 0.3], duration: 250 })
    );
    m.setPopup(pop);
    el.classList.add('hit');
    if (p.tip) el.classList.add('tip');
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', p.label);
    return m;
  });
  gl.getSource('track').setData(d.track.length > 1 ? line(d.track.map(lonLat)) : NONE);
  gl.getSource('mes').setData(d.mes ? line(d.mes.map(lonLat)) : NONE);
  me3d(d.me, d.to);
}
/** Position du téléphone seule (elle change à chaque seconde : les autres repères et leur bulle ne bougent pas). */
export function me3d(me, to) {
  if (!gl) return;
  if (me) {
    if (meMark) meMark.setLngLat(lonLat(me));
    else meMark = marker('<div class="pin-me"></div>', me);
  }
  gl.getSource('acc').setData(
    me ? { type: 'Feature', properties: {}, geometry: { type: 'Polygon', coordinates: [ring(me, me.acc)] } } : NONE
  );
  gl.getSource('aim').setData(me && to ? line([lonLat(me), lonLat(to)]) : NONE);
}
/** Zone de recherche vue du décollage (voir setZone dans js/map.js), ou null. */
export function zone3d(z) {
  if (!gl) return;
  ['zone-img', 'zone-bord'].forEach((id) => gl.getLayer(id) && gl.removeLayer(id));
  if (gl.getSource('zone-img')) gl.removeSource('zone-img');
  gl.getSource('zone').setData(z ? line(ring(z.c, z.r)) : NONE);
  if (!z) return;
  const { n, s, e, w } = z;
  gl.addSource('zone-img', {
    type: 'canvas',
    canvas: z.canvas,
    animate: false,
    coordinates: [
      [w, n],
      [e, n],
      [e, s],
      [w, s]
    ]
  });
  gl.addLayer({ id: 'zone-img', type: 'raster', source: 'zone-img', paint: { 'raster-fade-duration': 0 } }, 'acc');
  gl.addLayer(
    { id: 'zone-bord', type: 'line', source: 'zone', paint: { 'line-color': '#111111', 'line-width': 2 } },
    'acc'
  );
}
// Couche des lignes de vue, dessinée en l'air (les traits de MapLibre, eux, se posent sur le terrain). Vert jusqu'à
// l'obstacle, rouge après, liseré blanc ; ce qui passe sous ou derrière le relief reste visible en transparence.
const GREEN = [0.043, 0.478, 0.231],
  RED = [0.784, 0.118, 0.118],
  WHITE = [1, 1, 1],
  GREY = [0.07, 0.07, 0.07];
function sightLayer() {
  let prog = null,
    buf = null;
  return {
    id: 'sight',
    type: 'custom',
    renderingMode: '3d',
    onAdd(map, g) {
      const sh = (type, src) => {
        const s = g.createShader(type);
        g.shaderSource(s, src);
        g.compileShader(s);
        g.attachShader(prog, s);
      };
      prog = g.createProgram();
      sh(g.VERTEX_SHADER, 'attribute vec4 p;attribute float e;varying float v;void main(){gl_Position=p;v=e;}');
      sh(
        g.FRAGMENT_SHADER,
        'precision mediump float;uniform vec4 c;uniform float h;varying float v;void main(){gl_FragColor=vec4(c.rgb,1.)*c.a*clamp(h-abs(v)+.5,0.,1.);}'
      );
      g.linkProgram(prog);
      buf = g.createBuffer();
    },
    onRemove(map, g) {
      g.deleteProgram(prog);
      g.deleteBuffer(buf);
    },
    render(g, o) {
      if (!lines.length) return;
      const W = g.drawingBufferWidth,
        H = g.drawingBufferHeight,
        px = W / gl.getContainer().clientWidth,
        k = M.MercatorCoordinate.fromLngLat(gl.getCenter()).meterInMercatorCoordinateUnits(),
        m = o.defaultProjectionData.mainMatrix,
        ip = g.getAttribLocation(prog, 'p'),
        ie = g.getAttribLocation(prog, 'e'),
        draw = (a, b, half, color, alpha) => {
          const v = strip(m, a, b, half * px, W, H);
          if (!v.length) return;
          g.bufferData(g.ARRAY_BUFFER, new Float32Array(v.flat()), g.DYNAMIC_DRAW);
          g.uniform4f(g.getUniformLocation(prog, 'c'), ...color, alpha);
          g.uniform1f(g.getUniformLocation(prog, 'h'), half * px);
          g.drawArrays(g.TRIANGLES, 0, 6);
        },
        at = (p, z) => {
          const c = M.MercatorCoordinate.fromLngLat(p);
          return [c.x, c.y, z * k];
        };
      g.useProgram(prog);
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.enableVertexAttribArray(ip);
      g.enableVertexAttribArray(ie);
      g.vertexAttribPointer(ip, 4, g.FLOAT, false, 20, 0);
      g.vertexAttribPointer(ie, 1, g.FLOAT, false, 20, 16);
      g.enable(g.DEPTH_TEST);
      g.depthMask(false);
      g.enable(g.BLEND);
      g.blendFunc(g.ONE, g.ONE_MINUS_SRC_ALPHA);
      const legs = lines.flatMap((s) => {
        const a = at(s.a, s.a.z),
          b = at(s.b, s.b.z),
          cut = a.map((v, i) => v + (b[i] - v) * s.stop);
        return [
          [at(s.b, s.b.foot), b, 1.5, GREY], // le mât dit à quelle hauteur vole le drone
          [a, cut, 2.5, GREEN],
          ...(s.stop < 1 ? [[cut, b, 2.5, RED]] : [])
        ];
      });
      g.depthFunc(g.GREATER);
      legs.forEach(([a, b, w, c]) => draw(a, b, w, c, 0.45));
      g.depthFunc(g.LEQUAL);
      legs.forEach(([a, b, w]) => draw(a, b, w + 1.5, WHITE, 1));
      legs.forEach(([a, b, w, c]) => draw(a, b, w, c, 1));
    }
  };
}
/**
 * Lignes de vue, droites et en l'air : [{ a: { lat, lon, z (antennes) }, b: { lat, lon, z (drone), foot (sol dessous) },
 * stop (part du trajet où le relief la coupe, 1 si rien ne la coupe) }] ; altitudes en mètres.
 */
export function sight3d(list) {
  lines = list;
  if (gl) gl.triggerRepaint();
}
/** Ce qui masque la zone (voir setBlock dans js/map.js), ou null ; les obstacles numérotés passent par draw3d. */
export function block3d(b) {
  if (!gl) return;
  const cut = b && b.cut;
  gl.getSource('block').setData({
    type: 'FeatureCollection',
    features: b
      ? [
          ...b.dots.map((p) => ({
            type: 'Feature',
            properties: {},
            geometry: { type: 'Point', coordinates: lonLat(p) }
          })),
          ...(cut ? [line([lonLat(cut.from), lonLat(cut.to)])] : [])
        ]
      : []
  });
}
export function probe3d(q) {
  if (!gl) return;
  if (probeMark) probeMark.remove();
  probeMark = q ? marker('<div class="pin-probe"></div>', q) : null;
}
/** Position à l'écran d'un point, en pixels (regroupement des pastilles proches). */
export function px3d(p) {
  return gl.project(lonLat(p));
}

/** Cadre sur des points [[lat, lon], ...] ; un seul : au zoom donné (celui de Leaflet). Inclinaison et cap gardés. */
export function look3d(ll, zoom) {
  if (ll.length === 1) {
    gl.easeTo({ center: [ll[0][1], ll[0][0]], zoom: zoom - 1 });
    return;
  }
  const b = new M.LngLatBounds();
  ll.forEach((q) => b.extend([q[1], q[0]]));
  gl.fitBounds(b, { padding: 50, maxZoom: 15, pitch: gl.getPitch(), bearing: gl.getBearing() });
}
/** Une ligne de vue (voir sight3d) vue de côté, au ras du relief, tout entière à l'écran. */
export function side3d(s) {
  const b = new M.LngLatBounds();
  b.extend(lonLat(s.a));
  b.extend(lonLat(s.b));
  gl.fitBounds(b, { padding: 40, maxZoom: 16.5, pitch: 72, bearing: s.side });
}
export function zoom3d(d) {
  gl.easeTo({ zoom: gl.getZoom() + d, duration: 250 });
}
export function north3d() {
  gl.easeTo({ bearing: 0 });
}
