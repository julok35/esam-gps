/* Lecture par comparaison de formes (sans DOM, testé sous Node). Chaque caractère possible, dessiné d'avance dans la
   police de l'écran (dessin : hud-find.js), est comparé à l'image à chaque place : ressemblance de -1 à 1 (corrélation
   normalisée). La suite de caractères la plus ressemblante, dans l'ordre imposé par le format de la valeur, est retenue.

   Une ressemblance élevée ne prouve rien : sur une photo floue, un chiffre voisin ressemble presque autant. Chaque
   lecture porte donc de quoi en douter : l'écart avec le chiffre suivant, et le chiffre peut-être oublié au bord. Les
   préparations de l'image se confirment ensuite chiffre par chiffre (confirm), puis votent (situer/visee-calc.js). */

export const GH = 28; // hauteur des chiffres, en pixels, dans l'image lue
export const CELL = 1.3; // hauteur d'une forme, en hauteurs de chiffre (la virgule descend sous la ligne)
export const TOP = 0.08; // place du haut du chiffre dans sa forme (même unité)
const DIGITS = [...'0123456789'],
  KEEP = 0.45, // ressemblance au-dessous de laquelle un caractère coûte au lieu de rapporter
  VOID = 0.1, // coût d'un pixel laissé vide entre deux caractères
  TIGHT = 0.2, // blanc admis entre deux caractères, et là où le format met une espace (hauteurs de chiffre)
  SPACE = 0.65,
  POINT = 0.08, // autour d'une virgule ou d'un point : « 3311 » n'est pas « 33.1 »
  FORCE = 0.5, // force d'un chiffre par rapport aux autres : en dessous, c'est du fond
  FLAT = 144; // écart de gris (au carré) sous lequel le fond est uni : rien à comparer

/**
 * Format d'une valeur : « # » un chiffre, « [.,] » un caractère parmi (« [0123] » un chiffre parmi), « ? » rend facultatif celui qui précède, une
 * espace admet un blanc avant le suivant. Retour : [{ set, opt, gap }]
 */
export function parseFormat(text) {
  const out = [];
  let gap = TIGHT;
  for (const [t] of text.matchAll(/\[[^\]]+\]|./g)) {
    if (t === '?') out[out.length - 1].opt = true;
    else if (t === ' ') gap = SPACE;
    else {
      const point = t === '[.,]';
      out.push({
        set: t === '#' ? DIGITS : t.length > 1 ? [...t.slice(1, -1)] : [t],
        opt: false,
        gap: point ? POINT : gap
      });
      gap = point ? POINT : TIGHT;
    }
  }
  return out;
}

/** Forme prête à comparer : alpha (dessin, w x h) lissé, centré, ramené à une énergie de 1. */
export function toGlyph(alpha, w, h, soft = 1) {
  let a = Float32Array.from(alpha);
  for (let n = 0; n < soft; n++) {
    const from = a,
      at = (x, y) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : from[y * w + x]);
    a = new Float32Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 0;
        for (let j = -1; j <= 1; j++)
          for (let i = -1; i <= 1; i++) v += at(x + i, y + j) * (2 - Math.abs(i)) * (2 - Math.abs(j));
        a[y * w + x] = v / 16;
      }
  }
  const sum = a.reduce((s, v) => s + v, 0);
  let e = 0;
  for (let i = 0; i < a.length; i++) {
    a[i] -= sum / a.length;
    e += a[i] * a[i];
  }
  e = Math.sqrt(e) || 1;
  for (let i = 0; i < a.length; i++) a[i] /= e;
  return { a, w, h };
}

/** Image munie de ses sommes cumulées (moyenne et énergie de tout cadre en quatre lectures). */
export function withSums({ a, w, h }) {
  const W = w + 1,
    S = new Float64Array(W * (h + 1)),
    Q = new Float64Array(W * (h + 1));
  for (let y = 0; y < h; y++) {
    let s = 0,
      q = 0;
    for (let x = 0; x < w; x++) {
      const v = a[y * w + x];
      s += v;
      q += v * v;
      S[(y + 1) * W + x + 1] = S[y * W + x + 1] + s;
      Q[(y + 1) * W + x + 1] = Q[y * W + x + 1] + q;
    }
  }
  return { a, w, h, S, Q };
}
// Première passe de match, à gros grains : l'image en sommes de carrés de GRAIN pixels de côté, la forme en moyennes des
// mêmes carrés, soit quatre fois moins de produits. Ce que ces carrés perdent est borné (inégalité de Cauchy-Schwarz) :
// au plus rest(forme) x rest(image) ; la moitié de cette borne (PART) n'est jamais dépassée au-dessus de EXACT, sur
// 1,5 million de places des photos de test. Quand la ressemblance ne peut donc pas atteindre EXACT, l'approchée suffit :
// si bas, un caractère ne compte dans aucune décision. Sinon, tout est refait pixel par pixel. BROAD : pixels d'une
// forme sous lesquels ses traits sont trop fins pour y gagner
const GRAIN = 2,
  EXACT = 0.35,
  PART = 0.5,
  BROAD = 400;
// Image à gros grains : a, somme du carré posé en (x, y) ; q, somme cumulée de leurs énergies, de carré en carré
function grains(im) {
  if (im.B) return im.B;
  const { w, h, S } = im,
    W = w + 1,
    a = new Float32Array(W * (h + 1)),
    P = W + GRAIN,
    q = new Float64Array(P * (h + 1 + GRAIN));
  for (let y = 0; y < h; y++) {
    const y1 = Math.min(h, y + GRAIN) * W;
    for (let x = 0; x < w; x++) {
      const x1 = Math.min(w, x + GRAIN),
        v = (a[y * W + x] = S[y1 + x1] - S[y1 + x] - S[y * W + x1] + S[y * W + x]),
        o = (y + GRAIN) * P + x + GRAIN;
      q[o] = (v * v) / (GRAIN * GRAIN) + q[o - GRAIN] + q[o - GRAIN * P] - q[o - GRAIN * P - GRAIN];
    }
  }
  return (im.B = { a, q, P });
}
function coarse(f) {
  if (f.c) return f.c;
  const w = Math.floor(f.w / GRAIN),
    h = Math.floor(f.h / GRAIN),
    a = new Float32Array(w * h);
  let kept = 0;
  for (let y = 0; y < h * GRAIN; y++)
    for (let x = 0; x < w * GRAIN; x++)
      a[Math.floor(y / GRAIN) * w + Math.floor(x / GRAIN)] += f.a[y * f.w + x] / (GRAIN * GRAIN);
  for (const v of a) kept += v * v * GRAIN * GRAIN;
  return (f.c = { a, w, h, rest: Math.sqrt(Math.max(0, 1 - kept)) });
}
/** Ressemblance de la forme f avec im (withSums) à chaque abscisse, haut de la forme en y0, ligne de pente slope, tous
 * les dx pixels ; approchée au-dessous de EXACT. */
export function match(im, y0, slope, f, dx = 1) {
  const { a, w, h, S, Q } = im,
    W = w + 1,
    n = f.w * f.h,
    c = n < BROAD ? null : coarse(f),
    B = c && grains(im),
    out = new Float32Array(w + 1).fill(-1);
  for (let x = 0; x + f.w <= w; x += dx) {
    const y = slope ? Math.round(y0 + slope * (x + f.w / 2 - w / 2)) : y0;
    if (y < 0 || y + f.h > h) continue;
    const t = y * W + x,
      b = (y + f.h) * W + x,
      m = S[b + f.w] - S[b] - S[t + f.w] + S[t],
      e = Q[b + f.w] - Q[b] - Q[t + f.w] + Q[t] - (m * m) / n;
    if (e < FLAT * n) continue;
    const r = Math.sqrt(e);
    let p = 0,
      lost = Infinity;
    if (c) {
      const g = c.a,
        A = B.a;
      for (let j = 0, k = 0, o = t; j < c.h; j++, o += GRAIN * W)
        for (let i = 0, q = o; i < c.w; i++, k++, q += GRAIN) p += A[q] * g[k];
      // énergie de l'image que les carrés gardent, moyenne retirée comme dans e
      const { q, P } = B,
        u = y * P + x,
        v = u + c.h * GRAIN * P,
        z = c.w * GRAIN,
        kept = q[v + z] - q[v] - q[u + z] + q[u] - (m * m) / n;
      lost = PART * c.rest * Math.sqrt(Math.max(0, e - kept));
    }
    if (p + lost > EXACT * r) {
      p = 0;
      for (let j = 0, k = 0; j < f.h; j++) {
        const o = (y + j) * w + x;
        for (let i = 0; i < f.w; i++, k++) p += a[o + i] * f.a[k];
      }
    }
    out[x] = p / r;
  }
  return out;
}

// Force d'une forme dans l'image d'origine base (withSums, sans préparation) : l'écart de gris de son trait
function force(base, x, y, f) {
  if (x < 0 || y < 0 || x + f.w > base.w || y + f.h > base.h) return 0;
  let p = 0;
  for (let j = 0, k = 0; j < f.h; j++)
    for (let i = 0, o = (y + j) * base.w + x; i < f.w; i++, k++) p += base.a[o + i] * f.a[k];
  return p / Math.sqrt(f.w * f.h);
}

// Meilleure suite de caractères sur une ligne donnée. R : { caractère : { f, o : ressemblances } }. Retour : { total,
// chars : [{ c, x, w, n : ressemblance, m : écart avec le meilleur autre chiffre à la même place }] }
function bestLine(W, states, R, unit) {
  let F = new Float32Array(W + 1); // F[x] : meilleure note d'une suite dont le dernier caractère finit en x
  const back = [];
  states.forEach((s, i) => {
    const N = new Float32Array(W + 1).fill(-1e9),
      from = new Int32Array(W + 1).fill(-1),
      who = new Array(W + 1).fill(null),
      gap = i ? Math.round(s.gap * unit) : 0,
      // meilleure arrivée avant une forme posée en x : fin du caractère précédent en x - k, k pixels vides
      A = new Float32Array(W + 1),
      end = new Int32Array(W + 1);
    for (let x = 0; x <= W; x++) {
      let b = -1e9;
      for (let k = 0; k <= gap && k <= x; k++) {
        const v = F[x - k] - VOID * k;
        if (v > b) {
          b = v;
          end[x] = x - k;
        }
      }
      A[x] = b;
    }
    for (const c of s.set) {
      const { f, o } = R[c];
      for (let x = f.w; x <= W; x++) {
        const v = A[x - f.w] + (o[x - f.w] - KEEP) * f.w;
        if (v > N[x]) {
          N[x] = v;
          who[x] = c;
          from[x] = end[x - f.w];
        }
      }
    }
    if (s.opt)
      for (let x = 0; x <= W; x++)
        if (F[x] > N[x]) {
          N[x] = F[x];
          who[x] = null;
          from[x] = x;
        }
    back.push({ who, from });
    F = N;
  });
  let fin = 0;
  for (let x = 1; x <= W; x++) if (F[x] > F[fin]) fin = x;
  return {
    total: F[fin],
    chars() {
      const out = [];
      for (let i = states.length - 1, x = fin; i >= 0; i--) {
        const c = back[i].who[x],
          p = back[i].from[x];
        if (p < 0) return [];
        if (c !== null) {
          const { f, o } = R[c],
            x0 = x - f.w,
            near = (t) => Math.max(...[-1, 0, 1].map((k) => R[t].o[x0 + k] ?? -1)),
            others = states[i].set.filter((t) => t !== c && DIGITS.includes(t) && DIGITS.includes(c));
          out.unshift({
            c,
            x: x0,
            w: f.w,
            n: o[x0],
            m: others.length ? o[x0] - Math.max(...others.map(near)) : 1
          });
        }
        x = p;
      }
      return out;
    }
  };
}

/**
 * Lecture de im (withSums ; traits clairs, chiffres de hd pixels environ) selon states (parseFormat).
 * o : { glyphOf(caractère, hauteur) : forme (toGlyph), hd (GH par défaut), scales : tailles essayées, slopes : pentes
 * essayées, y : [milieu attendu des chiffres, écart admis] (toute la hauteur sinon), step : pas en hauteur, base : la
 * même image sans préparation, pour mesurer la force des traits (s), bare : un libellé, sans chiffre à chercher }.
 * Retour : null ou { text, chars : [{ c, x, w, n : ressemblance, m : écart avec le meilleur autre chiffre permis, s : force rapportée
 * à celle des autres chiffres }], note : ressemblance moyenne, x0, x1, cy : place, scale, slope, edge : ressemblance du
 * meilleur chiffre collé à un bout de la suite sans en faire partie, et de force comparable }.
 */
export function readLine(im, states, o) {
  const hd = o.hd || GH,
    set = [...new Set([...states.flatMap((s) => s.set), ...(o.bare ? [] : DIGITS)])];
  let best = null;
  for (const scale of o.scales || [0.94, 1, 1.06]) {
    const u = hd * scale,
      G = Object.fromEntries(set.map((c) => [c, o.glyphOf(c, u)])),
      fh = Math.round(u * CELL),
      mid = u * (TOP + 0.5),
      lo = o.y ? Math.max(0, Math.round(o.y[0] - o.y[1] - mid)) : 0,
      hi = o.y ? Math.min(im.h - fh, Math.round(o.y[0] + o.y[1] - mid)) : im.h - fh;
    for (const slope of o.slopes || [0])
      for (let y0 = lo; y0 <= hi; y0 += o.step || 1) {
        const R = {};
        for (const c of set) R[c] = { f: G[c], o: match(im, y0, slope, G[c]) };
        const l = bestLine(im.w, states, R, u);
        if (!best || l.total / scale > best.total) {
          const chars = l.chars();
          if (chars.length) best = { total: l.total / scale, chars, R, y0, mid, scale, slope, u };
        }
      }
  }
  if (!best || best.total <= 0) return null;
  const { chars, R, u } = best,
    a = chars[0],
    z = chars[chars.length - 1],
    reach = Math.round(TIGHT * u),
    lift = (c, x) => force(o.base, x, Math.round(best.y0 + best.slope * (x + R[c].f.w / 2 - im.w / 2)), R[c].f);
  let mid = 0;
  if (o.base) {
    for (const c of chars) c.s = lift(c.c, c.x);
    const S = chars.filter(isDigit).map((c) => c.s);
    mid = S.sort((p, q) => q - p)[(S.length - 1) >> 1] || 0; // des deux du milieu, la plus forte
    for (const c of chars) c.s = mid > 0 ? c.s / mid : 0;
  }
  let edge = -1;
  const near = (d, x) => {
    const n = R[d].o[x] ?? -1;
    if (n > edge && (!o.base || lift(d, x) > FORCE * mid)) edge = n;
  };
  for (const d of o.bare ? [] : DIGITS)
    for (let k = 0; k <= reach; k++) {
      if (isDigit(a)) near(d, a.x - R[d].f.w - k);
      if (isDigit(z)) near(d, z.x + z.w + k);
    }
  return {
    text: chars.map((c) => c.c).join(''),
    chars,
    note: mean(chars),
    x0: a.x,
    x1: z.x + z.w,
    cy: best.y0 + best.mid,
    scale: best.scale,
    slope: best.slope,
    edge
  };
}
const isDigit = (c) => DIGITS.includes(c.c);
const mean = (chars) => chars.reduce((s, c) => s + c.n, 0) / chars.length;

// Seuils choisis sur les 12 photos de l'écran vidéo (telles quelles et abîmées, 500 valeurs) et sur 360 écrans dessinés
// (2 500 valeurs) : provisoires, à revoir avec d'autres photos
export const SOUND = {
  note: 0.65, // ressemblance moyenne d'une lecture pour voter
  doubt: 0.5, // et pour contredire
  low: 0.5, // ressemblance, écart avec le chiffre suivant et force d'un chiffre net
  margin: 0.03,
  small: 14, // chiffres plus petits que cela sur la photo (pixels) : écart demandé plus grand
  smallMargin: 0.05,
  force: 0.6,
  faint: 0.4, // chiffre trop peu ressemblant, ou trop près d'un autre, pour contredire
  tie: 0.02,
  label: 0.5, // ressemblance de la pire lettre du libellé
  edge: 0.5, // ressemblance d'un chiffre peut-être oublié au bord
  times: 3, // préparations où chaque chiffre est net
  lead: 3 // préparations d'avance sur toute autre lecture
};

/**
 * Lectures d'une même valeur, une par préparation de l'image : lesquelles votent ? reads : [{ text, fam : famille de la
 * préparation, chars : les caractères de text, rest : ceux du libellé et de l'unité, edge : voir readLine }] ; px : hauteur des
 * chiffres sur la photo. Retour : [vrai ou faux]. Une valeur est jugée chiffre par chiffre : chacun doit être net sur
 * plusieurs préparations, de deux familles, mais pas forcément les mêmes d'un chiffre à l'autre. Elle est écartée si
 * d'autres préparations y voient autre chose presque aussi souvent, ou un nombre plus long dont elle ne serait qu'un
 * bout (« 8 » pour « 78 »).
 */
export function confirm(reads, px = GH) {
  const S = SOUND,
    margin = px < S.small ? S.smallMargin : S.margin,
    note = (r) => mean(r.chars),
    able = (r) =>
      r.chars.length > 0 &&
      note(r) >= S.note &&
      r.edge < S.edge &&
      r.rest.every((c) => !/[A-Z]/i.test(c.c) || c.n >= S.label),
    clear = (c) => c.n >= S.low && c.m >= margin && (c.s ?? 1) >= S.force,
    // l'autre lecture r contredit-elle text ? Pas si son chiffre différent est lui-même à égalité avec un autre
    against = (r, text) =>
      note(r) >= S.doubt &&
      (r.text.length !== text.length ||
        r.chars.some((c, i) => c.c !== text[i] && isDigit(c) && c.n >= S.faint && c.m >= S.tie));
  const good = new Map();
  for (const { text, chars } of reads) {
    if (good.has(text)) continue;
    const all = reads.filter((r) => r.text === text),
      same = all.filter(able),
      rivals = [...new Set(reads.map((r) => r.text))].filter((t) => t !== text),
      count = (t) => reads.filter((r) => r.text === t && against(r, text)).length,
      longer = (t) => t.length > text.length && (t.endsWith(text) || t.startsWith(text));
    good.set(
      text,
      rivals.every((t) => all.length - count(t) >= S.lead && !(longer(t) && count(t))) &&
        chars.every((c, i) => {
          if (!isDigit(c)) return true;
          const ok = same.filter((r) => clear(r.chars[i]));
          return ok.length >= S.times && new Set(ok.map((r) => r.fam)).size > 1;
        })
    );
  }
  return reads.map((r) => good.get(r.text) && able(r));
}

/** Lecture text démentie par l'autre moyen de lecture (others : ses textes) : deux démentis de plus que d'accords. */
export const denied = (text, others) => others.reduce((n, t) => n + (t === text ? -1 : 1), 0) >= 2;

/**
 * Places (à deux pixels près) où la forme f (un libellé entier) ressemble le plus à im : [{ n, x, y }], les count
 * meilleures, séparées.
 */
export function findShape(im, f, count) {
  const all = [];
  for (let y = 0; y + f.h <= im.h; y += 2) {
    const o = match(im, y, 0, f, 2);
    for (let x = 0; x + f.w <= im.w; x += 2) if (o[x] > 0.35) all.push({ n: o[x], x, y });
  }
  const out = [];
  for (const c of all.sort((p, q) => q.n - p.n)) {
    if (out.every((k) => Math.abs(k.x - c.x) > f.w / 2 || Math.abs(k.y - c.y) > f.h / 2)) out.push(c);
    if (out.length >= count) break;
  }
  return out;
}
