/* Tuile « Point de la victime », son dessin : état de la tuile, point absent (attente, lecture en cours, lien sans
   coordonnées), point sûr, point douteux à comparer avec sa source, puis autres cartes et autres formats. Ce qui est
   montré est décidé par js/app.js (render). */
import { $, esc, f6, fmtWhen, ico } from '../core/util.js';
import { ddText, geoUrl, ignUrl } from '../core/go.js';
import { SRC } from '../photo/shot.js';
import { srcLines, goStop, warnings, eqRows, undoable } from './point-calc.js';
import { shortHtml, spotHtml, shortBusy, spotBusy } from './lookup.js';
import { goBlock } from './goblock.js';

// État de la tuile « Point de la victime », lisible sur la tuile elle-même (bordure, en-tête) :
// vide, sûr (lecture fiable), douteux (rien n'est transmis), vérifié (corrigé ou confirmé à la main)
function cardState(s) {
  $('resCard').dataset.state = s;
  $('resCard').classList.toggle('empty', s === 'empty');
}
// Tant que le point n'est pas sûr : rien n'est proposé au partage, au drone ni aux autres cartes
export function hideSend() {
  $('pilotCard').hidden = true;
  $('eqCard').hidden = true;
  $('shareCard').hidden = true;
}

/**
 * Pas de point à afficher. r : résultat de parse() sans point, ou { empty, why, wait } (voir clearPoint dans js/app.js),
 * ou null ; wait : texte en cours de frappe, pas encore d'erreur. Rend l'annonce pour les lecteurs d'écran ('' : aucune).
 */
export function drawEmpty(r, wait) {
  cardState('empty');
  $('result').innerHTML =
    r && r.empty
      ? r.why
        ? `<div class="status"><span class="pill ${r.wait ? 'none">Lecture en cours' : 'check">Aucun point'}</span></div><p class="flush">${esc(
            r.why
          )}</p>`
        : '<div class="status"><span class="pill none">En attente de coordonnées</span></div>'
      : wait
        ? '<div class="status"><span class="pill none">Saisie en cours</span></div>'
        : r && r.short
          ? shortHtml()
          : r && r.place
            ? spotHtml(r.place)
            : '<div class="status"><span class="pill check">Aucune coordonnée trouvée</span></div>' +
              '<p class="flush">Le texte doit contenir une latitude puis une longitude, par exemple <b>45.1033, 5.9139</b> ou <b>N\u00a045°06.199’ E\u00a0005°54.834’</b>.</p>';
  $('resSum').textContent =
    r && r.empty
      ? r.why
        ? r.wait
          ? 'lecture en cours'
          : 'aucun point'
        : ''
      : wait
        ? ''
        : r && r.short && shortBusy()
          ? 'lecture du lien'
          : r && r.place && spotBusy()
            ? 'recherche de l\u2019adresse'
            : 'aucune coordonnée';
  hideSend();
  if (r && r.empty) return r.why || '';
  if (wait) return '';
  return r && r.short
    ? shortBusy()
      ? 'Lecture du lien court Google Maps'
      : 'Lien court Google Maps : position non lue'
    : r && r.place
      ? spotBusy()
        ? 'Recherche de l\u2019adresse du lieu'
        : 'Lieu sans coordonnées : adresse non trouvée'
      : 'Aucune coordonnée trouvée';
}

/**
 * Point affiché. r : résultat de parse() ; c : lecture choisie parmi all (r.best puis r.alts), de rang chosen ;
 * ok : transmissible (trust.trusted) ; chk : son contrôle (go.checkPoint) ; sh : fiche de la photo, ou null ;
 * zone : zone lue sur la photo (canvas), ou null ; from : d'où il est repris, en clair (intrack.fromLabel).
 */
export function drawPoint({ r, c, all, chosen, ok, chk, sh, zone, from }) {
  const stop = goStop(chk),
    st = r.verified ? 'verified' : ok ? 'ok' : 'check',
    la = f6(c.lat),
    lo = f6(c.lon),
    // la source à laquelle comparer : la photo (sa zone lue), ou le texte reçu
    photo = !!r.ocr;
  const notes = warnings(r, c);
  const alts = r.alts.length
    ? `<div class="alts">${all
        .map((a, i) =>
          a === c
            ? ''
            : `<button type="button" data-alt="${i}">${f6(a.lat)}, ${f6(a.lon)} <small>(${esc(a.seg)})</small></button>`
        )
        .join('')}</div>`
    : '';
  // une ligne d'état ; « Corriger » une seule fois dans la tuile (dans le bloc de retenue quand le point est douteux)
  const meta = [];
  if (st === 'ok' && r.ocr && r.trust) meta.push(`Confiance ${r.trust.pct} %`);
  if (st === 'ok' && r.agree && chosen === 0) meta.push(`${r.agree.n}/${r.agree.total} lectures`);
  let h = `<div class="status"><span class="pill ${
    r.from
      ? `ok">${r.from.mark ? 'Repère' : 'Repris du suivi'}`
      : st === 'verified'
        ? 'ok">Vérifié à la main'
        : st === 'ok'
          ? 'ok">Lecture fiable'
          : 'check">À vérifier'
  }</span><span class="pill fmt">${esc(c.fmt)}</span>${
    meta.length ? `<span class="pill meta">${meta.join(' · ')}</span>` : ''
  }${ok ? '<button class="chip fixbtn" type="button" data-fix="1">Corriger</button>' : ''}</div>`;
  if (ok) {
    // coordonnées : un toucher les copie
    h +=
      `<button class="big1" type="button" data-copy="${la}, ${lo}" aria-label="Copier ${la}, ${lo}">${la}, ${lo}` +
      `<small aria-hidden="true">Toucher pour copier</small></button>${r.from ? '' : `<div class="seg1">Lu : ${esc(c.seg)}</div>`}`;
    // la remise dans l'ordre n'est jamais faite en silence
    if (c.lonFirst)
      h += '<div class="seg1">Format DJI, longitude d\u2019abord : remis dans l\u2019ordre latitude, longitude.</div>';
    if (sh) h += `<div class="seg1">Photo du ${esc(fmtWhen(sh.t))} (${SRC[sh.src]})</div>`;
    if (r.from) {
      // repris du suivi ou d'un repère : lequel ; sûr dès son entrée, il n'y a rien à vérifier ni à annuler
      h += `<div class="vfy"><p class="flush"><b id="fromTxt">${esc(from)}</b></p>${
        notes.length ? `<p class="flush">${notes.map(esc).join(' ')}</p>` : ''
      }</div>`;
    } else if (r.verified) {
      // vérifié à la main : l'alerte d'origine reste rappelée, sans alarme, et la vérification peut être annulée.
      // Photo corrigée aux molettes : l'alerte est celle de sa lecture d'origine.
      const o = sh && sh.fix && r.byHand === 'fix' && sh.r && sh.r.res && sh.r.res.p,
        was = o && o.ok ? warnings(o, o.best) : notes;
      h += `<div class="vfy"><p class="flush"><b>${r.byHand === 'fix' ? 'Corrigé' : 'Confirmé'} à la main.</b>${
        was.length ? ` Signalé à la lecture : ${was.map(esc).join(' ')}` : ''
      }</p>${alts}${
        undoable(r, sh)
          ? '<button class="vfy-undo" type="button" data-unverify="1">Annuler la vérification</button>'
          : ''
      }</div>`;
    }
    h += `<div class="place" id="place"></div>${goBlock(c, chk)}<div class="trk" id="trk"></div>`;
  } else {
    // douteux : un seul message, dans l'ordre ce qui cloche, ce qui est bloqué, la preuve à comparer, quoi faire
    const addr = c.fmt === 'Adresse';
    h +=
      `<section class="hold" aria-labelledby="holdT"><h3 class="hold-t" id="holdT" tabindex="-1">${photo ? 'Lecture douteuse' : 'Coordonnées douteuses'} : vérifiez avant tout envoi</h3>${
        notes.length ? `<ul class="notes">${notes.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''
      }<p class="flush hold-b" id="holdB">Rien n’est transmis (copie, ${
        stop ? '' : 'AirOps, itinéraire, '
      }drone, partage, suivi) tant que le point n’est pas corrigé ou confirmé.</p>` +
      `<div class="cmp-src">${
        zone
          ? '<span class="lbl flush">Sur la photo (zone lue)</span><canvas class="hold-zone" id="holdZone" role="img" aria-label="Zone lue sur la photo"></canvas>'
          : ''
      }<span class="lbl flush">${photo ? 'Lu par l’appli' : 'Compris par l’appli'}</span><div class="big1 held">${srcLines(
        c
      )
        .map((x) => `<span class="sl"><i>${x[0]}</i>${esc(x[1])}</span>`)
        .join('')}<small>Soit ${la}, ${lo} en degrés décimaux</small></div></div>` +
      // point tiré d'une adresse (lieu désigné par son nom) : rien à comparer chiffre par chiffre, il se vérifie sur la carte
      `<p class="flush">${
        addr
          ? 'Vérifiez sur la carte (écran Carte) que le point tombe bien sur le lieu. Corrigez avec les molettes, ou confirmez s\u2019il est au bon endroit.'
          : `Comparez chiffre par chiffre avec ${
              photo ? 'la photo' : 'votre source (SMS, message, écran)'
            }. Corrigez avec les molettes, ou confirmez si tout est identique.`
      }</p>${alts}` +
      // latitude et longitude inversées : remettre dans l'ordre est l'action principale
      `${
        chk.swap
          ? `<button class="btn wide" type="button" data-swap="1">Inverser : ${ddText(c.lon, c.lat)}</button>`
          : ''
      }<div class="row2"><button class="btn${
        chk.swap ? ' sec' : ''
      }" type="button" data-fix="1">Corriger</button><button class="btn sec" type="button" data-verify="1">${addr ? 'Bon endroit : confirmer' : 'Identique : confirmer'}</button></div></section>`;
    if (sh) h += `<div class="seg1">Photo du ${esc(fmtWhen(sh.t))} (${SRC[sh.src]})</div>`;
    h += `<div class="place" id="place"></div>${goBlock(c, chk, 'holdB')}`;
  }
  cardState(st);
  $('result').innerHTML = h;
  const zc = $('holdZone');
  if (zc) {
    zc.width = zone.width;
    zc.height = zone.height;
    zc.getContext('2d').drawImage(zone, 0, 0);
  }
  $('resSum').textContent =
    `${r.from ? '' : st === 'verified' ? 'vérifié · ' : st === 'check' ? 'à vérifier · ' : ''}${f6(c.lat).slice(
      0,
      -1
    )}, ${f6(c.lon).slice(0, -1)}`;
}

/** Point sûr : le même dans d'autres cartes, et dans les autres formats. */
export function drawOthers(c, chk) {
  const la = f6(c.lat),
    lo = f6(c.lon);
  // ouvrir le point dans d'autres cartes : toutes les applis au même endroit. « Autre appli GPS » (lien geo:) suit la
  // règle d'AirOps et d'Itinéraire : pas hors de France métropolitaine ni pour un point qui semble inversé.
  $('linksHint').textContent = `${
    chk.ok ? 'Waze, OsmAnd, Organic Maps : « Autre appli GPS ». ' : ''
  }Whympr, autre appli de carte ou GPS : « Fichier GPX du point ».`;
  $('links').innerHTML =
    `<a class="wide" target="_blank" rel="noopener" href="${ignUrl(c.lat, c.lon)}">Appli Cartes IGN</a>` +
    `<a target="_blank" rel="noopener" href="https://cartes.gouv.fr/explorer-les-cartes/?c=${lo},${
      la
    }&z=16&permalink=yes">cartes.gouv.fr</a>` +
    `<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${la},${
      lo
    }">Google Maps</a>${chk.ok ? `<a class="wide" data-go="1" href="${geoUrl(c.lat, c.lon)}">${ico('nav')}Autre appli GPS</a>` : ''}`;

  // autres formats : chaque ligne se copie d'un toucher, le tout se partage
  $('eq').innerHTML = eqRows(c)
    .map(
      (x) =>
        `<button class="eqr" type="button" data-copy="${esc(x[1].join(' '))}"><span class="eqk">${
          x[0]
        }</span><span class="eqv">${x[1].map(esc).join('<br>')}</span></button>`
    )
    .join('');
  $('eqCard').hidden = false;
  $('shareCard').hidden = false;
}
