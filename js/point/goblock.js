/* AirOps et Itinéraire, sous le point affiché : les deux boutons et « Autre appli GPS », grisés tant que le point est
   retenu, hors de France ou inversé ; copie des coordonnées pour la recherche d'AirOps, message, aide. */
import { $, esc, clip, ico } from '../core/util.js';
import { ddText, airopsUrl, routeUrl, geoUrl } from '../core/go.js';

let goTimer = null;

// AirOps et Itinéraire, sous le point (rien sans point). c : point affiché, chk : son contrôle (go.checkPoint).
// held : id du texte qui dit pourquoi le point est retenu (douteux) ; les boutons sont alors grisés sans autre phrase,
// la raison n'est dite qu'une fois. Point sûr mais hors de France ou inversé : grisés, avec la raison.
export function goBlock(c, chk, held) {
  const help =
    '<ol class="go-help" id="goHelp" hidden>' +
    '<li>Touchez <b>AirOps</b> : les coordonnées sont copiées et la carte s\u2019ouvre centrée sur le point.</li>' +
    '<li>Dans AirOps, touchez la <b>loupe</b> (Adresse, coordonnées ou zone), <b>collez</b>, puis choisissez le résultat : un repère rouge se pose.</li>' +
    '<li>Touchez le <b>repère rouge</b> : le panneau Informations des zones donne les restrictions, le gestionnaire et son téléphone.</li>' +
    '<li class="go-note">Page d\u2019accueil AirOps à la première visite : touchez Accès à la carte dynamique, puis reprenez à l\u2019étape 2 (la recherche trouve le point même si la carte n\u2019est pas centrée).</li>' +
    '<li class="go-note"><b>Itinéraire</b> : trajet en voiture dans Google Maps depuis votre position. <b>Autre appli GPS</b> : OsmAnd, Waze, Organic Maps...</li>' +
    '</ol>';
  const qm =
    '<button class="go-q" type="button" data-gohelp="1" aria-expanded="false" aria-controls="goHelp" aria-label="Aide AirOps et Itinéraire">?</button>';
  if (held || !chk.ok) {
    const off = `type="button" disabled${held ? ` aria-describedby="${held}"` : ''}`;
    return (
      `<div class="go off"><div class="go-row">` +
      `<button class="btn big pic" ${off}>${ico('air')}AirOps</button>${qm}<button class="btn big pic sec" ${off}>${ico(
        'route'
      )}Itinéraire</button></div>${
        held
          ? ''
          : `<p class="go-why flush">${esc(chk.msg)}</p>${
              chk.swap
                ? `<button class="btn sec wide" type="button" data-swap="1">Inverser : ${ddText(c.lon, c.lat)}</button>`
                : ''
            }`
      }${help}</div>`
    );
  }
  return (
    `<div class="go"><div class="go-row">` +
    `<a class="btn big pic" target="_blank" rel="noopener" data-airops="${ddText(c.lat, c.lon)}" href="${airopsUrl(
      c.lat,
      c.lon
    )}">${ico('air')}AirOps</a>${qm}<a class="btn big pic sec" target="_blank" rel="noopener" data-go="1" href="${esc(
      routeUrl(c.lat, c.lon)
    )}">${ico('route')}Itinéraire</a></div>` +
    `<a class="go-alt" data-go="1" href="${geoUrl(c.lat, c.lon)}">${ico('nav')}Autre appli GPS</a>` +
    `<p class="go-msg flush" id="goMsg" role="status" hidden></p>` +
    `<div class="go-manual" id="goManual" hidden></div>${help}</div>`
  );
}
// Message AirOps : reste affiché 15 s une fois l'appli revenue au premier plan (AirOps s'ouvre dans un autre onglet)
function goSay(t) {
  const m = $('goMsg');
  if (!m) return;
  m.textContent = t;
  m.hidden = false;
  goArm();
}
function goArm() {
  clearTimeout(goTimer);
  if (document.hidden) return;
  goTimer = setTimeout(() => {
    const m = $('goMsg');
    if (m) m.hidden = true;
  }, 15000);
}
export function initGoBlock() {
  document.addEventListener('visibilitychange', () => {
    const m = $('goMsg');
    if (m && !m.hidden) goArm();
  });
}
// AirOps : copie « lat, lon » pour sa recherche (le lien s'ouvre de lui-même dans un nouvel onglet)
export function airopsGo(a) {
  const t = a.dataset.airops;
  clip(t).then((done) => {
    if (done) {
      $('goManual').hidden = true;
      goSay(
        'Coordonnées copiées. Dans AirOps : touchez la loupe, collez, choisissez le résultat, puis touchez le repère rouge.'
      );
      return;
    }
    // copie refusée : coordonnées en gros, copie à la main
    const g = $('goManual');
    g.innerHTML =
      `<p class="flush">Copie automatique impossible. Copiez ces coordonnées, puis collez-les dans la recherche AirOps :</p>` +
      `<div class="go-big">${esc(t)}</div><button class="btn wide" type="button" data-copy="${esc(t)}">Copier</button>`;
    g.hidden = false;
    $('goMsg').hidden = true;
  });
}
// Bouton « ? » : aide AirOps et Itinéraire dépliée ou repliée
export function toggleGoHelp(btn) {
  const hb = $('goHelp');
  hb.hidden = !hb.hidden;
  btn.setAttribute('aria-expanded', String(!hb.hidden));
}
