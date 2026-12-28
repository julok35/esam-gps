/* Carte en grand : la carte prend tout l'écran (classe map-full, voir app.css) ; le navigateur passe aussi en plein
   écran, sans sa barre d'adresse, là où il le permet (pas sur iPhone). Centre et zoom sont gardés. */
import { $ } from '../core/util.js';
import { goScreen } from '../core/nav.js';

let full = false,
  map = null;
/** m : carte Leaflet, dont la taille change avec celle de l'écran. */
export function initFull(m) {
  map = m;
  $('mapFull').addEventListener('click', () => setFull(!full));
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
  const b = $('mapFull');
  b.lastChild.textContent = full ? 'Réduire' : 'Agrandir';
  b.title = full ? 'Réduire la carte' : 'Agrandir la carte';
  b.setAttribute('aria-label', b.title);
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
