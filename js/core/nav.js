/* Écrans de l'appli : sept écrans côte à côte (Point, Envoyer, Drone, Situer, Carte, Suivi, Aide), que l'on fait glisser
   du doigt ou que l'on choisit par la barre de pictogrammes du bas. Le glissement est celui du navigateur
   (défilement horizontal à crans, voir .pager dans app.css) : ce module ne fait que tenir la barre à jour, mener
   à un écran sur demande et dire, sur chaque pictogramme, ce qui attend dans son écran. */
import { $, calm, openTile } from './util.js';

// Écrans, dans l'ordre de la page ; chacun est la section #scr-<nom>, son onglet le bouton [data-nav="<nom>"]
export const SCREENS = ['point', 'send', 'drone', 'situer', 'map', 'track', 'help'];

/**
 * Écran affiché pour une position de défilement : le plus proche, borné aux écrans existants.
 * left : défilement horizontal, width : largeur d'un écran, n : nombre d'écrans.
 */
export function screenAt(left, width, n) {
  if (!(width > 0)) return 0;
  return Math.max(0, Math.min(n - 1, Math.round(left / width)));
}
/**
 * Pastilles des pictogrammes, d'après l'état de la page. s : { state : état du point (« ok », « verified »,
 * « check », « empty »), send : un point peut être transmis, drone : la saisie Pilot 2 est prête, track : nombre de
 * points du suivi }. Retour : pour chaque écran qui a quelque chose à dire, { text, label (dit aux lecteurs
 * d'écran), kind (« ok », « warn », « n ») }.
 */
export function badges(s) {
  const out = {};
  if (s.state === 'check') out.point = { text: '!', label: 'point à vérifier', kind: 'warn' };
  if (s.send) out.send = { text: '\u2713', label: 'point prêt à envoyer', kind: 'ok' };
  if (s.drone) out.drone = { text: '\u2713', label: 'saisie prête', kind: 'ok' };
  if (s.track > 0)
    out.track = { text: String(s.track), label: `${s.track} point${s.track > 1 ? 's' : ''} au suivi`, kind: 'n' };
  return out;
}

/**
 * Ce que disent Envoyer et Drone quand ils n'ont rien à montrer. state : état du point. Un point douteux n'est pas un
 * point absent : l'écran nomme ce qui bloque et son bouton y mène. Retour : { send, drone }, chacun { title, hint, go }.
 */
export function waiting(state) {
  if (state === 'check') {
    const hint = 'Sa lecture est douteuse : corrigez-la ou confirmez-la.';
    return {
      send: {
        title: 'Point à vérifier avant l\u2019envoi',
        hint: `${hint} Rien n\u2019est transmis avant.`,
        go: 'Vérifier le point'
      },
      drone: {
        title: 'Point à vérifier avant le drone',
        hint: `${hint} Les valeurs à recopier s\u2019affichent ensuite.`,
        go: 'Vérifier le point'
      }
    };
  }
  const hint = 'Lisez d\u2019abord des coordonnées : photo du GPS ou texte collé.';
  return {
    send: { title: 'Pas encore de point à envoyer', hint, go: 'Lire un point' },
    drone: { title: 'Pas encore de point pour le drone', hint, go: 'Lire un point' }
  };
}

let cur = 0;

// Onglet de l'écran affiché : marqué (aria-current), les autres non
function mark(i) {
  cur = i;
  document.querySelectorAll('#tabs .tab').forEach((t) => {
    if (t.dataset.nav === SCREENS[i]) t.setAttribute('aria-current', 'page');
    else t.removeAttribute('aria-current');
  });
}
// Nom de l'écran affiché
export function screen() {
  return SCREENS[cur];
}
/**
 * Mène à un écran. name : son nom (SCREENS) ; o.top : l'écran est remis en haut ; o.now : sans glissement.
 * Sans effet pour un nom inconnu.
 */
export function goScreen(name, o) {
  const i = SCREENS.indexOf(name),
    p = $('pager');
  if (i < 0 || !p) return;
  const opt = o || {};
  if (opt.top) $(`scr-${name}`).scrollTop = 0;
  mark(i);
  p.scrollTo({ left: i * p.clientWidth, behavior: opt.now || calm() ? 'auto' : 'smooth' });
}

// Écrit une propriété seulement si elle change (un attribut réécrit à l'identique relancerait l'observateur)
function put(el, k, v) {
  if (el[k] !== v) el[k] = v;
}
// Pastilles et messages « rien ici pour l'instant », d'après les tuiles de la page
function sync() {
  const send = !$('shareCard').hidden,
    drone = !$('pilotCard').hidden,
    track = $('trackCard').hidden ? 0 : $('trackList').children.length;
  put($('sendEmpty'), 'hidden', send);
  put($('droneEmpty'), 'hidden', drone);
  put($('trackEmpty'), 'hidden', !$('trackCard').hidden);
  // suivi vide, point sûr affiché et pas encore au suivi : l'écran propose de l'y ajouter, avant d'en lire un autre
  const add = !!document.querySelector('#result [data-track]');
  put($('trackAdd'), 'hidden', !add);
  $('trackRead').classList.toggle('sec', add);
  put(
    $('trackNone'),
    'textContent',
    add
      ? 'Le point affiché n\u2019y est pas encore.'
      : 'Un point sûr lu sur une photo y entre de lui-même. Pour un texte collé, touchez « Ajouter au suivi » sous le point.'
  );
  const state = $('resCard').dataset.state,
    w = waiting(state);
  for (const k of ['send', 'drone']) {
    const el = $(`${k}Empty`);
    put(el.querySelector('.tt'), 'textContent', w[k].title);
    put(el.querySelector('.hint'), 'textContent', w[k].hint);
    put(el.querySelector('.none-go'), 'textContent', w[k].go);
    el.classList.toggle('warn', state === 'check');
  }
  const b = badges({ state, send, drone, track });
  SCREENS.forEach((k) => {
    const el = $(`tb-${k}`),
      tab = document.querySelector(`#tabs .tab[data-nav="${k}"]`),
      x = b[k];
    if (!el || !tab) return;
    put(el, 'hidden', !x);
    put(el, 'textContent', x ? x.text : '');
    put(el, 'className', `tab-b${x ? ` tab-b-${x.kind}` : ''}`);
    // le nom de l'onglet dit aussi ce qui attend dans son écran
    const name = tab.querySelector('.tab-t').textContent,
      label = x ? `${name}, ${x.label}` : null;
    if (label === null) tab.removeAttribute('aria-label');
    else if (tab.getAttribute('aria-label') !== label) tab.setAttribute('aria-label', label);
  });
}

export function initNav() {
  const p = $('pager');
  if (!p) return;
  // glissement au doigt (ou focus passé dans un autre écran) : la barre suit
  let raf = 0;
  p.addEventListener(
    'scroll',
    () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const i = screenAt(p.scrollLeft, p.clientWidth, SCREENS.length);
        if (i !== cur) mark(i);
      });
    },
    { passive: true }
  );
  // téléphone tourné, fenêtre redimensionnée : l'écran affiché reste le même
  window.addEventListener('resize', () => {
    p.scrollLeft = cur * p.clientWidth;
  });
  // onglets, et tout bouton qui mène à un écran ; l'onglet de l'écran déjà affiché le remet en haut
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-nav]');
    if (!b) return;
    const same = b.classList.contains('tab') && b.dataset.nav === SCREENS[cur];
    // « Vérifier le point » : droit sur l'alerte, sous la tuile de lecture
    const alert = b.closest('.scr-none.warn');
    goScreen(b.dataset.nav, { top: !alert && (same || !b.classList.contains('tab')) });
    if (alert) {
      openTile('resCard');
      $('resCard').scrollIntoView({ block: 'start' });
    }
  });
  // tuiles qui paraissent ou disparaissent, état du point, points du suivi : pastilles et messages suivent
  const mo = new MutationObserver(sync);
  ['shareCard', 'pilotCard', 'trackCard', 'resCard'].forEach((id) =>
    mo.observe($(id), { attributes: true, attributeFilter: ['hidden', 'data-state'] })
  );
  mo.observe($('trackList'), { childList: true });
  mark(0);
  sync();
}
