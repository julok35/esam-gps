/* Étiquettes à côté des points de la carte (type, étiquette, date), à plat et en 3D : affichées ou masquées, chacune
   placée où elle ne couvre rien (calcul : map-calc.placeTags). Le choix est gardé sur le téléphone. */
import { $ } from '../core/util.js';
import { in3d } from './map3d.js';
import { placeTags } from './map-calc.js';

const TAGS = 'esam-gps-map-tags';
let tags = true;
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
  $('mapTags').lastChild.textContent = on ? 'Masquer les étiquettes' : 'Afficher les étiquettes';
}
export function initTags() {
  setTags(tagsKept());
}
export function toggleTags() {
  setTags(!tags);
}
let tagsRaf = 0;
/** Replace les étiquettes (carte déplacée, zoom, repères changés) : une seule fois par image affichée. */
export function layTags() {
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
