/* Type d'un point du suivi ou d'un repère : ce qu'il montre (collier, animal vu, personne), avec son pictogramme et sa
   couleur (.k-* dans app.css), les mêmes dans les listes, sur la carte et dans l'aide. Calcul sans DOM, testé sous Node. */
import { esc, ico } from './util.js';

/**
 * k : clé gardée sur le point (champ kind), dans le lien du suivi et comme nom du pictogramme (#i-k-<k>) ; animal :
 * position de l'animal. Une personne (requérant, secouriste) n'entre pas dans le trajet : ni trait, ni distance, ni
 * vitesse.
 */
export const KINDS = [
  { k: 'garmin', name: 'Garmin confirmé', animal: true },
  { k: 'ancien', name: 'Garmin ancien', animal: true },
  { k: 'vu', name: 'Animal aperçu', animal: true },
  { k: 'ent', name: 'Animal entendu', animal: true },
  { k: 'req', name: 'Requérant', animal: false },
  { k: 'sec', name: 'Secouriste', animal: false }
];
const byKey = (k) => KINDS.find((x) => x.k === k);
/** Type connu, sinon '' (point sans type, ou type d'une version plus récente). */
export function cleanKind(k) {
  return byKey(k) ? k : '';
}
export function kindName(k) {
  const x = byKey(k);
  return x ? x.name : '';
}
/** Type d'après son nom, tel qu'écrit dans un fichier GPX ('' si inconnu). */
export function kindFrom(name) {
  const x = KINDS.find((y) => y.name === name);
  return x ? x.k : '';
}
/** Vrai si le point est une position de l'animal (un point sans type en est une). */
export function isAnimal(p) {
  const x = byKey(p.kind);
  return !x || x.animal;
}
/** Pastille à pictogramme : tag, numéro ou lettre du point. '' sans type : l'appelant garde sa pastille simple. */
export function kindPin(k, tag) {
  return cleanKind(k) ? `${ico(`k-${k}`)}<b class="k-no">${tag}</b>` : '';
}
/** Classes de cette pastille ('' sans type). */
export function kindCls(k) {
  return cleanKind(k) ? ` k k-${k}` : '';
}
/** Liste de choix du type. attr : attribut data-* de la liste, avec sa valeur ; what : de quel point, pour les lecteurs d'écran. */
export function kindSelect(k, attr, what) {
  const o = (v, t) => `<option value="${v}"${v === cleanKind(k) ? ' selected' : ''}>${t}</option>`;
  return `<select class="k-sel" ${attr} aria-label="Type ${esc(what)}">${o('', 'Type à préciser')}${KINDS.map((x) =>
    o(x.k, x.name)
  ).join('')}</select>`;
}
/**
 * Boutons pour reprendre un point sans nouvelle photo (écoutés par js/app.js). ref : « t2 », point du suivi d'index 2,
 * ou « mB », repère B ; map : avec le bouton Carte.
 */
export function useButtons(ref, map) {
  const b = (to, ic, t) =>
    `<button class="use-b" type="button" data-use="${to}" data-ref="${ref}">${ico(ic)}${t}</button>`;
  return `<div class="use">${b('drone', 'drone', 'Drone')}${b('send', 'share', 'Envoyer')}${
    map ? b('map', 'map', 'Carte') : ''
  }</div>`;
}
