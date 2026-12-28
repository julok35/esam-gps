/* Carte, partie calcul (sans DOM, testée sous Node) : adresse des fonds et du relief LiDAR, place des étiquettes,
   pastilles du suivi regroupées, points à cadrer. La carte elle-même est dans map.js. */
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
export const FONDS = {
  plan: { url: wmts('GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2', 'image/png'), max: 19, by: 'IGN Géoplateforme' },
  topo: { url: 'https://a.tile.opentopomap.org/{z}/{x}/{y}.png', max: 17, by: 'OpenTopoMap, OpenStreetMap' },
  ortho: { url: wmts('ORTHOIMAGERY.ORTHOPHOTOS', 'image/jpeg'), max: 19, by: 'IGN Géoplateforme' },
  osm: { url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', max: 19, by: 'OpenStreetMap' }
};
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
// Ce que la carte doit montrer pour un lot lu : plusieurs points → eux seuls ; un seul → lui et moi
export function focusView(pts, me) {
  const ll = (pts || []).map((p) => [p.lat, p.lon]);
  if (ll.length === 1 && me) ll.push([me.lat, me.lon]);
  return ll;
}
// « Les deux » : moi et l'ensemble des points (point affiché, points du lot lu, points du suivi), sans doublon
export function bothView(me, current, pts) {
  const ll = [];
  [me, current, ...(pts || [])].forEach((p) => {
    if (p && !ll.some((q) => q[0] === p.lat && q[1] === p.lon)) ll.push([p.lat, p.lon]);
  });
  return ll;
}
