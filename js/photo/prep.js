/* Image préparée pour la lecture : cadre agrandi, niveaux de gris étirés, contraste et netteté selon les réglages
   (enh), et zone lue montrée sous la photo pour la comparer au point. */
import { $ } from '../core/util.js';
import { toGray, stretchBounds, enhance, autoParams } from './enhance.js';
import { grayOf } from './image.js';

// enh : réglages de contraste (gain) et de netteté (null : choisie d'elle-même selon le flou de la zone) ;
// zone : la zone lue, agrandie et contrastée
let enh = { contrast: 1, sharp: null },
  zone = null;
export function getEnh() {
  return { contrast: enh.contrast, sharp: enh.sharp };
}
export function setEnh(e) {
  enh = { contrast: e.contrast || 1, sharp: e.sharp === undefined ? null : e.sharp };
}

// Image préparée pour la lecture : cadre (box) de l'image img, agrandi vers targetW pixels, niveaux de gris étirés,
// contraste et netteté selon enh (netteté choisie d'elle-même si enh.sharp est null : d'après le flou du cadre à sa
// taille réelle), pad : marge blanche autour du texte, shrink : réduction permise (lecture de toute la photo).
// Retour : { c : canevas, p : réglages appliqués }
export function prepared(img, box, targetW, pad, shrink) {
  const sx = Math.round(box.x * img.width),
    sy = Math.round(box.y * img.height),
    sw = Math.max(8, Math.round(box.w * img.width)),
    sh = Math.max(8, Math.round(box.h * img.height));
  const k = Math.max(shrink ? 0.1 : 1, Math.min(8, targetW / sw));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height),
    gray = toGray(d.data, c.width, c.height),
    b = stretchBounds(gray),
    p = { lo: b.lo, hi: b.hi, contrast: enh.contrast, sharp: enh.sharp };
  if (p.sharp === null) {
    const G = grayOf(img, box, 800);
    p.sharp = autoParams(G.g, G.w, G.h).sharp;
  }
  const out = enhance(gray, c.width, c.height, p, Math.max(2, Math.round(k * 1.5)));
  for (let i = 0; i < out.length; i++) d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = out[i];
  g.putImageData(d, 0, 0);
  if (!pad) return { c, p };
  const m = Math.round(c.height / 4),
    o = document.createElement('canvas');
  o.width = c.width + 2 * m;
  o.height = c.height + 2 * m;
  const go = o.getContext('2d');
  go.fillStyle = '#fff';
  go.fillRect(0, 0, o.width, o.height);
  go.drawImage(c, m, m);
  return { c: o, p };
}

// Zone lue pour l'œil : exactement le cadre lu, plus net (masque flou), contraste en S
function zoneImage(img, box) {
  const c = prepared(img, box, 1400, 0).c,
    W = c.width,
    H = c.height,
    g = c.getContext('2d'),
    d = g.getImageData(0, 0, W, H),
    p = d.data,
    gray = toGray(p, W, H),
    sharp = enhance(gray, W, H, { lo: 0, hi: 255, contrast: 1, sharp: 1.2 }, Math.max(2, Math.round(W / 300)));
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 / (1 + Math.exp(-(v - 128) / 30)));
  for (let i = 0; i < sharp.length; i++) p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = lut[sharp[i]];
  g.putImageData(d, 0, 0);
  return c;
}
export function readZone() {
  return zone;
}
// zone oubliée (nouvelle photo, texte effacé, autre point) ; le cadrage revient
export function clearZone() {
  zone = null;
  $('cropBox').classList.remove('read');
  $('zoneView').hidden = true;
}
export function showZone(z) {
  zone = z;
  const c = $('zoneCv');
  c.width = z.width;
  c.height = z.height;
  c.getContext('2d').drawImage(z, 0, 0);
  $('cropBox').hidden = false;
  $('cropBox').classList.add('read');
  $('zoneView').hidden = false;
}

// Zone lue affichée pour vérification (après une lecture du cadre box de img)
export function showZoneOf(img, box) {
  try {
    showZone(zoneImage(img, box));
  } catch (err) {
    console.error('Zone lue :', err);
  }
}
