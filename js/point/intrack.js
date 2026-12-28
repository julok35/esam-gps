/* Sous le point affiché : sa place dans le suivi (son numéro et son type, ou le bouton pour l'y ajouter), d'où il est
   repris (suivi, repère), et l'annonce de ce que le suivi a fait de lui. */
import { $, esc, ico, state, say } from '../core/util.js';
import { kindName, kindSelect } from '../core/kinds.js';
import { trusted } from '../core/trust.js';
import { shown } from '../photo/shot.js';
import { findPoint, pointText, kindOfPoint, resumePending, trackInfo, trackName } from '../track/track.js';

// Point affiché repris du suivi ou d'un repère, en clair (from : voir usePoint dans js/app.js ; sinon '')
export function fromLabel(from) {
  if (!from) return '';
  if (from.mark) return [`Repère ${from.mark}`, kindName(from.kind), from.label].filter(Boolean).join(' · ');
  return pointText(findPoint(from, from.key, true)) || 'Point retiré du suivi';
}
// Sous le point (r : lecture affichée) : sa place dans le suivi. Le point d'une photo y entre de lui-même dès qu'il est sûr ; le bouton sert
// au texte saisi, et à un point de photo retiré du suivi.
export function trackSlot(r) {
  const c = state.current,
    el = $('trk');
  if (!c || !el) return;
  const sh = shown(),
    from = r && r.from,
    n = trackName(),
    mark = from && from.mark,
    i =
      from && !mark
        ? findPoint(from, from.key, true)
        : findPoint({ lat: c.lat, lon: c.lon, t: sh ? sh.t : Date.now() }, sh && sh.key),
    what = i ? pointText(i) : fromLabel(from);
  state.about = trusted(r) && what ? `${n ? `${n} · ` : ''}${what}` : '';
  if ($('fromTxt')) $('fromTxt').textContent = fromLabel(from);
  // question du démarrage sans réponse : rien n'entre au suivi, le point attend ; la question est posée ici aussi
  if (resumePending()) {
    el.innerHTML =
      `<p class="flush">Suivi${n ? ` « ${esc(n)} »` : ''} déjà sur ce téléphone : le continuer ou repartir de zéro ? Le point y entrera ensuite.</p>` +
      '<div class="row2"><button class="btn" type="button" data-resume="go">Continuer ce suivi</button>' +
      '<button class="btn sec" type="button" data-resume="new">Repartir de zéro</button></div>';
    delete el.dataset.h;
    return;
  }
  const ti = trackInfo(c),
    h =
      (i
        ? `<div class="btn ok wide" role="status">Point ${i} du suivi${n ? ` · ${esc(n)}` : ''}</div>${kindSelect(
            kindOfPoint(i),
            `data-pk="${i}"`,
            `du point ${i} du suivi`
          )}`
        : `<button class="btn sec wide" type="button" data-track="1">${ico('add')}Ajouter au suivi${
            n ? ` · ${esc(n)}` : ' des points'
          }</button>`) +
      (ti && !i ? `<p class="flush">${esc(ti)}</p>` : '') +
      (n || i
        ? ''
        : '<p class="flush">Nom de l\u2019animal : à saisir à l\u2019écran Suivi, avant de le partager.</p>');
  // inchangé : laissé en place, la liste du type est peut-être ouverte
  if (el.dataset.h === h) return;
  el.innerHTML = h;
  el.dataset.h = h;
}
// Annonce de ce que le suivi a fait du point (voir track-calc.placePoint)
export function sayTrack(res) {
  if (!res) return;
  say(
    res.how === 'held'
      ? 'Point en attente : choisissez d\u2019abord de continuer le suivi en cours ou de repartir de zéro'
      : res.how === 'added'
        ? `Point ${res.n} ajouté au suivi`
        : res.how === 'moved'
          ? `Point ${res.n} du suivi corrigé`
          : `Point ${res.n} déjà au suivi`
  );
}
