/* Écran Situer : l'animal par rapport au secouriste sur corde, à dire à la radio. Les deux mesures, le cap face à la
   paroi, le résultat et les noms de la phrase. Rien de chiffré ni aucune phrase sans l'accord d'announce()
   (situer-calc.js) ; la saisie d'une mesure est dans saisie.js, sa photo et sa relecture dans relire.js. La fiche et les réglages restent sur le téléphone. */
import { $, esc, fmtWhen, fmtDist, say, copy, ico, openTile, state } from '../core/util.js';
import { screen } from '../core/nav.js';
import { trackName } from '../track/track.js';
import { announce, headline, phrase, wallCap } from './situer-calc.js';
import {
  newEntry,
  reviewEntry,
  reviewLines,
  textOf,
  presetDeg,
  newFiche,
  withHow,
  withMoved,
  withPoint,
  withReview,
  withPhotoCap,
  otherCap,
  applyEntry,
  readStore
} from './saisie-calc.js';
import { initSaisie, openSaisie, closeSaisie, saisieOpen } from './saisie.js';
import { askedRows } from './relire-calc.js';
import { closeLive } from './direct.js';
import { initRelire, openAgain, closeRelire, relireOpen, takePhoto, hasPhoto, forgetPhotos } from './relire.js';

const KEY = 'esam-gps-situer',
  EVERY = 30000, // ms : l'âge des mesures avance, le résultat est recalculé
  WHO = { sec: 'Secouriste', ani: 'Animal' },
  DU = { sec: 'du secouriste', ani: "de l'animal" },
  HOW = { coord: 'Coordonnées', polar: 'Distance et cap' },
  LE = { sec: 'le secouriste', ani: "l'animal" },
  // sens de headline() : la flèche, ou le signe
  DIR = {
    up: () => ico('d-up'),
    down: () => ico('d-down'),
    level: () => ico('d-level'),
    left: () => ico('d-left'),
    right: () => ico('d-right'),
    axis: () => ico('d-axis'),
    card: () => ico('d-card')
  };
let st = readStore(''); // { fiche, last, names } : voir readStore

function load() {
  try {
    st = readStore(localStorage.getItem(KEY));
  } catch (e) {}
}
function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(st));
  } catch (e) {}
}
// Noms de la phrase ; l'animal est celui du suivi tant qu'un autre nom n'est pas tapé ici
const names = () => ({ ...st.names, animal: st.names.animal ?? trackName() });
// Heure d'une mesure, avec sa date si elle n'est pas du jour
function hour(t) {
  const w = fmtWhen(t);
  return w.slice(0, 5) === fmtWhen(Date.now()).slice(0, 5) ? w.slice(6) : w;
}
const btn = (act, v, label, cls = '') =>
  `<button class="btn${cls}" type="button" data-sit="${act}" data-v="${v}">${label}</button>`;

// ---------- Mesures ----------
// Mesurer un point : la photo d'abord ; taper reste toujours possible. Trois boutons de même largeur, le dessin
// au-dessus du mot ; main : c'est la prochaine mesure à prendre, « Photo » est le seul bouton plein de l'écran
const pick = (who, main) =>
  `<div class="sit-pick" role="group" aria-label="Mesure ${DU[who]}"><button class="btn pic${
    main ? '' : ' sec'
  }" type="button" data-sit="photo" data-v="${who}:cam">${ico(
    'cam'
  )}Photo</button><button class="btn pic sec" type="button" data-sit="photo" data-v="${who}:gal">${ico(
    'photos'
  )}Galerie</button><button class="btn pic sec" type="button" data-sit="measure" data-v="${who}">${ico(
    'pad'
  )}Taper</button></div>`;
// Prochaine mesure à prendre : le secouriste, puis l'animal ; aucune quand les deux sont là
const nextWho = () => (!st.fiche.sec ? 'sec' : !st.fiche.ani ? 'ani' : '');
function pointRow(who) {
  const p = st.fiche[who],
    how = st.fiche.how,
    vals = p
      ? `${reviewLines(textOf(p, how))
          .map((l) => `<span>${esc(how === 'polar' && l.k !== 'Altitude' ? `${l.k} ${l.text}` : l.text)}</span>`)
          .join('')}<small>${p.photo ? 'photo de' : 'mesuré à'} ${hour(p.t)}</small>`
      : '<small>à mesurer</small>';
  return `<div class="sit-pt${p ? '' : ' todo'}"><div><b>${WHO[who]}</b>${vals}</div>${pick(who, who === nextWho())}</div>`;
}
// Cap utilisé pour la gauche et la droite, et d'où il vient
function wallText() {
  const c = wallCap(st.fiche);
  if (c === null)
    return st.fiche.how === 'polar'
      ? 'Pas encore de cap : ce sera celui de la visée du secouriste.'
      : 'Pas de cap : une direction (nord, est...) remplace la gauche et la droite.';
  const { wall, wallPhoto, sec } = st.fiche,
    from = wallPhoto
      ? sec?.photo && sec.cap === wall
        ? 'cap de la photo du secouriste'
        : "cap d'une photo précédente du secouriste"
      : 'saisi à la main';
  return `<b>${Math.round(c)}°</b>, ${wall === null ? 'cap de la visée du secouriste' : from}`;
}
function drawPoints() {
  document.querySelectorAll('#sitList [data-sit="how"]').forEach((b) => {
    const on = b.dataset.v === st.fiche.how;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const any = st.fiche.sec || st.fiche.ani,
    last = otherCap(st.fiche);
  put(
    $('sitPts'),
    `${pointRow('sec')}${pointRow('ani')}${
      any
        ? `<div class="sit-pt"><div><b>Cap face à la paroi</b><span>${wallText()}</span><small>Lu sur la vidéo, drone tourné droit vers la paroi. Il dit où sont la gauche et la droite.</small></div>${btn(
            'wall',
            '',
            'Modifier',
            ' sec'
          )}${last === null ? '' : btn('lastCap', '', `Prendre le cap de la dernière photo (${last}°)`, ' sec wide')}</div>`
        : ''
    }`
  );
}

// ---------- Résultat ----------
// Une ligne en très gros : la flèche, puis « 15 m » plus grand que « plus bas »
function bigLine(l) {
  const m = l.text.match(/^(\d+ m) (.*)$/);
  return `<p class="sit-big"><span class="sit-arrow">${DIR[l.dir]()}</span><span class="sit-w">${
    m ? `<b>${m[1]}</b> <span>${esc(m[2])}</span>` : esc(l.text)
  }</span></p>`;
}
function resultHtml(a) {
  const h = headline(a.loc),
    f = st.fiche,
    cap = wallCap(f);
  return `${a.checks.map((c, i) => `<div class="sit-warn"><p class="flush" role="status">${esc(c.text)}</p>${redo(c, i)}</div>`).join('')}<div class="sit-res">${bigLine(
    h.v
  )}${bigLine(h.h)}</div><button class="sit-say" type="button" data-sit="copy"><span class="sit-say-t">${esc(
    phrase(a.loc, names())
  )}</span><small>Toucher pour copier</small></button><ul class="sit-more"><li>${h.more.join(' · ')}</li>${[
    'sec',
    'ani'
  ]
    .map((w) => `<li>${WHO[w]} : ${hour(f[w].t)} · ${f[w].photo ? 'photo' : 'formulaire'}</li>`)
    .join('')}<li>${cap === null ? 'Sans cap face à la paroi' : `Face à la paroi : cap ${Math.round(cap)}°`}</li></ul>`;
}
// Contrôle venu d'une photo : revoir ses valeurs (n : place du contrôle dans la liste), ou la reprendre
const see = (c, n, who, label, cls = ' sec') => btn('see', `${n}:${who}`, label, cls),
  again = (who, cls = '') => btn('photo', `${who}:cam`, 'Reprendre la photo', cls);
function redo(c, n) {
  if (c.id === 'cross')
    return `<div class="rl-b">${see(c, n, 'sec', 'Revoir le secouriste')}${see(c, n, 'ani', "Revoir l'animal")}</div>`;
  return c.id === 'triangle'
    ? `<div class="rl-b">${see(c, n, c.who, 'Revoir les valeurs')}${again(c.who, ' sec')}</div>`
    : '';
}
// Ce qui ferme le résultat : le contrôle le plus grave seulement, et le bouton qui le règle ; aucun chiffre mesuré,
// sauf l'écart à confirmer quand les deux points semblent trop loin l'un de l'autre
function holdHtml(a) {
  const c = a.checks[0],
    w = c.who;
  let title = 'Rien à annoncer pour l’instant',
    text = c.text,
    act;
  // mesure manquante : ses boutons sont juste au-dessus, dans « Mesures » ; ils ne sont pas répétés ici
  if (c.id === 'missing') act = '';
  else if (c.id === 'near' || c.id === 'triangle') act = again(w) + see(c, 0, w, 'Corriger les valeurs');
  else if (c.id === 'eye') {
    const here = hasPhoto(w, st.fiche[w]);
    if (!here)
      text +=
        ' La photo n’est plus en mémoire : comparez avec l’écran de la radiocommande s’il montre encore cette visée, sinon reprenez la photo.';
    act = see(c, 0, w, here ? 'Comparer à la photo' : 'Comparer à l’écran', '') + again(w, ' sec');
  } else if (c.id === 'read') act = btn('read', w, `Relire ${LE[w]}`);
  else if (c.id === 'far') {
    text += ` Écart calculé : ${fmtDist(a.loc.direct ?? a.loc.flat)}.`;
    act = btn('far', '', 'Confirmer');
  } else if (c.id === 'moved' && c.level === 'ask') {
    title = 'Le drone a-t-il bougé entre les deux visées ?';
    // en coordonnées, la question vient des deux photos, et son texte dit pourquoi
    if (st.fiche.how === 'polar')
      text = 'Distance et cap partent du drone : s’il s’est déplacé, les deux mesures ne vont plus ensemble.';
    // deux boutons de même poids : la réponse ne se devine pas
    act = btn('moved', '0', 'Non, il n’a pas bougé', ' sec') + btn('moved', '1', 'Oui, il a bougé', ' sec');
  } else if (c.id === 'moved') act = btn('measure', 'sec', 'Refaire les deux mesures');
  else act = pick(w, true);
  return `<section class="hold${c.id === 'missing' ? ' todo' : ''}" aria-labelledby="sitHoldT"><h3 class="hold-t" id="sitHoldT">${title}</h3><p class="flush">${esc(
    text
  )}</p>${act}</section>`;
}
// Point à mesurer de nouveau, comme il l'a été : photo ou saisie
const anew = (who, cls) =>
  st.fiche[who].photo
    ? btn('photo', `${who}:cam`, `Nouvelle photo ${DU[who]}`, cls)
    : btn('measure', who, `Nouvelle mesure ${DU[who]}`, cls);
function drawResult() {
  const a = announce(st.fiche, Date.now()),
    both = st.fiche.sec && st.fiche.ani;
  put(
    $('sitOut'),
    (a.ok ? resultHtml(a) : holdHtml(a)) +
      (both ? anew('sec', a.ok ? ' big wide' : ' sec wide') + anew('ani', ' sec wide') : '')
  );
  return a;
}

// ---------- Affichage ----------
// Réécrit seulement ce qui change (« Copié » et le bouton choisi au clavier survivent au recalcul)
const drawn = new WeakMap();
function put(el, html) {
  if (drawn.get(el) === html) return;
  drawn.set(el, html);
  const f = el.contains(document.activeElement) && document.activeElement.dataset;
  el.innerHTML = html;
  const again = f && f.sit && el.querySelector(`[data-sit="${f.sit}"]${f.v ? `[data-v="${f.v}"]` : ''}`);
  if (again) again.focus({ preventScroll: true });
}
function draw() {
  const n = names();
  document.querySelectorAll('#sitWho [data-name]').forEach((i) => {
    if (i !== document.activeElement) i.value = n[i.dataset.name];
  });
  // pendant une saisie ou une relecture, l'ancien résultat n'est plus à annoncer
  $('sitRes').hidden = saisieOpen() || relireOpen();
  drawPoints();
  return drawResult();
}
// Fiche changée : gardée, affichée, et le résultat (ou ce qui manque) dit aux lecteurs d'écran
function change(fiche) {
  st.fiche = fiche;
  forgetPhotos(fiche);
  save();
  const a = draw();
  say(a.ok ? phrase(a.loc, names()) : a.checks[0].text);
}

// ---------- Actions ----------
const presets = (who) =>
  presetDeg({
    other: st.fiche[who === 'sec' ? 'ani' : 'sec'],
    last: st.last,
    current: state.current,
    me: state.me
  });
function measure(who) {
  openSaisie(newEntry({ who, how: st.fiche.how, wall: st.fiche.wall, deg: presets(who) }));
  draw();
}
// Mesure entrée dans la fiche : les deux faites, le résultat vient à l'écran
function entered(fiche) {
  change(fiche);
  if (st.fiche.sec && st.fiche.ani) {
    openTile('sitOut');
    $('sitRes').scrollIntoView({ block: 'start' });
  } else $('scr-situer').scrollTop = 0;
  $('sitOut').focus({ preventScroll: true });
}
// Photo refermée : point validé, saisie demandée à la place, ou abandon
function onRelire(x) {
  if (x?.manual) measure(x.manual);
  else if (x) entered((x.again ? withReview : withPoint)(st.fiche, x.who, x.p));
  else draw();
}
// Valeurs d'un point photo à montrer à nouveau : fields d'abord, toutes sinon
const review = (who, fields) => openAgain(who, st.fiche[who], fields);
// Saisie refermée ; x : validée
function onSaisie(x) {
  if (!x) {
    draw();
    return;
  }
  if (x.who !== 'wall' && x.how === 'coord')
    st.last = { latH: x.hemi.lat, latD: x.v.latD, lonH: x.hemi.lon, lonD: x.v.lonD };
  entered(applyEntry(st.fiche, x, Date.now()));
}
const ACT = {
  measure,
  photo(v) {
    const [who, src] = v.split(':');
    takePhoto(who, src);
  },
  // « n:qui » : le contrôle affiché, et le point à revoir
  see(v) {
    const [n, who] = v.split(':'),
      c = announce(st.fiche, Date.now()).checks[n];
    if (st.fiche[who]?.photo) review(who, c && askedRows(c, st.fiche[who]));
  },
  lastCap: () => change(withPhotoCap(st.fiche)),
  how(v) {
    const f = st.fiche;
    if (v === f.how) return;
    if ((f.sec || f.ani) && !confirm(`Passer à « ${HOW[v]} » efface les deux mesures. Continuer ?`)) return;
    change(withHow(f, v));
  },
  wall() {
    openSaisie(newEntry({ who: 'wall', how: st.fiche.how, wall: st.fiche.wall }));
    draw();
  },
  read(who) {
    if (st.fiche[who].photo) return review(who);
    openSaisie(reviewEntry(who, st.fiche.how, st.fiche[who]));
    draw();
  },
  moved: (v) => change(withMoved(st.fiche, v === '1')),
  far: () => change({ ...st.fiche, far: true }),
  copy(v, b) {
    const a = announce(st.fiche, Date.now());
    if (a.ok) copy(phrase(a.loc, names()), b);
  },
  new() {
    if (!confirm("Effacer les deux mesures, le cap face à la paroi et le nom de l'animal ?")) return;
    closeSaisie();
    closeRelire();
    st.names.animal = null; // le nom de l'animal précédent ne passe pas dans la phrase de l'intervention suivante
    change(newFiche(st.fiche.how));
    $('scr-situer').scrollTop = 0;
  }
};

export function initSituer() {
  load();
  initSaisie(onSaisie);
  initRelire({ open: draw, close: onRelire, deg: presets });
  $('scr-situer').addEventListener('click', (e) => {
    const b = e.target.closest('[data-sit]');
    if (b) ACT[b.dataset.sit](b.dataset.v, b);
  });
  $('sitWho').addEventListener('input', (e) => {
    const k = e.target.dataset.name;
    if (!k) return;
    st.names[k] = e.target.value;
    save();
    drawResult();
  });
  draw();
  // âge des mesures : recalculé toutes les 30 secondes, à l'arrivée sur l'écran et au retour de l'appli
  const again = () => {
    if (screen() === 'situer' && !document.hidden) draw();
  };
  setInterval(again, EVERY);
  document.addEventListener('visibilitychange', again);
  // l'écran voisin, bord à bord, compte pour « visible » : c'est la part montrée qui dit si l'écran est quitté
  const SHOWN = 0.02;
  if ('IntersectionObserver' in window)
    new IntersectionObserver(
      (es) => {
        if (es[es.length - 1].intersectionRatio >= SHOWN) draw();
        else closeLive(); // écran quitté : la caméra s'arrête
      },
      { threshold: SHOWN }
    ).observe($('scr-situer'));
}
