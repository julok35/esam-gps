/* Écran Situer, saisie d'une mesure : champs, pavé numérique à l'écran (gants, plein soleil), relecture en grand. Les
   champs sont des boutons, pas des zones de texte : le clavier du téléphone ne s'ouvre pas. Les règles de saisie sont
   dans saisie-calc.js ; ce module dessine la saisie et passe les touches, celles du clavier physique comprises. */
import { $, esc, openTile } from '../core/util.js';
import { screen } from '../core/nav.js';
import {
  FIELDS,
  shownDigits,
  fieldError,
  reviewLines,
  typeDigit,
  eraseDigit,
  nextField,
  pickField,
  flipHemi,
  editAgain,
  letterOf
} from './saisie-calc.js';

const WHO = { sec: 'Secouriste', ani: 'Animal', wall: 'Cap face à la paroi' },
  // ms : la relecture s'ouvre seule après le dernier chiffre ; un doigt qui rebondit ne doit pas la valider
  GUARD = 700;
let e = null, // saisie en cours (saisie-calc.js), null : aucune
  onClose = () => {},
  guard = 0;

/** Vrai tant qu'une saisie est ouverte. */
export function saisieOpen() {
  return !!e;
}
/** Ouvre une saisie (newEntry ou reviewEntry) à la place des mesures. */
export function openSaisie(entry) {
  e = entry;
  openTile('sitForm');
  $('sitForm').hidden = false;
  $('sitList').hidden = true;
  $('sitFormT').textContent = WHO[e.who];
  $('sitNext').textContent = e.who === 'wall' ? 'Valider' : 'Suivant';
  draw();
  if (e.step === 'review') toReview();
  $('sitForm').scrollIntoView({ block: 'start' });
  $('sitFormT').focus({ preventScroll: true });
}
/** Referme la saisie : validée (x : la saisie terminée), ou abandonnée, et la fiche reste alors telle qu'elle était. */
export function closeSaisie(x) {
  if (!e) return;
  e = null;
  clearTimeout(guard);
  $('sitForm').hidden = true;
  $('sitList').hidden = false;
  onClose(x || null);
}

// ---------- Dessin ----------
const key = (k, cls, label, html) =>
  `<button class="${cls}${e.cur === k ? ' on' : ''}${e.cur === k && e.fresh && e.v[k] ? ' fresh' : ''}${
    e.cur === k && fieldError(k, e.v[k]) ? ' bad' : ''
  }" type="button" data-field="${k}"${e.cur === k ? ' aria-current="true"' : ''} aria-label="${esc(label)}">${html}</button>`;
// Chiffres tapés, puis les places qui restent dans un champ dont tous les chiffres sont exigés
function digits(k) {
  const s = shownDigits(k, e.v[k]),
    rest = FIELDS[k].full ? '––.–––'.slice(s.length) : e.v[k] ? '' : '–';
  return `<b>${esc(s)}</b>${rest ? `<i>${rest}</i>` : ''}`;
}
function plain(k, unit) {
  const f = FIELDS[k];
  return `<div class="sit-f"><span class="sit-k">${f.name}</span>${key(
    k,
    'sit-v',
    `${f.name} : ${e.v[k] || 'vide'}`,
    `<span>${digits(k)}</span><small>${unit}</small>`
  )}</div>`;
}
function degMin(which, name) {
  const d = `${which}D`,
    m = `${which}M`,
    h = e.hemi[which];
  return (
    `<div class="sit-f dm"><span class="sit-k">${name}</span>${key(
      d,
      'sit-v',
      `${name}, degrés : ${e.v[d] || 'vide'}`,
      `<span>${digits(d)}</span>°`
    )}${key(m, 'sit-v', `${name}, minutes : ${shownDigits(m, e.v[m]) || 'vide'}`, `<span>${digits(m)}</span>'`)}` +
    `<button class="sit-h" type="button" data-hemi="${which}" aria-label="${name} : ${
      { N: 'nord', S: 'sud', E: 'est', O: 'ouest' }[h]
    }, toucher pour changer">${letterOf(h)}</button></div>`
  );
}
function draw() {
  const review = e.step === 'review';
  $('sitEdit').hidden = review;
  $('sitReview').hidden = !review;
  if (review) {
    $('sitRead').innerHTML = reviewLines(e)
      .map((l) => `<div><dt>${esc(l.k)}</dt><dd>${esc(l.text)}</dd></div>`)
      .join('');
    return;
  }
  const row = {
      alt: () => plain('alt', 'm'),
      latD: () => degMin('lat', 'Latitude'),
      lonD: () => degMin('lon', 'Longitude'),
      dist: () => plain('dist', 'm'),
      cap: () => plain('cap', '°'),
      wall: () => plain('wall', '°')
    },
    was = document.activeElement,
    again = was && was.closest('#sitFields') && (was.dataset.field ? '.on' : `[data-hemi="${was.dataset.hemi}"]`);
  $('sitFields').innerHTML = e.keys
    .filter((k) => row[k])
    .map((k) => row[k]())
    .join('');
  if (again) $('sitFields').querySelector(again).focus({ preventScroll: true });
  const msg = $('sitMsg');
  msg.textContent = e.err || FIELDS[e.cur].hint;
  msg.classList.toggle('bad', !!e.err);
}
// Relecture affichée : rien n'est validé d'avance, ni par un rebond du doigt, ni par la touche Entrée restée appuyée
function toReview() {
  const ok = $('sitOk');
  ok.disabled = true;
  clearTimeout(guard);
  guard = setTimeout(() => {
    ok.disabled = false;
  }, GUARD);
  $('sitForm').scrollIntoView({ block: 'start' });
  $('sitFormT').focus({ preventScroll: true });
}

// ---------- Touches ----------
function set(next) {
  const was = e.step;
  e = next;
  if (e.step === 'done') {
    closeSaisie(e);
    return;
  }
  draw();
  if (e.step === 'review' && was !== 'review') toReview();
}
function press(k) {
  if (k === 'cancel') closeSaisie();
  else if (k === 'ok') closeSaisie(e);
  else if (k === 'edit') {
    set(editAgain(e));
    $('sitForm').scrollIntoView({ block: 'start' });
  } else set(k === 'back' ? eraseDigit(e) : k === 'next' ? nextField(e) : typeDigit(e, k));
}
function onKey(ev) {
  if (!e || e.step !== 'edit' || screen() !== 'situer' || ev.ctrlKey || ev.metaKey || ev.altKey) return;
  const t = ev.target,
    k = ev.key === 'Backspace' ? 'back' : ev.key === 'Enter' ? 'next' : /^\d$/.test(ev.key) ? ev.key : '';
  if (!k || t.closest('input, textarea, select')) return;
  // Entrée sur un autre bouton (Annuler, une lettre, un onglet) : c'est ce bouton qui répond
  if (k === 'next' && t.closest('button, summary, a') && !t.closest('#sitPave, [data-field]')) return;
  ev.preventDefault();
  if (!(ev.repeat && k !== 'back')) press(k);
}

/** closed(x) : saisie refermée ; x : la saisie relue (ou le cap validé), null si elle est abandonnée. */
export function initSaisie(closed) {
  onClose = closed;
  $('sitForm').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !e) return;
    if (b.dataset.key) press(b.dataset.key);
    else if (b.dataset.field) set(pickField(e, b.dataset.field));
    else if (b.dataset.hemi) set(flipHemi(e, b.dataset.hemi));
  });
  document.addEventListener('keydown', onKey);
}
