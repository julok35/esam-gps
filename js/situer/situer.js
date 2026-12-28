/* Écran Situer : l'animal par rapport au secouriste sur corde, à dire à la radio. Les deux mesures, le cap face à la
   paroi, le résultat et les noms de la phrase. Rien de chiffré ni aucune phrase sans l'accord d'announce()
   (situer-calc.js) ; la saisie d'une mesure est dans saisie.js. La fiche et les réglages restent sur le téléphone. */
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
  applyEntry,
  readStore
} from './saisie-calc.js';
import { initSaisie, openSaisie, closeSaisie, saisieOpen } from './saisie.js';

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
function pointRow(who) {
  const p = st.fiche[who],
    how = st.fiche.how,
    vals = p
      ? `${reviewLines(textOf(p, how))
          .map((l) => `<span>${esc(how === 'polar' && l.k !== 'Altitude' ? `${l.k} ${l.text}` : l.text)}</span>`)
          .join('')}<small>mesuré à ${hour(p.t)}</small>`
      : '<small>à mesurer</small>';
  return `<div class="sit-pt${p ? '' : ' todo'}"><div><b>${WHO[who]}</b>${vals}</div><button class="btn sec" type="button" data-sit="measure" data-v="${who}" aria-label="${
    p ? 'Refaire' : 'Saisir'
  } la mesure ${DU[who]}">${p ? 'Refaire' : 'Saisir'}</button></div>`;
}
// Cap utilisé pour la gauche et la droite, et d'où il vient
function wallText() {
  const c = wallCap(st.fiche);
  if (c === null)
    return st.fiche.how === 'polar'
      ? 'Pas encore de cap : ce sera celui de la visée du secouriste.'
      : 'Pas de cap : une direction (nord, est...) remplace la gauche et la droite.';
  return `<b>${Math.round(c)}°</b>, ${st.fiche.wall === null ? 'cap de la visée du secouriste' : 'saisi à la main'}`;
}
function drawPoints() {
  document.querySelectorAll('#sitList [data-sit="how"]').forEach((b) => {
    const on = b.dataset.v === st.fiche.how;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
  });
  const any = st.fiche.sec || st.fiche.ani;
  put(
    $('sitPts'),
    `${pointRow('sec')}${pointRow('ani')}${
      any
        ? `<div class="sit-pt"><div><b>Cap face à la paroi</b><span>${wallText()}</span><small>Lu sur la vidéo, drone tourné droit vers la paroi. Il dit où sont la gauche et la droite.</small></div>${btn(
            'wall',
            '',
            'Modifier',
            ' sec'
          )}</div>`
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
  return `${a.checks.map((c) => `<p class="sit-warn flush" role="status">${esc(c.text)}</p>`).join('')}<div class="sit-res">${bigLine(
    h.v
  )}${bigLine(h.h)}</div><button class="sit-say" type="button" data-sit="copy"><span class="sit-say-t">${esc(
    phrase(a.loc, names())
  )}</span><small>Toucher pour copier</small></button><ul class="sit-more"><li>${h.more.join(' · ')}</li>${[
    'sec',
    'ani'
  ]
    .map((w) => `<li>${WHO[w]} : ${hour(f[w].t)} · formulaire</li>`)
    .join('')}<li>${cap === null ? 'Sans cap face à la paroi' : `Face à la paroi : cap ${Math.round(cap)}°`}</li></ul>`;
}
// Ce qui ferme le résultat : le contrôle le plus grave seulement, et le bouton qui le règle ; aucun chiffre mesuré,
// sauf l'écart à confirmer quand les deux points semblent trop loin l'un de l'autre
function holdHtml(a) {
  const c = a.checks[0],
    w = c.who;
  let title = 'Rien à annoncer pour l’instant',
    text = c.text,
    act;
  if (c.id === 'missing') act = btn('measure', w, `Saisir ${LE[w]}`);
  else if (c.id === 'read') act = btn('read', w, `Relire ${LE[w]}`);
  else if (c.id === 'far') {
    text += ` Écart calculé : ${fmtDist(a.loc.direct ?? a.loc.flat)}.`;
    act = btn('far', '', 'Confirmer');
  } else if (c.id === 'moved' && c.level === 'ask') {
    title = 'Le drone a-t-il bougé entre les deux visées ?';
    text = 'Distance et cap partent du drone : s’il s’est déplacé, les deux mesures ne vont plus ensemble.';
    // deux boutons de même poids : la réponse ne se devine pas
    act = btn('moved', '0', 'Non, il n’a pas bougé', ' sec') + btn('moved', '1', 'Oui, il a bougé', ' sec');
  } else if (c.id === 'moved') act = btn('measure', 'sec', 'Refaire les deux mesures');
  else act = btn('measure', w, `Refaire la saisie ${DU[w]}`);
  return `<section class="hold${c.id === 'missing' ? ' todo' : ''}" aria-labelledby="sitHoldT"><h3 class="hold-t" id="sitHoldT">${title}</h3><p class="flush">${esc(
    text
  )}</p>${act}</section>`;
}
function drawResult() {
  const a = announce(st.fiche, Date.now()),
    both = st.fiche.sec && st.fiche.ani;
  put(
    $('sitOut'),
    (a.ok ? resultHtml(a) : holdHtml(a)) +
      (both
        ? btn('measure', 'sec', 'Nouvelle mesure du secouriste', a.ok ? ' big wide' : ' sec wide') +
          btn('measure', 'ani', "Nouvelle mesure de l'animal", ' sec wide')
        : '')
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
  // pendant une saisie, l'ancien résultat n'est plus à annoncer
  $('sitRes').hidden = saisieOpen();
  drawPoints();
  return drawResult();
}
// Fiche changée : gardée, affichée, et le résultat (ou ce qui manque) dit aux lecteurs d'écran
function change(fiche) {
  st.fiche = fiche;
  save();
  const a = draw();
  say(a.ok ? phrase(a.loc, names()) : a.checks[0].text);
}

// ---------- Actions ----------
function measure(who) {
  const f = st.fiche;
  openSaisie(
    newEntry({
      who,
      how: f.how,
      wall: f.wall,
      deg: presetDeg({ other: f[who === 'sec' ? 'ani' : 'sec'], last: st.last, current: state.current, me: state.me })
    })
  );
  draw();
}
// Saisie refermée ; x : validée. Les deux mesures faites, le résultat vient à l'écran
function onSaisie(x) {
  if (!x) {
    draw();
    return;
  }
  if (x.who !== 'wall' && x.how === 'coord')
    st.last = { latH: x.hemi.lat, latD: x.v.latD, lonH: x.hemi.lon, lonD: x.v.lonD };
  change(applyEntry(st.fiche, x, Date.now()));
  if (st.fiche.sec && st.fiche.ani) {
    openTile('sitOut');
    $('sitRes').scrollIntoView({ block: 'start' });
  } else $('scr-situer').scrollTop = 0;
  $('sitOut').focus({ preventScroll: true });
}
const ACT = {
  measure,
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
    st.names.animal = null; // le nom de l'animal précédent ne passe pas dans la phrase de l'intervention suivante
    change(newFiche(st.fiche.how));
    $('scr-situer').scrollTop = 0;
  }
};

export function initSituer() {
  load();
  initSaisie(onSaisie);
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
  if ('IntersectionObserver' in window)
    new IntersectionObserver((es) => {
      if (es[es.length - 1].isIntersecting) draw();
    }).observe($('scr-situer'));
}
