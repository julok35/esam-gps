/* Vue directe du drone, l'écran : depuis un point de décollage, le relief coupe-t-il la liaison radio avec la zone de
   recherche ? Altitudes de l'IGN (les mêmes tuiles que la carte en 3D, donc gardées hors ligne), dessin sur la carte,
   réglages et constat. Les calculs (terrain nu seulement) sont dans los-calc.js. */
import { distM, bearing } from '../core/parser.js';
import { $, esc, fmtDist, CARD, state } from '../core/util.js';
import { fmtAlt, fmtDelta } from './place.js';
import { in3d } from './map3d.js';
import { demUrl } from './map3d-calc.js';
import { hookTakeoff, points } from './measure.js';
import { mapSay, lookAt } from './map.js';
import { setZone, setBlock, setSight, offerSight } from './map-overlays.js';
import {
  Z,
  PX,
  tilesOf,
  mosaic,
  openSide,
  RANGE,
  section,
  saysCut,
  saysLine,
  OK,
  HID,
  FAR,
  UNK,
  fromGrid,
  obstacles,
  pct,
  cutSvg,
  verdict,
  says,
  toGrid,
  ground,
  survey
} from './los-calc.js';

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
  spot = null, // endroit de la zone touché sur la carte, dont la coupe est montrée
  told = '', // constat de cette coupe, dit sur la carte
  turn = 0;
const val = (id) => Number($(id).value);

// Ligne de vue en l'air, pour la 3D (voir sight3d), d'après la coupe u de a à b, drone à h m du sol
const air = (a, b, u, h, g) => ({
  side: openSide(g, a, b),
  a: { lat: a.lat, lon: a.lon, z: u.z0 },
  b: { lat: b.lat, lon: b.lon, z: u.z1, foot: u.z1 - h },
  stop: u.stop
});
// Ligne droite entre les deux points mesurés. Les altitudes sont celles de la vue 3D : elles ne sont demandées qu'une
// fois celle-ci ouverte. loud : le constat se dit aussi sur la carte
let pair = null,
  pairTurn = 0;
async function drawPair(ab, loud) {
  const me = ++pairTurn,
    say = (t) => {
      $('sightOut').innerHTML = `<p class="hint flush">${esc(t)}</p>`;
    },
    none = (t) => {
      setSight(null);
      say(t);
    };
  const same = pair && ab && ab.every((p, i) => p.k === pair[i].k && distM(p, pair[i]) < 50);
  pair = ab;
  $('sight').hidden = !ab;
  offerSight(!!ab && distM(...ab) >= 5 && distM(...ab) <= RANGE);
  if (!ab) {
    none('');
    return;
  }
  const [a, b] = ab,
    d = distM(a, b);
  if (d > RANGE) {
    none(`${fmtDist(d)} entre les deux points : au-delà des 3\u00a0km de portée radio, la ligne n'est pas tracée.`);
    return;
  }
  if (d < 5) {
    none('Les deux points sont au même endroit.');
    return;
  }
  if (!in3d()) {
    none('Bouton « 3D » de la carte : la ligne se voit en l’air, au-dessus du relief ou coupée par lui.');
    return;
  }
  // d'autres points : l'ancien constat ne reste pas affiché pour eux (le téléphone, lui, bouge sans cesse)
  if (!same) none('Lecture du relief…');
  try {
    const { g, coarse } = await terrain(a, b, 0);
    if (me !== pairTurn) return;
    const h = val('measH'),
      u = section(g, a, b, h);
    if (!u) {
      none('Altitudes inconnues sur cette ligne : non vérifiée.');
      return;
    }
    setSight(air(a, b, u, h, g));
    say(
      `${saysCut(u, h).join(' ')} En 3D : vert, ligne dégagée ; rouge, après l'obstacle. Relief seul : arbres, bâtiments et lignes électriques ne sont pas comptés.${
        coarse ? ' Hors de France, relief approché : résultat indicatif seulement.' : ''
      }`
    );
    if (loud) mapSay(saysLine(a.name, b.name, u, h), 8000);
  } catch (e) {
    if (me === pairTurn) none('Relief non reçu : ligne non vérifiée. Il faut du réseau, ou un secteur déjà vu en 3D.');
  }
}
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
// Les trois obstacles qui masquent le plus, puis la coupe jusqu'à l'endroit touché (à défaut, un endroit masqué par le
// premier) ; retour : le texte à placer sous le verdict
function drawBlock(v, h) {
  const { s, g, a, c } = last,
    all = obstacles(g, s, v.map),
    main = all.filter((o, i) => i < 3 && (!i || o.share >= 0.02)),
    cell = (k) => fromGrid({ x: s.x + ((k % s.n) + 0.5) * s.step, y: s.y + (Math.floor(k / s.n) + 0.5) * s.step }),
    to = spot || (all.length ? cell(all[0].k) : null),
    cut = to && section(g, a, to, h),
    list = main.map((o, i) => {
      const at = fromGrid(o),
        b = bearing(a, at);
      return {
        ...at,
        n: i + 1,
        text: `à ${fmtDist(distM(a, at))} du décollage, vers ${Math.round(b) % 360}° ${CARD[Math.round(b / 22.5) % 16]}, altitude ${fmtAlt(
          o.z
        )} : masque ${pct(o.share)} de la zone`
      };
    });
  told = cut ? saysCut(cut, h)[0] : 'Altitude inconnue ici.';
  setBlock({
    pins: list,
    dots: all.flatMap((o) => o.dots.map(fromGrid)),
    cut: cut && { from: a, to, stop: cut.hid ? cut.from : null, air: air(a, to, cut, h, g) }
  });
  const parts = [];
  if (list.length)
    parts.push(
      `<h3 class="los-t">Ce qui bloque</h3><ul class="los-o">${list
        .map((o) => `<li><b class="pin-o">${o.n}</b><span>Relief ${esc(o.text)}.</span></li>`)
        .join('')}</ul>`
    );
  if (cut) {
    const where = spot ? "à l'endroit touché" : distM(to, c) < 30 ? 'au centre de la zone' : 'à un endroit masqué';
    parts.push(
      `<h3 class="los-t">Coupe jusqu'${where}</h3>${cutSvg(cut)}<p class="hint flush">${esc(saysCut(cut, h).join(' '))}</p>`
    );
  }
  parts.push('<p class="hint flush">Touchez un endroit de la zone sur la carte pour voir ce qui le masque.</p>');
  return parts.join('');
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
    `<p class="los-h ${t.good ? 'ok' : 'bad'}">${esc(t.head)}</p>${t.more.map((m) => `<p class="hint flush">${esc(m)}</p>`).join('')}${drawBlock(v, h)}` +
    `<p class="hint flush">Décollage : ${esc(last.a.name)}, à ${fmtDist(d)} du centre de la zone${
      isNaN(dz) ? '' : `, qui est ${dz >= 0 ? 'plus haut' : 'plus bas'} de ${fmtDelta(Math.abs(dz)).replace('+', '')}`
    }. Relief seul : arbres, bâtiments et lignes électriques ne sont pas comptés.</p>`;
  $('losSum').textContent = t.good ? 'zone dégagée' : v.hid ? `${pct(v.hid)} masqué` : 'à vérifier';
  if (loud) mapSay(t.head, 7000);
}
function wipe(msg) {
  last = spot = null;
  setZone(null);
  setBlock(null);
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
    // « Décollage drone », puis carte touchée : repère « Décollage » posé (ou déplacé), vérifié aussitôt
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
    changed: () => refresh(),
    measured: drawPair,
    // zone touchée sur la carte : coupe jusque-là
    touched(p) {
      if (!last || distM(p, last.c) > last.r) return;
      spot = p;
      show();
      mapSay(told, 7000);
    }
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
  // une seule hauteur de vol, réglée ici ou avec la mesure
  [
    ['losH', 'measH'],
    ['measH', 'losH']
  ].forEach(([id, other]) =>
    $(id).addEventListener('change', () => {
      $(other).value = $(id).value;
      if (last) show();
      drawPair(pair, id === 'measH');
    })
  );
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
