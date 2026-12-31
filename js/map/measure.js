/* Repères posés à la main sur la carte (piste, parking, point d'écoute...) et mesure entre deux points, l'écran :
   repères gardés sur le téléphone, choix des deux points, tableau et profil. Les calculs sont dans measure-calc.js,
   les altitudes dans place.js. */
import { distM } from '../core/geo.js';
import { $, esc, f6, fmtDist, copy, state } from '../core/util.js';
import { altitudes, fmtDelta } from './place.js';
import { profileSvg } from './profile.js';
import { hookMap, mapSay, probe } from './map.js';
import { setMarks, setMeasure } from './map-overlays.js';
import { moveButton } from './map-pins.js';
import { initMove, moveDone, moveNow, moveTo, stopMove } from './mark-move.js';
import { cleanKind, kindName, kindPin, kindCls, kindSelect, useButtons } from '../core/kinds.js';
import { cleanMarks, sampleLine, measure, glue, n1, measureLines, nextLetter, moveLine } from './measure-calc.js';

// ---------- Repères ----------
const KEY = 'esam-gps-marks',
  DECO = 'Décollage';
let marks = [];
function load() {
  try {
    marks = cleanMarks(JSON.parse(localStorage.getItem(KEY) || '[]'));
  } catch (e) {
    marks = [];
  }
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(marks));
  } catch (e) {}
}
function drawMarks() {
  $('markList').innerHTML = marks
    .map(
      (m) =>
        `<li class="tp"><div class="tp-h"><span class="tp-n mk${kindCls(m.kind)}">${
          kindPin(m.kind, m.id) || m.id
        }</span><button class="tp-c" type="button" data-copy="${f6(
          m.lat
        )}, ${f6(m.lon)}">${f6(m.lat)}, ${f6(m.lon)}</button><button class="tp-x" type="button" data-mdel="${
          m.id
        }" aria-label="Retirer le repère ${m.id}">✕</button></div><input class="mk-name" type="text" data-mname="${
          m.id
        }" value="${esc(m.name)}" maxlength="30" placeholder="Nom (ex. piste 4×4)" aria-label="Nom du repère ${
          m.id
        }">${kindSelect(m.kind, `data-mkind="${m.id}"`, `du repère ${m.id}`)}${useButtons(`m${m.id}`)}${moveButton(m.id)}</li>`
    )
    .join('');
  pins();
}
const pins = () => setMarks(marks, moveNow());

// ---------- Mesure ----------
// Points mesurables ; k : clé gardée quand la liste change
let track = [],
  deco = { placed() {}, changed() {}, touched() {}, measured() {} };
/**
 * Ce que les points annoncent à js/map/los.js : placed(clé) décollage posé, changed() points changés, touched({ lat, lon })
 * carte touchée sans rien poser, measured([a, b] ou null, dit) points mesurés changés, ou vue 3D ouverte (dit : vrai).
 */
export function hookTakeoff(h) {
  deco = h;
  deco.measured(last && [last.a, last.b]);
}
export function points() {
  const out = [];
  if (state.current) out.push({ k: 'cur', name: 'Point affiché', lat: state.current.lat, lon: state.current.lon });
  if (state.me) out.push({ k: 'me', name: 'Moi', lat: state.me.lat, lon: state.me.lon });
  const dot = (t) => (t ? ` · ${t}` : '');
  marks.forEach((m) => out.push({ k: `m${m.id}`, name: `${m.id}${dot(m.name || kindName(m.kind))}`, ...at(m) }));
  track.forEach((p, i) => out.push({ k: `t${i}`, name: `Suivi, point ${i + 1}${dot(kindName(p.kind))}`, ...at(p) }));
  return out;
}
const at = (p) => ({ lat: p.lat, lon: p.lon });
/** Repère posé, par sa lettre : { id, lat, lon, name, kind }, ou null. */
export function markOf(id) {
  return marks.find((m) => m.id === id) || null;
}
let from = 'me',
  to = 'cur',
  last = null, // mesure affichée : { a, b, s, zs, m, prof }
  opts = '',
  told = ''; // repère qui vient d'être posé : la carte dit sa mesure
function pick(ps, k, not) {
  return ps.find((p) => p.k === k) || ps.find((p) => p.k !== not) || null;
}
// Listes et mesure remises à jour : point affiché, téléphone, suivi ou repères changés
function refresh() {
  deco.changed();
  const ps = points(),
    b = pick(ps, to, from),
    a = pick(ps, from, b && b.k),
    sig = JSON.stringify([ps.map((p) => [p.k, p.name]), a && a.k, b && b.k]);
  if (sig !== opts) {
    opts = sig;
    [
      ['measA', a],
      ['measB', b]
    ].forEach(([id, sel]) => {
      $(id).innerHTML = ps
        .map((p) => `<option value="${p.k}"${sel && p.k === sel.k ? ' selected' : ''}>${esc(p.name)}</option>`)
        .join('');
    });
  }
  const ok = a && b && a.k !== b.k;
  $('measPick').hidden = ps.length < 2;
  $('measNone').hidden = ps.length > 1;
  if (!ok) {
    last = null;
    $('measOut').innerHTML = ps.length > 1 ? '<p class="hint flush">Choisissez deux points différents.</p>' : '';
    $('measCopy').hidden = true;
    setMeasure(null);
    deco.measured(null);
    return;
  }
  // le GPS du téléphone bouge sans cesse : mesure refaite tous les 10 m seulement
  const moved = (p, q) => distM(p, q) > (p.k === 'me' ? 10 : 0.1) || p.k !== q.k || p.name !== q.name;
  if (last && !moved(a, last.a) && !moved(b, last.b)) return;
  const mine = { a, b, s: sampleLine(a, b), zs: null, wait: navigator.onLine !== false };
  mine.m = measure(mine.s);
  last = mine;
  show();
  setMeasure([a, b]);
  deco.measured([a, b]);
  if (!mine.wait) {
    tell();
    return;
  }
  altitudes(mine.s)
    .then(
      (zs) => {
        mine.zs = zs;
        mine.m = measure(mine.s, zs, zs.coarse);
      },
      () => {}
    )
    .then(() => {
      if (last !== mine) return;
      mine.wait = false;
      show();
      tell();
    });
}
function tell() {
  if (!told || !last) return;
  const m = last.m;
  mapSay(
    glue(
      `Repère ${told} posé. De ${last.a.name} à ${last.b.name} : ${fmtDist(m.d)}${
        m.dz === undefined
          ? ''
          : `, ${fmtDelta(m.dz)}, pente ${Math.round(Math.abs(m.pct))} % (${n1(Math.abs(m.deg))}°)`
      }. Détail sous la carte.`
    ),
    12000
  );
  told = '';
}
function show() {
  const { m, s, zs, wait } = last,
    L = measureLines(m);
  last.prof = zs ? profileSvg(s, zs, fmtDist, ['De', 'À'], $('measOut').clientWidth || window.innerWidth - 50) : null;
  $('measOut').innerHTML =
    `<dl class="meas">${L.rows.map(([k, v]) => `<dt>${k}</dt><dd>${glue(v)}</dd>`).join('')}</dl>${
      last.prof ? last.prof.svg : ''
    }${
      m.dz === undefined
        ? `<p class="hint flush">${wait ? 'Altitudes : chargement…' : 'Dénivelé et pente : altitudes non reçues, réseau nécessaire.'}</p>`
        : ''
    }${L.notes.map((n) => `<p class="hint flush">${glue(n)}</p>`).join('')}`;
  $('measCopy').hidden = false;
}
function text() {
  const L = measureLines(last.m),
    p = (x) => `${x.name} (${f6(x.lat)}, ${f6(x.lon)})`;
  return [`De ${p(last.a)}`, `à ${p(last.b)}`, ...L.rows.map(([k, v]) => `${k} : ${v}`), ...L.notes].join('\n');
}
// Profil touché : l'endroit se montre sur la carte
function touchProfile(e) {
  const svg = e.target.closest('svg.pf');
  if (!svg || !last || !last.prof) return;
  const r = svg.getBoundingClientRect(),
    x = ((e.clientX - r.left) / r.width) * last.prof.w,
    far = (q) => Math.abs(last.prof.x(q.d) - x);
  probe(last.s.reduce((u, v) => (far(v) < far(u) ? v : u)));
}

// Déplacement confirmé (mark-move.js). follow : voir initMeasure
function moved(m, p, follow) {
  const was = at(m),
    line = moveLine(m, p);
  Object.assign(m, at(p));
  save();
  drawMarks();
  refresh();
  const shown = follow(m.id, was);
  mapSay(`Repère ${m.id} déplacé de ${line}.${shown ? ' Le point affiché suit.' : ''}`, 8000);
  // vue directe à vérifier depuis le nouvel endroit, comme après « Décollage drone »
  if (m.name === DECO) deco.placed(`m${m.id}`);
}

/**
 * follow(lettre, { lat, lon }) : le repère vient de quitter cet endroit ; le point affiché, s'il en était repris, le
 * suit (retour : vrai). Sans cela, l'ancien endroit partirait au drone ou au partage sous le nom du repère.
 */
export function initMeasure(follow) {
  load();
  initMove({ find: markOf, draw: pins, moved: (id, p) => moved(markOf(id), p, follow) });
  hookMap({
    // carte touchée après « Poser un repère » : repère posé, mesuré jusqu'au point affiché (ou à l'autre point choisi)
    placed(p) {
      const id = nextLetter(marks);
      if (!id) {
        mapSay('26 repères au plus : retirez-en sous la carte.', 6000);
        return;
      }
      marks.push({ id, lat: p.lat, lon: p.lon, name: '' });
      save();
      from = `m${id}`;
      if (!points().some((q) => q.k === to)) to = 'cur';
      told = id;
      mapSay(`Repère ${id} posé.`, 6000);
      drawMarks();
      refresh();
    },
    moving: moveTo,
    unmoved: moveDone,
    touched: (p) => deco.touched(p),
    open3d: () => deco.measured(last && [last.a, last.b], true),
    // « Décollage drone » : un seul décollage, déplacé s'il est déjà posé ; js/map/los.js vérifie la vue directe
    takeoff(p) {
      let m = marks.find((x) => x.name === DECO);
      if (!m) {
        const id = nextLetter(marks);
        if (!id) {
          mapSay('26 repères au plus : retirez-en sous la carte.', 6000);
          return;
        }
        m = { id, name: DECO };
        marks.push(m);
      }
      Object.assign(m, { lat: p.lat, lon: p.lon });
      save();
      from = `m${m.id}`;
      drawMarks();
      refresh();
      deco.placed(from);
    },
    changed(pts) {
      track = pts;
      refresh();
    }
  });
  $('markList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-mdel]');
    if (!b) return;
    if (moveNow() && moveNow().id === b.dataset.mdel) stopMove();
    marks = marks.filter((m) => m.id !== b.dataset.mdel);
    save();
    drawMarks();
    refresh();
  });
  $('markList').addEventListener('change', (e) => {
    const k = marks.find((x) => x.id === e.target.dataset.mkind);
    if (k) {
      if (cleanKind(e.target.value)) k.kind = e.target.value;
      else delete k.kind;
      save();
      drawMarks();
      refresh();
      $('markList').querySelector(`[data-mkind="${k.id}"]`).focus({ preventScroll: true });
      return;
    }
    const m = marks.find((x) => x.id === e.target.dataset.mname);
    if (!m) return;
    m.name = e.target.value.trim().slice(0, 30);
    save();
    pins();
    refresh();
  });
  $('measA').addEventListener('change', (e) => {
    from = e.target.value;
    to = $('measB').value;
    refresh();
  });
  $('measB').addEventListener('change', (e) => {
    to = e.target.value;
    from = $('measA').value;
    refresh();
  });
  $('measSwap').addEventListener('click', () => {
    [from, to] = [$('measB').value, $('measA').value];
    refresh();
  });
  $('measCopy').addEventListener('click', () => {
    if (last) copy(text(), $('measCopy'));
  });
  $('measOut').addEventListener('pointerdown', touchProfile);
  $('measOut').addEventListener('pointermove', (e) => {
    if (e.buttons || e.pointerType === 'mouse') touchProfile(e);
  });
  drawMarks();
  refresh();
}
