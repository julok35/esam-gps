/* Repères de la carte, leur dessin : pastille, étiquette, bulle et nom d'un point du suivi ou d'un repère posé à la
   main, les mêmes à plat et en 3D. Les couches sont posées par map.js et map-overlays.js. */
import { f6, esc, fmtDist, fmtWhen, ico } from '../core/util.js';
import { distM } from '../core/geo.js';
import { knownAlt, fmtAlt } from './place.js';
import { kindName, kindPin, kindCls, useButtons } from '../core/kinds.js';
import { pinLabel } from './map-calc.js';

// Repère touchable (role=button, tabindex=0 posés par Leaflet) : son nom pour les lecteurs d'écran
export function named(m, label) {
  m.on('add', () => {
    const el = m.getElement();
    if (el) el.setAttribute('aria-label', label);
  });
  return m;
}
// Dans une bulle : coordonnées, qu'un toucher copie
const popPlace = (p) => {
  const t = `${f6(p.lat)}, ${f6(p.lon)}`;
  return `<button class="pop-c" type="button" data-copy="${t}" aria-label="Copier ${t}">${t}</button>`;
};
export const POP = { maxHeight: 230, minWidth: 210, maxWidth: 230 }; // plusieurs points dans une bulle : elle défile
/** Bouton « Déplacer » d'un repère posé à la main (écouté par mark-move.js). */
export const moveButton = (id) =>
  `<div class="use"><button class="use-b" type="button" data-move="${id}">${ico('move')}Déplacer</button></div>`;
// Repère posé à la main : sa lettre ou son pictogramme, son nom. step : pendant son déplacement, 'going' à sa place
// actuelle, 'coming' à l'endroit proposé, qui n'offre rien tant qu'il n'est pas confirmé
export const handPin = (m, step) => {
  const what = [kindName(m.kind), m.name].filter(Boolean),
    tag = m.name || kindName(m.kind);
  return {
    at: m,
    html: `<div class="pin-l${kindCls(m.kind)}${step ? ` ${step}` : ''}">${kindPin(m.kind, m.id) || m.id}${tag ? `<i>${esc(tag)}</i>` : ''}</div>`,
    pop: `<b>${[`Repère ${m.id}`, ...what].map(esc).join(' · ')}</b>${
      step === 'coming'
        ? '<br>Nouvel endroit, à confirmer'
        : `${popPlace(m)}${useButtons(`m${m.id}`)}${moveButton(m.id)}`
    }`,
    label: `${[`Repère ${m.id}`, ...what].join(', ')} : ${
      step === 'coming' ? 'nouvel endroit, à confirmer' : 'afficher ses coordonnées'
    }`
  };
};
/** Deux positions à moins de 3 m : le même point. */
export const near = (p, c) => distM(p, c) < 3;
// Pastille d'un ou plusieurs points du suivi (ids : indices dans trackPts) : place, dessin, bulle, nom ; la même à plat
// et en 3D
export function pinInfo(trackPts, ids) {
  const lab = pinLabel(ids),
    p0 = trackPts[ids[0]],
    // points réunis dans une pastille : pictogramme seulement s'ils sont tous du même type
    kind = ids.every((i) => trackPts[i].kind === p0.kind) ? p0.kind : '',
    pic = kindPin(kind, lab),
    w = pic ? 30 : Math.max(24, 10 + lab.length * 8),
    title = `${ids.length > 1 ? 'Points' : 'Point'} ${lab} du suivi${pic ? `, ${kindName(kind)}` : ''}`,
    // étiquette : ce que montre le point, et quand ; points réunis : une ligne chacun, trois au plus, la bulle dit le reste
    what = (i) => esc(trackPts[i].label || kindName(trackPts[i].kind)),
    lines = ids.map((i) => `${i + 1}. ${what(i) || fmtWhen(trackPts[i].t)}`),
    tag =
      ids.length === 1
        ? [what(ids[0]) && `<b>${what(ids[0])}</b>`, p0.t && fmtWhen(p0.t)].filter(Boolean)
        : lines.length > 3
          ? [...lines.slice(0, 2), `et ${lines.length - 2} autres`]
          : lines;
  return {
    at: { lat: p0.lat, lon: p0.lon },
    w,
    h: pic ? 30 : 24,
    title,
    label: `${title} : afficher le détail`,
    has: (c) => ids.some((i) => near(trackPts[i], c)),
    html: (cur) =>
      `<div class="pin-n${pic ? kindCls(kind) : ids.length > 1 ? ' multi' : ''}${cur ? ' cur' : ''}">${
        pic || lab
      }<span class="pin-tag">${tag.join('<br>')}</span></div>`,
    pop: ids
      .map((i) => {
        const p = trackPts[i];
        return `<b>${[`Point ${i + 1}`, kindName(p.kind), p.label]
          .filter(Boolean)
          .map(esc)
          .join(' · ')}</b><br>${p.t ? fmtWhen(p.t) : ''}${
          knownAlt(p) !== undefined ? ` · alt. ${fmtAlt(knownAlt(p))}` : ''
        }${i > ids[0] ? `<br><small>à ${fmtDist(distM(trackPts[i - 1], p))} du point ${i}</small>` : ''}${popPlace(
          p
        )}${useButtons(`t${i}`)}`;
      })
      .join('<hr>')
  };
}
