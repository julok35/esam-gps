/* Vue directe du drone : depuis un point de décollage, le relief coupe-t-il la liaison radio avec la zone de recherche ?
   Terrain nu seulement (altitudes de l'IGN, les mêmes tuiles que la carte en 3D, donc gardées hors ligne) : ni arbres,
   ni bâtiments, ni lignes électriques. Calcul sans DOM, testé sous Node. */
import { distM } from './parser.js';
import { $, esc, fmtDist, state } from './util.js';
import { fmtDelta } from './place.js';
import { demUrl } from './map3d.js';
import { hookTakeoff, points } from './measure.js';
import { mapSay, setZone, lookAt } from './map.js';

// ---------- Calculs ----------
const Z = 15, // tuiles d'altitude : 128 points par côté, soit un point tous les 7 m environ en France
  PX = 128,
  SIDE = 61, // la zone est jugée sur une grille de 61 × 61 cases au plus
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
/**
 * Hauteur minimale au-dessus du sol, en q, pour être en vue directe de p (antennes à z0) : 0 si le sol lui-même se voit.
 * La ligne doit passer au-dessus du terrain avec la marge qu'il faut aux ondes (60 % de la première zone de Fresnel).
 * m : mètres par pas de grille. NaN si une altitude manque en chemin.
 */
export function needed(g, p, z0, q, m) {
  const zq = ground(g, q.x, q.y),
    len = Math.hypot(q.x - p.x, q.y - p.y),
    n = Math.ceil(len),
    d = len * m;
  if (isNaN(zq)) return NaN;
  let up = -Infinity; // pente de la ligne la plus basse qui passe
  for (let i = 1; i < n; i++) {
    const t = i / n,
      h = ground(g, p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t);
    if (isNaN(h)) return NaN;
    const s = (h + 0.6 * Math.sqrt(WAVE * d * t * (1 - t)) - z0) / (d * t);
    if (s > up) up = s;
  }
  return n < 2 ? 0 : Math.max(0, z0 + up * d - zq);
}
/**
 * Zone de rayon r autour de c, vue du décollage a, sur le terrain g. Retour : { n (cases par côté), x, y, step (coin et
 * pas, en points de la grille), z0 (sol au décollage), need, alt, dist (par case ; need NaN : inconnu ; hors du
 * cercle : dist négative) }.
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
      z0: sol,
      need: new Float32Array(n * n),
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
      out.need[k] = isNaN(sol) ? NaN : needed(g, p, sol + EYE, at, m);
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
// Une part jamais arrondie à « tout » ni à « rien »
const pct = (v) => `${Math.min(99, Math.max(1, Math.round(v * 100)))}\u00a0%`;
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

// ---------- Altitudes ----------
const memo = new Map(); // tuiles déjà reçues
function dem(layer, x, y) {
  const url = demUrl(layer, Z, x, y);
  if (!memo.has(url))
    memo.set(
      url,
      fetch(url, { credentials: 'omit' })
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => {
          if (b.byteLength !== PX * PX * 4) throw new Error('altitudes illisibles');
          return new Float32Array(b);
        })
        .catch((e) => {
          memo.delete(url); // nouvel essai à la prochaine vérification
          throw e;
        })
    );
  return memo.get(url);
}
// Terrain sous le décollage et la zone ; coarse : une partie vient du modèle mondial, à large maille
async function terrain(a, c, r) {
  const box = tilesOf(a, c, r);
  let coarse = false;
  const tiles = await Promise.all(
    Array.from({ length: box.nx * box.ny }, async (_, i) => {
      const x = box.x0 + (i % box.nx),
        y = box.y0 + Math.floor(i / box.nx),
        t = await dem('ELEVATION.ELEVATIONGRIDCOVERAGE.HIGHRES', x, y);
      if (t.every((v) => v > -1000)) return t;
      const w = await dem('ELEVATION.ELEVATIONGRIDCOVERAGE.SRTM3', x, y).catch(() => null);
      if (!w) return t;
      coarse = true;
      return t.map((v, k) => (v > -1000 ? v : w[k]));
    })
  );
  return { g: mosaic(box, tiles), coarse };
}

// ---------- Écran ----------
let on = false, // vérification demandée : elle suit alors les changements de points et de réglages
  from = '',
  to = 'cur',
  opts = '',
  last = null, // { a, c, r, s, coarse } dernière zone calculée
  turn = 0;
const val = (id) => Number($(id).value);

function drawZone(v) {
  const { s } = last,
    cv = document.createElement('canvas');
  cv.width = cv.height = s.n * 4; // 4 pixels par case : hachures sur les parties masquées, lisibles sans les couleurs
  const g = cv.getContext('2d'),
    im = g.createImageData(cv.width, cv.width),
    C = { [OK]: [0, 150, 70, 60], [HID]: [214, 30, 30, 95], [FAR]: [60, 60, 60, 150], [UNK]: [60, 60, 60, 150] };
  for (let y = 0; y < cv.width; y++)
    for (let x = 0; x < cv.width; x++) {
      const st = v.map[(y >> 2) * s.n + (x >> 2)];
      if (!st) continue;
      const c = C[st];
      im.data.set(st === HID && (x + y) % 12 < 3 ? [130, 0, 0, 200] : c, (y * cv.width + x) * 4);
    }
  g.putImageData(im, 0, 0);
  const w = s.n * s.step,
    nw = fromGrid({ x: s.x, y: s.y }),
    se = fromGrid({ x: s.x + w, y: s.y + w });
  setZone({ canvas: cv, n: nw.lat, w: nw.lon, s: se.lat, e: se.lon, c: last.c, r: last.r });
}
function show(loud) {
  const h = val('losH'),
    v = verdict(last.s, h),
    t = says(v, h, last.coarse),
    d = distM(last.a, last.c),
    q = toGrid(last.c),
    dz = ground(last.g, q.x, q.y) - last.s.z0;
  drawZone(v);
  $('losOut').innerHTML =
    `<p class="los-h ${t.good ? 'ok' : 'bad'}">${esc(t.head)}</p>${t.more.map((m) => `<p class="hint flush">${esc(m)}</p>`).join('')}` +
    `<p class="hint flush">Décollage : ${esc(last.a.name)}, à ${fmtDist(d)} du centre de la zone${
      isNaN(dz) ? '' : `, qui est ${dz >= 0 ? 'plus haut' : 'plus bas'} de ${fmtDelta(Math.abs(dz)).replace('+', '')}`
    }. Relief seul : arbres, bâtiments et lignes électriques ne sont pas comptés.</p>`;
  $('losSum').textContent = t.good ? 'zone dégagée' : v.hid ? `${pct(v.hid)} masqué` : 'à vérifier';
  if (loud) mapSay(t.head, 7000);
}
function wipe(msg) {
  last = null;
  setZone(null);
  $('losSum').textContent = '';
  $('losOut').innerHTML = msg ? `<p class="hint flush">${msg}</p>` : '';
}
async function check(a, c, loud, frame) {
  const r = val('losR'),
    me = ++turn;
  if (distM(a, c) - r > RANGE) {
    wipe(`Décollage à ${fmtDist(distM(a, c))} : toute la zone est hors de portée radio (3 km).`);
    if (loud) mapSay('Décollage trop loin : zone hors de portée radio (3 km).', 8000);
    return;
  }
  // l'ancien résultat ne reste pas à l'écran pour un autre décollage ou une autre zone
  wipe('Lecture du relief…');
  if (loud) mapSay('Lecture du relief…');
  try {
    const { g, coarse } = await terrain(a, c, r);
    if (me !== turn) return;
    last = { a, c, r, g, coarse, s: survey(g, a, c, r) };
    show(loud);
    if (frame) lookAt([a, c].map((p) => [p.lat, p.lon]).concat(edge(c, r)));
  } catch (e) {
    if (me !== turn) return;
    const m = 'Relief non reçu : vue directe non vérifiée. Il faut du réseau, ou un secteur déjà vérifié ou vu en 3D.';
    wipe(m);
    if (loud) mapSay(m, 8000);
  }
}
const edge = (c, r) => {
  const dy = r / 111320,
    dx = dy / Math.cos((c.lat * Math.PI) / 180);
  return [
    [c.lat - dy, c.lon - dx],
    [c.lat + dy, c.lon + dx]
  ];
};
// Listes remises à jour ; vérification refaite si le décollage ou la zone a changé (10 m pour le téléphone, qui bouge
// sans cesse). loud : demandée à l'instant, dite sur la carte et cadrée
function refresh(loud) {
  const ps = points(),
    c = ps.find((p) => p.k === to) || ps.find((p) => p.k === 'cur') || null,
    a = ps.find((p) => p.k === from) || ps.find((p) => p.k !== 'cur' && c && p.k !== c.k) || null,
    sig = JSON.stringify([ps.map((p) => [p.k, p.name]), a && a.k, c && c.k]);
  if (sig !== opts) {
    opts = sig;
    [
      ['losA', a],
      ['losC', c]
    ].forEach(([id, sel]) => {
      $(id).innerHTML = ps
        .map((p) => `<option value="${p.k}"${sel && p.k === sel.k ? ' selected' : ''}>${esc(p.name)}</option>`)
        .join('');
    });
  }
  const ready = !!(a && c && a.k !== c.k);
  $('losPick').hidden = !ready && ps.length < 2;
  $('losNone').hidden = !$('losPick').hidden;
  $('losGo').hidden = on || !ready;
  $('losClear').hidden = !on;
  if (!on) return;
  if (!ready) {
    turn++;
    asked = null;
    wipe('Choisissez un décollage et une zone différents.');
    return;
  }
  const r = val('losR'),
    far = (p, q) => distM(p, q) > (p.k === 'me' ? 10 : 0.1);
  if (!loud && asked && asked.r === r && !far(a, asked.a) && !far(c, asked.c)) return;
  const frame = loud || !asked || asked.r !== r; // carte recadrée, sauf si c'est le téléphone qui bouge
  asked = { a, c, r };
  check(a, c, loud, frame);
}
let asked = null; // ce que montre (ou calcule) l'écran

export function initLos() {
  hookTakeoff({
    // bouton drone, puis carte touchée : repère « Décollage » posé (ou déplacé), vérifié aussitôt
    placed(k) {
      from = k;
      if (!state.current && !points().some((p) => p.k === to && p.k !== k)) {
        mapSay('Décollage posé. Il faut aussi le point de l’animal pour vérifier la vue directe.', 8000);
        refresh();
        return;
      }
      on = true;
      refresh(true);
    },
    changed: () => refresh()
  });
  $('losA').addEventListener('change', () => {
    from = $('losA').value;
    refresh();
  });
  $('losC').addEventListener('change', () => {
    to = $('losC').value;
    from = $('losA').value;
    refresh();
  });
  $('losR').addEventListener('change', () => refresh());
  $('losH').addEventListener('change', () => {
    if (last) show();
  });
  $('losGo').addEventListener('click', () => {
    on = true;
    from = $('losA').value;
    to = $('losC').value;
    $('scr-map').scrollTop = 0; // le résultat se lit sur la carte
    refresh(true);
  });
  $('losClear').addEventListener('click', () => {
    on = false;
    turn++;
    asked = null;
    wipe();
    mapSay('');
    refresh();
  });
  refresh();
}
