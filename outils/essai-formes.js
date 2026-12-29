/* global document */
/* Essai de lecture par comparaison de formes, partie exécutée dans la page (se sert des images préparées par
   essai-page.js). Les chiffres de la radiocommande sont proches de Roboto Condensed, police déjà chargée par l'appli :
   chaque caractère possible est dessiné, puis comparé à l'image à chaque place (corrélation normalisée, de -1 à 1).
   La suite de caractères qui ressemble le plus, dans l'ordre imposé par le format de la valeur, est retenue. */
const POLICE = "700 100px 'Roboto Condensed'";
const CHIFFRES = [...'0123456789'];
const HD = 28; // hauteur des chiffres dans l'image comparée
const SEUIL = 0.45; // ressemblance au-dessous de laquelle un caractère coûte au lieu de rapporter
const VIDE = 0.1; // coût d'un pixel laissé vide entre deux caractères

// Format d'une valeur : « # » un chiffre, « ? » rend le caractère qui précède facultatif
export const FORMATS = {
  msl: 'MSL##?#?#?m',
  coordonnees: "##°##.###'N,##°##.###'E",
  rng: 'RNG##?#?#?,#m',
  asl: '##?#?#?.#ASL',
  plat: '##?#?#?m',
  nacelle: '-?##°',
  cap: '###',
  hauteur: '##?#?,#'
};
function etats(format) {
  const e = [];
  for (const c of format)
    if (c === '?') e[e.length - 1].libre = true;
    else e.push({ jeu: c === '#' ? CHIFFRES : [c], libre: false });
  return e;
}

const formes = {};
export async function chargePolice() {
  await document.fonts.load(POLICE, '0123456789');
  return document.fonts.check(POLICE);
}
// Caractère dessiné à la taille où un chiffre fait HD x echelle pixels de haut, centré et ramené à une énergie de 1
function forme(c, echelle) {
  const cle = c + echelle;
  if (formes[cle]) return formes[cle];
  const px = (HD * echelle) / 0.711, // hauteur d'un chiffre de Roboto : 0,711 fois le corps
    cv = document.createElement('canvas'),
    g = cv.getContext('2d', { willReadFrequently: true }),
    police = POLICE.replace('100px', `${px}px`);
  g.font = police;
  cv.width = Math.max(3, Math.round(g.measureText(c).width));
  cv.height = Math.round(HD * echelle * 1.3);
  g.font = police;
  g.filter = 'blur(1px)';
  g.fillText(c, 0, Math.round(HD * echelle * 1.08));
  const d = g.getImageData(0, 0, cv.width, cv.height).data,
    a = Float32Array.from({ length: cv.width * cv.height }, (_, i) => d[i * 4 + 3]),
    moy = a.reduce((s, v) => s + v, 0) / a.length,
    norme = Math.hypot(...a.map((v) => v - moy));
  return (formes[cle] = { a: a.map((v) => (v - moy) / norme), w: cv.width, h: cv.height });
}
// Ressemblance de la forme f avec l'image I (W x H), ligne y0 au milieu de l'image et de pente donnée, à chaque abscisse
function compare(I, W, H, y0, pente, f) {
  const o = new Float32Array(W + 1).fill(-1),
    n = f.w * f.h;
  for (let x = 0; x + f.w <= W; x++) {
    const yl = Math.round(y0 + pente * (x + f.w / 2 - W / 2));
    if (yl < 0 || yl + f.h > H) continue;
    let m = 0,
      q = 0,
      p = 0;
    for (let y = 0; y < f.h; y++)
      for (let i = 0; i < f.w; i++) {
        const v = I[(yl + y) * W + x + i];
        m += v;
        q += v * v;
        p += v * f.a[y * f.w + i];
      }
    const e = q - (m * m) / n;
    if (e > 144 * n) o[x] = p / Math.sqrt(e); // sous 12 niveaux d'écart : fond uni, rien à comparer
  }
  return o;
}
/**
 * Lecture du canevas c (texte noir sur blanc, chiffres de HD pixels environ) selon format.
 * echelles : tailles essayées (fractions de HD) ; longue : ligne longue, dont la pente est cherchée aussi.
 * Retour : { txt, note : ressemblance moyenne, marge : plus petit écart d'un chiffre retenu avec le chiffre suivant à
 * la même place, x0, x1, cy : place dans c }, ou null.
 */
export function lisFormes(c, format, echelles, longue) {
  const W = c.width,
    H = c.height,
    d = c.getContext('2d').getImageData(0, 0, W, H).data,
    I = Float32Array.from({ length: W * H }, (_, i) => 255 - d[i * 4]),
    E = etats(format),
    jeu = [...new Set(E.flatMap((e) => e.jeu))];
  let best = null;
  const essai = (echelle, pente) => {
    for (let y0 = 0; y0 + Math.round(HD * echelle * 1.3) <= H; y0 += echelle > 0.7 ? 2 : 1) {
      const R = {};
      for (const j of jeu) {
        const f = forme(j, echelle);
        R[j] = { f, o: compare(I, W, H, y0, pente, f) };
      }
      // F[x] : meilleure note d'une lecture dont le dernier caractère finit en x, état après état
      let F = new Float32Array(W + 1).fill(0);
      const pas = [];
      E.forEach((e, i) => {
        const N = new Float32Array(W + 1).fill(-1e9),
          P = new Array(W + 1).fill(null);
        for (const j of e.jeu) {
          const { f, o } = R[j];
          for (let x = f.w; x <= W; x++) {
            const v = F[x - f.w] + (o[x - f.w] - SEUIL) * f.w;
            if (v > N[x]) {
              N[x] = v;
              P[x] = { j, x0: x - f.w };
            }
          }
        }
        if (e.libre)
          for (let x = 0; x <= W; x++)
            if (F[x] > N[x]) {
              N[x] = F[x];
              P[x] = { saut: true };
            }
        if (i < E.length - 1)
          for (let x = 1; x <= W; x++)
            if (N[x - 1] - VIDE > N[x]) {
              N[x] = N[x - 1] - VIDE;
              P[x] = { vide: true };
            }
        pas.push(P);
        F = N;
      });
      let fin = 0;
      for (let x = 1; x <= W; x++) if (F[x] > F[fin]) fin = x;
      if (best && F[fin] <= best.total) continue;
      const L = [];
      for (let i = E.length - 1, x = fin; i >= 0;) {
        const p = pas[i][x];
        if (!p) break;
        if (p.vide) x--;
        else {
          if (!p.saut) {
            const voisin = (t) => Math.max(...[-1, 0, 1].map((k) => R[t].o[p.x0 + k] ?? -1)),
              autres = E[i].jeu.filter((t) => t !== p.j);
            L.unshift({
              c: p.j,
              x: p.x0,
              n: R[p.j].o[p.x0],
              m: autres.length ? R[p.j].o[p.x0] - Math.max(...autres.map(voisin)) : 1
            });
            x = p.x0;
          }
          i--;
        }
      }
      best = { total: F[fin], L, fin, y0, echelle, pente };
    }
  };
  const tailles = echelles || [0.88, 0.94, 1, 1.06];
  if (longue) for (const p of [-0.045, -0.03, -0.015, 0.015, 0.03, 0.045]) essai(tailles[1], p);
  const pente = best ? best.pente : 0;
  for (const e of tailles) essai(e, longue ? pente : 0);
  if (longue && pente) essai(tailles[1], 0);
  if (!best || !best.L.length) return null;
  const n = best.L.map((l) => l.n);
  return {
    txt: best.L.map((l) => l.c).join(''),
    note: n.reduce((a, b) => a + b, 0) / n.length,
    marge: Math.min(...best.L.map((l) => l.m)),
    x0: best.L[0].x,
    x1: best.fin,
    cy: best.y0 + HD * best.echelle * 0.72
  };
}
export const HAUTEUR = HD;
