/* Carte Leaflet, le cœur : fonds (IGN, topo, photo aérienne, OSM) et relief LiDAR, barre sous la carte, pose d'un
   repère, passage en 3D (dessin : map3d.js), points du suivi, cadrages, position du téléphone, distance et cap.
   À part : carte en grand (map-full.js), étiquettes (map-tags.js), dessin des repères (map-pins.js), couches de la
   mesure et de la vue directe (map-overlays.js), calculs (map-calc.js). */
import { $, f6, fmtDist, CARD, state } from '../core/util.js';
import { distM, bearing } from '../core/geo.js';
import { updateRelief } from './place.js';
import { updateCompass } from './compass.js';
import { isAnimal } from '../core/kinds.js';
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
import { FONDS, lidarUrl, groupPins, bothView, focusView } from './map-calc.js';
import { initFull } from './map-full.js';
import { initTags, toggleTags, layTags } from './map-tags.js';
import { named, POP, near, pinInfo } from './map-pins.js';
import { initOverlays, overlays, sideView, lines3d, cancelSide } from './map-overlays.js';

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
  // zoom, fonds et outils : hors de la carte, dans la barre dessous (initTools)
  map = L.map('map', { layers: [ign], zoomControl: false }).setView([45.2, 6.2], 8);
  map.createPane('lidar');
  map.createPane('zone');
  map.createPane('cut');
  initOverlays(map, { redraw: show3d, to3d: () => set3d(true) });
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
      { collapsed: false }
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
  const lt = layers.getContainer();
  lt.setAttribute('role', 'group');
  lt.setAttribute('aria-label', 'Fond de carte et relief LiDAR');
  $('mapFonds').append(lt);
  L.control.scale({ imperial: false }).addTo(map);
  initFull(map);
  initTools();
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

  // la place laissée à la carte change (message, téléphone tourné) : Leaflet recalcule sa taille
  new ResizeObserver(() => {
    if ($('map').offsetWidth) map.invalidateSize({ animate: false });
  }).observe($('map'));
  $('fitBoth').addEventListener('click', fitAll);
  $('goTarget').addEventListener('click', () => {
    if (state.current) look([[state.current.lat, state.current.lon]], 16);
  });
  $('goMe').addEventListener('click', () => {
    if (state.me) look([[state.me.lat, state.me.lon]], 16);
  });
}

// ---------- Barre sous la carte ----------
// « Centrer » et « Outils » ouvrent chacun leur menu, posé sur le bas de la carte ; un choix ou un toucher sur la carte
// le referme (sauf le fond, dont on essaie souvent plusieurs)
const MENUS = { mapCtr: 'ctrMenu', mapMore: 'toolMenu' };
function menu(btn) {
  let was = false;
  Object.entries(MENUS).forEach(([b, m]) => {
    const on = b === btn && $(m).hidden;
    was = was || !$(m).hidden;
    $(m).hidden = !on;
    $(b).setAttribute('aria-expanded', String(on));
  });
  return was;
}
function initTools() {
  Object.entries(MENUS).forEach(([b, m]) => {
    $(b).addEventListener('click', () => menu(b));
    $(m).addEventListener('click', (e) => {
      if (e.target.closest('.mm')) menu();
    });
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') menu();
  });
  const zoom = (d) => (in3d() ? zoom3d(d) : map.setZoom(map.getZoom() + d));
  $('mapIn').addEventListener('click', () => zoom(1));
  $('mapOut').addEventListener('click', () => zoom(-1));
  $('map3d').addEventListener('click', () => set3d(!want3d));
  $('goSight').addEventListener('click', sideView);
  $('mapAdd').addEventListener('click', () => setPlacing(placing === 'mark' ? '' : 'mark'));
  $('mapDeco').addEventListener('click', () => setPlacing(placing === 'takeoff' ? '' : 'takeoff'));
  $('mapTags').addEventListener('click', toggleTags);
}

// ---------- Carte en 3D ----------
// La vue 3D se pose sur la carte à plat ; les boutons sous la carte agissent alors sur elle ; en la quittant, la carte à
// plat reprend au même endroit.
let want3d = false,
  north = null,
  say = null,
  sayT = 0;
const HANDS = ['dragging', 'touchZoom', 'doubleClickZoom', 'scrollWheelZoom', 'boxZoom', 'keyboard'];
const ALT_BY = 'altitudes IGN, SRTM';
function init3d() {
  say = L.DomUtil.create('p', 'm3d-say', $('map'));
  say.setAttribute('role', 'status');
  say.hidden = true;
  initTags();
  map.on('click', (e) => {
    if (!in3d()) tapped({ lat: e.latlng.lat, lon: e.latlng.lng });
  });
  const c = L.control({ position: 'topleft' });
  c.onAdd = () => {
    const box = L.DomUtil.create('div', 'leaflet-bar map-north-box');
    north = L.DomUtil.create('button', 'map-btn', box);
    north.type = 'button';
    north.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path class="n" d="M12 2l5 10H7z"/><path class="s" d="M12 22l5-10H7z"/></svg>';
    north.title = 'Remettre le nord en haut';
    north.setAttribute('aria-label', north.title);
    L.DomEvent.disableClickPropagation(box);
    north.addEventListener('click', north3d);
    return box;
  };
  c.addTo(map);
  name3d();
}
// Pose d'un repère ou du décollage : menu « Outils », puis un toucher sur la carte ; un seul à la fois, un toucher par mégarde ne pose rien
let placing = '', // '', 'mark' (repère), 'takeoff' (décollage) ou 'move' (repère que l'on déplace)
  hook = { placed() {}, takeoff() {}, moving() {}, unmoved() {}, touched() {}, changed() {}, open3d() {} };
/**
 * Ce que la carte annonce à js/map/measure.js : placed({ lat, lon }) repère posé, takeoff({ lat, lon }) décollage posé,
 * moving({ lat, lon }) nouvel endroit touché pour un repère, unmoved() fin de ce déplacement,
 * touched({ lat, lon }) carte touchée sans rien poser, changed(points du suivi), open3d() vue 3D prête.
 */
export function hookMap(h) {
  hook = h;
}
/** Ce que pose le prochain toucher (voir placing) ; un déplacement dit lui-même quoi faire (mark-move.js). Faux sans carte. */
export function setPlacing(what) {
  if (!say) return false;
  const was = placing;
  placing = what;
  $('mapAdd').setAttribute('aria-pressed', String(what === 'mark'));
  $('mapDeco').setAttribute('aria-pressed', String(what === 'takeoff'));
  $('map').classList.toggle('placing', !!what);
  $('map').classList.toggle('moving', what === 'move');
  tell(
    { mark: 'Touchez la carte à l’endroit du repère', takeoff: 'Touchez la carte à l’endroit du décollage' }[what] || ''
  );
  if (was === 'move' && what !== 'move') hook.unmoved();
  return true;
}
function tapped(p) {
  if (menu()) return; // le toucher a refermé le menu
  const what = placing;
  if (!what) {
    hook.touched(p);
    return;
  }
  if (what === 'move') {
    hook.moving(p); // à confirmer : un autre toucher l'ajuste
    return;
  }
  setPlacing('');
  if (what === 'mark') hook.placed(p);
  else hook.takeoff(p);
}
export function mapSay(text, ms) {
  if (say) tell(text, ms);
}
/** Cadre la carte sur des points [[lat, lon], ...]. */
export function lookAt(ll) {
  if (in3d()) look3d(ll);
  // sans animation : Leaflet ignore un cadrage demandé pendant qu'un autre s'anime
  else if (map)
    map.fitBounds(L.latLngBounds(ll), {
      padding: [32, 32],
      maxZoom: 17,
      animate: false
    });
}
function name3d() {
  const b = $('map3d');
  b.textContent = want3d ? '2D' : '3D';
  b.title = want3d ? 'Revenir à la carte à plat' : 'Voir la carte en 3D';
  b.setAttribute('aria-label', b.title);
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
    cancelSide();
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
    // regard de moi vers le point, un peu de biais : le versant où il se trouve fait face, et la ligne droite qui y mène
    // se détache du relief ; sinon, nord en haut
    toward = state.me && state.current ? bearing(state.me, state.current) - 35 : 0;
  let flat = false;
  open3d(
    $('map'),
    { center: { lat: c.lat, lon: c.lng }, zoom: map.getZoom(), bearing: toward, fond: fond3d() },
    {
      ready: () => {
        setFond3d(fond3d()); // fond changé pendant le chargement
        show3d();
        zone3d(overlays().zone);
        block3d(overlays().block);
        lines3d();
        if (!flat) tell('Deux doigts : tourner, incliner', 5000);
        hook.open3d();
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
    { handPts, blockPins, measPts } = overlays(),
    groups = groupPins(trackPts.map(px3d), GROUP_PX).map((g) => pinInfo(trackPts, g.ids)),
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
  } else {
    $('dD').textContent = '-';
    $('dB').textContent = '-';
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
let pinLayer = null;
function drawPins() {
  if (!map || !track) return;
  if (pinLayer) track.removeLayer(pinLayer);
  pinLayer = L.layerGroup().addTo(track);
  const px = trackPts.map((p) => map.latLngToLayerPoint([p.lat, p.lon]));
  trackMarks = groupPins(px, GROUP_PX).map((g) => {
    const i = pinInfo(trackPts, g.ids),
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

// Lot lu : centre la carte sur ses points (et le garde comme centrage par défaut, « Les deux » compris)
export function focusPoints(pts) {
  focus = pts && pts.length ? pts.map((p) => ({ lat: p.lat, lon: p.lon })) : null;
  fit();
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
