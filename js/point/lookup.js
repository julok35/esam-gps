/* Lien Google Maps sans coordonnées : lien court (maps.app.goo.gl) lu par le relais, lieu désigné par son nom dont
   l'adresse est cherchée. Ce module garde l'état des deux recherches et rend ce que la tuile du point en dit. */
import { $, esc } from '../core/util.js';
import { parse } from '../core/parser.js';
import { shortLinks } from '../core/gmaps.js';
import { RELAY, expandShort } from './shortlink.js';
import { geocode, addressNote } from './geocode.js';

let hook = { typed() {}, render() {}, update() {}, place: () => '' };
/**
 * Ce que la recherche demande à js/app.js une fois sa réponse reçue : typed() le texte du champ a été remplacé,
 * render() la tuile est à redessiner, update() le champ est à relire ; place() : lieu du texte affiché (sinon '').
 */
export function initLookup(h) {
  hook = h;
}

// Comment copier soi-même la position depuis Google Maps (point posé ou lieu désigné par son nom)
const HOW_COPY =
  'Dans Google Maps, ouvrez le lien. Pour un lieu (commerce, mairie\u2026), appuyez longuement dessus : un repère se pose. ' +
  'Touchez alors les coordonnées du repère (en haut, ou dans sa fiche) pour les copier, et collez-les ici. ' +
  'Ou demandez à l\u2019expéditeur les coordonnées elles-mêmes.';

// ---------- Lien court Google Maps ----------
// Lu par le relais (js/point/shortlink.js) une fois par lien : la réponse remplace le lien dans le champ, qui se relit.
// Sans relais, sans réseau ou en cas d'échec : explication, et comment copier les coordonnées depuis Google Maps.
const short = { link: '', busy: false, err: '' };
export function shortHtml() {
  const src = $('src'),
    link = shortLinks(src.value)[0] || '';
  if (RELAY && navigator.onLine && link && link !== short.link) {
    short.link = link;
    short.busy = true;
    short.err = '';
    expandShort(link).then(
      (t) => {
        short.busy = false;
        if (src.value.indexOf(link) < 0) return;
        src.value = src.value.replace(link, t);
        hook.typed();
      },
      (e) => {
        short.busy = false;
        short.err = e.message;
        if (src.value.indexOf(link) >= 0) hook.render();
      }
    );
  }
  if (short.busy && link === short.link)
    return '<div class="status"><span class="pill none">Lecture du lien court</span></div><p class="flush">Le lien <b>maps.app.goo.gl</b> est ouvert par le relais de l\u2019appli pour en tirer la position\u2026</p>';
  const why = !RELAY
    ? 'Un lien <b>maps.app.goo.gl</b> ne contient pas la position : il faut l\u2019ouvrir pour la connaître.'
    : !navigator.onLine
      ? 'Pas de réseau : le lien <b>maps.app.goo.gl</b>, qui ne contient pas la position, ne peut pas être ouvert.'
      : `Le lien <b>maps.app.goo.gl</b> n\u2019a pas pu être lu (${esc(short.err || 'erreur')}).`;
  return (
    '<div class="status"><span class="pill check">Lien court sans coordonnées</span></div>' +
    `<p class="flush">${why} ${HOW_COPY}</p>`
  );
}

// ---------- Lieu désigné par son nom ----------
// Lien Google Maps d'un lieu sans position (partage d'un commerce, d'une mairie...) : son adresse est cherchée une fois
// (js/point/geocode.js). Trouvée, elle donne un point « à vérifier », jamais fiable d'office : c'est la position de
// l'adresse, pas celle du lieu. Le champ garde le lien : le point se retrouve tant que l'adresse trouvée est gardée.
const spot = { key: '', busy: false, err: '', hit: null };
// Résultat de parse() d'un lien de lieu, complété par l'adresse trouvée pour ce lieu
export function withSpot(r) {
  if (!r || r.ok || !r.place || !spot.hit || spot.key !== r.place) return r;
  const a = spot.hit,
    p = parse(`${a.lat.toFixed(6)}, ${a.lon.toFixed(6)}`);
  if (!p.ok) return r;
  p.best.fmt = 'Adresse';
  p.best.seg = `${r.place} \u2192 ${a.label}`;
  p.best.notes.push({ lvl: 'warn', t: addressNote(a) });
  p.conf = 'check';
  return p;
}
export function spotHtml(place) {
  if (navigator.onLine && place !== spot.key) {
    spot.key = place;
    spot.busy = true;
    spot.err = '';
    spot.hit = null;
    geocode(place).then(
      (a) => {
        spot.busy = false;
        spot.hit = a;
        if (hook.place() === place) hook.update();
      },
      (e) => {
        spot.busy = false;
        spot.err = e.message;
        if (hook.place() === place) hook.render();
      }
    );
  }
  const what = `Le lien désigne un lieu par son nom, sans ses coordonnées : <b>${esc(place)}</b>.`;
  if (spot.busy && place === spot.key)
    return `<div class="status"><span class="pill none">Recherche de l\u2019adresse</span></div><p class="flush">${what} Recherche de son adresse\u2026</p>`;
  const why = !navigator.onLine
    ? 'Pas de réseau pour chercher son adresse.'
    : `Son adresse n\u2019a pas été trouvée (${esc(spot.err || 'erreur')}).`;
  return (
    '<div class="status"><span class="pill check">Lieu sans coordonnées</span></div>' +
    `<p class="flush">${what} ${why} ${HOW_COPY}</p>`
  );
}

export const shortBusy = () => short.busy,
  spotBusy = () => spot.busy;
/** Nouveau texte dans le champ : un lien court non lu, une adresse non trouvée se cherchent à nouveau. */
export function retryLookup() {
  if (short.err) short.link = '';
  if (spot.err) spot.key = '';
}
