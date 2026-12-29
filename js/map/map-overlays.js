/* Ce qui se pose sur la carte en plus du point et du suivi : repères posés à la main, trait de la mesure, zone de
   recherche vue du décollage, obstacles et coupe, lignes de vue en l'air. Couches Leaflet à plat, relais vers la 3D. */
import { $, esc } from '../core/util.js';
import { in3d, zone3d, block3d, sight3d, side3d } from './map3d.js';
import { layTags } from './map-tags.js';
import { named, handPin, POP } from './map-pins.js';

let map = null,
  redraw = () => {},
  to3d = () => {};
/** m : carte Leaflet ; h.redraw() refait les repères de la vue 3D, h.to3d() ouvre la vue 3D (map.js). */
export function initOverlays(m, h) {
  map = m;
  redraw = h.redraw;
  to3d = h.to3d;
}
// Repères posés à la main et trait de la mesure en cours
let handPts = [],
  handLayer = null,
  measLine = null,
  measPts = null;
/** move : repère que l'on déplace ({ id, to }, voir mark-move.js) : pâli à sa place, montré en plus à l'endroit proposé. */
export function setMarks(marks, move) {
  const m = move && marks.find((x) => x.id === move.id);
  handPts = marks.map((x) => handPin(x, x === m ? 'going' : ''));
  if (m && move.to) handPts.push(handPin({ ...m, ...move.to }, 'coming'));
  if (!map) return;
  if (handLayer) handLayer.remove();
  handLayer = L.layerGroup(
    handPts.map((h) =>
      named(
        L.marker([h.at.lat, h.at.lon], {
          icon: L.divIcon({ className: '', html: h.html, iconSize: [26, 26], iconAnchor: [13, 13] })
        }),
        h.label
      ).bindPopup(h.pop, POP)
    )
  ).addTo(map);
  layTags();
  redraw();
}
export function setMeasure(ab) {
  measPts = ab;
  if (!map) return;
  if (measLine) measLine.remove();
  // de moi au point affiché : c'est déjà le trait rouge
  if (ab && ab[0].k === 'me' && ab[1].k === 'cur') measPts = null;
  measLine = measPts
    ? L.polyline(
        measPts.map((p) => [p.lat, p.lon]),
        { color: '#6B2A86', weight: 4, interactive: false }
      ).addTo(map)
    : null;
  redraw();
}
// Zone de recherche vue du décollage (js/map/los.js) : { canvas, n, s, e, w (bords), c (centre), r (rayon) }, ou null
let zone = null,
  zoneLayer = null;
export function setZone(z) {
  zone = z;
  if (!map) return;
  if (zoneLayer) zoneLayer.remove();
  zoneLayer = z
    ? L.layerGroup([
        L.imageOverlay(
          z.canvas.toDataURL(),
          [
            [z.s, z.w],
            [z.n, z.e]
          ],
          { pane: 'zone', className: 'zone-img' }
        ),
        L.circle([z.c.lat, z.c.lon], {
          pane: 'zone',
          radius: z.r,
          color: '#111111',
          weight: 2,
          fill: false,
          interactive: false
        })
      ]).addTo(map)
    : null;
  zone3d(z);
}
// Ce qui masque la zone (js/map/los.js) : { pins: [{ lat, lon, n, text }] obstacles numérotés, dots: [{ lat, lon }] tout le
// relief en cause, cut: { from, to, stop (où la ligne de vue est coupée, ou null), air (voir sight3d) } ou null }, ou null
let block = null,
  blockLayer = null,
  blockPins = [];
export function setBlock(b) {
  block = b;
  blockPins = b
    ? b.pins.map((o) => ({
        at: { lat: o.lat, lon: o.lon },
        html: `<div class="pin-o">${o.n}</div>`,
        pop: `<b>Obstacle ${o.n}</b><br>Relief ${esc(o.text)}`,
        label: `Obstacle ${o.n}, relief ${esc(o.text)}`
      }))
    : [];
  if (!map) return;
  if (blockLayer) blockLayer.remove();
  const ll = (p) => [p.lat, p.lon],
    leg = (p, q, color, dashArray) =>
      L.polyline([ll(p), ll(q)], { pane: 'cut', color, weight: 5, dashArray, interactive: false }),
    cut = b && b.cut;
  blockLayer = b
    ? L.layerGroup([
        ...b.dots.map((p) =>
          L.circleMarker(ll(p), {
            pane: 'cut',
            radius: 4,
            color: '#111111',
            weight: 1,
            fillColor: '#FF8A00',
            fillOpacity: 1,
            interactive: false
          })
        ),
        ...(cut ? [leg(cut.from, cut.stop || cut.to, '#0B7A3B')] : []),
        ...(cut && cut.stop ? [leg(cut.stop, cut.to, '#C81E1E', '3 9')] : []),
        ...blockPins.map((o) =>
          named(
            L.marker(ll(o.at), {
              icon: L.divIcon({ className: '', html: o.html, iconSize: [26, 26], iconAnchor: [13, 13] }),
              zIndexOffset: -1000 // sous le point de l'animal
            }),
            o.label
          ).bindPopup(o.pop)
        )
      ]).addTo(map)
    : null;
  block3d(b);
  lines3d();
  redraw();
}
// Lignes de vue en l'air, en 3D seulement : entre les deux points mesurés, et celle de la coupe (air : voir sight3d)
let sight = null;
export function setSight(s) {
  sight = s;
  lines3d();
  if (s && wantSide) {
    side3d(s);
    wantSide = false;
  }
}
// « Ligne vers le drone, vue de côté » : la 3D s'ouvre s'il le faut, la ligne se cadre dès qu'elle est calculée
let wantSide = false;
/** La 3D est quittée : plus de vue de côté en attente. */
export function cancelSide() {
  wantSide = false;
}
export function sideView() {
  if (in3d() && sight) side3d(sight);
  else {
    wantSide = true;
    to3d();
  }
}
/** Une ligne de vue est à montrer (deux points à portée) ou non. */
export function offerSight(on) {
  $('goSight').hidden = !on;
}
export function lines3d() {
  sight3d([sight, block && block.cut && block.cut.air].filter(Boolean));
}

/** Ce que la vue 3D montre aussi : repères posés à la main, obstacles, trait de la mesure, zone, relief en cause. */
export const overlays = () => ({ handPts, blockPins, measPts, zone, block });
