/* Écran vidéo de la radiocommande, formes des caractères : dessinées dans la police de l'appli DJI, au gré des tailles
   demandées, et gardées. Se sert du canevas ; la comparaison avec l'image est dans glyphs.js. */
import { CELL, TOP, toGlyph } from './glyphs.js';
import { shapeKey } from './hud-forms.js';

const FONT = "'Roboto Condensed'",
  CAP = 0.711, // hauteur d'un chiffre ou d'une capitale, en corps de police
  shapes = new Map();
/** Police des formes chargée ? Sans elle, le navigateur dessinerait dans une autre, sans le dire. */
export async function loadFont() {
  try {
    const faces = await document.fonts.load(`700 40px ${FONT}`, '0123456789');
    return faces.length > 0 && faces.every((f) => f.status === 'loaded');
  } catch (e) {
    return false;
  }
}
// Forme d'un caractère ou d'un libellé entier, chiffres de px pixels de haut ; lined : cerné de noir sur fond clair, comme
// l'incrustation paraît sur de la neige ou une image infrarouge claire
export function glyphOf(text, px, lined) {
  const key = shapeKey(text, px, lined);
  if (shapes.has(key)) return shapes.get(key);
  const c = document.createElement('canvas'),
    g = c.getContext('2d', { willReadFrequently: true }),
    font = `700 ${px / CAP}px ${FONT}`;
  g.font = font;
  c.width = Math.max(3, Math.round(g.measureText(text).width));
  c.height = Math.round(px * CELL);
  g.font = font;
  if (lined) {
    g.fillStyle = '#aaa';
    g.fillRect(0, 0, c.width, c.height);
    g.lineWidth = 0.22 * px;
    g.lineJoin = 'round';
    g.strokeText(text, 0, px * (1 + TOP));
    g.fillStyle = '#fff';
  }
  g.fillText(text, 0, px * (1 + TOP));
  const d = g.getImageData(0, 0, c.width, c.height).data,
    a = new Float32Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = lined ? d[i * 4] : d[i * 4 + 3];
  const f = toGlyph(a, c.width, c.height, Math.round(px / 11));
  shapes.set(key, f);
  return f;
}
/** Formes d'une préparation de l'image [couleur, famille] : (texte, hauteur) -> forme. */
export const glyphs = ([, kind]) => (kind === 'lined' ? (t, px) => glyphOf(t, px, true) : glyphOf);
