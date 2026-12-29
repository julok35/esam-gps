/* Traits clairs d'une incrustation sur une image vidéo (sans DOM, testé sous Node) : couleurs, préparations de l'image
   avant lecture, taches d'une couleur. Une image est { a : Float32Array, ligne par ligne, w, h }.

   Les préparations se rangent en familles, selon la façon d'effacer le fond : c'est l'accord entre familles qui compte
   dans le vote (situer/visee-calc.js). Deux couleurs d'une même famille se ressemblent trop pour se confirmer seules. */
import { boxBlur } from './enhance.js';

// Une couleur de la photo. white : la plus faible des trois (un trait blanc y reste clair, une couleur vive s'éteint) ;
// green : le vert des chiffres de la radiocommande, loin du rouge (à la différence d'un feuillage) et du bleu (à la
// différence d'un turquoise) ; lime : ce que le vert dépasse du rouge
export const CHANNELS = {
  gray: (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b,
  white: (r, g, b) => Math.min(r, g, b),
  g: (r, g) => g,
  b: (r, g, b) => b,
  green: (r, g, b) => Math.max(0, Math.min(g - r, 2 * (g - b))),
  lime: (r, g) => Math.max(0, g - r)
};
/** rgba : pixels d'un canevas -> image d'une seule couleur (nom dans CHANNELS). */
export function channel(rgba, w, h, name) {
  const f = CHANNELS[name],
    a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = f(rgba[i * 4], rgba[i * 4 + 1], rgba[i * 4 + 2]);
  return { a, w, h };
}

/** Valeur au-dessous de laquelle se trouve la part q de a. Au-delà de 20 000 valeurs, sur un échantillon régulier. */
export function centile(a, q) {
  const step = Math.max(1, Math.floor(a.length / 20000)),
    s = new Float32Array(Math.ceil(a.length / step));
  for (let i = 0; i < s.length; i++) s[i] = a[i * step];
  s.sort();
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
}
// Minimum (min) ou maximum sur un carré de rayon R, en deux passes
export function extreme(src, w, h, R, min) {
  const s = min ? 1 : -1,
    tmp = new Float32Array(w * h),
    out = new Float32Array(w * h);
  const pass = function (from, to, step, len, lines, lstep) {
    const file = new Int32Array(len + 1);
    for (let l = 0; l < lines; l++) {
      const o = l * lstep;
      let a = 0,
        z = 0;
      for (let q = 0; q < len + R; q++) {
        if (q < len) {
          const v = s * from[o + q * step];
          while (z > a && s * from[o + file[z - 1] * step] >= v) z--;
          file[z++] = q;
        }
        const c = q - R;
        if (c < 0) continue;
        while (file[a] < c - R) a++;
        to[o + c * step] = from[o + file[a] * step];
      }
    }
  };
  pass(src, tmp, 1, w, h, w);
  pass(tmp, out, w, h, w, 1);
  return out;
}
/** Ce qui est plus clair que son entourage et plus fin qu'un trait de chiffre (hd : hauteur des chiffres, en pixels). */
export function thin({ a, w, h }, hd) {
  const R = Math.max(2, Math.round(hd * 0.18)),
    bg = extreme(extreme(a, w, h, R, true), w, h, R, false);
  return a.map((v, i) => v - bg[i]);
}

/**
 * Image préparée, traits clairs sur fond sombre, de 0 à 255. kind, la famille :
 * - 'raw' : contraste étiré, rien d'autre ;
 * - 'flat' : écart à la moyenne du voisinage (comme enhance.flatten) ;
 * - 'lined' : comme 'flat', en gardant les clairs ; à comparer à des formes cernées de noir ;
 * - 'thin' : traits fins seuls, chacun ramené à la même force (un chiffre pâli par un reflet pèse autant que son voisin).
 */
export function prepare(img, kind, hd) {
  const { a, w, h } = img,
    o = new Float32Array(w * h),
    put = (i, v) => (o[i] = v < 0 ? 0 : v > 255 ? 255 : v);
  if (kind === 'thin') {
    const t = thin(img, hd),
      R = Math.round(hd * 0.6),
      top = boxBlur(extreme(t, w, h, R, false), w, h, R);
    for (let i = 0; i < o.length; i++) put(i, (t[i] * 270) / Math.max(25, top[i]));
  } else if (kind === 'flat' || kind === 'lined') {
    const bg = boxBlur(a, w, h, Math.round(hd * 0.7)),
      gain = kind === 'flat' ? 2.5 : 1.5;
    for (let i = 0; i < o.length; i++) put(i, 127 + (a[i] - bg[i]) * gain);
  } else {
    const lo = centile(a, 0.02),
      g = 255 / Math.max(20, centile(a, 0.98) - lo);
    for (let i = 0; i < o.length; i++) put(i, (a[i] - lo) * g);
  }
  return { a: o, w, h };
}

/** Taches d'un seul tenant au-dessus du seuil min : [{ x, y, w, h, n : pixels }]. Les poussières sont écartées. */
export function blobs({ a, w, h }, min) {
  const seen = new Uint8Array(w * h),
    stack = new Int32Array(w * h),
    out = [];
  for (let s = 0; s < a.length; s++) {
    if (seen[s] || a[s] < min) continue;
    let top = 0,
      n = 0,
      x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0;
    stack[top++] = s;
    seen[s] = 1;
    while (top) {
      const p = stack[--top],
        x = p % w,
        y = (p - x) / w;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < a.length && !seen[q] && a[q] >= min) {
          seen[q] = 1;
          stack[top++] = q;
        }
    }
    if (n > 12) out.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, n });
  }
  return out;
}
