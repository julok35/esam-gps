/* Carte en 3D, partie calcul (sans DOM, testée sous Node) : adresse des tuiles d'altitude de l'IGN, trous comblés,
   codage du relief pour MapLibre, fond et relief fondus, cercle d'une zone, ruban d'une ligne de vue en l'air.
   La carte elle-même est dans map3d.js. */
export const DEM_PX = 128; // points par côté d'une tuile d'altitude (64 Ko) : environ 7 m entre deux points au plus près
export const DEM_MAX = 15;
const HALF = 20037508.342789244; // demi-côté du monde en Web Mercator, en mètres
export const VOID = -1000; // en dessous : pas de donnée (l'IGN rend -99999)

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
