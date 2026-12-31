/* Point d'entrée de l'appli : texte saisi ou collé, lecture affichée (render : ce qui est montré et ouvert selon la
   confiance), point repris du suivi ou d'un repère, événements, démarrage. Il relie les écrans entre eux ; ce qui
   n'appartient qu'à un écran va dans le module de cet écran (dessin de la tuile du point : js/point/point.js). */
import { $, f6, copy, state, VERSION, initTiles, openTile, say, reveal } from './core/util.js';
import { checkPoint, ddText } from './core/go.js';
import { parse } from './core/parser.js';
import { initMap, updateMap, startGeo } from './map/map.js';
import { leaveFull } from './map/map-full.js';
import { initMeasure, markOf } from './map/measure.js';
import { initLos } from './map/los.js';
import { initShare, drawQR, shareText } from './share/share.js';
import { loadHist, drawHist, scheduleHist, flushHist, cancelHist, dropHist } from './point/history.js';
import { initAuto, forget } from './photo/auto.js';
import { initFix, openFix, closeFix } from './point/fix.js';
import { drawEmpty, drawPoint, drawOthers, hideSend } from './point/point.js';
import { eqText } from './point/point-calc.js';
import { initLookup, withSpot, shortBusy, spotBusy, retryLookup } from './point/lookup.js';
import { initGoBlock, airopsGo, toggleGoHelp } from './point/goblock.js';
import { trackSlot, fromLabel, sayTrack } from './point/intrack.js';
import { initPlace, showPlace, placeText } from './map/place.js';
import { initCompass } from './map/compass.js';
import { initFavori } from './share/favori.js';
import { initNav, goScreen } from './core/nav.js';
import { initPilot, drawPilot, pilotCtx } from './drone/pilot.js';
import { initSituer } from './situer/situer.js';
import { confidence, trusted, carryDoubt } from './core/trust.js';
import {
  initTrack,
  putPoint,
  findPoint,
  loadTrack,
  setPointKind,
  importTrack,
  askResume,
  dropPoint
} from './track/track.js';
import { decodeTrack } from './track/track-calc.js';
import { initBatch } from './photo/batch.js';
import { clearZone, readZone } from './photo/prep.js';
import {
  shotPoint,
  fixShot,
  unfixShot,
  sendShot,
  flushHeld,
  shown,
  setShown,
  busyWith,
  watch,
  touch
} from './photo/shot.js';

const src = $('src'),
  out = $('result');
// Le point affiché vient d'une photo (sa fiche : shot.shown()) ou d'un texte saisi (aucune fiche)
let chosen = 0,
  lastParse = null,
  keepMap = false, // affichage du point sans recentrer la carte (fin d'un lot : elle montre tous ses points)
  typing = false, // texte en cours de frappe : pas d'état d'erreur avant une courte pause (TYPE_MS)
  typeTimer = null;
const TYPE_MS = 1200;
// Sous le point : sa place dans le suivi, et d'où il est repris, pour la lecture affichée (js/point/intrack.js)
const trackButton = () => trackSlot(lastParse),
  fromText = () => fromLabel(lastParse && lastParse.from);

function setHash(h) {
  try {
    history.replaceState(null, '', h ? `#${h}` : location.pathname + location.search);
  } catch (e) {}
}

// Affiche la lecture en cours (lastParse) : rien n'est proposé au partage, au drone ni aux autres cartes tant que le
// point n'est pas sûr (trust.trusted)
function render() {
  const r = lastParse;
  closeFix();
  state.about = '';
  if (!r || !r.ok) {
    state.current = null;
    cancelHist();
    // texte en cours de frappe : pas d'erreur tant que la saisie n'est pas posée (voir typed)
    const said = drawEmpty(r, !!r && !r.empty && typing);
    if (said) say(said);
    setHash('');
    updateMap();
    return;
  }
  const all = [r.best].concat(r.alts),
    c = all[Math.min(chosen, all.length - 1)];
  state.current = c;
  // confiance : calculée par auto.js après une photo, sinon d'après les avertissements du texte saisi
  if (!r.trust || chosen !== 0) r.trust = confidence({ manual: true, notes: c.notes.length, alts: r.alts.length });
  const ok = trusted(r),
    warn = c.notes.length || r.alts.length,
    chk = checkPoint(c.lat, c.lon),
    la = f6(c.lat),
    lo = f6(c.lon);
  drawPoint({ r, c, all, chosen, ok, chk, sh: shown(), zone: r.ocr ? readZone() : null, from: fromText() });
  if (!ok) {
    // tuile repliée : l'alerte ne se verrait pas
    openTile('resCard');
    hideSend();
    showPlace();
    updateMap(!keepMap);
    cancelHist();
    say(`À vérifier : ${la}, ${lo}`);
    setHash('');
    return;
  }
  trackButton();
  drawPilot(c, fromText());
  $('pilotCard').hidden = false;
  drawOthers(c, chk);
  drawQR();
  showPlace();
  updateMap(!keepMap);
  // historique : pas pendant la frappe (valeurs partielles), seulement une fois le champ quitté
  if (document.activeElement !== src) scheduleHist(c, src.value);
  else cancelHist();
  say(`${(warn ? 'Vérifié : ' : 'Lecture fiable : ') + la}, ${lo}`);
  setHash(`${la},${lo}`);
}
/**
 * Point du suivi ou repère repris sans nouvelle photo : il devient le point affiché, et tout ce qui sert un point lu
 * (drone, partage, QR code, formats, carte) sert pour lui. Il est entré sûr : pas de nouvelle vérification ; hors de
 * France ou inversé, AirOps et Itinéraire restent fermés. ref : voir useButtons (js/core/kinds.js) ; scr : écran où aller.
 */
function usePoint(ref, scr) {
  if (!takePoint(ref)) return;
  if (scr === 'map') openTile('map');
  else openTile(scr === 'drone' ? 'pilotCard' : 'shareCard');
  leaveFull((now) => goScreen(scr, { top: true, now }));
}
// Repère déplacé (js/map/measure.js) : le point affiché, s'il en est repris, le suit, sans changer d'écran ni de cadrage
function followMark(id, was) {
  const f = lastParse && lastParse.from;
  if (!f || f.mark !== id || f.lat !== was.lat || f.lon !== was.lon) return false;
  keepMap = true;
  const done = takePoint(`m${id}`);
  keepMap = false;
  return done;
}
function takePoint(ref) {
  const id = ref.slice(1),
    p = ref[0] === 'm' ? markOf(id) : loadTrack()[+id];
  if (!p) return false;
  const t = `${f6(p.lat)}, ${f6(p.lon)}`,
    r = parse(t);
  if (!r.ok) return false;
  // les coordonnées du point telles quelles : l'analyse d'un texte peut remettre latitude et longitude dans l'ordre
  Object.assign(r.best, { lat: p.lat, lon: p.lon, seg: t, notes: [] });
  r.alts = [];
  r.verified = true;
  r.byHand = 'from';
  r.from = { lat: p.lat, lon: p.lon, t: p.t, key: p.k };
  if (ref[0] === 'm') Object.assign(r.from, { mark: id, label: p.name, kind: p.kind });
  clearTimeout(typeTimer);
  typing = false;
  if (busyWith() === 'one') forget(); // une photo en cours de lecture prendrait la place du point pendant qu'on le recopie
  clearZone();
  setShown(null);
  src.value = t;
  chosen = 0;
  lastParse = r;
  render();
  return true;
}
// verified : texte vérifié à la main (molettes validées) : transmissible même avec un avertissement
function update(verified) {
  chosen = 0;
  // texte retouché après une lecture de photo douteuse : il reste à vérifier
  lastParse = carryDoubt(lastParse, withSpot(parse(src.value)));
  if (verified && lastParse.ok) {
    lastParse.verified = true;
    lastParse.byHand = 'fix';
  }
  render();
}
/**
 * Point d'une photo dans « Point de la victime » : sa correction à la main, sinon sa lecture. Photo sans rien de lu :
 * le point est effacé (jamais celui d'une autre photo). La même fonction pour une photo seule et une photo d'un lot,
 * appelée par auto.openShot. o.keepMap : la carte ne se recentre pas.
 */
function showShot(shot, o) {
  const x = shotPoint(shot);
  if (!x) {
    // la raison est le texte de l'état de la photo, le même que dans la liste d'un lot
    clearPoint(
      shot.st === 'wait' ? 'Photo pas encore lue.' : `${shot.msg.charAt(0).toUpperCase()}${shot.msg.slice(1)}.`,
      shot
    );
    return;
  }
  src.value = x.text;
  chosen = x.chosen || 0;
  lastParse = x.p;
  setShown(shot);
  keepMap = !!(o && o.keepMap);
  render();
  keepMap = false;
}
// Plus de point affiché : rien à copier, à partager ni à envoyer au drone. why : la raison, affichée ;
// shot : la photo dont c'est la lecture ; wait : lecture en cours
function clearPoint(why, shot, wait) {
  src.value = '';
  chosen = 0;
  lastParse = { ok: false, empty: true, why: why || '', wait: !!wait };
  setShown(shot || null);
  render();
}
// Texte saisi ou repris (frappe, historique, inversion) : le point n'est plus celui d'une photo.
// keyed : frappe au clavier ; « Aucune coordonnée trouvée » n'apparaît qu'après une courte pause (ou le champ quitté)
function typed(keyed) {
  clearTimeout(typeTimer);
  typing = !!keyed;
  if (typing) typeTimer = setTimeout(settle, TYPE_MS);
  setShown(null);
  update();
}
// Saisie posée : un texte sans coordonnées s'affiche alors comme tel
function settle() {
  clearTimeout(typeTimer);
  if (!typing) return;
  typing = false;
  if (lastParse && !lastParse.ok && !lastParse.empty) render();
}
// Point douteux d'un texte collé ou déposé : son alerte et ses deux boutons viennent à l'écran. Jamais pendant la
// frappe, ni quand le champ est quitté (l'écran glisserait sous le doigt qui touche un bouton). Une lecture de photo
// le fait déjà (js/photo/auto.js)
function showDoubt() {
  if ($('resCard').dataset.state === 'check') reveal($('resCard'));
}
// Le point affiché entre dans l'historique dès qu'on s'en sert : jamais un point douteux, qui en ressortirait
// comme un texte saisi, sans son doute
function useCurrent() {
  if (state.current && trusted(lastParse)) {
    scheduleHist(state.current, src.value);
    flushHist();
  }
}

// ---------- Hors ligne ----------
function setNet() {
  $('net').hidden = navigator.onLine;
}
window.addEventListener('online', () => {
  setNet();
  // lien court ou lieu collé sans réseau : lu dès que le réseau revient
  if (lastParse && ((lastParse.short && !shortBusy()) || (lastParse.place && !spotBusy()))) render();
});
window.addEventListener('offline', setNet);
setNet();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

// Tuile DJI Pilot 2 : écran allumé pendant la recopie (js/drone/pilot.js)
initPilot();
initGoBlock();

// ---------- Événements ----------
// frappe : courte pause avant un état d'erreur ; texte collé ou déposé : résultat tout de suite
src.addEventListener('input', (e) => {
  retryLookup();
  const keyed = !/^insertFrom(Paste|Drop)/.test(e.inputType || '');
  typed(keyed);
  if (!keyed) showDoubt();
});
// champ quitté : la saisie est posée, le point affiché entre dans l'historique
src.addEventListener('change', () => {
  settle();
  useCurrent();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) useCurrent();
});
$('clear').addEventListener('click', () => {
  src.value = '';
  forget();
  typed();
  src.focus();
});
$('eqCopy').addEventListener('click', () => {
  if (state.current) {
    copy(eqText(state.current, placeText(state.current)), $('eqCopy'));
    useCurrent();
  }
});
$('eqShare').addEventListener('click', () => {
  if (state.current) {
    useCurrent();
    shareText(eqText(state.current, placeText(state.current)), $('eqShare'));
  }
});
document.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-airops]');
  if (a) {
    airopsGo(a);
    useCurrent();
    return;
  }
  if (e.target.closest('a[data-go]')) {
    useCurrent();
    return;
  }
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.gohelp) {
    toggleGoHelp(t);
    return;
  }
  if (t.dataset.swap && state.current) {
    // inversion proposée et choisie : la latitude passe en premier
    src.value = ddText(state.current.lon, state.current.lat);
    typed();
    return;
  }
  if (t.dataset.use) {
    usePoint(t.dataset.ref, t.dataset.use);
    return;
  }
  // valeur copiée : « Copié » s'affiche sur le bord du bouton, la valeur reste lisible (voir util.flash)
  if (t.dataset.copy) {
    copy(t.dataset.copy, t);
    useCurrent();
  } else if (t.dataset.fix) openFix(state.current);
  else if (t.dataset.verify) {
    // l'utilisateur a comparé avec sa source : le point devient transmissible, et celui d'une photo va au suivi.
    // Une copie de la lecture est marquée vérifiée : la lecture d'origine reste douteuse, pour pouvoir y revenir.
    const sh = shown();
    let res = null;
    if (lastParse && lastParse.ok) {
      lastParse = { ...lastParse, verified: true, byHand: 'confirm' };
      if (sh) {
        fixShot(sh, src.value, lastParse, chosen, 'confirmée à la main');
        res = sendShot(sh);
      }
    }
    render();
    useCurrent();
    sayTrack(res);
    const b = out.querySelector('.big1[data-copy]');
    if (b) b.focus({ preventScroll: true });
  } else if (t.dataset.unverify) unverify();
  else if (t.dataset.resume) {
    // réponse donnée sous le point : la même que par les boutons du haut
    $(t.dataset.resume === 'new' ? 'resumeNew' : 'resumeGo').click();
  } else if (t.dataset.track) {
    // point d'une photo : par sa fiche (corrigé sur place s'il y est déjà) ; texte saisi : daté de maintenant
    const sh = shown(),
      c = state.current,
      { mark, label, kind } = (lastParse && lastParse.from) || {},
      res = sh
        ? sendShot(sh, true)
        : c && putPoint({ lat: c.lat, lon: c.lon, t: Date.now(), ...(mark ? { label, kind } : {}) }, true);
    trackButton();
    sayTrack(res);
  } else if (t.dataset.alt) {
    chosen = +t.dataset.alt;
    if (lastParse) lastParse.verified = false;
    // photo confirmée puis autre lecture choisie : elle redevient à vérifier
    if (shown() && shown().fix) unfixShot(shown());
    render();
  } else if (t.dataset.hist) {
    const x = loadHist()[+t.dataset.hist];
    if (x) {
      src.value = x.src;
      lastParse = null; // point repris de l'historique : sans lien avec la lecture affichée avant
      clearZone();
      typed();
      openTile('resCard');
      reveal($('resCard'));
    }
  }
});

// Écran Suivi vide : « Ajouter le point » fait ce que fait « Ajouter au suivi » sous le point affiché
$('trackAdd').addEventListener('click', () => {
  const b = out.querySelector('[data-track]');
  if (b) b.click();
});

// Type choisi sous le point affiché
document.addEventListener('change', (e) => {
  const n = +(e.target.dataset && e.target.dataset.pk);
  if (!n) return;
  setPointKind(n, e.target.value);
  trackButton();
  pilotCtx(fromText());
  const again = document.querySelector('[data-pk]');
  if (again) again.focus({ preventScroll: true });
});

// Vérification annulée (« Annuler la vérification ») : la lecture d'origine, douteuse, revient, et le point sort du
// suivi s'il y était entré : rien de douteux n'y reste
function unverify() {
  const sh = shown(),
    c = state.current;
  if (!c || !lastParse || !lastParse.verified) return;
  const n = findPoint({ lat: c.lat, lon: c.lon, t: sh ? sh.t : Date.now() }, sh && sh.key);
  if (n) dropPoint(n);
  dropHist(c);
  if (sh && sh.fix) {
    unfixShot(sh);
    sh.msg = 'vérification annulée : à vérifier';
    touch(sh);
    showShot(sh);
  } else {
    lastParse.verified = false;
    delete lastParse.byHand;
    render();
  }
  say(n ? `Vérification annulée : point ${n} retiré du suivi` : 'Vérification annulée : point à vérifier');
  const h = $('holdT');
  if (h) h.focus({ preventScroll: true });
}

// ---------- Démarrage ----------
// lien court ou lieu sans coordonnées : la réponse du relais ou l'adresse trouvée revient ici
initLookup({ typed, render, update, place: () => (lastParse && lastParse.place) || '' });
initTiles();
initMap();
initMeasure(followMark);
initLos();
initShare(useCurrent);
initAuto(showShot, clearPoint);
initBatch();
// molettes validées : la photo affichée garde ce point, dans le format lu, et il va au suivi ; texte saisi : corrigé
initFix((t) => {
  const sh = shown(),
    p = parse(t);
  if (sh && p.ok) {
    p.byHand = 'fix';
    fixShot(sh, t, p, 0, 'corrigée à la main');
    const res = sendShot(sh);
    showShot(sh);
    sayTrack(res);
    return;
  }
  src.value = t;
  update(true);
});
// fiche modifiée (point versé au suivi, autre photo affichée) : l'état sous le point suit
watch(trackButton);
// nom de l'animal changé : la tuile Pilot 2 le rappelle
if ($('trackName')) $('trackName').addEventListener('input', () => pilotCtx(fromText()));
// suivi modifié par sa tuile, ou question du démarrage répondue : les points lus en attendant y entrent
initTrack(() => {
  const n = flushHeld();
  trackButton();
  pilotCtx(fromText());
  if (n) say(`${n} point${n > 1 ? 's' : ''} versé${n > 1 ? 's' : ''} au suivi`);
});
initSituer();
initPlace();
initCompass();
initFavori();
initNav();
$('ver').textContent = `v${VERSION}`;
drawHist();
let h0 = (location.hash || '').slice(1);
try {
  h0 = decodeURIComponent(h0);
} catch (e) {} // lien mal encodé (« %E0 ») : pris tel quel, l'appli démarre quand même
if (/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/.test(h0)) src.value = h0.replace(',', ', ');
// lien de suivi (partagé depuis un autre téléphone) : le suivi s'installe ici
const tr0 = decodeTrack(location.hash);
if (tr0) {
  $('trackMsg').hidden = false;
  $('trackMsg').textContent = importTrack(tr0);
  setHash('');
  goScreen('track', { now: true }); // l'appli s'ouvre sur le suivi reçu, là où ce message est affiché
} else askResume(); // suivi déjà enregistré sur ce téléphone : le continuer ou repartir de zéro
lastParse = parse(src.value);
render();
cancelHist(); // un lien ouvert n'entre pas dans l'historique tant qu'on ne s'en sert pas
startGeo();
