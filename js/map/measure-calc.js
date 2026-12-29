/* Mesure entre deux points, partie calcul (sans DOM, testée sous Node) : tronçons de la ligne, distance dans la pente,
   dénivelé, passages raides, temps à pied, lettres et déplacement des repères, texte de la mesure. Les écrans sont dans
   measure.js et mark-move.js. */
import { distM, bearing } from '../core/geo.js';
import { fmtDist, CARD } from '../core/util.js';
import { fmtAlt, fmtDelta } from './place.js';
import { samplePath, climbs } from './profile.js';
import { cleanKind } from '../core/kinds.js';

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
/** Déplacement d'un repère, de a à b : « 120 m (SE) » ; sans direction sous un mètre. */
export function moveLine(a, b) {
  const d = distM(a, b);
  return glue(`${fmtDist(d)}${d < 1 ? '' : ` (${CARD[Math.round(bearing(a, b) / 22.5) % 16]})`}`);
}
/** Coins [[lat, lon], [lat, lon]] d'un cadre à r mètres autour du point p. */
export function around(p, r) {
  const dy = r / 111320,
    dx = dy / Math.cos((p.lat * Math.PI) / 180);
  return [
    [p.lat - dy, p.lon - dx],
    [p.lat + dy, p.lon + dx]
  ];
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
const NB = '\u00a0';
export const glue = (t) => t.replace(/(\d) (?=(m|km|%|min|h|\d)\b|%)/g, `$1${NB}`); // un nombre et son unité ne se séparent pas
export const n1 = (v) => v.toFixed(1).replace('.', ',');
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
