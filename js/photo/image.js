/* Image d'une photo, outils sans état : fichier devenu canevas, rotation, cadre retrouvé après rotation, niveaux de gris
   d'un cadre, inclinaison du texte, cadre de l'écran trouvé et redressé en perspective. Les mêmes pour la photo
   affichée (ocr.js) et pour la chaîne de lecture (pipeline.js) ; les calculs sont dans skew.js, warp.js, enhance.js. */
import { skewAngle } from './skew.js';
import { toGray } from './enhance.js';
import { findQuad, homography, invert, warp, rectFor, grow } from './warp.js';

export const AUTO_GAIN = 1.5; // Auto : inclinaison appliquée seulement si la mesure est nette
export const QUAD_GAIN = 3; // perspective : cadre d'écran appliqué seulement si ses bords sont nets
export const MIN_SIDE = 0.02; // plus petit côté du cadre de lecture (fraction de la photo)

export function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
}
// Grand côté d'une photo de travail, au plus (pixels) : la même pour une photo seule et pour un lot. Au-delà, une photo
// tournée de 45° dépasserait la taille de canevas que les iPhone acceptent (16,7 millions de pixels).
export const PHOTO_MAX = 3200;
// Fichier image -> canevas (orientation EXIF appliquée), grand côté max pixels au plus
export function loadCanvas(file, max) {
  const done = function (img) {
    const s = Math.min(1, (max || PHOTO_MAX) / Math.max(img.width, img.height)),
      c = document.createElement('canvas');
    c.width = Math.round(img.width * s);
    c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    return c;
  };
  return (
    window.createImageBitmap
      ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => viaImg(file))
      : viaImg(file)
  ).then(done);
}
function viaImg(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file),
      im = new Image();
    im.onload = function () {
      URL.revokeObjectURL(u);
      res(im);
    };
    im.onerror = function () {
      URL.revokeObjectURL(u);
      rej(new Error('image illisible'));
    };
    im.src = u;
  });
}
// Photo tournée de deg degrés autour de son centre, dans un canevas agrandi pour n'en rien perdre ; échelle s.
// Les coins laissés vides prennent la teinte moyenne de la photo, pour ne pas fausser le contraste de la lecture.
export function rotDimsOf(img, deg) {
  const a = (deg * Math.PI) / 180,
    c = Math.abs(Math.cos(a)),
    si = Math.abs(Math.sin(a));
  return { w: img.width * c + img.height * si, h: img.width * si + img.height * c };
}
function meanColor(img) {
  const g = document.createElement('canvas').getContext('2d');
  g.canvas.width = g.canvas.height = 1;
  g.drawImage(img, 0, 0, 1, 1);
  return g.getImageData(0, 0, 1, 1).data;
}
export function rotateCanvas(img, deg, s) {
  const r = rotDimsOf(img, deg),
    c = document.createElement('canvas');
  s = s || 1;
  c.width = Math.max(1, Math.round(r.w * s));
  c.height = Math.max(1, Math.round(r.h * s));
  const g = c.getContext('2d');
  if (deg) {
    const m = meanColor(img);
    g.fillStyle = `rgb(${m[0]},${m[1]},${m[2]})`;
    g.fillRect(0, 0, c.width, c.height);
  }
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2);
  g.rotate((deg * Math.PI) / 180);
  g.scale(s, s);
  g.drawImage(img, -img.width / 2, -img.height / 2);
  return c;
}
// Cadre box (fractions de img) retrouvé dans turned, la même image tournée de deg degrés par rotateCanvas :
// même endroit de la photo, même taille en pixels
export function turnBox(box, img, turned, deg) {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    cx = (box.x + box.w / 2 - 0.5) * img.width,
    cy = (box.y + box.h / 2 - 0.5) * img.height,
    w = Math.min(1, (box.w * img.width) / turned.width),
    h = Math.min(1, (box.h * img.height) / turned.height),
    mx = (cx * c - cy * s) / turned.width + 0.5,
    my = (cx * s + cy * c) / turned.height + 0.5;
  return { x: clamp(mx - w / 2, 0, 1 - w), y: clamp(my - h / 2, 0, 1 - h), w, h };
}
// Niveaux de gris du cadre box (fractions) de img, à la taille de la photo ou en dessous (jamais agrandi : l'agrandissement
// floute les contours et fausse les mesures), maxW pixels de large au plus. Retour : { g, w, h, k : échelle appliquée }
export function grayOf(img, box, maxW) {
  const b = box || { x: 0, y: 0, w: 1, h: 1 },
    sx = b.x * img.width,
    sy = b.y * img.height,
    sw = Math.max(8, b.w * img.width),
    sh = Math.max(8, b.h * img.height);
  const k = Math.min(1, (maxW || 800) / Math.max(sw, sh)),
    c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return { g: toGray(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height), w: c.width, h: c.height, k };
}
// Inclinaison du texte dans le cadre de img : { deg, gain }
export function leanIn(img, box, max) {
  const G = grayOf(img, box, 800);
  return skewAngle(G.g, G.w, G.h, max);
}
// Cadre de l'écran trouvé dans la photo : { quad, gain, tilt, cover } ou null
export function detectQuadIn(img) {
  const G = grayOf(img, null, 480),
    q = findQuad(G.g, G.w, G.h);
  if (!q) return null;
  q.quad = q.quad.map((p) => [p[0] / G.k, p[1] / G.k]);
  return q;
}
// La photo d'origine redressée : le quadrilatère q (pixels de orig) devient un rectangle, avec une marge de 3 %
// autour pour ne rien perdre si un bord est un peu à côté. Les pixels hors photo prennent sa teinte moyenne.
export function warpCanvas(img, q, max) {
  const src = grow(q, 0.03),
    r = rectFor(src, max || PHOTO_MAX),
    H = homography(src, [
      [0, 0],
      [r.w, 0],
      [r.w, r.h],
      [0, r.h]
    ]),
    Hi = H && invert(H);
  if (!Hi) return null;
  const g = img.getContext('2d', { willReadFrequently: true }),
    d = g.getImageData(0, 0, img.width, img.height),
    m = meanColor(img),
    out = warp(d.data, img.width, img.height, 4, Hi, r.w, r.h, [m[0], m[1], m[2], 255]);
  const c = document.createElement('canvas');
  c.width = r.w;
  c.height = r.h;
  c.getContext('2d').putImageData(new ImageData(out, r.w, r.h), 0, 0);
  return c;
}
// Cadre ramené dans la photo, avec une taille minimale (fractions)
export function fitBox(s) {
  const x = clamp(s.x, 0, 1),
    y = clamp(s.y, 0, 1);
  return { x, y, w: clamp(s.w, MIN_SIDE, 1 - x), h: clamp(s.h, MIN_SIDE, 1 - y) };
}
