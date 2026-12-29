/* Repère posé à la main que l'on déplace : « Déplacer » (dans sa bulle ou sous la carte), un toucher au nouvel endroit,
   refait autant de fois qu'il faut, puis « Déplacer ici » ou « Annuler ». Rien n'est changé avant la confirmation. */
import { $ } from '../core/util.js';
import { kindName } from '../core/kinds.js';
import { lookAt, setPlacing } from './map.js';
import { around, moveLine } from './measure-calc.js';

let move = null, // repère en cours de déplacement : { id, to ({ lat, lon } touché, ou null) }
  on = { find() {}, draw() {}, moved() {} };

/** Déplacement en cours, pour le dessin des repères (map-overlays.setMarks), ou null. */
export const moveNow = () => move;

function draw() {
  $('moveBox').hidden = !move;
  if (move) {
    const m = on.find(move.id),
      name = [`Repère ${m.id}`, m.name || kindName(m.kind)].filter(Boolean).join(', ');
    $('moveTxt').textContent = move.to
      ? `${name} : le déplacer de ${moveLine(m, move.to)} ? Touchez ailleurs pour ajuster.`
      : `${name} : touchez son nouvel endroit sur la carte.`;
    $('moveOk').disabled = !move.to;
  }
  on.draw();
}
// far : demandé depuis la liste, la carte peut montrer un autre endroit
function start(id, far) {
  const m = on.find(id);
  if (!m || !setPlacing('move')) return;
  move = { id, to: null };
  $('scr-map').scrollTop = 0;
  if (far) lookAt(around(m, 200));
  draw();
  $('moveNo').focus({ preventScroll: true });
}
/** Déplacement abandonné : le repère reste où il était. */
export function stopMove() {
  if (move) setPlacing(''); // la carte annonce la fin : moveDone
}
/** La carte n'attend plus de nouvel endroit (abandon, confirmation, ou autre outil choisi). */
export function moveDone() {
  move = null;
  draw();
}
/** Carte touchée pendant le déplacement : nouvel endroit proposé. */
export function moveTo(p) {
  if (!move) return;
  move.to = p;
  draw();
}

/** h : find(lettre) repère ou undefined, draw() repères redessinés, moved(lettre, { lat, lon }) déplacement confirmé. */
export function initMove(h) {
  on = h;
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-move]');
    if (b) start(b.dataset.move, !!b.closest('#markList'));
  });
  $('moveNo').addEventListener('click', stopMove);
  $('moveOk').addEventListener('click', () => {
    if (!move || !move.to) return;
    const { id, to } = move;
    stopMove();
    on.moved(id, to);
  });
}
