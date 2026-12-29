/* global document */
/* Essai de lecture de l'écran vidéo de la radiocommande, partie exécutée dans la page (chargée par essai-photos.js).
   Se sert des modules de l'appli (js/photo/) et de son moteur Tesseract ; ce qui manque à l'appli est écrit ici.
   Rien ici ne connaît les valeurs justes : la comparaison se fait dans essai-photos.js.
   Repérage : les chiffres verts (vitesse, hauteur) se lisent seuls sur l'écart entre le vert et les autres couleurs ;
   ils donnent le sens de la photo, son inclinaison et son échelle. Les libellés blancs (MSL, RNG, ASL) sont ensuite
   cherchés dans une fenêtre large placée par rapport à eux, puis chaque valeur est lue plusieurs fois près de son
   libellé. */
import * as image from '../js/photo/image.js';
import * as reader from '../js/photo/reader.js';
import * as pipeline from '../js/photo/pipeline.js';
import { boxBlur } from '../js/photo/enhance.js';
import { skewAngle } from '../js/photo/skew.js';
import { parse } from '../js/core/parser.js';
import { inRegion } from '../js/core/geo.js';
import { FORMATS, HAUTEUR, chargePolice, lisFormes } from './essai-formes.js';

const OUT = { text: true, blocks: true };
const MOTEUR = 1; // moteur à part : les réglages posés ici ne touchent pas celui de la chaîne de l'appli (0)
const jamais = () => false;

// ---------- Image ----------
// Canaux : gris, blanc (la plus faible des trois couleurs : un trait blanc y reste clair, une couleur vive s'éteint),
// vert (ce que le vert dépasse des deux autres : les chiffres verts seuls), v et bleu (une couleur telle quelle)
const CANAUX = {
  gris: (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b,
  blanc: (r, g, b) => Math.min(r, g, b),
  vert: (r, g, b) => Math.max(0, g - Math.max(r, b)),
  gr: (r, g) => Math.max(0, g - r),
  v: (r, g) => g,
  bleu: (r, g, b) => b
};
// Cadre b (pixels de img) agrandi k fois, un seul canal : { a, w, h }. b.deg : cadre penché de deg degrés, redressé
function canal(img, b, k, nom) {
  const c = document.createElement('canvas'),
    f = CANAUX[nom];
  c.width = Math.max(8, Math.round(b.w * k));
  c.height = Math.max(8, Math.round(b.h * k));
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2);
  g.scale(k, k);
  g.rotate((-(b.deg || 0) * Math.PI) / 180);
  g.drawImage(img, -b.x - b.w / 2, -b.y - b.h / 2);
  const d = g.getImageData(0, 0, c.width, c.height).data,
    a = new Float32Array(c.width * c.height);
  for (let i = 0; i < a.length; i++) a[i] = f(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  return { a, w: c.width, h: c.height };
}
// Minimum (ou maximum) sur un carré de rayon R, en deux passes
function extreme(src, w, h, R, min) {
  const s = min ? 1 : -1,
    tmp = new Float32Array(w * h),
    out = new Float32Array(w * h);
  const passe = function (de, vers, pas, len, lignes, saut) {
    const file = new Int32Array(len + 1);
    for (let l = 0; l < lignes; l++) {
      const o = l * saut;
      let deb = 0,
        fin = 0;
      for (let q = 0; q < len + R; q++) {
        if (q < len) {
          const v = s * de[o + q * pas];
          while (fin > deb && s * de[o + file[fin - 1] * pas] >= v) fin--;
          file[fin++] = q;
        }
        const c = q - R;
        if (c < 0) continue;
        while (file[deb] < c - R) deb++;
        vers[o + c * pas] = de[o + file[deb] * pas];
      }
    }
  };
  passe(src, tmp, 1, w, h, w);
  passe(tmp, out, w, h, w, 1);
  return out;
}
function centile(a, q) {
  const s = Float32Array.from(a).sort();
  return s[Math.min(s.length - 1, Math.floor(s.length * q))];
}
// Ce qui est plus clair que son entourage et plus fin qu'un trait de chiffre (hd : hauteur des chiffres)
function traits(a, w, h, hd) {
  const R = Math.max(2, Math.round(hd * 0.18)),
    fond = extreme(extreme(a, w, h, R, true), w, h, R, false);
  return a.map((v, i) => v - fond[i]);
}
/**
 * Préparation du cadre b pour la lecture, texte clair rendu noir sur blanc. hd : hauteur visée des chiffres, h : leur
 * hauteur dans img. genre : 'brut' (étirement seul), 'traits' (voir traits : efface rochers et reflets), 'norme' (de même,
 * chaque trait ramené au même noir : un chiffre pâli par un reflet pèse autant que son voisin), 'egal' (fond égalisé, comme enhance.flatten, inversé).
 */
function prepare(img, b, h, nom, genre, hd) {
  const k = hd / h,
    { a, w, h: H } = canal(img, b, k, nom),
    o = new Uint8ClampedArray(w * H);
  if (genre === 'traits') {
    const t = traits(a, w, H, hd),
      g = 255 / Math.max(20, centile(t, 0.97));
    for (let i = 0; i < o.length; i++) o[i] = 255 - t[i] * g;
  } else if (genre === 'norme') {
    const t = traits(a, w, H, hd),
      haut = boxBlur(extreme(t, w, H, Math.round(hd * 0.6), false), w, H, Math.round(hd * 0.6));
    for (let i = 0; i < o.length; i++) o[i] = 255 - (t[i] * 270) / Math.max(25, haut[i]);
  } else if (genre === 'egal') {
    const fond = boxBlur(a, w, H, Math.round(hd * 0.7));
    for (let i = 0; i < o.length; i++) o[i] = 128 - (a[i] - fond[i]) * 2.5;
  } else {
    // 'vif' : photo entière, où les chiffres couvrent moins d'un centième des pixels
    const lo = genre === 'vif' ? 0 : centile(a, 0.02),
      g = 255 / Math.max(genre === 'vif' ? 60 : 20, centile(a, genre === 'vif' ? 0.998 : 0.98) - lo);
    for (let i = 0; i < o.length; i++) o[i] = 255 - (a[i] - lo) * g;
  }
  const c = document.createElement('canvas');
  c.width = w;
  c.height = H;
  const x = c.getContext('2d'),
    d = x.createImageData(w, H);
  for (let i = 0; i < o.length; i++) {
    d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = o[i];
    d.data[i * 4 + 3] = 255;
  }
  x.putImageData(d, 0, 0);
  return { c, k };
}

// ---------- Moteur ----------
// Lecture d'un canevas : { text, lines : [{ text, words : [{ text, conf, x, y, w, h }] }] }, boîtes en pixels de
// l'image d'origine (b : cadre lu, k : agrandissement). psm : mode de segmentation
async function lit(c, psm, b, k) {
  const w = await reader.getWorker(MOTEUR);
  await w.setParameters({ tessedit_pageseg_mode: psm });
  const r = await w.recognize(c, {}, OUT),
    lines = [];
  for (const bl of r.data.blocks || [])
    for (const pa of bl.paragraphs || [])
      for (const l of pa.lines || [])
        lines.push({
          text: l.text.trim(),
          words: (l.words || []).map((m) => ({
            text: m.text,
            conf: m.confidence,
            x: b.x + m.bbox.x0 / k,
            y: b.y + m.bbox.y0 / k,
            w: (m.bbox.x1 - m.bbox.x0) / k,
            h: (m.bbox.y1 - m.bbox.y0) / k
          }))
        });
  return { text: (r.data.text || '').trim().replace(/\s+/g, ' '), lines };
}
const mots = (r) => r.lines.flatMap((l) => l.words);

// ---------- Sens de la photo ----------
// Les gros chiffres verts (vitesse, hauteur : « 00,0 », « 656,5 ») ne se lisent que dans le bon sens. La photo est lue
// dans ses quatre sens sur le seul canal vert, à taille réduite. Retour : { sens (degrés à appliquer), notes, ms }
async function trouveSens(orig) {
  const t0 = performance.now(),
    notes = [];
  for (const sens of [0, 90, 180, 270]) {
    const im = image.rotateCanvas(orig, sens),
      b = { x: 0, y: 0, w: im.width, h: im.height },
      k = Math.min(1, 1500 / Math.max(im.width, im.height)),
      p = prepare(im, b, 1, 'vert', 'vif', k),
      gros = mots(await lit(p.c, '11', b, k)).filter((m) => /^\d{1,3}[.,]\d$/.test(m.text) && m.conf > 50);
    notes.push({ sens, note: Math.round(gros.reduce((s, m) => s + m.conf, 0)) });
  }
  const s = notes.slice().sort((a, b) => b.note - a.note);
  return { sens: s[0].note > 0 ? s[0].sens : null, notes, ms: performance.now() - t0 };
}

// ---------- Repères verts ----------
// Taches d'un canal au-dessus d'un seuil : [{ x, y, w, h, n }] en pixels de img
function taches(img, k, nom) {
  const { a, w, h } = canal(img, { x: 0, y: 0, w: img.width, h: img.height }, k, nom),
    seuil = Math.max(30, centile(a, 0.998) * 0.5),
    vu = new Uint8Array(w * h),
    res = [];
  for (let s = 0; s < a.length; s++) {
    if (vu[s] || a[s] < seuil) continue;
    const pile = [s];
    let n = 0,
      x0 = w,
      x1 = 0,
      y0 = h,
      y1 = 0;
    vu[s] = 1;
    while (pile.length) {
      const p = pile.pop(),
        x = p % w,
        y = (p - x) / w;
      n++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p - w, p + w])
        if (q >= 0 && q < a.length && !vu[q] && a[q] >= seuil) {
          vu[q] = 1;
          pile.push(q);
        }
    }
    if (n > 12) res.push({ x: x0 / k, y: y0 / k, w: (x1 - x0 + 1) / k, h: (y1 - y0 + 1) / k, n });
  }
  return res;
}
// Groupes de gros chiffres : taches de même hauteur, sur une même ligne, serrées. Les deux groupes les plus hauts qui
// se font face sont la vitesse (à gauche) et la hauteur (à droite). Retour : { a, b } (boîtes) ou null
function reperes(img) {
  const k = Math.min(1.5, 1800 / Math.max(img.width, img.height)),
    T = taches(img, k, 'vert').filter((t) => t.h > 14 && t.h < img.height / 8 && t.h > 0.9 * (t.w / 4));
  const groupes = [];
  for (const t of T.sort((p, q) => p.x - q.x)) {
    const g = groupes.find(
      (u) =>
        Math.abs(u.h - t.h) < 0.3 * u.h && t.x - (u.x + u.w) < 0.6 * u.h && Math.abs(t.y + t.h / 2 - u.cy) < 0.35 * u.h
    );
    if (g) {
      g.w = Math.max(g.x + g.w, t.x + t.w) - g.x;
      g.cy = t.y + t.h / 2;
      g.bas.push(t);
      g.h = Math.max(g.h, t.h);
    } else groupes.push({ x: t.x, w: t.w, h: t.h, cy: t.y + t.h / 2, bas: [t] });
  }
  let best = null;
  for (const a of groupes)
    for (const b of groupes) {
      const h = Math.max(a.h, b.h),
        D = b.x + b.w / 2 - (a.x + a.w / 2);
      if (D < 6 * h || D > 20 * h || Math.abs(a.h - b.h) > 0.3 * h) continue;
      if (a.w < 1.3 * h || b.w < 1.3 * h || a.w > 5 * h || b.w > 5 * h) continue;
      if (!best || h > best.h) best = { a, b, h, D };
    }
  if (!best) return null;
  const boite = (g) => {
    const y0 = Math.min(...g.bas.map((t) => t.y)),
      y1 = Math.max(...g.bas.map((t) => t.y + t.h));
    return { x: g.x, y: y0, w: g.w, h: y1 - y0, cx: g.x + g.w / 2, cy: (g.bas[0].y * 2 + g.bas[0].h) / 2 };
  };
  return { a: boite(best.a), b: boite(best.b), h: best.h };
}

// ---------- Valeurs ----------
// Fenêtre de recherche de chaque valeur : [x0, x1, y0, y1], origine au milieu de la vitesse, unité : l'écart entre
// vitesse et hauteur. RELEVÉES SUR UNE SEULE PHOTO, volontairement larges : à revoir avec d'autres.
// lib : le libellé à trouver ; cadre(boîte du libellé, h) : le cadre à lire autour ; sens : lecture -> valeur, ou null.
const NACELLE = /^[^\w+—-]{0,3}([-+—]?)(\d{2})[°"*'’]\W{0,3}$/;
const nb = (m) => (m ? `${+m[1]}.${m[2]}` : null);
const VALEURS = {
  msl: {
    fen: [-1.7, -0.45, -0.75, -0.15],
    mot: 'MSL',
    lib: /M[S5]L/i,
    cadre: (m, h) => ({ x: m.x - 0.5 * h, y: m.cy - 0.95 * h, w: 9 * h, h: 1.9 * h }),
    sens: (t) => ((m) => (m ? String(+m[1]) : null))(/M[S5]L[\s.:-]{0,2}(\d{1,4})[\s.-]{0,2}m/i.exec(t))
  },
  coordonnees: {
    fen: [-1.7, -0.45, -0.75, -0.15],
    mot: 'MSL',
    lib: /M[S5]L/i, // la ligne juste sous MSL, dans le même cadre
    cadre: (m, h) => ({ x: m.x - 0.6 * h, y: m.cy + 0.9 * h, w: 17 * h, h: 2.1 * h }),
    sens(t) {
      const p = parse(t);
      return p.ok && inRegion(p.best.lat, p.best.lon) ? `${p.best.lat.toFixed(6)}, ${p.best.lon.toFixed(6)}` : null;
    }
  },
  rng: {
    fen: [0.3, 1.3, -1.25, -0.45],
    mot: 'RNG',
    lib: /RNG/i,
    cadre: (m, h) => ({ x: m.x - 0.4 * h, y: m.cy - 0.95 * h, w: 10.5 * h, h: 1.9 * h }),
    sens: (t) => nb(/R?NG[\s.]{0,2}(\d{1,4})\s?[.,]\s?(\d)[\s.]{0,2}m/i.exec(t))
  },
  asl: {
    fen: [0.7, 1.4, 0.03, 0.26],
    mot: 'ASL',
    lib: /A[S5]L/i,
    cadre: (m, h) => ({ x: m.x + m.w - 8 * h, y: m.cy - 0.95 * h, w: 8.4 * h, h: 1.9 * h }),
    sens: (t) => nb(/(?:^|\s)[^\w\s]?(\d{1,4})\s?[.,:]\s?(\d)[\s.:]{0,2}A[S5]L/i.exec(t))
  },
  plat: {
    fen: [0.6, 0.96, -0.36, -0.18],
    // sans libellé : l'endroit de la fenêtre où l'encre se concentre sur la taille de « 34m »
    large: 2.9,
    cadre: (m, h) => ({ x: m.cx - 2.2 * h, y: m.cy - 0.95 * h, w: 4.4 * h, h: 1.9 * h }),
    sens: (t) => ((m) => (m ? String(+m[1]) : null))(/^\W{0,3}(\d{1,4})\s?m\W{0,3}$/.exec(t))
  },
  nacelle: {
    fen: [-0.35, 0.24, -0.22, -0.05],
    mot: '-##°',
    lib: /\d{2}[°"*'’%]/,
    cadre: (m, h) => ({ x: m.x + m.w - 5 * h, y: m.cy - 0.95 * h, w: 5.3 * h, h: 1.9 * h }),
    groupe: true,
    sens: (t) => ((m) => (m ? String(+m[2]) : null))(NACELLE.exec(t)),
    signe: (t) => ((m) => m && (m[1] === '-' || m[1] === '—' ? '-' : '+'))(NACELLE.exec(t))
  },
  cap: {
    fen: [0.36, 0.64, -0.44, -0.27],
    vert: true,
    sens: (t) => ((m) => (m && +m[1] <= 360 ? String(+m[1]) : null))(/^\W{0,2}(\d{3})\W{0,2}$/.exec(t))
  },
  hauteur: {
    fen: null, // le groupe de droite des repères verts
    vert: true,
    sens: (t) => nb(/^\W{0,2}(\d{1,3})[.,](\d)\W{0,2}$/.exec(t))
  }
};
// Préparations de lecture : [canal, genre, hauteur visée des chiffres, variante]. Trois familles (genre) : deux
// lectures d'une même famille se ressemblent, c'est l'accord entre familles qui compte. Variante : cadre un peu plus
// serré, et redressé de la petite pente mesurée sur la ligne elle-même (perspective)
const BLANC = ['traits', 'norme', 'egal'].flatMap((genre) =>
  ['gris', 'blanc', 'v', 'bleu'].map((c, i) => [c, genre, 38, i % 2 === 1])
);
const VERT = [
  ['vert', 'brut', 25],
  ['vert', 'brut', 32],
  ['vert', 'brut', 45],
  ['gr', 'brut', 32],
  ['gr', 'brut', 45],
  ['vert', 'egal', 32],
  ['vert', 'egal', 45],
  ['gr', 'egal', 38],
  ['vert', 'traits', 32],
  ['gr', 'traits', 45],
  ['gris', 'egal', 38],
  ['v', 'brut', 38]
];
const CHERCHE = [
  ['gris', 'traits', 40],
  ['blanc', 'traits', 34],
  ['blanc', 'egal', 40],
  ['gris', 'egal', 34]
];
// Lecture par comparaison de formes (essai-formes.js), même vote : [canal, genre, variante]
const F_BLANC = [
  ['gris', 'norme'],
  ['gris', 'egal'],
  ['blanc', 'traits'],
  ['v', 'norme', true],
  ['bleu', 'egal', true],
  ['v', 'traits', true]
];
const F_VERT = [
  ['vert', 'brut'],
  ['gr', 'brut'],
  ['vert', 'egal'],
  ['gr', 'egal'],
  ['vert', 'traits'],
  ['gr', 'traits']
];
const NOTE_MIN = 0.6; // ressemblance moyenne au-dessous de laquelle rien n'est lu
// Hauteur réelle des chiffres par rapport à celle estimée (h, ou les gros chiffres virgule comprise)
const TAILLE = { hauteur: 0.9, cap: 1.12, plat: 1.1 };
function litFormes(img, nom, b, serre, hv, V) {
  const t0 = performance.now(),
    lus = (V.vert ? F_VERT : F_BLANC).map(([c, genre, variante]) => {
      const p = prepare(img, variante ? serre : b, hv * (TAILLE[nom] || 1), c, genre, HAUTEUR),
        l = lisFormes(p.c, FORMATS[nom], null, nom === 'coordonnees');
      return {
        prep: `${c} ${genre}`,
        txt: l ? `${l.txt} (${l.note.toFixed(2)}, écart ${l.marge.toFixed(2)})` : '',
        brut: l && l.note >= NOTE_MIN ? l.txt : ''
      };
    });
  for (const l of lus) l.val = V.sens(l.brut);
  return { ...vote(lus), ms: Math.round(performance.now() - t0), lus };
}
// Libellé (ou valeur sans libellé) cherché par ses formes dans sa fenêtre, à demi-taille
function placeFormes(img, fen, h, mot) {
  const p = prepare(img, fen, h, 'gris', 'norme', HAUTEUR / 2),
    l = lisFormes(p.c, mot, [0.45, 0.5, 0.55]);
  if (!l || l.note < NOTE_MIN) return null;
  const x = fen.x + l.x0 / p.k,
    w = (l.x1 - l.x0) / p.k;
  return { x, w, cx: x + w / 2, cy: fen.y + l.cy / p.k, note: l.note };
}
// Libellé cherché dans sa fenêtre : la boîte la plus souvent trouvée. Retour : { x, y, w, h, cx, cy, n (passes) } ou null
async function trouve(img, fen, h, lib, cache) {
  const cle = JSON.stringify(fen);
  cache[cle] = cache[cle] || {};
  const vus = [];
  let i = 0;
  for (const [nom, genre, hd] of CHERCHE) {
    if (!cache[cle][i]) {
      const p = prepare(img, fen, h, nom, genre, hd);
      cache[cle][i] = await lit(p.c, '11', fen, p.k);
    }
    for (const m of mots(cache[cle][i])) {
      const t = lib.exec(m.text);
      if (!t || m.h > 3 * h) continue;
      // le libellé collé à sa valeur (« RNG74,1 ») : sa part de la boîte du mot
      const pas = m.w / m.text.length,
        x = m.x + t.index * pas,
        w = t[0].length * pas;
      vus.push({ x, y: m.y, w, h: m.h, cx: x + w / 2, cy: m.y + m.h / 2, passe: i });
    }
    i++;
  }
  let best = null;
  for (const v of vus) {
    const amis = vus.filter((u) => Math.abs(u.cx - v.cx) < 1.5 * h && Math.abs(u.cy - v.cy) < 0.8 * h),
      n = new Set(amis.map((u) => u.passe)).size,
      med = (c) => amis.map((u) => u[c]).sort((a, b) => a - b)[amis.length >> 1];
    if (!best || n > best.n) best = { x: med('x'), w: med('w'), cx: med('cx'), cy: med('cy'), n };
  }
  if (!best) return null;
  // hauteur de la ligne reprise sur l'image : les boîtes du moteur débordent souvent sur le fond
  const z = { x: best.x, y: best.cy - 1.4 * h, w: best.w, h: 2.8 * h };
  return { ...best, cy: encre(img, z, best.w, h, h).cy };
}
/**
 * Place, dans la zone z de img, du rectangle l x ht où l'encre (traits clairs et fins) se concentre le plus par
 * rapport à une bordure autour de lui. h : hauteur des petits chiffres, nom : canal (gris par défaut). Retour : { cx, cy } en pixels de img
 */
function encre(img, z, l, ht, h, nom) {
  const k = 16 / h,
    { a, w, h: H } = canal(img, z, k, nom || 'gris'),
    t = traits(a, w, H, 16),
    haut = Math.max(20, centile(t, 0.97)),
    S = new Float64Array((w + 1) * (H + 1));
  for (let y = 0; y < H; y++)
    for (let x = 0; x < w; x++)
      S[(y + 1) * (w + 1) + x + 1] =
        Math.min(1, t[y * w + x] / haut) + S[y * (w + 1) + x + 1] + S[(y + 1) * (w + 1) + x] - S[y * (w + 1) + x];
  const som = (x0, y0, x1, y1) => {
    const X0 = Math.max(0, x0),
      Y0 = Math.max(0, y0),
      X1 = Math.min(w, x1),
      Y1 = Math.min(H, y1);
    return S[Y1 * (w + 1) + X1] - S[Y0 * (w + 1) + X1] - S[Y1 * (w + 1) + X0] + S[Y0 * (w + 1) + X0];
  };
  const L = Math.min(w, Math.round(l * k)),
    A = Math.min(H, Math.round(ht * k)),
    m = 5;
  let best = null;
  for (let y = 0; y + A <= H; y++)
    for (let x = 0; x + L <= w; x++) {
      const dans = som(x, y, x + L, y + A),
        autour = som(x - m, y - m, x + L + m, y + A + m) - dans,
        note = dans / (L * A) - (1.5 * autour) / ((L + 2 * m) * (A + 2 * m) - L * A);
      if (!best || note > best.note) best = { note, x, y };
    }
  return { cx: z.x + (best.x + L / 2) / k, cy: z.y + (best.y + A / 2) / k, note: best.note };
}
// Vote : la règle de reader.firm (3 lectures d'accord au moins, 2 de plus que la suivante)
function vote(lus) {
  const par = {};
  for (const l of lus)
    if (l.val !== null) {
      par[l.val] = par[l.val] || { val: l.val, n: 0, genres: new Set() };
      par[l.val].n++;
      par[l.val].genres.add(l.prep.split(' ')[1]);
    }
  const s = Object.values(par).sort((a, b) => b.n - a.n);
  return {
    val: s[0] ? s[0].val : null,
    n: s[0] ? s[0].n : 0,
    familles: s[0] ? s[0].genres.size : 0,
    total: lus.length,
    sur: !!s[0] && s[0].n >= 3 && (!s[1] || s[1].n <= s[0].n - 2),
    autres: s.slice(1).map((o) => ({ val: o.val, n: o.n }))
  };
}

// Cadre b dont la gauche est ramenée au bord du dernier groupe de caractères (blanc de 0,35 h au moins avant lui) :
// la flèche qui précède l'inclinaison de la nacelle se lit sinon comme un 1 (« 163° »)
function dernierGroupe(img, b, h) {
  const k = 20 / h,
    { a, w, h: H } = canal(img, b, k, 'gris'),
    t = traits(a, w, H, 20),
    fort = Math.max(20, centile(t, 0.97)) * 0.6,
    encreCol = (x) => {
      let n = 0;
      for (let y = Math.round(H * 0.25); y < H * 0.75; y++) if (t[y * w + x] > fort) n++;
      return n >= 2;
    };
  let x = w - Math.round(1.6 * 20),
    vide = 0;
  while (x > 0 && vide < 7) vide = encreCol(x--) ? 0 : vide + 1;
  const gauche = Math.max(0, (x + vide - 5) / k);
  return { ...b, x: b.x + gauche, w: b.w - gauche };
}
// Petite pente de la ligne dans le cadre b (degrés), mesurée sur ses traits seuls ; 0 si elle n'est pas nette
function pente(img, b, h) {
  const { a, w, h: H } = canal(img, b, 30 / h, 'gris'),
    s = skewAngle(
      Uint8Array.from(traits(a, w, H, 30), (v) => Math.min(255, v * 2)),
      w,
      H,
      4
    );
  return s.gain >= 1.5 ? s.deg : 0;
}

// Toutes les valeurs de l'écran vidéo, photo remise dans le bon sens
async function lisVideo(droite, images) {
  const t0 = performance.now();
  let img = droite,
    r = reperes(img);
  if (!r) return { echec: 'repères verts (vitesse et hauteur) non trouvés', ms: performance.now() - t0 };
  const penche = (Math.atan2(r.b.cy - r.a.cy, r.b.cx - r.a.cx) * 180) / Math.PI;
  if (Math.abs(penche) >= 0.3) {
    img = image.rotateCanvas(droite, -penche);
    r = reperes(img) || r;
  }
  const D = r.b.cx - r.a.cx,
    h = 0.42 * r.h, // petits chiffres : 0,42 fois les gros
    cache = {},
    temps = { reperes: performance.now() - t0, libelles: 0, tesseract: 0, formes: 0 },
    valeurs = {};
  for (const [nom, V] of Object.entries(VALEURS)) {
    const t1 = performance.now();
    let b,
      lib = null,
      place = null,
      hv = h;
    const fen = V.fen && {
      x: r.a.cx + V.fen[0] * D,
      y: r.a.cy + V.fen[2] * D,
      w: (V.fen[1] - V.fen[0]) * D,
      h: (V.fen[3] - V.fen[2]) * D
    };
    if (nom === 'hauteur') {
      hv = r.h;
      b = { x: r.b.x - 0.25 * hv, y: r.b.y - 0.3 * hv, w: r.b.w + 0.45 * hv, h: r.b.h + 0.6 * hv };
    } else if (V.vert) {
      const e = encre(img, fen, 2.4 * h, 1.25 * h, h, 'vert');
      b = { x: e.cx - 2 * h, y: e.cy - 1.1 * h, w: 4 * h, h: 2.2 * h };
    } else {
      if (V.large) lib = encre(img, fen, V.large * h, 1.15 * h, h);
      else {
        lib = await trouve(img, fen, h, V.lib, cache);
        const t2 = performance.now(),
          f = placeFormes(img, fen, h, V.mot);
        place = f && {
          note: Math.round(f.note * 100) / 100,
          ecart: lib && Math.round(Math.hypot(f.x + f.w - lib.x - lib.w, f.cy - lib.cy)),
          ms: Math.round(performance.now() - t2)
        };
        lib = lib || f; // libellé que Tesseract n'a pas vu : la place donnée par les formes
      }
      b = lib && V.cadre(lib, h);
      if (b && V.groupe) b = dernierGroupe(img, b, h);
    }
    temps.libelles += performance.now() - t1;
    if (!b) {
      valeurs[nom] = { ...vote([]), libelle: 0, lus: [] };
      continue;
    }
    const t3 = performance.now(),
      lus = [],
      serre = V.vert ? b : { ...b, deg: pente(img, b, h), y: b.y + b.h * 0.07, h: b.h * 0.86 };
    for (const [c, genre, hd, variante] of V.vert ? VERT : BLANC) {
      const p = prepare(img, variante ? serre : b, hv, c, genre, hd),
        t = (await lit(p.c, '7', b, p.k)).text;
      lus.push({ prep: `${c} ${genre} ${hd}`, txt: t, val: V.sens(t) });
      if (images) images[`${nom}-${c}-${genre}-${hd}`] = p.c.toDataURL('image/png');
    }
    valeurs[nom] = {
      ...vote(lus),
      libelle: V.lib ? lib.n || 0 : null,
      place,
      px: Math.round(hv),
      boite: [b.x, b.y, b.w, b.h].map(Math.round),
      lus
    };
    temps.tesseract += performance.now() - t3;
    const f = (valeurs[nom].formes = litFormes(img, nom, b, serre, hv, V));
    temps.formes += f.ms;
    // signe compté à part : un moins perdu donne une valeur juste au chiffre près et fausse
    if (V.signe) valeurs.signe = { ...vote(lus.map((l) => ({ ...l, val: V.signe(l.txt) }))), px: Math.round(hv) };
    if (V.signe) valeurs.signe.formes = vote(f.lus.map((l) => ({ ...l, val: V.signe(l.brut) })));
  }
  const ms = performance.now() - t0;
  // hors du temps compté : les coordonnées lues par l'appli (reader.readBox) dans le cadre trouvé sous MSL
  let chaine = null;
  const c = valeurs.coordonnees;
  if (c.boite) {
    const [x, y, w, hb] = c.boite,
      res = await reader.readBox(
        img,
        image.fitBox({ x: x / img.width, y: y / img.height, w: w / img.width, h: hb / img.height }),
        () => {},
        jamais,
        0
      );
    chaine = resume(res);
  }
  if (images) images.redressee = img.toDataURL('image/png');
  return { penche: Math.round(penche * 10) / 10, valeurs, chaine, temps, ms, msChaine: performance.now() - t0 - ms };
}

// ---------- Chaîne de l'appli ----------
function resume(res) {
  if (!res || res.none || !res.p.ok) return { point: null, total: res ? res.total : 0 };
  const t = pipeline.trust(res);
  return {
    point: `${res.p.best.lat.toFixed(6)}, ${res.p.best.lon.toFixed(6)}`,
    n: res.p.agree ? res.p.agree.n : 0,
    total: res.total,
    pct: t.t.pct,
    fiable: t.t.level === 'ok'
  };
}
// pipeline.readPhoto telle quelle, et le texte brut des vues pleine image de reader (pour y chercher les libellés)
async function lisChaine(droite) {
  const t0 = performance.now(),
    r = await pipeline.readPhoto(droite, { wi: 0 }),
    ms = performance.now() - t0,
    vues = [];
  for (const v of reader.zoneViews(droite))
    vues.push((await reader.recognizeFull(droite, jamais, 0, v)).text.replace(/\s+/g, ' '));
  return { ...resume(r.res), zone: r.found, ms, vues };
}

// ---------- Photo abîmée à la main ----------
function abime(img, quoi) {
  if (quoi === 'penchee') return image.rotateCanvas(img, 5);
  if (quoi === 'reduite') return image.rotateCanvas(img, 0, 0.75);
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d');
  if (quoi === 'floue') g.filter = 'blur(1px)';
  g.drawImage(img, 0, 0);
  if (quoi === 'reflet') {
    const d = g.createLinearGradient(0, 0, c.width, c.height);
    d.addColorStop(0, 'rgba(255,255,255,0.5)');
    d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d;
    g.fillRect(0, 0, c.width, c.height);
  }
  return c;
}

/** Une photo (adresse url) lue de bout en bout. o : { abime, images : garder les découpes, chaine : lire aussi par la
 * chaîne de l'appli }. */
export async function lisPhoto(url, o) {
  const blob = await (await fetch(url)).blob();
  // moteurs chargés avant de compter le temps
  await reader.getWorker(0);
  await reader.getWorker(MOTEUR);
  if (!(await chargePolice())) throw new Error('police Roboto Condensed non chargée');
  const t0 = performance.now();
  let img = await image.loadCanvas(blob);
  if (o.abime) img = abime(img, o.abime);
  const images = o.images ? {} : null,
    s = await trouveSens(img),
    droite = s.sens ? image.rotateCanvas(img, s.sens) : img,
    video =
      s.sens === null ? { echec: 'aucun gros chiffre vert lu : pas un écran vidéo' } : await lisVideo(droite, images),
    ms = performance.now() - t0 - (video.valeurs ? video.msChaine : 0),
    chaine = o.chaine ? await lisChaine(droite) : null;
  return { taille: [img.width, img.height], sens: s, video, chaine, ms, images };
}
