/* Carte Leaflet (IGN, topo, photo aérienne, OSM ; relief LiDAR par-dessus), plein écran, position du téléphone,
   distance et cap. */
import { $, f6, esc, fmtDist, fmtWhen, CARD, state } from './util.js';
import { distM, bearing } from './parser.js';
import { updateRelief, knownAlt, fmtAlt } from './place.js';
import { updateCompass } from './compass.js';
import { goScreen } from './nav.js';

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

export function initMap() {
  if (typeof L === 'undefined') {
    $('map').innerHTML = '<p class="hint pad">Carte indisponible.</p>';
    return;
  }
  const o = { maxZoom: 19 };
  const ign = L.tileLayer(
    wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'image/png'),
    Object.assign({ maxNativeZoom: 19, attribution: 'IGN Géoplateforme' }, o)
  );
  const topo = L.tileLayer(
    'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
    Object.assign({ subdomains: 'abc', maxNativeZoom: 17, attribution: 'OpenTopoMap, OpenStreetMap' }, o)
  );
  const ortho = L.tileLayer(
    wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'),
    Object.assign({ maxNativeZoom: 19, attribution: 'IGN Géoplateforme' }, o)
  );
  const osm = L.tileLayer(
    'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    Object.assign({ attribution: 'OpenStreetMap' }, o)
  );
  // commandes de la carte en français (Leaflet les nomme en anglais)
  map = L.map('map', { layers: [ign], zoomControl: false }).setView([45.2, 6.2], 8);
  L.control.zoom({ zoomInTitle: 'Zoomer', zoomOutTitle: 'Dézoomer' }).addTo(map);
  map.createPane('lidar');
  const lidar = (kind) =>
      L.tileLayer(
        lidarUrl(kind),
        Object.assign({ pane: 'lidar', maxNativeZoom: 18, attribution: 'IGN Géoplateforme' }, o)
      ),
    sol = lidar('MNT'),
    sursol = lidar('MNS');
  const layers = L.control
    .layers(
      { 'Plan IGN': ign, 'Topo (courbes)': topo, 'Photo aérienne': ortho, OSM: osm },
      { 'LiDAR sol': sol, 'LiDAR sursol': sursol },
      { position: 'topright' }
    )
    .addTo(map);
  // le relief ne se fond pas de la même façon dans un plan et dans une photo (app.css)
  map.on('baselayerchange', (e) => $('map').classList.toggle('on-photo', e.layer === ortho));
  // sol ou sursol, jamais les deux : superposés, aucun ne se lit. Après coup : pendant l'événement, Leaflet ne
  // remettrait pas à jour la case décochée
  map.on('overlayadd', (e) => {
    const other = e.layer === sol ? sursol : sol;
    setTimeout(() => map.removeLayer(other), 0);
  });
  const lt = layers.getContainer().querySelector('.leaflet-control-layers-toggle');
  if (lt) {
    lt.title = 'Fond de carte et relief LiDAR';
    lt.setAttribute('aria-label', 'Choisir le fond de carte et le relief LiDAR');
  }
  L.control.scale({ imperial: false }).addTo(map);
  initFull();
  tMark = L.marker([0, 0], {
    icon: L.divIcon({ className: '', html: '<div class="pin-t"></div>', iconSize: [28, 28], iconAnchor: [3, 31] }),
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

  // carte dépliée : Leaflet recalcule sa taille (elle était nulle tant que la tuile était repliée)
  $('mapCard').addEventListener('toggle', () => {
    if ($('mapCard').open) {
      map.invalidateSize();
      fit();
    }
  });
  $('fitBoth').addEventListener('click', fitAll);
  $('goTarget').addEventListener('click', () => {
    if (state.current) map.setView([state.current.lat, state.current.lon], 16);
  });
  $('goMe').addEventListener('click', () => {
    if (state.me) map.setView([state.me.lat, state.me.lon], 16);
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
    fullBtn = L.DomUtil.create('button', 'map-full-btn', box);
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
}

// Suivi : points numérotés dans l'ordre (chien signalé le matin, puis le soir...), reliés par un trait plein.
// Points trop proches à l'écran pour être distingués : une seule pastille « 2-3 » (ou « 2,5 »), détaillée au toucher ;
// elle se sépare en zoomant.
const GROUP_PX = 26;
export function setTrack(pts) {
  trackPts = pts || [];
  if (!track) return;
  track.clearLayers();
  trackMarks = [];
  if (!trackPts.length) return;
  const ll = trackPts.map((p) => [p.lat, p.lon]);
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
let pinLayer = null;
function drawPins() {
  if (!map || !track) return;
  if (pinLayer) track.removeLayer(pinLayer);
  pinLayer = L.layerGroup().addTo(track);
  const px = trackPts.map((p) => map.latLngToLayerPoint([p.lat, p.lon]));
  trackMarks = groupPins(px, GROUP_PX).map((g) => {
    const lab = pinLabel(g.ids),
      p0 = trackPts[g.ids[0]],
      w = Math.max(24, 10 + lab.length * 8),
      pop = g.ids
        .map((i) => {
          const p = trackPts[i];
          return `<b>Point ${i + 1}</b> ${p.t ? fmtWhen(p.t) : ''}<br>${f6(p.lat)}, ${f6(p.lon)}${
            knownAlt(p) !== undefined ? ` · ${fmtAlt(knownAlt(p))}` : ''
          }${
            p.label ? `<br>${esc(p.label)}` : ''
          }${i > g.ids[0] ? `<br><small>à ${fmtDist(distM(trackPts[i - 1], p))} du point ${i}</small>` : ''}`;
        })
        .join('<hr>');
    const m = named(
      L.marker([p0.lat, p0.lon], {
        icon: L.divIcon({
          className: '',
          html: `<div class="pin-n${g.ids.length > 1 ? ' multi' : ''}">${lab}</div>`,
          iconSize: [w, 24],
          iconAnchor: [w / 2, 12]
        }),
        title: `${g.ids.length > 1 ? 'Points' : 'Point'} ${lab} du suivi`
      }),
      `${g.ids.length > 1 ? 'Points' : 'Point'} ${lab} du suivi : afficher le détail`
    )
      .bindPopup(pop)
      .addTo(pinLayer);
    m.ids = g.ids;
    return m;
  });
  if (state.current) markCurrent(state.current);
}
// Pastille du suivi qui porte le point affiché (à moins de 3 m) mise en évidence ; vrai s'il y en a une
function markCurrent(c) {
  let hit = false;
  trackMarks.forEach((m) => {
    const is = m.ids.some((i) => distM(trackPts[i], c) < 3),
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
  if (ll.length === 1) map.setView(ll[0], 15);
  else map.fitBounds(L.latLngBounds(ll), { padding: [40, 40], maxZoom: 16 });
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
  if (ll.length === 1) map.setView(ll[0], 15);
  else map.fitBounds(L.latLngBounds(ll), { padding: [40, 40], maxZoom: 16 });
}

function fit() {
  const current = state.current,
    me = state.me;
  if (!map) return;
  if (focus) {
    const ll = focusView(focus, me);
    map.invalidateSize();
    if (ll.length === 1) map.setView(ll[0], 15);
    else map.fitBounds(L.latLngBounds(ll), { padding: [40, 40], maxZoom: 16 });
    return;
  }
  if (me && current)
    map.fitBounds(
      L.latLngBounds([
        [me.lat, me.lon],
        [current.lat, current.lon]
      ]),
      { padding: [40, 40], maxZoom: 16 }
    );
  else if (current) map.setView([current.lat, current.lon], 15);
  else if (me) map.setView([me.lat, me.lon], 14);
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
