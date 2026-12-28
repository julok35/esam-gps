/* Suivi de plusieurs points, partie calcul (sans DOM, testée sous Node) : étapes entre deux signalements, bilan, message,
   lien de reprise (#s=...), fichier GPX, fusion de deux suivis. La tuile et l'enregistrement sont dans track.js. */
import { distM, bearing } from '../core/parser.js';
import { fmtDist, fmtWhen, CARD, f6 } from '../core/util.js';
import { fmtAlt, fmtDelta } from '../map/place.js';
import { cleanKind, kindName, kindFrom, isAnimal } from '../core/kinds.js';

/**
 * Point du suivi : { lat, lon, t : date en ms, label : étiquette libre (facultative), kind : type (facultatif, voir
 * js/core/kinds.js) }.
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
export function animalIds(points) {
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
export function whatText(p) {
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
export function validPos(lat, lon) {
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
