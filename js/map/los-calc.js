/* Vue directe du drone, partie calcul (sans DOM, testée sous Node) : grille d'altitudes, ligne de vue et marge de Fresnel
   à 2,4 GHz, zone de recherche, verdict, obstacles, coupe du terrain et leurs phrases. L'écran est dans los.js. */
import { bearing } from '../core/parser.js';
import { fmtDist } from '../core/util.js';
import { fmtAlt } from './place.js';

export const Z = 15, // tuiles d'altitude : 128 points par côté, soit un point tous les 7 m environ en France
  PX = 128;
const SIDE = 61, // la zone est jugée sur une grille de 61 × 61 cases au plus
  EYE = 1.5, // antennes de la radiocommande, au-dessus du sol
  WAVE = 0.125, // longueur d'onde à 2,4 GHz (m), la plus gourmande en dégagement des deux bandes du drone
  CEIL = 120; // hauteur de vol au-dessus du sol au-delà de laquelle l'appli ne propose plus de monter
/** Limites du drone (M30T) : portée radio retenue et dénivelé au-dessus du décollage, en mètres. */
export const RANGE = 3000,
  CLIMB = 1500;
export const OK = 1,
  HID = 2, // masqué par le relief
  FAR = 3, // vue directe, mais hors de portée ou trop haut pour le drone
  UNK = 4; // altitudes inconnues

/** Position en points de la grille mondiale d'altitudes (Web Mercator, zoom Z). */
export function toGrid(p) {
  const n = 2 ** Z * PX,
    s = Math.sin((p.lat * Math.PI) / 180);
  return { x: ((p.lon + 180) / 360) * n, y: (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n };
}
export function fromGrid(q) {
  const n = 2 ** Z * PX;
  return {
    lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * q.y) / n))) * 180) / Math.PI,
    lon: (q.x / n) * 360 - 180
  };
}
/** Longueur au sol, en mètres, d'un pas de la grille à cette latitude. */
const pitch = (lat) => (40075016.68 / (2 ** Z * PX)) * Math.cos((lat * Math.PI) / 180);

/** Tuiles qui couvrent le décollage a et la zone de rayon r autour de c : { x0, y0, nx, ny }. */
export function tilesOf(a, c, r) {
  const p = toGrid(a),
    q = toGrid(c),
    m = r / pitch(c.lat) + 2,
    t = (v) => Math.floor(v / PX),
    x0 = t(Math.min(p.x - 2, q.x - m)),
    y0 = t(Math.min(p.y - 2, q.y - m));
  return { x0, y0, nx: t(Math.max(p.x + 2, q.x + m)) - x0 + 1, ny: t(Math.max(p.y + 2, q.y + m)) - y0 + 1 };
}
/** Assemble les tuiles (rangées de gauche à droite, de haut en bas) en un terrain d'un seul tenant. */
export function mosaic(box, tiles) {
  const w = box.nx * PX,
    a = new Float32Array(w * box.ny * PX);
  tiles.forEach((t, i) => {
    const ox = (i % box.nx) * PX,
      oy = Math.floor(i / box.nx) * PX;
    for (let y = 0; y < PX; y++) a.set(t.subarray(y * PX, (y + 1) * PX), (oy + y) * w + ox);
  });
  return { x: box.x0 * PX, y: box.y0 * PX, w, h: box.ny * PX, a };
}
/** Altitude du terrain g en x, y (points de la grille), entre ses quatre voisins ; NaN si inconnue. */
export function ground(g, x, y) {
  const u = x - g.x - 0.5, // la valeur d'une case est celle de son centre
    v = y - g.y - 0.5,
    i = Math.floor(u),
    j = Math.floor(v);
  if (i < 0 || j < 0 || i + 1 >= g.w || j + 1 >= g.h) return NaN;
  const k = j * g.w + i,
    a = g.a[k],
    b = g.a[k + 1],
    c = g.a[k + g.w],
    d = g.a[k + g.w + 1];
  if (!(a > -1000 && b > -1000 && c > -1000 && d > -1000)) return NaN; // l'IGN rend -99999 hors de ses données
  const fu = u - i,
    fv = v - j;
  return (a * (1 - fu) + b * fu) * (1 - fv) + (c * (1 - fu) + d * fu) * fv;
}
/** Marge à laisser au-dessus du terrain, à la part t d'une liaison de d mètres : 60 % de la première zone de Fresnel. */
const margin = (d, t) => 0.6 * Math.sqrt(WAVE * d * t * (1 - t));
/**
 * Hauteur minimale au-dessus du sol, en q, pour être en vue directe de p (antennes à z0) : 0 si le sol lui-même se voit.
 * La ligne doit passer au-dessus du terrain avec la marge qu'il faut aux ondes. m : mètres par pas de grille.
 * Retour : { need (NaN si une altitude manque en chemin), t (part du trajet où se trouve ce qui gêne le plus) }.
 */
export function sight(g, p, z0, q, m) {
  const zq = ground(g, q.x, q.y),
    len = Math.hypot(q.x - p.x, q.y - p.y),
    n = Math.ceil(len),
    d = len * m;
  if (isNaN(zq)) return { need: NaN, t: 0 };
  let up = -Infinity, // pente de la ligne la plus basse qui passe
    at = 0;
  for (let i = 1; i < n; i++) {
    const t = i / n,
      h = ground(g, p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
    if (isNaN(h)) return { need: NaN, t: 0 };
    const s = (h + margin(d, t) - z0) / (d * t);
    if (s > up) {
      up = s;
      at = t;
    }
  }
  return { need: n < 2 ? 0 : Math.max(0, z0 + up * d - zq), t: at };
}
/**
 * Zone de rayon r autour de c, vue du décollage a, sur le terrain g. Retour : { n (cases par côté), x, y, step (coin et
 * pas, en points de la grille), p (décollage, idem), z0 (sol au décollage), need, by (voir sight), alt, dist (par case ;
 * need NaN : inconnu ; hors du cercle : dist négative) }.
 */
export function survey(g, a, c, r) {
  const m = pitch(c.lat),
    p = toGrid(a),
    q = toGrid(c),
    R = r / m,
    n = Math.min(SIDE, 2 * Math.ceil(R) + 1),
    step = (2 * R) / n,
    sol = ground(g, p.x, p.y),
    out = {
      n,
      step,
      x: q.x - R,
      y: q.y - R,
      p,
      z0: sol,
      need: new Float32Array(n * n),
      by: new Float32Array(n * n),
      alt: new Float32Array(n * n),
      dist: new Float32Array(n * n).fill(-1)
    };
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const at = { x: out.x + (i + 0.5) * step, y: out.y + (j + 0.5) * step },
        k = j * n + i;
      if (Math.hypot(at.x - q.x, at.y - q.y) > R) continue;
      out.dist[k] = Math.hypot(at.x - p.x, at.y - p.y) * m;
      out.alt[k] = ground(g, at.x, at.y);
      const v = isNaN(sol) ? { need: NaN, t: 0 } : sight(g, p, sol + EYE, at, m);
      out.need[k] = v.need;
      out.by[k] = v.t;
    }
  return out;
}
/**
 * Verdict pour un drone volant à h mètres au-dessus du sol. Retour : { map (état de chaque case, 0 hors du cercle),
 * ok, hid, far, unk (parts de la zone, 0 à 1), all (hauteur d'où toute la zone est en vue directe, null si inconnue),
 * top (part masquée à 120 m du sol) }.
 */
export function verdict(s, h) {
  const map = new Uint8Array(s.need.length),
    c = [0, 0, 0, 0, 0];
  let all = 0,
    top = 0,
    n = 0;
  for (let k = 0; k < map.length; k++) {
    if (s.dist[k] < 0) continue;
    n++;
    const v = s.need[k],
      up = s.alt[k] + h - s.z0;
    if (v > all) all = v;
    if (v > CEIL) top++;
    map[k] = isNaN(v) ? UNK : v > h ? HID : up > CLIMB || Math.hypot(s.dist[k], up) > RANGE ? FAR : OK;
    c[map[k]]++;
  }
  return {
    map,
    ok: c[OK] / n,
    hid: c[HID] / n,
    far: c[FAR] / n,
    unk: c[UNK] / n,
    all: c[UNK] ? null : all,
    top: top / n
  };
}
const BIN = 4; // ce qui masque est regroupé par carrés de 4 points de la grille (27 m environ)
/**
 * Ce qui masque la zone : endroits du terrain g qui coupent la liaison vers les cases masquées de map (voir verdict),
 * ceux qui se touchent réunis en un obstacle. Retour, du plus gênant au moins gênant : [{ share (part de la zone
 * masquée), x, y, z (le point qui masque le plus de cases), dots: [{ x, y }], k (case au milieu de celles qu'il masque ;
 * le centre de la zone s'il en est) }].
 */
export function obstacles(g, s, map) {
  const bins = new Map();
  let n = 0;
  map.forEach((st, k) => {
    if (st) n++;
    if (st !== HID) return;
    const cx = (k % s.n) + 0.5,
      cy = Math.floor(k / s.n) + 0.5,
      x = s.p.x + (s.x + cx * s.step - s.p.x) * s.by[k],
      y = s.p.y + (s.y + cy * s.step - s.p.y) * s.by[k],
      i = Math.floor(x / BIN),
      j = Math.floor(y / BIN),
      id = `${i},${j}`,
      z = ground(g, x, y);
    if (!bins.has(id)) bins.set(id, { i, j, z: -Infinity, cells: [] });
    const b = bins.get(id);
    b.cells.push({ k, cx, cy });
    if (z > b.z) Object.assign(b, { x, y, z });
  });
  const out = [];
  while (bins.size) {
    const [id, first] = bins.entries().next().value,
      all = [first];
    bins.delete(id);
    for (let q = 0; q < all.length; q++)
      for (let i = -1; i <= 1; i++)
        for (let j = -1; j <= 1; j++) {
          const near = `${all[q].i + i},${all[q].j + j}`;
          if (bins.has(near)) all.push(bins.get(near));
          bins.delete(near);
        }
    const top = all.reduce((u, v) => (v.cells.length > u.cells.length ? v : u)),
      cells = all.flatMap((b) => b.cells),
      mean = (f) => cells.reduce((t, q) => t + q[f], 0) / cells.length,
      near = (x, y) => (u, v) => (Math.hypot(v.cx - x, v.cy - y) < Math.hypot(u.cx - x, u.cy - y) ? v : u),
      heart = cells.reduce(near(s.n / 2, s.n / 2)),
      mid = Math.hypot(heart.cx - s.n / 2, heart.cy - s.n / 2) < 1 ? heart : cells.reduce(near(mean('cx'), mean('cy')));
    out.push({
      share: cells.length / n,
      x: top.x,
      y: top.y,
      z: top.z,
      dots: all.map((b) => ({ x: b.x, y: b.y })),
      k: mid.k
    });
  }
  return out.sort((u, v) => v.share - u.share);
}
/**
 * Coupe du terrain g du décollage a jusqu'à l'endroit c, drone à h m du sol. Retour, null si une altitude manque :
 * { d (m), pts: [{ d, z }], z0 (antennes), z1 (drone), need (hauteur au-dessus du sol pour être vu), hid,
 * stop (part du trajet où la ligne entre dans le terrain, à défaut celle de l'obstacle ; 1 si rien ne la coupe),
 * by: { d, z, over (m au-dessus de la ligne ; négatif : elle passe, mais trop près du sol pour la radio), lat, lon } }.
 */
export function section(g, a, c, h) {
  const p = toGrid(a),
    q = toGrid(c),
    m = pitch(c.lat),
    len = Math.hypot(q.x - p.x, q.y - p.y),
    d = len * m,
    z0 = ground(g, p.x, p.y) + EYE,
    z1 = ground(g, q.x, q.y) + h,
    v = sight(g, p, z0, q, m),
    at = (t) => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }),
    n = Math.max(2, Math.min(200, Math.ceil(len)));
  if (isNaN(z0) || isNaN(z1) || isNaN(v.need)) return null;
  const pts = Array.from({ length: n + 1 }, (_, i) => {
      const o = at(i / n);
      return { d: (d * i) / n, z: ground(g, o.x, o.y) };
    }),
    o = at(v.t),
    z = ground(g, o.x, o.y),
    hid = v.need > h,
    hit = pts.findIndex((q, i) => i && i < n && q.z > z0 + ((z1 - z0) * i) / n),
    stop = hid ? (hit > 0 ? Math.min(hit / n, v.t) : v.t) : 1;
  return {
    d,
    pts,
    z0,
    z1,
    need: v.need,
    hid,
    stop,
    from: fromGrid(at(stop)),
    by: { d: d * v.t, z, over: z - (z0 + (z1 - z0) * v.t), ...fromGrid(o) }
  };
}
/** Ce que l'on dit d'une coupe (section), drone à h m du sol : [constat, conseil]. */
export function saysCut(u, h) {
  if (!u.hid) return [`Vue directe ici, drone à ${h}\u00a0m du sol.`];
  const o = u.by,
    up = Math.ceil(u.need / 5) * 5;
  return [
    `Masqué ici : à ${fmtDist(o.d)} du décollage, le terrain (${fmtAlt(o.z)}) ${
      o.over >= 1 ? `dépasse la ligne de vue de ${fmtAlt(o.over)}` : 'est trop près de la ligne de vue pour la radio'
    }.`,
    up > CEIL
      ? `Monter à ${CEIL}\u00a0m du sol n'y suffirait pas : décollez ailleurs.`
      : `Vue directe à partir de ${up}\u00a0m du sol.`
  ];
}
/** Cap du regard pour voir de côté la ligne de a à b : depuis le côté où le terrain g est le plus bas, donc dégagé. */
export function openSide(g, a, b) {
  const p = toGrid(a),
    q = toGrid(b),
    dx = q.x - p.x,
    dy = q.y - p.y,
    low = (s) => {
      const z = [0.25, 0.5].map((k) => ground(g, p.x + dx / 2 - dy * k * s, p.y + dy / 2 + dx * k * s));
      return Math.max(...z.map((v) => (isNaN(v) ? Infinity : v)));
    }; // s = 1 : à droite de la ligne, vue de a
  return (bearing(a, b) + (low(1) <= low(-1) ? 270 : 90)) % 360;
}
/** La ligne droite de a à b, en une phrase courte, d'après sa coupe u (section), drone à h m du sol. */
export function saysLine(a, b, u, h) {
  return `De ${a} à ${b}, drone à ${h}\u00a0m du sol : ${
    u.hid
      ? `${u.by.over >= 1 ? 'ligne coupée par le relief' : 'ligne trop près du relief'} à ${fmtDist(u.by.d)}`
      : 'ligne dégagée'
  } (relief seul).`.replace(/(\d) (?=k?m\b)/g, '$1\u00a0');
}
/** Dessin de la coupe : terrain, ligne de vue (rouge une fois coupée), obstacle, drone. Hauteurs exagérées. */
export function cutSvg(u) {
  const W = 600,
    H = 220,
    P = { l: 60, r: 26, t: 38, b: 26 },
    zs = u.pts.map((q) => q.z).concat(u.z0, u.z1),
    lo = Math.min(...zs),
    hi = Math.max(...zs, lo + 20),
    r1 = (v) => Math.round(v * 10) / 10,
    x = (d) => r1(P.l + (d / u.d) * (W - P.l - P.r)),
    y = (z) => r1(P.t + (1 - (z - lo) / (hi - lo)) * (H - P.t - P.b)),
    base = H - P.b,
    line = u.pts.map((q) => `${x(q.d)},${y(q.z)}`).join(' '),
    bx = x(u.by.d),
    by = y(u.by.z),
    mx = x(u.d * u.stop),
    my = y(u.z0 + (u.z1 - u.z0) * u.stop),
    alt = (z) =>
      `<line class="pf-g" x1="${P.l}" x2="${W - P.r}" y1="${y(z)}" y2="${y(z)}"/><text class="pf-t" x="${P.l - 6}" y="${
        y(z) + 5
      }" text-anchor="end">${Math.round(z).toLocaleString('fr-FR')}</text>`;
  return `<svg class="pf" viewBox="0 0 ${W} ${H}" role="img" aria-label="Coupe du terrain entre le décollage et le drone">${alt(
    lo
  )}${alt(hi)}<polygon class="pf-a" points="${P.l},${base} ${line} ${W - P.r},${base}"/><polyline class="pf-l" points="${
    line
  }"/><line class="cut-ok" x1="${P.l}" y1="${y(u.z0)}" x2="${mx}" y2="${my}"/>${
    u.hid
      ? `<line class="cut-no" x1="${mx}" y1="${my}" x2="${x(u.d)}" y2="${y(u.z1)}"/><circle class="cut-o" cx="${bx}" cy="${
          by
        }" r="8"/><text class="pf-z" x="${bx}" y="${Math.max(16, by - 14)}" text-anchor="${
          bx > W - 110 ? 'end' : bx < 130 ? 'start' : 'middle'
        }">obstacle, ${fmtAlt(u.by.z)}</text>`
      : ''
  }<circle class="cut-d" cx="${x(u.d)}" cy="${y(u.z1)}" r="6"/><text class="pf-t" x="${P.l}" y="${
    H - 6
  }">Décollage</text><text class="pf-t" x="${W - P.r}" y="${H - 6}" text-anchor="end">Drone, à ${fmtDist(
    u.d
  )}</text></svg>`;
}
// Une part jamais arrondie à « tout » ni à « rien »
export const pct = (v) => `${Math.min(99, Math.max(1, Math.round(v * 100)))}\u00a0%`;
/** Ce que l'on dit du verdict v, drone à h m du sol : { good (toute la zone), head, more: [phrases] }. */
export function says(v, h, coarse) {
  const more = [],
    good = v.ok === 1 && !coarse,
    H = `${h}\u00a0m du sol`;
  let head;
  if (v.unk === 1) head = 'Relief inconnu ici : vue directe impossible à vérifier.';
  else if (v.ok === 1 && coarse) head = 'Pas de relief gênant sur un relief approché : à confirmer sur place.';
  else if (v.ok === 1) head = `Vue directe sur toute la zone, drone à ${H}.`;
  else if (v.hid === 1) head = `Aucune vue directe : le relief masque toute la zone, drone à ${H}.`;
  else if (v.hid) head = `Le relief masque ${pct(v.hid)} de la zone (en rouge), drone à ${H}.`;
  else if (v.far)
    head = `Pas de relief gênant, mais ${v.far === 1 ? 'toute la zone' : `${pct(v.far)} de la zone`} hors de portée.`;
  else head = 'Vue directe sur la partie connue de la zone.';
  if (v.hid && v.all !== null)
    more.push(
      v.all <= CEIL
        ? `Toute la zone est en vue directe à partir de ${Math.ceil(v.all / 5) * 5}\u00a0m du sol.`
        : `Même à ${CEIL}\u00a0m du sol, ${pct(v.top)} de la zone reste masqué : ces endroits demandent un autre décollage.`
    );
  if (v.far)
    more.push(
      `${v.far === 1 ? 'Toute la zone' : `${pct(v.far)} de la zone`} (en gris) à plus de 3\u00a0km ou plus de 1\u00a0500\u00a0m au-dessus du décollage.`
    );
  if (v.unk && v.unk < 1) more.push(`Altitudes inconnues sur ${pct(v.unk)} de la zone (en gris) : non vérifié.`);
  if (coarse)
    more.push('Hors de France, relief approché (un point tous les 90\u00a0m) : résultat indicatif seulement.');
  return { good, head, more };
}
