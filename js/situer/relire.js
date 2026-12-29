/* Écran Situer, photo d'une visée : photo ou rafale (direct.js) prise ou choisie, étapes de la lecture, relecture de
   chaque valeur à côté du morceau de photo où elle se lit, correction aux molettes, saisie de ce qui n'est pas lu. Les
   règles sont dans relire-calc.js ; ce module dessine et passe les touches. Les morceaux de photo restent en mémoire,
   jamais dans le stockage du téléphone : ils servent aux comparaisons demandées plus tard, tant que la page n'est pas
   rechargée. */
import { $, esc, openTile, say, ST_ICON } from '../core/util.js';
import { cell, initWheels } from '../core/wheels.js';
import { screen } from '../core/nav.js';
import { loadCanvas } from '../photo/image.js';
import { dateOf } from '../photo/shot.js';
import { readVisee, warm } from './visee.js';
import { canLive, openLive, initLive } from './direct.js';
import {
  ROWS,
  textFor,
  reviewOf,
  reviewAgain,
  confirmRow,
  setRow,
  skipRow,
  stateOf,
  pending,
  reviewedPoint,
  clashes,
  wheelCells,
  fromWheels,
  newTyping,
  extraKey,
  typeKey,
  typedValue,
  checkTyping,
  typedText,
  cropRect
} from './relire-calc.js';

const WHO = { sec: 'Secouriste', ani: 'Animal' },
  STEPS = [
    ['level', 'Écran vidéo'],
    ['sharp', 'Netteté'],
    ['laser', 'Télémètre'],
    ['read', 'Valeurs']
  ],
  // état d'une ligne : icône (ST_ICON), mots
  STATE = {
    ok: ['ok', 'Lue'],
    compare: ['warn', 'À comparer'],
    type: ['fail', 'À taper'],
    seen: ['ok', 'Confirmée'],
    fix: ['ok', 'Corrigée'],
    typed: ['ok', 'Tapée'],
    none: ['info', 'Pas visible']
  },
  LOST = 'Photo illisible : reprenez-la, ou tapez les valeurs.',
  BROKEN = 'Lecture impossible : reprenez la photo, ou tapez les valeurs.',
  NO_RNG = 'Recopiez-la telle que la montre la photo. Absente ? Visez au laser, puis reprenez la photo.',
  CROP_W = 720, // largeur d'un morceau de photo gardé, en pixels
  // ms : un doigt qui rebondit sur la dernière confirmation ne valide pas la visée (comme GUARD de saisie.js)
  GUARD = 700,
  LONG = 8000, // ms : au-delà, l'attente est expliquée
  SLOW = 'Lecture de la photo… Un peu plus longue la première fois.';
let view = '', // '' : fermé ; 'read' : lecture ; 'fail' : photo refusée ; 'check' : relecture ; 'fix', 'type' : une valeur
  who = 'sec',
  job = 0, // une seule lecture à la fois : la précédente, ou celle qu'on abandonne, ne s'affiche plus
  steps = {},
  refusal = '',
  r = null, // relecture (relire-calc.js)
  field = '', // valeur en cours de correction ou de saisie
  x = null, // frappe au pavé
  wh = null, // molettes
  held = [], // photos entières en mémoire, tant que la relecture est ouverte
  crops = {}, // morceaux de photo en relecture, par champ : { cv : canevas, img : photo droite d'où il vient, at : son
  // milieu, en fractions de cette photo }
  thumb = null,
  whole = false,
  guard = 0,
  asked = 'sec', // point pour lequel l'appareil photo ou la galerie est ouvert
  degrees = () => null,
  onOpen = () => {},
  onClose = () => {};
const kept = { sec: null, ani: null }; // morceaux des photos des points de la fiche : { t, crops }

/** Vrai tant qu'une photo se lit ou se relit. */
export function relireOpen() {
  return !!view;
}
/**
 * Caméra en direct (src 'cam' ; l'appareil photo du téléphone si elle ne peut pas servir) ou galerie (src 'gal') pour le
 * point w. Rien ne change tant qu'une photo n'est pas prise.
 */
export function takePhoto(w, src) {
  if (src === 'cam' && canLive()) {
    openLive(w);
    warm();
  } else pickFile(w, src);
}
function pickFile(w, src) {
  const i = $(src === 'gal' ? 'sitGal' : 'sitCam');
  asked = w;
  i.value = ''; // la même photo peut être choisie deux fois
  i.click();
}
/** Les morceaux de la photo du point p (who) sont-ils encore en mémoire ? */
export function hasPhoto(w, p) {
  return !!kept[w] && kept[w].t === p?.t;
}
/** Oublie les photos des points qui ne sont plus dans la fiche. */
export function forgetPhotos(fiche) {
  for (const w of ['sec', 'ani']) if (!fiche[w]?.photo || !hasPhoto(w, fiche[w])) kept[w] = null;
}

// ---------- Morceaux de photo ----------
function cut(src, b, width) {
  const c = document.createElement('canvas'),
    k = Math.min(4, width / b.w);
  c.width = Math.max(1, Math.round(b.w * k));
  c.height = Math.max(1, Math.round(b.h * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height);
  return c;
}
const all = (c) => ({ x: 0, y: 0, w: c.width, h: c.height });
// Les canevas sont lourds : rendus tout de suite, sans attendre le ramasse-miettes du navigateur
const drop = (list) => list.forEach((c) => (c.width = c.height = 0));
function free() {
  drop(held);
  held = [];
  thumb = null;
}

// ---------- Ouverture ----------
function show(v) {
  view = v;
  whole = false;
  openTile('sitPh');
  $('sitPh').hidden = false;
  $('sitList').hidden = true;
  draw();
  onOpen();
  $('sitPh').scrollIntoView({ block: 'start' });
  $('sitPhT').focus({ preventScroll: true });
}
/** Referme : x : { who, p, again } point validé ; { manual : point à taper } ; null : abandon, la fiche ne change pas. */
export function closeRelire(out) {
  if (!view) return;
  job++;
  view = '';
  clearTimeout(guard);
  free();
  crops = {};
  r = x = wh = null;
  $('sitPhB').textContent = '';
  $('sitPh').hidden = true;
  $('sitList').hidden = false;
  onClose(out || null);
}

// Étape d'une lecture, à l'écran
function step(k, st, msg) {
  steps[k] = { st, msg };
  if (view === 'read') drawSteps();
}
/** Photo (fichier) du point w : lue, puis relue. */
const openFile = (w, file) =>
  open(w, async () => {
    const [orig, { t }] = await Promise.all([loadCanvas(file), dateOf(file)]);
    return { shots: [orig], t };
  });
// Images du point w, données par load : { shots : canevas, la plus nette d'abord, t : heure de la mesure }
async function open(w, load) {
  const my = ++job,
    stale = () => job !== my;
  who = w;
  free();
  steps = Object.fromEntries(STEPS.map(([k]) => [k, { st: 'wait', msg: '' }]));
  show('read');
  let shots, t;
  try {
    ({ shots, t } = await load());
  } catch (e) {
    if (!stale()) refuse(LOST);
    return;
  }
  if (stale()) return;
  thumb = cut(shots[0], all(shots[0]), 480);
  draw();
  t = Math.min(t, Date.now());
  // premier usage : le moteur de lecture se télécharge
  setTimeout(() => {
    if (!stale() && view === 'read') $('sitPhWait').textContent = SLOW;
  }, LONG);
  let res;
  try {
    res = await readVisee(shots, { stale, onStep: step, t });
  } catch (e) {
    console.error('Lecture de la visée :', e);
    if (!stale()) refuse(BROKEN);
  }
  if (res && !stale()) openReading(w, res, t);
  // ne restent en mémoire que les photos droites que montre la relecture
  drop(shots.filter((c) => !held.includes(c)));
}
function refuse(msg) {
  refusal = msg;
  show('fail');
  say(msg);
}
// Relecture d'un résultat de readVisee. t : heure de la mesure
function openReading(w, res, t) {
  if (res.fail) {
    refuse(res.fail.msg);
    return;
  }
  held = res.shots.map((s) => s.img).filter(Boolean);
  // chaque valeur est montrée sur l'image où elle est lue
  crops = {};
  for (const f of Object.keys(ROWS)) {
    const { img, values } = res.shots[res.values[f].at],
      b = cropRect(f, values, img.width, img.height);
    crops[f] = {
      cv: cut(img, b || all(img), CROP_W),
      img,
      at: b ? { x: (b.x + b.w / 2) / img.width, y: (b.y + b.h / 2) / img.height } : { x: 0.5, y: 0.7 }
    };
  }
  r = reviewOf(w, res.values, t);
  show('check');
  say(summary());
}
/** Point photo de la fiche, comparé à nouveau : fields (relire-calc.askedRows) d'abord. */
export function openAgain(w, p, fields) {
  job++;
  who = w;
  free();
  crops = hasPhoto(w, p) ? kept[w].crops : {};
  r = reviewAgain(w, p, fields);
  show('check');
}

// ---------- Dessin ----------
const btn = (act, label, cls = '', more = '') =>
    `<button class="btn${cls}" type="button" data-ph="${act}"${more}>${label}</button>`,
  icon = (st) => `<svg class="st-ic" viewBox="0 0 24 24" aria-hidden="true">${ST_ICON[st]}</svg>`,
  retake = () =>
    `<div class="rl-b">${btn('cam', 'Reprendre la photo', ' sec')}${btn('gal', 'Choisir une photo', ' sec')}</div>`,
  unit = (f) => (!ROWS[f].unit ? '' : ROWS[f].unit === '°' ? '°' : ` <small>${ROWS[f].unit}</small>`);

function summary() {
  const n = pending(r).length;
  if (!n) return r.again ? 'Tout est comparé.' : 'Toutes les valeurs sont réglées.';
  return `${n} valeur${n > 1 ? 's' : ''} à régler avant de valider.`;
}
function drawSteps() {
  const l = $('sitPhB').querySelector('.st-list');
  if (l)
    l.innerHTML = STEPS.map(([k, name]) => {
      const s = steps[k];
      return `<li class="st-${s.st}">${icon(s.st)}<div class="st-t"><b>${name}</b><span class="st-msg">${esc(s.msg)}</span></div></li>`;
    }).join('');
}
function rowHtml(f) {
  const s = stateOf(r, f),
    todo = s === 'compare' || s === 'type',
    [st, words] = STATE[s],
    R = ROWS[f],
    text = textFor(f, r.rows[f].v),
    name = R.name.toLowerCase(),
    act = (a, label, cls) => btn(a, label, cls, ` data-f="${f}" aria-label="${label} : ${esc(name)}"`);
  let acts = act('fix', 'Corriger', ' sec');
  if (s === 'compare') acts = act('yes', 'C’est bien ça', '') + acts;
  else if (!text)
    acts = act('type', 'Taper', todo ? '' : ' sec') + (todo && R.skip ? act('none', 'Pas visible', ' sec') : '');
  return `<li class="rl${todo ? ' todo' : f === 'lat' || f === 'lon' ? ' long' : ''}" data-row="${f}"><div class="rl-h"><b class="rl-k">${R.name}${
    R.mark ? ` <small>${R.mark}</small>` : ''
  }</b><span class="rl-st st-${st}">${icon(st)}${words}</span></div><div class="rl-c" data-crop="${f}"></div>${
    text ? `<p class="rl-v">${esc(text)}${unit(f)}</p>` : '<p class="rl-v none">non lue</p>'
  }<div class="rl-b">${acts}</div></li>`;
}
function checkHtml() {
  const left = pending(r).length,
    bad = clashes(r),
    blind = r.again && !Object.keys(crops).length;
  return `${
    blind
      ? '<p class="sit-warn flush">La photo n’est plus en mémoire. Comparez avec l’écran de la radiocommande s’il montre encore cette visée ; sinon, reprenez la photo.</p>'
      : ''
  }<p class="rl-sum flush${left ? '' : ' done'}" role="status">${icon(left ? 'warn' : 'ok')}<span>${summary()}</span></p><ul class="rl-list">${r.order
    .map(rowHtml)
    .join('')}</ul>${bad.map((t) => `<p class="sit-warn flush" role="alert">${esc(t)}</p>`).join('')}${btn(
    'ok',
    'Valider la visée',
    ' big wide',
    ' id="sitPhOk" disabled'
  )}${retake()}`;
}
// Une valeur seule : le morceau de photo au-dessus, les molettes ou le pavé dessous
function oneHtml(body) {
  const R = ROWS[field],
    where = [R.mark, R.where].filter(Boolean).join(', '),
    c = crops[field];
  return `<div class="rl-one"><p class="rl-k flush">${R.name}${where ? ` <small>${where}</small>` : ''}</p>${
    c?.img ? btn('whole', whole ? 'Le détail' : 'Toute la photo', ' sec') : ''
  }</div><div class="rl-c one${whole ? ' whole' : ''}" data-crop="${whole ? 'whole' : field}"${
    whole ? ' tabindex="0" role="group" aria-label="Photo entière, à faire glisser"' : ''
  }></div>${body}`;
}
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
function fixHtml() {
  return oneHtml(
    `<div id="sitPhW"></div><div class="fix-pm" role="group" aria-label="Chiffre choisi">${btn(
      'prev',
      svg('M15 5l-7 7 7 7'),
      ' sec fix-nav',
      ' aria-label="Chiffre à gauche"'
    )}${btn('minus', svg('M5 12h14'), ' sec', ' aria-label="Diminuer le chiffre choisi"')}${btn(
      'plus',
      svg('M5 12h14M12 5v14'),
      ' sec',
      ' aria-label="Augmenter le chiffre choisi"'
    )}${btn(
      'next',
      svg('M9 5l7 7-7 7'),
      ' sec fix-nav',
      ' aria-label="Chiffre à droite"'
    )}</div><p class="fix-out" id="sitPhV" aria-live="polite"></p>${btn('set', 'Garder cette valeur', ' big wide', ' id="sitPhS"')}`
  );
}
function typeHtml() {
  const t = typedText(x),
    k = extraKey(field),
    key = (n) => `<button type="button" data-key="${n}">${n}</button>`,
    other = !k
      ? '<span></span>'
      : k === ','
        ? '<button type="button" data-key="," aria-label="Virgule">,</button>'
        : `<button class="pave-w" type="button" data-key="EW" aria-label="Est ou ouest : ${x.h === 'E' ? 'est' : 'ouest'}, toucher pour changer">E / W</button>`;
  return oneHtml(
    `<p class="rl-t flush${x.err ? ' bad' : ''}" role="status"><b>${esc(t.head)}</b><i>${t.tail}</i> <small>${t.end}</small></p><p class="sit-msg flush${
      x.err ? ' bad' : ''
    }" role="status">${esc(x.err || (field === 'rng' ? NO_RNG : 'Recopiez la valeur telle que la montre la photo.'))}</p><div class="pave short" role="group" aria-label="Pavé numérique">${[
      1, 2, 3, 4, 5, 6, 7, 8, 9
    ]
      .map(key)
      .join('')}${other}${key(0)}<button class="pave-w" type="button" data-key="back">Effacer</button></div>${btn(
      'typed',
      'Garder cette valeur',
      ' big wide'
    )}`
  );
}
// Résultat des molettes en direct ; « Garder » seulement si la valeur est possible
function preview() {
  const v = fromWheels(field, wh.text()),
    out = $('sitPhV');
  $('sitPhS').disabled = v === null;
  out.className = `fix-out${v === null ? ' bad' : ''}`;
  out.innerHTML = v === null ? esc(ROWS[field].bad) : `<b>${esc(textFor(field, v))}</b>${unit(field)}`;
}
// Morceaux de photo posés à leur place : un canevas ne s'écrit pas dans du HTML
function mount() {
  $('sitPhB')
    .querySelectorAll('[data-crop]')
    .forEach((el) => {
      const k = el.dataset.crop,
        cv = k === 'thumb' ? thumb : k === 'whole' ? crops[field].img : crops[k]?.cv;
      el.hidden = !cv;
      if (!cv) return;
      cv.setAttribute('role', 'img');
      cv.setAttribute('aria-label', k in ROWS ? `Photo : ${ROWS[k].name.toLowerCase()}` : 'Photo de l’écran vidéo');
      el.append(cv);
      // photo entière : ouverte là où est la valeur
      if (k === 'whole') {
        const { at } = crops[field];
        el.scrollLeft = at.x * el.scrollWidth - el.clientWidth / 2;
        el.scrollTop = at.y * el.scrollHeight - el.clientHeight / 2;
      }
    });
}
function draw() {
  const one = view === 'fix' || view === 'type';
  $('sitPhT').textContent = WHO[who];
  $('sitPhX').textContent = one ? 'Retour' : 'Annuler';
  $('sitPhB').innerHTML = {
    read: () =>
      '<p class="flush" role="status" id="sitPhWait">Lecture de la photo…</p><div class="rl-c thumb" data-crop="thumb"></div><ol class="st-list" aria-label="Étapes de la lecture"></ol>',
    fail: () =>
      `<div class="rl-c thumb" data-crop="thumb"></div><section class="hold" aria-label="Photo refusée"><p class="flush"><b>${esc(refusal)}</b></p>${btn(
        'cam',
        'Reprendre la photo',
        ' big'
      )}${btn('gal', 'Choisir une photo', ' sec')}${btn('manual', 'Taper les valeurs', ' sec')}</section>`,
    check: checkHtml,
    fix: fixHtml,
    type: typeHtml
  }[view]();
  mount();
  if (view === 'read') drawSteps();
  if (view === 'fix') {
    wh = initWheels($('sitPhW'), preview);
    wh.set([{ k: '', cells: wheelCells(field, r.rows[field].v).map((c) => cell(c.ch, c.opts)) }]);
    preview();
  }
  if (view === 'check') {
    clearTimeout(guard);
    if (!pending(r).length)
      guard = setTimeout(() => {
        if (view === 'check') $('sitPhOk').disabled = false;
      }, GUARD);
  }
}

// ---------- Touches ----------
// Une valeur réglée : la suivante à régler vient sous les yeux ; plus rien : « Valider la visée »
function settled(next, f) {
  r = next;
  view = 'check';
  whole = false;
  draw();
  const left = pending(r),
    to = left[0] ? $('sitPhB').querySelector(`[data-row="${left[0]}"]`) : $('sitPhOk'),
    at = $('sitPhB').querySelector(`[data-row="${left[0] || f}"] .btn`);
  to.scrollIntoView({ block: 'center' });
  at.focus({ preventScroll: true });
}
const ACT = {
  cancel() {
    if (view === 'fix' || view === 'type') settled(r, field);
    else closeRelire();
  },
  cam: () => takePhoto(who, 'cam'),
  gal: () => takePhoto(who, 'gal'),
  manual: () => closeRelire({ manual: who }),
  yes: (f) => settled(confirmRow(r, f), f),
  none: (f) => settled(skipRow(r, f), f),
  fix(f) {
    field = f;
    show('fix');
  },
  type(f) {
    field = f;
    x = newTyping(f, degrees(who));
    show('type');
  },
  whole() {
    // les molettes déjà tournées restent où elles sont
    const now = view === 'fix' ? wh.text() : '';
    whole = !whole;
    draw();
    if (!now) return;
    const start = wheelCells(field, r.rows[field].v);
    wh.set([{ k: '', cells: start.map((c, i) => ({ ...cell(now[i], c.opts), orig: c.ch })) }]);
    preview();
  },
  minus: () => wh.turn(-1),
  plus: () => wh.turn(1),
  prev: () => wh.move(-1),
  next: () => wh.move(1),
  set() {
    const v = fromWheels(field, wh.text());
    if (v !== null) settled(setRow(r, field, v), field);
  },
  typed() {
    x = checkTyping(x);
    if (x.err) draw();
    else settled(setRow(r, field, typedValue(x)), field);
  },
  ok() {
    const p = reviewedPoint(r),
      { again } = r;
    if (!p) return;
    // les photos entières ne sont pas gardées, seulement leurs morceaux
    for (const c of Object.values(crops)) c.img = null;
    if (!again) kept[who] = { t: p.t, crops };
    closeRelire({ who, p, again });
  }
};
function press(k) {
  const was = document.activeElement?.dataset?.key;
  x = typeKey(x, k);
  draw();
  if (was) $('sitPhB').querySelector(`[data-key="${was}"]`)?.focus({ preventScroll: true });
}
function onKey(ev) {
  if (view !== 'type' || screen() !== 'situer' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const k = ev.key === 'Backspace' ? 'back' : ev.key === '.' ? ',' : /^[\d,]$/.test(ev.key) ? ev.key : '';
  if (!k || ev.target.closest('input, textarea, select')) return;
  ev.preventDefault();
  press(k);
}

/**
 * o.open() : un panneau s'est ouvert ; o.close(out) : voir closeRelire ; o.deg(who) : degrés à préremplir
 * (saisie-calc.presetDeg) d'une coordonnée tapée.
 */
export function initRelire(o) {
  onOpen = o.open;
  onClose = o.close;
  degrees = o.deg;
  initLive({ shots: (w, shots, t) => open(w, async () => ({ shots, t })), photo: (w) => pickFile(w, 'cam') });
  $('sitPh').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !view) return;
    if (b.dataset.key) press(b.dataset.key);
    else if (b.dataset.ph) ACT[b.dataset.ph](b.dataset.f);
  });
  for (const id of ['sitCam', 'sitGal'])
    $(id).addEventListener('change', (ev) => {
      if (ev.target.files[0]) openFile(asked, ev.target.files[0]);
    });
  document.addEventListener('keydown', onKey);
}
