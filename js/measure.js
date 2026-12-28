/* Repères posés à la main sur la carte (piste, parking, point d'écoute...) et mesure entre deux points : distance,
   dénivelé, pente, azimut, passages raides, temps de montée. Calcul sans DOM, testé sous Node ; altitudes : place.js. */
import { distM, bearing } from './parser.js';
import { $, esc, f6, fmtDist, copy, CARD, state } from './util.js';
import { altitudes, fmtAlt, fmtDelta } from './place.js';
import { samplePath, climbs, profileSvg } from './profile.js';
import { hookMap, setMarks, setMeasure, mapSay, probe } from './map.js';
import { cleanKind, kindName, kindPin, kindCls, kindSelect, useButtons } from './kinds.js';

// ---------- Calculs ----------
const STEP = 10, // tronçons de 10 m...
  MAX = 200, // ... tant qu'il en faut moins de 200 ; au-delà, tronçons plus longs
  CLIFF = 55, // degrés : barre ou falaise, la ligne ne se passe pas à pied
  STEEP = 30, // degrés : pente à partir de laquelle une avalanche de plaque peut partir
  deg = (dz, d) => (Math.atan2(dz, d) * 180) / Math.PI;
export const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Échantillons en ligne droite de a à b, tous les 10 m environ. */
export function sampleLine(a, b) {
  return samplePath([a, b], Math.min(MAX, Math.max(2, Math.round(distM(a, b) / STEP) + 1)));
}
/**
 * Mesure le long des échantillons s (sampleLine), d'altitudes zs. coarse : altitudes d'un modèle à large maille (hors de
 * France) : la pente de chaque tronçon n'aurait pas de sens.
 * Retour : { d (m, à plat), b (azimut), z0, z1, dz, pct, deg (pente moyenne), real (m, dans la pente), up, down,
 * step (longueur d'un tronçon), max (° du plus raide), steep : [[de, à], ...] passages à 30° ou plus, en m depuis a }.
 */
export function measure(s, zs, coarse) {
  const n = s.length - 1,
    d = s[n].d,
    out = { d, b: bearing(s[0], s[n]) };
  if (!zs || zs.length !== s.length || zs.some((z) => typeof z !== 'number') || d < 1) return out;
  const dz = zs[n] - zs[0],
    c = climbs(zs);
  let max = 0,
    real = 0;
  const steep = [];
  for (let i = 1; i <= n; i++) {
    const l = s[i].d - s[i - 1].d,
      a = Math.abs(deg(zs[i] - zs[i - 1], l));
    real += Math.hypot(l, zs[i] - zs[i - 1]);
    if (a > max) max = a;
    if (a < STEEP) continue;
    const last = steep[steep.length - 1];
    if (last && last[1] === s[i - 1].d) last[1] = s[i].d;
    else steep.push([s[i - 1].d, s[i].d]);
  }
  Object.assign(out, { z0: zs[0], z1: zs[n], dz, pct: (dz * 100) / d, deg: deg(dz, d), up: c.up, down: c.down, real });
  if (!coarse) Object.assign(out, { step: d / n, max, steep });
  return out;
}
/**
 * Temps de marche hors sentier, en minutes [de, à] : 300 m de montée ou 500 m de descente à l'heure, 4 km/h à plat, le
 * plus long des deux plus la moitié de l'autre (règle des panneaux de randonnée) ; jusqu'à un tiers de plus.
 */
export function walk(m) {
  const v = m.up / 300 + m.down / 500,
    h = m.d / 4000,
    t = (Math.max(v, h) + Math.min(v, h) / 2) * 60,
    r = (x) => Math.max(5, Math.round(x / 5) * 5);
  return [r(t), r((t * 4) / 3)];
}
/** Première lettre libre ; '' si toutes sont prises. */
export function nextLetter(marks) {
  return [...LETTERS].find((l) => !marks.some((m) => m.id === l)) || '';
}
/** Repères gardés sur le téléphone, relus : ce qui n'en est pas est écarté. */
export function cleanMarks(v) {
  const out = [];
  (Array.isArray(v) ? v : []).forEach((m) => {
    if (!m || !isFinite(m.lat) || !isFinite(m.lon) || Math.abs(m.lat) > 90 || Math.abs(m.lon) > 180) return;
    if (typeof m.id !== 'string' || m.id.length !== 1 || !LETTERS.includes(m.id) || out.some((o) => o.id === m.id))
      return;
    const o = { id: m.id, lat: +m.lat, lon: +m.lon, name: String(m.name || '').slice(0, 30) };
    if (cleanKind(m.kind)) o.kind = m.kind;
    out.push(o);
  });
  return out;
}
const NB = '\u00a0',
  glue = (t) => t.replace(/(\d) (?=(m|km|%|min|h|\d)\b|%)/g, `$1${NB}`); // un nombre et son unité ne se séparent pas
const n1 = (v) => v.toFixed(1).replace('.', ',');
const mins = (t) => (t < 60 ? `${t} min` : `${Math.floor(t / 60)} h ${String(t % 60).padStart(2, '0')}`);
/** Lignes du tableau [nom, valeur], puis remarques. */
export function measureLines(m) {
  const rows = [
      ['Distance à plat', fmtDist(m.d)],
      ['Azimut', `${Math.round(m.b) % 360}° ${CARD[Math.round(m.b / 22.5) % 16]}`]
    ],
    notes = [];
  if (m.dz === undefined) return { rows, notes };
  rows.splice(
    1,
    0,
    ['Dénivelé', `${fmtDelta(m.dz)} (de ${fmtAlt(m.z0)} à ${fmtAlt(m.z1)})`],
    ['Pente moyenne', `${Math.round(Math.abs(m.pct))} %, soit ${n1(Math.abs(m.deg))}°`],
    ['Distance dans la pente', fmtDist(m.real)]
  );
  if (Math.min(m.up, m.down) >= 5) rows.push(['Montée / descente', `${fmtDelta(m.up)} / ${fmtDelta(-m.down)}`]);
  const w = walk(m),
    cliff = m.max >= CLIFF;
  if (cliff)
    notes.push(
      `Barre ou falaise sur cette ligne (${Math.round(m.max)}°) : elle ne se passe pas à pied, cherchez un autre accès.`
    );
  else rows.push(['À pied, hors sentier', w[0] === w[1] ? `environ ${mins(w[0])}` : `${mins(w[0])} à ${mins(w[1])}`]);
  if (m.steep) {
    rows.push(['Tronçon le plus raide', `${Math.round(m.max)}°`]);
    if (m.steep.length) {
      const at = m.steep.slice(0, 4).map(([a, b]) => `${Math.round(a)} à ${Math.round(b)} m`);
      notes.push(
        `30° ou plus : de ${at.join(', de ')}${m.steep.length > 4 ? '…' : ''} du départ. Avec de la neige, une avalanche de plaque y est possible : consultez le bulletin avant de monter.`
      );
    }
    if (m.step > STEP * 1.5)
      notes.push(`Pente lue par tronçons de ${Math.round(m.step)} m : un passage raide plus court n'apparaît pas.`);
  } else notes.push('Hors de France, altitudes approchées (un point tous les 90 m) : passages raides non mesurés.');
  if (Math.abs(m.deg) >= 25) notes.push('Descendre un animal porté dans cette pente peut demander une corde.');
  if (Math.abs(m.deg) >= 10)
    notes.push(
      `20 m d'erreur sur un point, dans le sens de la pente, changent son altitude d'environ ${Math.round(
        20 * Math.tan((Math.abs(m.deg) * Math.PI) / 180)
      )} m.`
    );
  notes.push(
    'Ligne droite sur le terrain nu : ni petites barres rocheuses ni végétation. Temps à la louche, plus long de nuit, avec du matériel, sur neige ou sol gelé.'
  );
  return { rows, notes };
}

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
        }">${kindSelect(m.kind, `data-mkind="${m.id}"`, `du repère ${m.id}`)}${useButtons(`m${m.id}`)}</li>`
    )
    .join('');
  setMarks(marks);
}

// ---------- Mesure ----------
// Points mesurables ; k : clé gardée quand la liste change
let track = [],
  deco = { placed() {}, changed() {}, touched() {}, measured() {} };
/**
 * Ce que les points annoncent à js/los.js : placed(clé) décollage posé, changed() points changés, touched({ lat, lon })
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
  last.prof = zs ? profileSvg(s, zs, fmtDist, ['De', 'À']) : null;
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
    x = ((e.clientX - r.left) / r.width) * 600,
    far = (q) => Math.abs(last.prof.x(q.d) - x);
  probe(last.s.reduce((u, v) => (far(v) < far(u) ? v : u)));
}

export function initMeasure() {
  load();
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
    touched: (p) => deco.touched(p),
    open3d: () => deco.measured(last && [last.a, last.b], true),
    // « Décollage drone » : un seul décollage, déplacé s'il est déjà posé ; js/los.js vérifie la vue directe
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
    setMarks(marks);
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
