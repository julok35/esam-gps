/* Suivi de plusieurs points (sans DOM pour la partie calcul, testée sous Node) : un animal perdu signalé le matin,
   puis à nouveau le soir : distance parcourue entre les signalements, direction, vitesse, pour suivre sa progression. */
import { distM, bearing } from './parser.js';
import { fmtDist, fmtWhen, CARD, f6, $, esc, copy, openTile } from './util.js';
import { setTrack, fitTrack, probe } from './map.js';
import { shareText, shareFile, gpxSaid } from './share.js';
import { altitudes, fmtAlt, fmtDelta } from './place.js';
import { samplePath, pointAlts, climbs, slope, profileSvg } from './profile.js';
import { cleanKind, kindName, kindFrom, isAnimal, kindPin, kindCls, kindSelect, useButtons } from './kinds.js';

/**
 * Point du suivi : { lat, lon, t : date en ms, label : étiquette libre (facultative), kind : type (facultatif, voir
 * js/kinds.js) }.
 * Étape entre deux positions successives de l'animal (celles des personnes sont sautées) : { i : index du point
 * d'arrivée, from : index du point de départ, d : distance (m), b : cap (°), dt : durée (ms), v : vitesse en m/h (null
 * si durée nulle ou négative) }.
 */
const MIN_DT = 10 * 60000; // sous 10 minutes entre deux points, la vitesse n'a pas de sens (dates à corriger)
export function legs(points) {
  const ids = animalIds(points);
  return ids.slice(1).map((i, n) => {
    const from = ids[n],
      a = points[from],
      b = points[i],
      d = distM(a, b),
      dt = b.t - a.t;
    return { i, from, d, b: bearing(a, b), dt, v: dt >= MIN_DT ? (d * 3600000) / dt : null };
  });
}
// Index des positions de l'animal
function animalIds(points) {
  return points.map((p, i) => i).filter((i) => isAnimal(points[i]));
}

// Bilan du trajet de l'animal : distance cumulée, durée totale, vitesse moyenne, distance et cap à vol d'oiseau de sa
// première à sa dernière position
export function stats(all) {
  const L = legs(all),
    points = all.filter(isAnimal);
  let total = 0;
  L.forEach((l) => {
    total += l.d;
  });
  const first = points[0],
    last = points[points.length - 1],
    dt = points.length > 1 ? last.t - first.t : 0;
  return {
    n: points.length,
    total,
    dt,
    v: dt >= MIN_DT ? (total * 3600000) / dt : null,
    direct: points.length > 1 ? distM(first, last) : 0,
    bearing: points.length > 1 ? bearing(first, last) : null,
    last: L.length ? L[L.length - 1] : null
  };
}

export function card(b) {
  return CARD[Math.round(b / 22.5) % 16];
}

// Durée lisible : « 25 min », « 9 h 33 », « 2 j 4 h »
export function fmtDur(ms) {
  if (!(ms > 0)) return '0 min';
  const m = Math.round(ms / 60000),
    h = Math.floor(m / 60),
    d = Math.floor(h / 24);
  if (d) return `${d} j ${h % 24} h`;
  if (h) return `${h} h ${m % 60 < 10 ? '0' : ''}${m % 60}`;
  return `${m} min`;
}

// Vitesse lisible en m/h ou km/h
export function fmtSpeed(v) {
  if (v === null || !isFinite(v)) return '';
  return v < 1000 ? `${Math.round(v)} m/h` : `${(v / 1000).toFixed(1).replace('.', ',')} km/h`;
}

// Message de partage du suivi : chaque point, puis chaque étape, puis le bilan.
// alts : altitudes du terrain aux points (null si inconnue), facultatives
export function trackText(points, name, alts) {
  if (!points.length) return '';
  const A = alts && alts.length === points.length ? alts : null,
    za = function (i) {
      return A && A[i] !== null && A[i] !== undefined;
    },
    L = legs(points),
    s = stats(points),
    ids = animalIds(points),
    out = [`Suivi ESAM${name ? ` · ${name}` : ''} : ${points.length} point${points.length > 1 ? 's' : ''}`];
  points.forEach((p, i) => {
    out.push(
      `${i + 1}. ${fmtWhen(p.t)}${whatText(p) ? ` ${whatText(p)}` : ''} : ${f6(p.lat)}, ${f6(
        p.lon
      )}${za(i) ? `, alt. ${fmtAlt(A[i])}` : ''}`
    );
    const l = L.find((x) => x.i === i);
    if (l)
      out.push(
        `   ${fmtDist(l.d)} depuis le point ${l.from + 1}, cap ${Math.round(l.b)}° ${card(l.b)}${
          za(i) && za(l.from) ? `, dénivelé ${fmtDelta(A[i] - A[l.from])}` : ''
        }, en ${fmtDur(l.dt)}${l.v !== null ? ` (${fmtSpeed(l.v)})` : ''}`
      );
  });
  const a = ids[0],
    z = ids[ids.length - 1];
  if (ids.length > 1)
    out.push(
      `Total : ${fmtDist(s.total)} en ${fmtDur(s.dt)}${s.v !== null ? ` (${fmtSpeed(s.v)})` : ''}, ${fmtDist(
        s.direct
      )} à vol d’oiseau du premier au dernier point, cap ${Math.round(s.bearing)}° ${card(
        s.bearing
      )}${za(a) && za(z) ? `, dénivelé ${fmtDelta(A[z] - A[a])}` : ''}`
    );
  return out.join('\n');
}
// Ce qu'est un point, en clair : « Animal aperçu, près du lac », l'un des deux, ou ''
function whatText(p) {
  return [kindName(p.kind), p.label].filter(Boolean).join(', ');
}

// ---------- Reprendre le suivi plus tard ou sur un autre appareil ----------
// Lien : fragment « s= » de l'adresse de l'appli, nom puis points « lat,lon,secondes,étiquette,type » séparés par ~
// (nom et étiquettes encodés pour l'adresse ; type absent s'il n'est pas précisé, ignoré par les versions d'avant 1.51). Décodage tolérant : un point mal formé est ignoré.
export function encodeTrack(name, points) {
  return `s=${encodeURIComponent(name || '')}${points
    .map(
      (p) =>
        `~${f6(p.lat)},${f6(p.lon)},${Math.round(p.t / 1000)},${encodeURIComponent(p.label || '')}${
          cleanKind(p.kind) ? `,${p.kind}` : ''
        }`
    )
    .join('')}`;
}
// Point avec son type, s'il est connu
function typed(p, kind) {
  if (cleanKind(kind)) p.kind = kind;
  return p;
}
function validPos(lat, lon) {
  return isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
}
export function decodeTrack(hash) {
  const h = (hash || '').replace(/^#/, '');
  if (h.indexOf('s=') !== 0) return null;
  const parts = h.slice(2).split('~'),
    dec = function (x) {
      try {
        return decodeURIComponent(x);
      } catch (e) {
        return x;
      }
    },
    pts = [];
  for (let i = 1; i < parts.length; i++) {
    const f = parts[i].split(','),
      lat = +f[0],
      lon = +f[1],
      t = +f[2] * 1000;
    if (!validPos(lat, lon) || !isFinite(t)) continue;
    pts.push(typed({ lat, lon, t, label: dec(f[3] || '').slice(0, 40) }, f[4]));
  }
  return { name: dec(parts[0]).slice(0, 40), points: pts };
}
// Fichier GPX : chaque point en waypoint (nom « 1 · type · étiquette », date, type), et les positions de l'animal en
// trace, pour les autres applis (carte, Garmin). Lu en retour par parseGPX, qui prend aussi un GPX d'une autre source (wpt ou trkpt).
function xml(t) {
  return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
// Repère tracé autour d'un point seul : cercle de r mètres et croix dont le centre est le point exact. Whympr (et
// d'autres applis de trace) n'affichent pas un waypoint seul, une trace vide reste invisible : le repère, lui, se voit.
export function targetPath(p, r = 25) {
  const dLat = r / 111320,
    dLon = r / (111320 * Math.cos((p.lat * Math.PI) / 180)),
    at = (n, e) => ({ lat: p.lat + n * dLat, lon: p.lon + e * dLon }),
    ring = [];
  for (let i = 0; i <= 24; i++) {
    const a = (i * Math.PI) / 12; // du nord, dans le sens des aiguilles d'une montre
    ring.push(at(Math.cos(a), Math.sin(a)));
  }
  return [at(0, 0), ...ring, at(0, 0), at(-1, 0), at(0, 0), at(0, 1), at(0, 0), at(0, -1), at(0, 0)];
}
// Waypoints, puis la trace : la suite des positions de l'animal dès deux, sinon le repère tracé (targetPath).
// track = false : waypoints seuls.
export function toGPX(name, points, track = true) {
  const n = name || 'Suivi ESAM',
    path = points.filter(isAnimal),
    w = points.map((p, i) => {
      const k = kindName(p.kind),
        nm = points.length === 1 && !p.label && !k ? n : [i + 1, k, p.label].filter(Boolean).join(' · ');
      return `  <wpt lat="${f6(p.lat)}" lon="${f6(p.lon)}"><time>${new Date(p.t).toISOString()}</time><name>${xml(
        nm
      )}</name>${k ? `<type>${xml(k)}</type>` : ''}</wpt>`;
    }),
    tp =
      path.length < 2
        ? targetPath(path[0] || points[0] || { lat: 0, lon: 0 }).map(
            (q) => `      <trkpt lat="${f6(q.lat)}" lon="${f6(q.lon)}"></trkpt>`
          )
        : path.map(
            (p) =>
              `      <trkpt lat="${f6(p.lat)}" lon="${f6(p.lon)}"><time>${new Date(p.t).toISOString()}</time></trkpt>`
          );
  const trk =
    track && points.length ? `  <trk><name>${xml(n)}</name><trkseg>\n${tp.join('\n')}\n    </trkseg></trk>\n` : '';
  return (
    `<?xml version="1.0" encoding="UTF-8"?>\n<gpx version="1.1" creator="GPS ESAM" xmlns="http://www.topografix.com/GPX/1/1">\n` +
    `  <metadata><name>${xml(n)}</name></metadata>\n${w.join('\n')}${w.length ? '\n' : ''}${trk}</gpx>\n`
  );
}
export function parseGPX(text) {
  const name = (text.match(/<metadata>[\s\S]*?<name>([^<]*)<\/name>/) ||
    text.match(/<trk>\s*<name>([^<]*)<\/name>/) ||
    [])[1];
  const re = /<(wpt|trkpt)\s+([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/g;
  let m;
  const kinds = { wpt: [], trkpt: [] };
  const unesc = function (x) {
    return String(x || '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  };
  while ((m = re.exec(text))) {
    const body = m[3] || '',
      lat = +(m[2].match(/lat="([^"]+)"/) || [])[1],
      lon = +(m[2].match(/lon="([^"]+)"/) || [])[1],
      tm = Date.parse((body.match(/<time>([^<]*)<\/time>/) || [])[1] || ''),
      nm = unesc((body.match(/<name>([^<]*)<\/name>/) || [])[1]),
      kind = kindFrom(unesc((body.match(/<type>([^<]*)<\/type>/) || [])[1]));
    if (!validPos(lat, lon)) continue;
    let label = nm.replace(/^\d+ · /, '').replace(/^\d+$/, '');
    // le type, écrit dans le nom pour les autres applis, n'est pas une étiquette
    if (kind && label === kindName(kind)) label = '';
    else if (kind && label.startsWith(`${kindName(kind)} · `)) label = label.slice(kindName(kind).length + 3);
    kinds[m[1]].push(typed({ lat, lon, t: isFinite(tm) ? tm : 0, label: label.slice(0, 40) }, kind));
  }
  // waypoints de préférence (ils portent les étiquettes), sinon les points de trace
  const pts = kinds.wpt.length ? kinds.wpt : kinds.trkpt;
  if (!pts.length) return null;
  return {
    name: unesc(name || '')
      .trim()
      .slice(0, 40),
    points: pts
  };
}
// Même signalement : même position à 3 m près et même minute. La règle unique, pour une photo seule, un lot de photos,
// un texte saisi et un suivi reçu.
export function isDup(p, q) {
  return distM(p, q) < 3 && Math.abs(p.t - q.t) < 60000;
}
// Fusion : points de b ajoutés à a sans doublon, triés par date ; un point déjà là sans type prend celui reçu
export function mergeTracks(a, b) {
  const out = a.map((q) => ({ ...q }));
  b.forEach((p) => {
    const q = out.find((x) => isDup(p, x));
    if (!q) out.push(typed({ lat: p.lat, lon: p.lon, t: p.t, label: p.label || '' }, p.kind));
    else if (!cleanKind(q.kind)) typed(q, p.kind);
  });
  return out.sort((x, y) => x.t - y.t);
}
/**
 * Point p placé dans le suivi pts (sans DOM) : { lat, lon, t, label, kind, key }. key : identifiant de la photo dont vient
 * le point (absent pour un texte saisi), gardé sur le point du suivi (champ k).
 * Photo déjà au suivi (même clé) : son point est corrigé sur place, date et étiquette gardées (date : vrai pour que
 * la date suive aussi). Sinon, même signalement déjà présent (isDup) : rien n'est ajouté. Sinon le point est ajouté.
 * Retour : { pts : suivi trié par date, p : le point du suivi, how : 'added' | 'moved' | 'same' | 'dup' }.
 */
export function placePoint(pts, p, date) {
  const out = pts.map((x) => ({ ...x }));
  let q = p.key ? out.find((x) => x.k === p.key) : null,
    how;
  if (q) {
    how = distM(q, p) < 0.5 && !(date && q.t !== p.t) ? 'same' : 'moved';
    q.lat = p.lat;
    q.lon = p.lon;
    if (date) q.t = p.t;
  } else if ((q = out.find((x) => isDup(x, p)))) {
    how = 'dup';
    if (p.key && !q.k) q.k = p.key; // le signalement déjà présent est celui de cette photo : elle le corrigera sur place
  } else {
    how = 'added';
    q = typed({ lat: p.lat, lon: p.lon, t: p.t, label: p.label || '' }, p.kind);
    if (p.key) q.k = p.key;
    out.push(q);
  }
  out.sort((x, y) => x.t - y.t);
  return { pts: out, p: q, how };
}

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
