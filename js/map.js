/* Carte Leaflet (IGN, topo, photo aérienne, OSM ; relief LiDAR par-dessus), plein écran, passage en 3D (dessin :
   js/map3d.js), position du téléphone, distance et cap. */
import { $, f6, esc, fmtDist, fmtWhen, CARD, state } from './util.js';
import { distM, bearing } from './parser.js';
import { updateRelief, knownAlt, fmtAlt } from './place.js';
import { updateCompass } from './compass.js';
import { goScreen } from './nav.js';
import { isAnimal, kindName, kindPin, kindCls, useButtons } from './kinds.js';
import {
  in3d,
  open3d,
  close3d,
  setFond3d,
  draw3d,
  me3d,
  probe3d,
  px3d,
  look3d,
  zoom3d,
  north3d,
  zone3d,
  block3d
} from './map3d.js';

let map = null,
  tMark = null,
  meMark = null,
  meCirc = null,
  line = null,
  track = null, // couche du suivi : points numérotés reliés dans l'ordre
  trackPts = [],
  trackMarks = [],
  firstFix = true,
  focus = null, // points lus par le dernier lot : la carte se centre sur eux tant qu'aucun autre point n'est affiché
  watchId = null;

function wmts(layer, fmt, set) {
  return `https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=${
    layer
  }&STYLE=normal&TILEMATRIXSET=${set || 'PM'}&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}&FORMAT=${fmt}`;
}
// Relief ombré LiDAR HD de l'IGN, posé sur le fond choisi (voir .leaflet-lidar-pane dans app.css). kind : 'MNT', le sol
// nu (végétation et bâtiments retirés), ou 'MNS', le sursol (cimes des arbres, toits). Rien hors des zones déjà levées.
export function lidarUrl(kind) {
  return wmts(`IGNF_LIDAR-HD_${kind}_ELEVATION.ELEVATIONGRIDCOVERAGE.SHADOW`, 'image/png', 'PM_0_18');
}

// Fonds : adresse des tuiles, zoom le plus fin servi, source citée
const FONDS = {
  plan: { url: wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'image/png'), max: 19, by: 'IGN Géoplateforme' },
  topo: { url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', max: 17, by: 'OpenTopoMap, OpenStreetMap' },
  ortho: { url: wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), max: 19, by: 'IGN Géoplateforme' },
  osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, by: 'OpenStreetMap' }
};
// « Plan IGN relief » : plan ombré par le LiDAR du sol, à mi-force pour que noms, chemins et courbes restent nets
const SOFT = 0.5;
let fond = { key: 'plan', lidar: null, force: 1 }; // ce qui est affiché, pour la 3D

export function initMap() {
  if (typeof L === 'undefined') {
    $('map').innerHTML = '<p class="hint pad">Carte indisponible.</p>';
    return;
  }
  const o = { maxZoom: 19 },
    tiles = (k) =>
      L.tileLayer(FONDS[k].url, Object.assign({ maxNativeZoom: FONDS[k].max, attribution: FONDS[k].by }, o)),
    ign = tiles('plan'),
    topo = tiles('topo'),
    ortho = tiles('ortho'),
    osm = tiles('osm');
  // commandes de la carte en français (Leaflet les nomme en anglais)
  map = L.map('map', { layers: [ign], zoomControl: false }).setView([45.2, 6.2], 8);
  L.control.zoom({ zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(map);
  map.createPane('lidar');
  map.createPane('zone');
  map.createPane('cut');
  const lidar = (kind, opacity) =>
      L.tileLayer(
        lidarUrl(kind),
        Object.assign({ pane: 'lidar', maxNativeZoom: 18, opacity, attribution: 'IGN Géoplateforme' }, o)
      ),
    sol = lidar('MNT', 1),
    sursol = lidar('MNS', 1),
    shade = lidar('MNT', SOFT),
    relief = L.layerGroup([tiles('plan'), shade]),
    bases = new Map([
      [ign, 'plan'],
      [relief, 'plan'],
      [topo, 'topo'],
      [ortho, 'ortho'],
      [osm, 'osm']
    ]);
  const layers = L.control
    .layers(
      { 'Plan IGN': ign, 'Plan IGN relief': relief, 'Topo (courbes)': topo, 'Photo aérienne': ortho, OSM: osm },
      { 'LiDAR sol': sol, 'LiDAR sursol': sursol },
      { position: 'topright' }
    )
    .addTo(map);
  // Après un choix : un seul relief à la fois (superposés, aucun ne se lit), celui coché l'emportant sur celui du « Plan
  // IGN relief » ; la 3D suit.
  let base = ign;
  const chosen = () => {
    const over = map.hasLayer(sol) ? 'MNT' : map.hasLayer(sursol) ? 'MNS' : null;
    if (over) relief.removeLayer(shade);
    else relief.addLayer(shade);
    fond = { key: bases.get(base), lidar: over || (base === relief ? 'MNT' : null), force: over ? 1 : SOFT };
    setFond3d(fond3d());
  };
  map.on('baselayerchange', (e) => {
    base = e.layer;
    // le relief ne se fond pas de la même façon dans un plan et dans une photo (app.css)
    $('map').classList.toggle('on-photo', base === ortho);
    chosen();
  });
  // Après coup : pendant l'événement, Leaflet ne remettrait pas à jour la case décochée
  map.on('overlayadd', (e) => {
    const other = e.layer === sol ? sursol : sol;
    setTimeout(() => {
      map.removeLayer(other);
      chosen();
    }, 0);
  });
  map.on('overlayremove', () => setTimeout(chosen, 0));
  const lt = layers.getContainer().querySelector('.leaflet-control-layers-toggle');
  if (lt) {
    lt.title = 'Fond de carte et relief LiDAR';
    lt.setAttribute('aria-label', 'Choisir le fond de carte et le relief LiDAR');
  }
  L.control.scale({ imperial: false }).addTo(map);
  initFull();
  init3d();
  tMark = L.marker([0, 0], {
    icon: L.divIcon({ className: '', html: '<div class="pin-t"></div>', iconSize: [28, 28], iconAnchor: [14, 34] }),
    title: 'Point de l’animal'
  });
  named(tMark, 'Point de l’animal : afficher ses coordonnées');
  meMark = L.marker([0, 0], {
    icon: L.divIcon({ className: '', html: '<div class="pin-me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }),
    interactive: false
  });
  meCirc = L.circle([0, 0], { radius: 1, color: '#1E6FD9', weight: 1, fillOpacity: 0.12, interactive: false });
  line = L.polyline([], { color: '#E6332A', weight: 3, dashArray: '8 8', interactive: false });
  track = L.layerGroup().addTo(map);
  map.on('zoomend', drawPins);
  map.on('moveend resize', layTags);

  // carte dépliée : Leaflet recalcule sa taille (elle était nulle tant que la tuile était repliée)
  $('mapCard').addEventListener('toggle', () => {
    if ($('mapCard').open) {
      map.invalidateSize();
      fit();
    }
  });
  $('fitBoth').addEventListener('click', fitAll);
  $('goTarget').addEventListener('click', () => {
    if (state.current) look([[state.current.lat, state.current.lon]], 16);
  });
  $('goMe').addEventListener('click', () => {
    if (state.me) look([[state.me.lat, state.me.lon]], 16);
  });
}

// ---------- Carte en grand ----------
// La carte prend tout l'écran (classe map-full, voir app.css) ; le navigateur passe aussi en plein écran, sans sa barre
// d'adresse, là où il le permet (pas sur iPhone). Centre et zoom sont gardés.
let full = false,
  fullBtn = null;
function initFull() {
  const c = L.control({ position: 'bottomright' });
  c.onAdd = () => {
    const box = L.DomUtil.create('div', 'leaflet-bar map-full-box');
    fullBtn = L.DomUtil.create('button', 'map-btn map-full-btn', box);
    fullBtn.type = 'button';
    fullBtn.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="big" d="M9 4H4v5M15 4h5v5M9 20H4v-5M15 20h5v-5"/><path class="small" d="M4 9h5V4M20 9h-5V4M4 15h5v5M20 15h-5v5"/></svg>';
    L.DomEvent.disableClickPropagation(box);
    fullBtn.addEventListener('click', () => setFull(!full));
    return box;
  };
  c.addTo(map);
  nameFull();
  // plein écran quitté par le téléphone (touche retour, geste) : la carte reprend sa place
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement) setFull(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setFull(false);
  });
}
function nameFull() {
  fullBtn.title = full ? 'Réduire la carte' : 'Agrandir la carte';
  fullBtn.setAttribute('aria-label', fullBtn.title);
}
/**
 * Carte en grand réduite, puis then(vrai si elle l'était) : tout de suite, ou une fois le plein écran du navigateur
 * quitté. La page change alors de taille, et le navigateur se recale sur l'écran Carte : mener ailleurs avant ne tient pas.
 */
export function leaveFull(then) {
  const was = full,
    root = document.fullscreenElement;
  setFull(false);
  if (!was || !root) {
    then(was);
    return;
  }
  let done = false;
  const go = () => {
    if (done) return;
    done = true;
    requestAnimationFrame(() => requestAnimationFrame(() => then(true)));
  };
  document.addEventListener('fullscreenchange', go, { once: true });
  setTimeout(go, 1000);
}
function setFull(on) {
  if (on === full) return;
  full = on;
  document.body.classList.toggle('map-full', on);
  nameFull();
  goScreen('map', { now: true, top: true }); // la largeur des écrans a pu changer (téléphone à l'horizontale)
  map.invalidateSize({ animate: false });
  const root = document.documentElement;
  if (on && root.requestFullscreen)
    root.requestFullscreen().then(
      () => {
        if (!full) document.exitFullscreen().catch(() => {}); // réduite entre-temps
      },
      () => {} // refusé : la carte occupe déjà toute la page
    );
  else if (!on && document.fullscreenElement) document.exitFullscreen().catch(() => {});
}

// ---------- Carte en 3D ----------
// La vue 3D se pose sur la carte à plat, dont les boutons (zoom, couches, plein écran) restent affichés et agissent sur
// elle ; en la quittant, la carte à plat reprend au même endroit.
let want3d = false,
  btn3d = null,
  north = null,
  say = null,
  sayT = 0;
const HANDS = ['dragging', 'touchZoom', 'doubleClickZoom', 'scrollWheelZoom', 'boxZoom', 'keyboard'];
const ALT_BY = 'altitudes IGN, SRTM';
function init3d() {
  say = L.DomUtil.create('p', 'm3d-say', $('map'));
  say.setAttribute('role', 'status');
  say.hidden = true;
  const button = (position, cls, html, fn) => {
    const c = L.control({ position });
    let b = null;
    c.onAdd = () => {
      const box = L.DomUtil.create('div', `leaflet-bar ${cls}`);
      b = L.DomUtil.create('button', 'map-btn', box);
      b.type = 'button';
      b.innerHTML = html;
      L.DomEvent.disableClickPropagation(box);
      b.addEventListener('click', fn);
      return box;
    };
    c.addTo(map);
    return b;
  };
  // ordre d'ajout à droite : le plus récent à gauche des autres
  btn3d = button('bottomright', 'map-3d-box', '3D', () => set3d(!want3d));
  btnAdd = button(
    'bottomright',
    'map-add-box',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
    () => setPlacing(placing === 'mark' ? '' : 'mark')
  );
  btnAdd.title = 'Poser un repère sur la carte';
  btnAdd.setAttribute('aria-label', btnAdd.title);
  btnDeco = button(
    'bottomright',
    'map-deco-box',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><use href="#i-drone"/></svg>',
    () => setPlacing(placing === 'takeoff' ? '' : 'takeoff')
  );
  btnDeco.title = 'Vérifier la vue directe depuis un décollage';
  btnDeco.setAttribute('aria-label', btnDeco.title);
  setPlacing('');
  btnTags = button(
    'topright',
    'map-tags-box',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 4h7.5l8.5 8.5-7.5 7.5L4 11.5z"/><circle cx="8.6" cy="8.6" r="1"/><path class="off" d="M3.5 20.5l17-17"/></svg>',
    () => setTags(!tags)
  );
  setTags(tagsKept());
  map.on('click', (e) => {
    if (!in3d()) tapped({ lat: e.latlng.lat, lon: e.latlng.lng });
  });
  north = button(
    'topleft',
    'map-north-box',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="n" d="M12 2l5 10H7z"/><path class="s" d="M12 22l5-10H7z"/></svg>',
    north3d
  );
  north.title = 'Remettre le nord en haut';
  north.setAttribute('aria-label', north.title);
  name3d();
  // boutons + et − : en 3D, ils agissent sur la vue 3D (écoute avant Leaflet)
  document.querySelector('#map .leaflet-control-zoom').addEventListener(
    'click',
    (e) => {
      const a = e.target.closest('a');
      if (!a || !in3d()) return;
      e.preventDefault();
      e.stopPropagation();
      zoom3d(a.classList.contains('leaflet-control-zoom-in') ? 1 : -1);
    },
    true
  );
}
// Étiquettes à côté des points (type, étiquette, date), affichées ou masquées ; le choix est gardé sur le téléphone
const TAGS = 'esam-gps-map-tags';
let tags = true,
  btnTags = null;
function tagsKept() {
  try {
    return localStorage.getItem(TAGS) !== '0';
  } catch (e) {
    return true;
  }
}
function setTags(on) {
  tags = on;
  try {
    localStorage.setItem(TAGS, on ? '1' : '0');
  } catch (e) {}
  $('map').classList.toggle('no-tags', !on);
  layTags();
  btnTags.title = on ? 'Masquer les étiquettes des points' : 'Afficher les étiquettes des points';
  btnTags.setAttribute('aria-label', btnTags.title);
}
/**
 * Place de chaque étiquette autour de son point : à droite, à gauche, dessous, dessus, puis en diagonale ; la première
 * qui ne sort pas de la carte et ne couvre ni un point, ni un bouton, ni une autre étiquette, ou null (elle attend un
 * zoom). list : [{ pin (cadre du point), w, h }], les plus importantes d'abord ; box : cadre de la carte ; busy : cadres à
 * laisser libres. Un cadre : { left, top, right, bottom }.
 */
export function placeTags(list, box, busy) {
  const taken = [...busy],
    GAP = 5,
    hit = (a, b) => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top,
    fits = (r) =>
      r.left >= box.left &&
      r.right <= box.right &&
      r.top >= box.top &&
      r.bottom <= box.bottom &&
      !taken.some((t) => hit(r, t));
  return list.map(({ pin, w, h }) => {
    const x = [pin.right + GAP, pin.left - GAP - w, (pin.left + pin.right - w) / 2], // droite, gauche, milieu
      y = [pin.bottom + GAP, pin.top - GAP - h, (pin.top + pin.bottom - h) / 2], // dessous, dessus, milieu
      r = [
        [0, 2],
        [1, 2],
        [2, 0],
        [2, 1],
        [0, 0],
        [0, 1],
        [1, 0],
        [1, 1]
      ]
        .map(([a, b]) => ({ left: x[a], top: y[b], right: x[a] + w, bottom: y[b] + h }))
        .find(fits);
    if (r) taken.push(r);
    return r || null;
  });
}
let tagsRaf = 0;
function layTags() {
  cancelAnimationFrame(tagsRaf);
  tagsRaf = requestAnimationFrame(() => {
    if (!tags || !$('map').offsetWidth) return;
    const all = (sel) => [...document.querySelectorAll(sel)].filter((e) => e.offsetWidth),
      rect = (e) => e.getBoundingClientRect(),
      // cadre d'un point, pastille du numéro comprise
      pinRect = (e) => {
        const r = rect(e),
          n = e.querySelector('.k-no'),
          q = n ? rect(n) : r;
        return { left: r.left, bottom: r.bottom, top: Math.min(r.top, q.top), right: Math.max(r.right, q.right) };
      },
      view = in3d() ? '#map .m3d' : '#map .leaflet-map-pane',
      pins = all(['.pin-n', '.pin-l', '.pin-t', '.pin-o', '.pin-me'].map((c) => `${view} ${c}`).join()),
      // le point affiché d'abord, puis les plus récents du suivi, puis les repères
      list = all(`${view} .pin-tag, ${view} .pin-l i`).reverse(),
      rank = (t) => (t.parentNode.classList.contains('cur') ? 0 : t.classList.contains('pin-tag') ? 1 : 2);
    list.sort((a, b) => rank(a) - rank(b));
    const spots = placeTags(
      list.map((t) => ({ pin: pinRect(t.parentNode), w: rect(t).width, h: rect(t).height })),
      rect($('map')),
      [...pins.map(pinRect), ...all('#map .leaflet-control').map(rect)]
    );
    list.forEach((t, i) => {
      const p = t.parentNode,
        r = rect(p),
        k = r.width / p.offsetWidth, // le point affiché est dessiné plus grand
        s = spots[i];
      t.classList.toggle('off', !s);
      if (!s) return;
      t.style.left = `${(s.left - r.left) / k - p.clientLeft}px`;
      t.style.top = `${(s.top - r.top) / k - p.clientTop}px`;
      t.style.transform = 'none';
    });
  });
}
// Pose d'un repère : bouton « + », puis un toucher sur la carte ; un seul à la fois, un toucher par mégarde ne pose rien
let placing = '', // '', 'mark' (repère) ou 'takeoff' (décollage)
  btnAdd = null,
  btnDeco = null,
  hook = { placed() {}, takeoff() {}, touched() {}, changed() {} };
/**
 * Ce que la carte annonce à js/measure.js : placed({ lat, lon }) repère posé, takeoff({ lat, lon }) décollage posé,
 * touched({ lat, lon }) carte touchée sans rien poser, changed(points du suivi).
 */
export function hookMap(h) {
  hook = h;
}
function setPlacing(what) {
  placing = what;
  btnAdd.setAttribute('aria-pressed', String(what === 'mark'));
  btnDeco.setAttribute('aria-pressed', String(what === 'takeoff'));
  $('map').classList.toggle('placing', !!what);
  tell(what ? `Touchez la carte à l’endroit du ${what === 'mark' ? 'repère' : 'décollage'}` : '');
}
function tapped(p) {
  const what = placing;
  if (!what) {
    hook.touched(p);
    return;
  }
  setPlacing('');
  if (what === 'mark') hook.placed(p);
  else hook.takeoff(p);
}
export function mapSay(text, ms) {
  if (say) tell(text, ms);
}
// Repères posés à la main et trait de la mesure en cours
let handPts = [],
  handLayer = null,
  measLine = null,
  measPts = null;
const handPin = (m) => {
  const what = [kindName(m.kind), m.name].filter(Boolean),
    tag = m.name || kindName(m.kind);
  return {
    at: m,
    html: `<div class="pin-l${kindCls(m.kind)}">${kindPin(m.kind, m.id) || m.id}${tag ? `<i>${esc(tag)}</i>` : ''}</div>`,
    pop: `<b>${[`Repère ${m.id}`, ...what].map(esc).join(' · ')}</b>${popPlace(m)}${useButtons(`m${m.id}`)}`,
    label: `${[`Repère ${m.id}`, ...what].join(', ')} : afficher ses coordonnées`
  };
};
// Dans une bulle : coordonnées, qu'un toucher copie
const popPlace = (p) => {
  const t = `${f6(p.lat)}, ${f6(p.lon)}`;
  return `<button class="pop-c" type="button" data-copy="${t}" aria-label="Copier ${t}">${t}</button>`;
};
const POP = { maxHeight: 230, minWidth: 210, maxWidth: 230 }; // plusieurs points dans une bulle : elle défile
export function setMarks(marks) {
  handPts = marks.map(handPin);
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
  show3d();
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
  show3d();
}
// Zone de recherche vue du décollage (js/los.js) : { canvas, n, s, e, w (bords), c (centre), r (rayon) }, ou null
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
// Ce qui masque la zone (js/los.js) : { pins: [{ lat, lon, n, text }] obstacles numérotés, dots: [{ lat, lon }] tout le
// relief en cause, cut: { from, to, stop (où la ligne de vue est coupée, ou null) } ou null }, ou null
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
  show3d();
}
/** Cadre la carte sur des points [[lat, lon], ...], au-dessus de la rangée de boutons du bas. */
export function lookAt(ll) {
  if (in3d()) look3d(ll);
  // sans animation : Leaflet ignore un cadrage demandé pendant qu'un autre s'anime
  else if (map)
    map.fitBounds(L.latLngBounds(ll), {
      paddingTopLeft: [24, 24],
      paddingBottomRight: [24, 84],
      maxZoom: 17,
      animate: false
    });
}
function name3d() {
  btn3d.textContent = want3d ? '2D' : '3D';
  btn3d.title = want3d ? 'Revenir à la carte à plat' : 'Voir la carte en 3D';
  btn3d.setAttribute('aria-label', btn3d.title);
}
function tell(text, ms) {
  clearTimeout(sayT);
  say.textContent = text;
  say.hidden = !text;
  if (ms) sayT = setTimeout(() => tell(''), ms);
}
function fond3d() {
  const f = FONDS[fond.key];
  return {
    url: f.url,
    max: f.max,
    lidar: fond.lidar && lidarUrl(fond.lidar),
    force: fond.force,
    photo: fond.key === 'ortho'
  };
}
function set3d(on) {
  if (on === want3d) return;
  want3d = on;
  name3d();
  $('map').classList.toggle('is-3d', on);
  HANDS.forEach((h) => map[h] && map[h][on ? 'disable' : 'enable']());
  if (!on) {
    const at = close3d();
    tell('');
    map.attributionControl.removeAttribution(ALT_BY);
    if (at) map.setView([at.lat, at.lon], Math.min(at.zoom, 19), { animate: false });
    return;
  }
  map.closePopup();
  map.attributionControl.addAttribution(ALT_BY);
  tell('Chargement de la 3D…');
  const c = map.getCenter(),
    // regard de moi vers le point : le versant où il se trouve fait face ; sinon, nord en haut
    toward = state.me && state.current ? bearing(state.me, state.current) : 0;
  let flat = false;
  open3d(
    $('map'),
    { center: { lat: c.lat, lon: c.lng }, zoom: map.getZoom(), bearing: toward, fond: fond3d() },
    {
      ready: () => {
        setFond3d(fond3d()); // fond changé pendant le chargement
        show3d();
        zone3d(zone);
        block3d(block);
        if (!flat) tell('Deux doigts : tourner, incliner', 5000);
      },
      turned: (b) => {
        north.firstChild.style.transform = `rotate(${-b}deg)`;
      },
      tap: tapped,
      zoomed: show3d,
      moved: layTags,
      flat: () => {
        flat = true;
        tell('Relief non reçu : sans réseau, la 3D ne montre que les zones déjà vues en 3D.', 8000);
      }
    }
  ).catch(() => {
    if (!want3d) return;
    set3d(false);
    tell('3D indisponible : il faut du réseau la première fois, et un navigateur récent.', 8000);
  });
  north.firstChild.style.transform = `rotate(${-toward}deg)`;
}
// Repères de la vue 3D : les mêmes que sur la carte à plat, mêmes bulles
let shown3d = '';
function show3d() {
  if (!in3d()) return;
  const cur = state.current,
    groups = groupPins(trackPts.map(px3d), GROUP_PX).map((g) => pinInfo(g.ids)),
    pins = groups.map((g) => ({ ...g.at, html: g.html(cur && g.has(cur)), pop: g.pop, label: g.label }));
  if (cur && !groups.some((g) => g.has(cur)))
    pins.push({
      lat: cur.lat,
      lon: cur.lon,
      html: '<div class="pin-t"></div>',
      pop: `<b>${f6(cur.lat)}, ${f6(cur.lon)}</b>`,
      label: 'Point de l’animal : afficher ses coordonnées',
      tip: true
    });
  const pinOf = (h) => ({ lat: h.at.lat, lon: h.at.lon, html: h.html, pop: h.pop, label: h.label });
  handPts.forEach((h) => pins.push(pinOf(h)));
  pins.unshift(...blockPins.map(pinOf)); // sous les autres repères
  // rien de neuf que la position du téléphone : repères et bulle ouverte laissés en place
  const sig = JSON.stringify([pins, trackPts.map((p) => [p.lat, p.lon, isAnimal(p)]), measPts]);
  if (sig === shown3d && document.querySelector('.m3d-mk.hit')) me3d(state.me, cur);
  else draw3d({ pins, track: trackPts.filter(isAnimal), mes: measPts, me: state.me, to: cur });
  shown3d = sig;
  layTags();
}

// Cadre la vue affichée, à plat ou en 3D, sur des points [[lat, lon], ...] ; un seul : au zoom donné
function look(ll, zoom) {
  if (in3d()) look3d(ll, zoom);
  else if (ll.length === 1) map.setView(ll[0], zoom);
  else map.fitBounds(L.latLngBounds(ll), { padding: [40, 40], maxZoom: 16 });
}

// Repère touchable (role=button, tabindex=0 posés par Leaflet) : son nom pour les lecteurs d'écran
function named(m, label) {
  m.on('add', () => {
    const el = m.getElement();
    if (el) el.setAttribute('aria-label', label);
  });
  return m;
}

export function updateMap(recentre) {
  if (recentre) focus = null; // nouveau point affiché : le centrage revient au point et à moi
  const current = state.current,
    me = state.me;
  if (map) {
    // le point affiché est déjà un point du suivi : pas de repère jaune par-dessus, sa pastille est mise en évidence
    const onTrack = current && markCurrent(current);
    if (current && !onTrack) {
      tMark.setLatLng([current.lat, current.lon]).addTo(map);
      tMark.bindPopup(`<b>${f6(current.lat)}, ${f6(current.lon)}</b>`);
    } else map.removeLayer(tMark);
    if (me) {
      meMark.setLatLng([me.lat, me.lon]).addTo(map);
      meCirc.setLatLng([me.lat, me.lon]).setRadius(me.acc).addTo(map);
    }
    if (me && current)
      line
        .setLatLngs([
          [me.lat, me.lon],
          [current.lat, current.lon]
        ])
        .addTo(map);
    else map.removeLayer(line);
    show3d();
    if (recentre) fit();
  }
  if (me && current) {
    const d = distM(me, current),
      b = bearing(me, current);
    $('dD').textContent = fmtDist(d);
    $('dB').textContent = `${Math.round(b)}° ${CARD[Math.round(b / 22.5) % 16]}`;
    $('mapSum').textContent = `${fmtDist(d)} · ${CARD[Math.round(b / 22.5) % 16]}`;
  } else {
    $('dD').textContent = '-';
    $('dB').textContent = '-';
    $('mapSum').textContent = '';
  }
  $('dA').textContent = me ? `± ${Math.round(me.acc)} m` : '-';
  updateRelief();
  updateCompass();
  hook.changed(trackPts);
}

// Suivi : points numérotés dans l'ordre, avec le pictogramme de leur type ; un trait plein relie les positions de
// l'animal (signalé le matin, puis le soir...), pas celles des personnes.
// Points trop proches à l'écran pour être distingués : une seule pastille « 2-3 » (ou « 2,5 »), détaillée au toucher ;
// elle se sépare en zoomant.
const GROUP_PX = 30;
export function setTrack(pts) {
  trackPts = pts || [];
  hook.changed(trackPts);
  if (!track) return;
  show3d();
  track.clearLayers();
  trackMarks = [];
  if (!trackPts.length) return;
  const ll = trackPts.filter(isAnimal).map((p) => [p.lat, p.lon]);
  if (ll.length > 1) L.polyline(ll, { color: '#1E6FD9', weight: 4, opacity: 0.8, interactive: false }).addTo(track);
  drawPins();
}
// Regroupe les points dont les pastilles se chevauchent au zoom courant (indices dans l'ordre du suivi)
export function groupPins(px, minPx) {
  const groups = [];
  px.forEach((q, i) => {
    const g = groups.find((g) => Math.hypot(g.x - q.x, g.y - q.y) < minPx);
    if (g) g.ids.push(i);
    else groups.push({ x: q.x, y: q.y, ids: [i] });
  });
  return groups;
}
// « 2-4 » pour des numéros qui se suivent, « 2,5 » sinon
export function pinLabel(ids) {
  const n = ids.map((i) => i + 1);
  if (n.length === 1) return String(n[0]);
  const seq = n.every((v, k) => !k || v === n[k - 1] + 1);
  return seq ? `${n[0]}-${n[n.length - 1]}` : n.join(',');
}
// Pastille d'un ou plusieurs points du suivi (indices) : place, dessin, bulle, nom ; la même à plat et en 3D
const near = (p, c) => distM(p, c) < 3;
function pinInfo(ids) {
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
let pinLayer = null;
function drawPins() {
  if (!map || !track) return;
  if (pinLayer) track.removeLayer(pinLayer);
  pinLayer = L.layerGroup().addTo(track);
  const px = trackPts.map((p) => map.latLngToLayerPoint([p.lat, p.lon]));
  trackMarks = groupPins(px, GROUP_PX).map((g) => {
    const i = pinInfo(g.ids),
      m = named(
        L.marker([i.at.lat, i.at.lon], {
          icon: L.divIcon({ className: '', html: i.html(false), iconSize: [i.w, i.h], iconAnchor: [i.w / 2, i.h / 2] }),
          title: i.title
        }),
        i.label
      )
        .bindPopup(i.pop, POP)
        .addTo(pinLayer);
    m.ids = g.ids;
    return m;
  });
  if (state.current) markCurrent(state.current);
  else layTags();
}
// Pastille du suivi qui porte le point affiché (à moins de 3 m) mise en évidence ; vrai s'il y en a une
function markCurrent(c) {
  let hit = false;
  layTags(); // le point affiché passe devant pour la place de son étiquette
  trackMarks.forEach((m) => {
    const is = m.ids.some((i) => near(trackPts[i], c)),
      el = m.getElement();
    if (el && el.firstChild) el.firstChild.classList.toggle('cur', is);
    m.setZIndexOffset(is ? 1000 : 0);
    if (is) hit = true;
  });
  return hit;
}
// Repère du profil du relief : endroit lu au doigt sur le profil (q : { lat, lon } ou null pour le retirer)
let probeMark = null;
export function probe(q) {
  if (!map) return;
  probe3d(q);
  if (!probeMark)
    probeMark = L.circleMarker([0, 0], {
      radius: 7,
      color: '#111',
      weight: 2,
      fillColor: '#FFD400',
      fillOpacity: 1,
      interactive: false
    });
  if (q) probeMark.setLatLng([q.lat, q.lon]).addTo(map);
  else map.removeLayer(probeMark);
}
export function fitTrack() {
  if (!map || !trackPts.length) return;
  map.invalidateSize();
  const ll = trackPts.map((p) => [p.lat, p.lon]);
  if (state.current) ll.push([state.current.lat, state.current.lon]);
  look(ll, 15);
}

// Ce que la carte doit montrer pour un lot lu : plusieurs points → eux seuls ; un seul → lui et moi
export function focusView(pts, me) {
  const ll = (pts || []).map((p) => [p.lat, p.lon]);
  if (ll.length === 1 && me) ll.push([me.lat, me.lon]);
  return ll;
}
// Lot lu : centre la carte sur ses points (et le garde comme centrage par défaut, « Les deux » compris)
export function focusPoints(pts) {
  focus = pts && pts.length ? pts.map((p) => ({ lat: p.lat, lon: p.lon })) : null;
  fit();
}

// « Les deux » : moi et l'ensemble des points (point affiché, points du lot lu, points du suivi), sans doublon
export function bothView(me, current, pts) {
  const ll = [];
  [me, current, ...(pts || [])].forEach((p) => {
    if (p && !ll.some((q) => q[0] === p.lat && q[1] === p.lon)) ll.push([p.lat, p.lon]);
  });
  return ll;
}
function fitAll() {
  if (!map) return;
  const ll = bothView(state.me, state.current, (focus || []).concat(trackPts));
  if (!ll.length) return;
  map.invalidateSize();
  look(ll, 15);
}

function fit() {
  const current = state.current,
    me = state.me;
  if (!map) return;
  if (focus) {
    const ll = focusView(focus, me);
    map.invalidateSize();
    look(ll, 15);
    return;
  }
  if (me && current)
    look([
      [me.lat, me.lon],
      [current.lat, current.lon]
    ]);
  else if (current) look([[current.lat, current.lon]], 15);
  else if (me) look([[me.lat, me.lon]], 14);
}

function watch() {
  if (watchId !== null) return;
  watchId = navigator.geolocation.watchPosition(
    (p) => {
      state.me = { lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy };
      $('geoMsg').hidden = true;
      updateMap();
      if (firstFix) fit(); // première position : centrage par défaut (sur le lot lu s'il y en a un)
      firstFix = false;
    },
    (e) => {
      $('geoMsg').hidden = false;
      $('geoMsg').textContent =
        e.code === 1
          ? 'Localisation refusée : autorisez-la dans les réglages du navigateur pour voir votre position.'
          : "Position du téléphone indisponible pour l'instant.";
    },
    { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
  );
}

export function startGeo() {
  if (!('geolocation' in navigator)) {
    $('geoMsg').hidden = false;
    $('geoMsg').textContent = 'Localisation non disponible sur cet appareil.';
    return;
  }
  watch();
  // GPS coupé quand l'appli passe en arrière-plan (batterie), relancé au retour
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      if (watchId !== null) {
        navigator.geolocation.clearWatch(watchId);
        watchId = null;
      }
    } else watch();
  });
}
