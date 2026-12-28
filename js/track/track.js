/* Suivi de plusieurs points, la tuile : un animal perdu signalé le matin, puis à nouveau le soir. Nom de l'animal, liste
   des points, relief, partage, reprise d'un suivi enregistré ; les calculs (étapes, bilan, message, lien, GPX) sont dans
   track-calc.js. */
import { distM, bearing } from '../core/parser.js';
import { fmtDist, fmtWhen, f6, $, esc, copy, openTile } from '../core/util.js';
import { setTrack, fitTrack, probe } from '../map/map.js';
import { shareText, shareFile, gpxSaid } from '../share/share.js';
import { altitudes, fmtAlt, fmtDelta } from '../map/place.js';
import { samplePath, pointAlts, climbs, slope, profileSvg } from '../map/profile.js';
import { cleanKind, isAnimal, kindPin, kindCls, kindSelect, useButtons } from '../core/kinds.js';
import {
  mergeTracks,
  validPos,
  placePoint,
  isDup,
  whatText,
  animalIds,
  card,
  fmtDur,
  legs,
  stats,
  fmtSpeed,
  trackText,
  encodeTrack,
  toGPX,
  parseGPX,
  decodeTrack
} from './track-calc.js';

// ---------- Tuile « Suivi des points » ----------
const KEY = 'esam-gps-track',
  NAME = 'esam-gps-track-name';
export function trackName() {
  try {
    return localStorage.getItem(NAME) || '';
  } catch (e) {
    return '';
  }
}
function setName(n) {
  try {
    localStorage.setItem(NAME, (n || '').slice(0, 40));
  } catch (e) {}
}
// Champ du nom vide : le rappel s'affiche dessous (champ neutre, le rouge est réservé au doute sur des coordonnées)
function nameMark() {
  const empty = !$('trackName').value.trim();
  $('trackName').classList.toggle('empty', empty);
  $('gpxName').hidden = !empty;
}
// Texte du choix au démarrage : quel suivi est en cours, combien de points, depuis quand
export function resumeText(name, pts) {
  const n = pts.length,
    last = pts[n - 1];
  return `Suivi en cours${name ? ` : « ${name} »` : ' sans nom'} · ${n} point${n > 1 ? 's' : ''}${
    last ? `, dernier le ${fmtWhen(last.t)}` : ''
  }. Le continuer ou repartir de zéro ?`;
}
// Question du démarrage affichée (en tête de page) ou retirée
function showResume(on) {
  $('resume').hidden = !on;
  $('dogCard').hidden = !on;
}
// Ouverture de l'appli avec un suivi déjà enregistré : choisir de le continuer ou de repartir de zéro
export function askResume() {
  const pts = loadTrack();
  showResume(!!pts.length);
  if (pts.length) $('resumeTxt').textContent = resumeText(trackName(), pts);
}
function appUrl() {
  return location.origin + location.pathname;
}
// Suivi reçu (lien ou fichier) : remplace un suivi vide, complète un suivi du même nom, demande sinon.
// Retour : message pour l'utilisateur.
export function importTrack(tr) {
  if (!tr || !tr.points.length) return 'Aucun point dans ce suivi.';
  const cur = loadTrack();
  const curName = trackName();
  let msg;
  if (!cur.length || (tr.name && curName && tr.name === curName) || !tr.name || !curName) {
    const merged = mergeTracks(cur, tr.points),
      added = merged.length - cur.length;
    save(merged);
    if (tr.name && !curName) setName(tr.name);
    msg = cur.length
      ? `${added} point${added > 1 ? 's' : ''} ajouté${added > 1 ? 's' : ''} au suivi${
          curName ? ` « ${curName} »` : ''
        }`
      : `Suivi${tr.name ? ` « ${tr.name} »` : ''} repris : ${tr.points.length} point${tr.points.length > 1 ? 's' : ''}`;
  } else if (
    confirm(
      `Un suivi « ${curName} » (${cur.length} points) est déjà sur ce téléphone. Le remplacer par « ${tr.name} » (${
        tr.points.length
      } points) ? Annuler le garde tel quel.`
    )
  ) {
    save(mergeTracks([], tr.points));
    setName(tr.name);
    msg = `Suivi « ${tr.name} » repris : ${tr.points.length} point${tr.points.length > 1 ? 's' : ''}`;
  } else return `Suivi « ${curName} » gardé, rien n\u2019a été importé.`;
  showResume(false);
  drawTrack();
  openTrack(true);
  return msg;
}

export function loadTrack() {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(t)
      ? t.filter(
          (p) => p && validPos(p.lat, p.lon) && typeof p.lat === 'number' && typeof p.lon === 'number' && isFinite(p.t)
        )
      : [];
  } catch (e) {
    return [];
  }
}
// Le suivi est toujours dans l'ordre des dates (tri stable : deux points à la même date gardent leur ordre d'entrée)
function save(pts) {
  pts.sort((a, b) => a.t - b.t);
  try {
    localStorage.setItem(KEY, JSON.stringify(pts));
  } catch (e) {}
}
// Question du démarrage (continuer le suivi déjà sur ce téléphone, ou repartir de zéro) encore sans réponse : rien
// n'entre au suivi d'ici là, pour ne pas mêler les points d'un animal à ceux d'un autre
export function resumePending() {
  return !$('resume').hidden;
}
// Le point p ({ lat, lon, t, label, key }, voir placePoint) entre dans le suivi, ou y corrige le point de la même
// photo. scroll : la tuile du suivi s'ouvre et l'écran y va (ajout demandé par le bouton) ; sinon elle reste
// comme elle est (repliée par défaut, son résumé suit). date : la date suit aussi.
// Retour : { n : numéro du point dans le suivi, how : voir placePoint }, ou { n : 0, how : 'held' } tant que la
// question du démarrage attend sa réponse
export function putPoint(p, scroll, date) {
  if (resumePending()) return { n: 0, how: 'held' };
  const r = placePoint(loadTrack(), p, date);
  save(r.pts);
  drawTrack();
  if (scroll) openTrack(true);
  return { n: r.pts.indexOf(r.p) + 1, how: r.how };
}
// Point n (à partir de 1, voir findPoint) retiré du suivi, comme par son bouton ✕ : vérification d'un point annulée
export function dropPoint(n) {
  const pts = loadTrack();
  if (!(n >= 1 && n <= pts.length)) return;
  pts.splice(n - 1, 1);
  save(pts);
  drawTrack();
}
// Numéro (à partir de 1) du point du suivi qui porte la photo key, sinon du même signalement que c (isDup), sinon 0.
// anyDate : à défaut, un point à la même position (point repris du suivi, dont la date a pu être corrigée depuis)
export function findPoint(c, key, anyDate) {
  const pts = loadTrack();
  let i = key ? pts.findIndex((x) => x.k === key) : -1;
  if (i < 0 && c) i = pts.findIndex((x) => isDup(x, c));
  if (i < 0 && c && anyDate) i = pts.findIndex((x) => distM(x, c) < 0.5);
  return i + 1;
}
// Point n (à partir de 1) en clair, pour ne pas en saisir ou en envoyer un autre :
// « Point 2 du suivi · Animal aperçu, près du lac · 02/11 08:12 »
export function pointText(n) {
  const p = loadTrack()[n - 1];
  return p ? [`Point ${n} du suivi`, whatText(p), fmtWhen(p.t)].filter(Boolean).join(' · ') : '';
}
// Type du point n (à partir de 1), et son choix
export function kindOfPoint(n) {
  const p = loadTrack()[n - 1];
  return p ? cleanKind(p.kind) : '';
}
export function setPointKind(n, kind) {
  const pts = loadTrack(),
    p = pts[n - 1];
  if (!p) return;
  if (cleanKind(kind)) p.kind = kind;
  else delete p.kind;
  save(pts);
  drawTrack();
}
// Tuile du suivi dépliée ; scroll : l'écran y va
function openTrack(scroll) {
  const d = $('trackCard');
  d.hidden = false;
  d.open = true;
  if (scroll) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
}
// valeur d'un champ datetime-local (heure locale, sans secondes)
function localVal(t) {
  const d = new Date(t),
    p = function (n) {
      return (n < 10 ? '0' : '') + n;
    };
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
// Pour le point affiché : sa position par rapport à la dernière position de l'animal au suivi (texte court, ou '')
export function trackInfo(c) {
  const pts = loadTrack(),
    n = c ? animalIds(pts).pop() + 1 : 0;
  if (!n) return '';
  const last = pts[n - 1],
    d = distM(last, c);
  if (d < 1) return `Même position que le point ${n} du suivi.`;
  const b = bearing(last, c);
  return `À ${fmtDist(d)} du point ${n} du suivi (${fmtWhen(last.t)}), cap ${Math.round(b)}° ${card(
    b
  )}, il y a ${fmtDur(Date.now() - last.t)}.`;
}
// ---------- Relief : altitudes du terrain le long du suivi (réseau), gardées tant que les points ne changent pas ----------
// Le parcours est celui de l'animal (ids : ses points) ; les altitudes sont celles de tous les points
let relief = { id: '', ids: [], samples: [], zs: null, alts: [], wait: false },
  prof = null;
function reliefOf(pts) {
  const ids = animalIds(pts),
    people = pts.filter((p) => !isAnimal(p)),
    samples = samplePath(
      ids.map((i) => pts[i]),
      100
    ),
    at = (l) => l.map((q) => `${q.lat.toFixed(5)},${q.lon.toFixed(5)}`).join(';'),
    id = `${ids.join()}|${at(samples)}|${at(people)}`;
  if (id !== relief.id) {
    relief = {
      id,
      ids,
      samples,
      zs: null,
      alts: pts.map(() => null),
      wait: false
    };
    if (pts.length && typeof navigator !== 'undefined' && navigator.onLine) {
      const mine = relief;
      mine.wait = true;
      Promise.all([samples.length ? altitudes(samples) : [], people.length ? altitudes(people) : []]).then(
        ([zs, zp]) => {
          if (relief !== mine) return;
          const along = pointAlts(samples, zs, ids.length);
          mine.zs = zs;
          mine.alts = pts.map((p, i) => (isAnimal(p) ? along[ids.indexOf(i)] : zp[people.indexOf(p)]));
          mine.wait = false;
          drawTrack();
        },
        () => {
          if (relief !== mine) return;
          mine.wait = false;
          relief.id = ''; // nouvel essai au prochain affichage
          drawProfile();
        }
      );
    }
  }
  return relief;
}
function drawProfile() {
  const box = $('trackProfile');
  if (!box) return;
  const R = relief;
  prof =
    R.zs && R.samples.length > 1
      ? profileSvg(
          R.samples,
          R.zs,
          fmtDist,
          R.ids.map((i) => String(i + 1))
        )
      : null;
  if (prof) {
    box.innerHTML = `<div class="pf-h"><span class="lbl flush">Relief</span><small id="pfRead">Touchez le profil pour lire l’altitude</small></div>${
      prof.svg
    }<p class="hint flush">Terrain en ligne droite d’un point au suivant : le trajet réel de l’animal peut contourner.</p>`;
  } else
    box.innerHTML =
      relief.samples.length > 1
        ? `<p class="hint flush">${
            R.wait ? 'Relief du parcours : chargement…' : 'Relief du parcours : réseau nécessaire.'
          }</p>`
        : '';
}
// Lecture du profil au doigt : altitude et distance sous le doigt, repère sur la carte
function readProfile(e) {
  const svg = e.target.closest && e.target.closest('svg.pf');
  if (!svg || !prof || !relief.zs) return;
  const r = svg.getBoundingClientRect();
  const vx = ((e.clientX - r.left) / r.width) * 600;
  let best = -1;
  let bd = Infinity;
  relief.samples.forEach((q, i) => {
    if (typeof relief.zs[i] !== 'number') return;
    const dd = Math.abs(prof.x(q.d) - vx);
    if (dd < bd) {
      bd = dd;
      best = i;
    }
  });
  if (best < 0) return;
  const q = relief.samples[best],
    cur = $('pfCur');
  cur.setAttribute('x1', prof.x(q.d));
  cur.setAttribute('x2', prof.x(q.d));
  cur.setAttribute('visibility', 'visible');
  $('pfRead').textContent = `${fmtAlt(relief.zs[best])} · à ${fmtDist(q.d)} du point ${relief.ids[0] + 1}${
    q.k >= 0 ? ` (point ${relief.ids[q.k] + 1})` : ''
  }`;
  probe(q);
}

export function drawTrack() {
  const pts = loadTrack(),
    L = legs(pts),
    s = stats(pts),
    R = reliefOf(pts),
    A = R.alts,
    P = R.ids.map((i) => A[i]), // altitudes le long du trajet de l'animal
    cl = climbs(P);
  $('trackCard').hidden = !pts.length;
  setTrack(pts);
  if (document.activeElement !== $('trackName')) $('trackName').value = trackName();
  nameMark();
  $('trackOne').hidden = R.ids.length > 1;
  if (!pts.length) {
    $('trackSum').textContent = '';
    $('trackList').innerHTML = '';
    $('trackStats').innerHTML = '';
    drawProfile();
    return;
  }
  $('trackSum').textContent =
    `${trackName() || 'sans nom'} · ${pts.length} pt${pts.length > 1 ? 's' : ''}${L.length ? ` · ${fmtDist(s.total)}` : ''}`;
  $('trackList').innerHTML = pts
    .map((p, i) => {
      const leg = L.find((l) => l.i === i),
        was = leg ? A[leg.from] : null;
      return (
        `<li class="tp"><div class="tp-h"><span class="tp-n${kindCls(p.kind)}">${
          kindPin(p.kind, i + 1) || i + 1
        }</span><button class="tp-c" type="button" data-copy="${f6(p.lat)}, ${f6(p.lon)}">${f6(p.lat)}, ${f6(
          p.lon
        )}</button><button class="tp-x" type="button" data-tdel="${i}" aria-label="Retirer le point ${
          i + 1
        }">✕</button></div>` +
        `<div class="tp-e"><input type="datetime-local" data-tt="${i}" value="${localVal(
          p.t
        )}" aria-label="Date et heure du point ${i + 1}"><input type="text" data-tl="${i}" value="${esc(
          p.label || ''
        )}" placeholder="Étiquette (ex. collier 8 h)" aria-label="Étiquette du point ${i + 1}"></div>${kindSelect(
          p.kind,
          `data-tp="${i}"`,
          `du point ${i + 1}`
        )}${
          A[i] !== null
            ? `<div class="tp-z"><b>${fmtAlt(A[i])}</b>${was !== null ? zTag(A[i] - was, leg.d) : ''}</div>`
            : ''
        }${
          leg
            ? `<div class="tp-l">${fmtDist(leg.d)} depuis le point ${leg.from + 1} · cap ${Math.round(leg.b)}° ${card(leg.b)} · ${
                leg.v !== null
                  ? `en ${fmtDur(leg.dt)} (${fmtSpeed(leg.v)})`
                  : leg.dt > 0
                    ? `en ${fmtDur(leg.dt)} (vérifiez les dates)`
                    : 'dates à corriger'
              }</div>`
            : ''
        }${useButtons(`t${i}`, true)}</li>`
      );
    })
    .join('');
  $('trackStats').innerHTML = L.length
    ? `<div><span>Parcouru</span><b>${fmtDist(s.total)}</b></div><div><span>Durée</span><b>${fmtDur(
        s.dt
      )}</b></div><div><span>Vitesse</span><b>${
        s.v !== null ? fmtSpeed(s.v) : '-'
      }</b></div><div><span>Vol d’oiseau</span><b>${fmtDist(s.direct)}</b><small>cap ${Math.round(s.bearing)}° ${card(
        s.bearing
      )}</small></div>${
        P[0] !== null && P[P.length - 1] !== null
          ? `<div><span>Dénivelé</span><b>${fmtDelta(P[P.length - 1] - P[0])}</b><small>${fmtDelta(
              cl.up
            )} / ${fmtDelta(-cl.down)} entre points</small></div>`
          : ''
      }`
    : '';
  drawProfile();
}
// Montée / descente d'une étape : flèche, dénivelé, pente moyenne
function zTag(dz, d) {
  const sl = slope(dz, d),
    cls = Math.abs(dz) < 5 ? 'flat' : dz > 0 ? 'up' : 'down';
  return ` <span class="zt ${cls}">${cls === 'flat' ? '→' : cls === 'up' ? '↗' : '↘'} ${fmtDelta(dz)}${
    sl !== null && cls !== 'flat' ? ` · pente ${Math.round(Math.abs(sl))} %` : ''
  }</span>`;
}
// Ce que la tuile vient de faire (partage, copie, import), sous les boutons de partage, avec l'heure
function trackSay(t) {
  $('trackMsg').hidden = false;
  $('trackMsg').textContent =
    `${new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })} · ${t}.`;
}
let onName = function () {};
// onChange : appelé quand le nom ou les points changent par la tuile (le bouton d'ajout du point affiché se met à jour)
export function initTrack(onChange) {
  onName = onChange || onName;
  $('trackProfile').addEventListener('pointerdown', readProfile);
  $('trackProfile').addEventListener('pointermove', (e) => {
    if (e.buttons || e.pointerType === 'mouse') readProfile(e);
  });
  $('trackList').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tdel]');
    if (!b) return;
    const pts = loadTrack();
    pts.splice(+b.dataset.tdel, 1);
    save(pts);
    drawTrack();
    onName(); // sous le point affiché, « Point N du suivi » suit
  });
  $('trackList').addEventListener('change', (e) => {
    const el = e.target,
      pts = loadTrack();
    if (el.dataset.tp !== undefined) {
      setPointKind(+el.dataset.tp + 1, el.value);
      $('trackList').querySelector(`[data-tp="${el.dataset.tp}"]`).focus({ preventScroll: true });
      onName();
      return;
    }
    if (el.dataset.tt !== undefined) {
      const t = new Date(el.value).getTime();
      if (isFinite(t)) pts[+el.dataset.tt].t = t;
    } else if (el.dataset.tl !== undefined) pts[+el.dataset.tl].label = el.value.slice(0, 40);
    else return;
    save(pts);
    drawTrack();
    onName(); // le point affiché, s'il est au suivi, dit sa date et son étiquette
  });
  $('trackName').addEventListener('input', nameMark);
  $('trackName').addEventListener('change', () => {
    setName($('trackName').value.trim());
    drawTrack();
    onName();
  });
  $('trackShare').addEventListener('click', () => {
    shareText(trackText(loadTrack(), trackName(), relief.alts), $('trackShare'), {
      title: 'Suivi ESAM',
      done: (how) => trackSay(how === 'shared' ? 'Suivi partagé' : 'Suivi copié : collez-le dans la conversation')
    });
  });
  $('trackCopy').addEventListener('click', () => {
    copy(trackText(loadTrack(), trackName(), relief.alts), $('trackCopy')).then((ok) => {
      if (ok) trackSay('Suivi copié : collez-le dans la conversation');
    });
  });
  // reprendre ailleurs : lien (ouvert sur un autre téléphone, le suivi s'y installe), fichier GPX, import
  $('trackLink').addEventListener('click', () => {
    const u = `${appUrl()}#${encodeTrack(trackName(), loadTrack())}`;
    shareText(
      `Suivi ESAM${trackName() ? ` · ${trackName()}` : ''} : ouvrir ce lien dans GPS ESAM pour le poursuivre\n${u}`,
      $('trackLink'),
      {
        title: 'Suivi ESAM',
        done: (how) => trackSay(how === 'shared' ? 'Lien du suivi partagé' : 'Lien du suivi copié')
      }
    );
  });
  $('trackLinkCopy').addEventListener('click', () => {
    copy(`${appUrl()}#${encodeTrack(trackName(), loadTrack())}`, $('trackLinkCopy'));
  });
  $('trackGpx').addEventListener('click', () => {
    const n = (trackName() || 'suivi').replace(/[^\w\u00C0-\u017F-]+/g, '_');
    shareFile(toGPX(trackName(), loadTrack()), `suivi-${n}.gpx`, (how) => {
      if (how !== 'cancel') trackSay(gpxSaid(how));
    });
  });
  $('trackFile').addEventListener('change', (e) => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    f.text().then((txt) => {
      const tr = /^\s*</.test(txt) ? parseGPX(txt) : decodeTrack((txt.match(/#(s=.*)$/m) || [])[1]);
      $('trackMsg').hidden = false;
      $('trackMsg').textContent = tr ? importTrack(tr) : 'Fichier non reconnu : GPX ou lien de suivi attendu.';
      onName();
    });
  });
  $('trackFit').addEventListener('click', () => {
    openTile('map');
    fitTrack();
    $('mapCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('trackClear').addEventListener('click', () => {
    if (
      !loadTrack().length ||
      !confirm(
        'Vider le suivi ? Les points et leurs dates seront perdus (sauf s\u2019il a été partagé en lien ou en GPX).'
      )
    )
      return;
    save([]);
    setName('');
    showResume(false);
    drawTrack();
    onName();
  });
  // réponse à la question du démarrage : le suivi reste replié (son résumé dit où il en est), la carte le montre
  $('resumeGo').addEventListener('click', () => {
    showResume(false);
    onName(); // les points lus en attendant la réponse entrent dans le suivi continué
    openTile('map');
    fitTrack();
  });
  $('resumeNew').addEventListener('click', () => {
    const n = trackName();
    if (!confirm(`Effacer le suivi${n ? ` « ${n} »` : ''} et ses ${loadTrack().length} points pour repartir de zéro ?`))
      return;
    showResume(false);
    save([]);
    setName('');
    drawTrack();
    onName();
  });
  $('trackCard').addEventListener('toggle', () => {
    if ($('trackCard').open) drawTrack();
  });
  drawTrack();
}
