/* Écran Drone : saisie DJI Pilot 2 (longitude, latitude, altitude ASL dans l'ordre de l'écran « Modifier les repères »)
   et écran du téléphone gardé allumé pendant la recopie. L'altitude est remplie par js/map/place.js. */
import { $, esc, fmtWhen, state } from '../core/util.js';
import { trackName } from '../track/track.js';
import { shown } from '../photo/shot.js';

// DJI Pilot 2 (Modifier les repères) : degrés entiers + minutes à 4 décimales (0,2 m)
export function pilotDM(v) {
  const s = v < 0 ? '-' : '';
  const a = Math.abs(v);
  let d = Math.floor(a);
  let m = (a - d) * 60;
  if (+m.toFixed(4) >= 60) {
    d += 1;
    m = 0;
  }
  return { d: s + d, m: m.toFixed(4) };
}
// Tuile DJI Pilot 2 : dans l'ordre de l'écran « Modifier les repères », longitude puis latitude (degrés, minutes),
// puis altitude ASL (remplie par place.js). Chaque valeur porte un nom complet pour les lecteurs d'écran.
export function drawPilot(c, from) {
  const cell = function (k, unit, v, u, cls) {
    return `<button class="pv" type="button" data-copy="${v}" aria-label="${k}, ${unit} : ${v}"><b>${v}</b><i class="${cls}" aria-hidden="true">${u}</i></button>`;
  };
  const line = function (n, id, k, P) {
    return `<div class="prow" role="group" aria-labelledby="${id}"><div class="pl" id="${id}">${n} · ${k}</div><div class="pr">${cell(
      k,
      'degrés',
      P.d,
      '°',
      'deg'
    )}${cell(k, 'minutes', P.m, "'", 'min')}</div></div>`;
  };
  $('pilot').innerHTML =
    `<p class="pctx flush" id="pilotCtx"></p>${line(1, 'plLon', 'Longitude', pilotDM(c.lon))}${line(
      2,
      'plLat',
      'Latitude',
      pilotDM(c.lat)
    )}` +
    `<div class="prow" role="group" aria-labelledby="plAlt"><div class="pl" id="plAlt">3 · Altitude <span class="asl">ASL</span></div><div class="pr" id="pilotAlt"></div>` +
    `<p class="hint flush">Choisir <b>ASL</b>, pas ALT : repère posé au sol (ALT part du point de décollage).</p></div>`;
  pilotCtx(from);
}
// Rappel en tête de la tuile Pilot 2 : l'animal et l'heure du point, pour ne pas saisir le repère d'un autre
// (from : d'où vient un point repris du suivi ou d'un repère, en clair ; '' pour un point lu ou saisi)
export function pilotCtx(from) {
  const el = $('pilotCtx');
  if (!el || !state.current) return;
  const n = trackName(),
    sh = shown();
  el.innerHTML = `<b>${n ? esc(n) : 'Animal non nommé'}</b> · ${
    from ? esc(from) : sh ? `photo du ${esc(fmtWhen(sh.t))}` : `point saisi le ${esc(fmtWhen(Date.now()))}`
  }`;
}

// ---------- Écran allumé pendant la recopie Pilot 2 ----------
// Tuile à l'écran : l'écran ne se met pas en veille, 2 minutes au plus ; toucher une valeur relance les 2 minutes.
const WAKE_MS = 120000,
  wake = { lock: null, asking: false, until: 0, timer: 0 };
function wakeGet() {
  if (wake.lock || wake.asking || document.hidden || Date.now() >= wake.until) return;
  wake.asking = true;
  navigator.wakeLock.request('screen').then(
    (l) => {
      wake.asking = false;
      wake.lock = l;
      l.addEventListener('release', () => {
        if (wake.lock === l) wake.lock = null;
      });
      if (Date.now() >= wake.until) wakeOff();
    },
    () => {
      wake.asking = false;
    }
  );
}
function wakeOn() {
  if (!('wakeLock' in navigator)) return;
  wake.until = Date.now() + WAKE_MS;
  clearTimeout(wake.timer);
  wake.timer = setTimeout(wakeOff, WAKE_MS);
  wakeGet();
}
function wakeOff() {
  clearTimeout(wake.timer);
  wake.until = 0;
  if (wake.lock) wake.lock.release().catch(() => {});
  wake.lock = null;
}
export function initPilot() {
  if ('IntersectionObserver' in window)
    new IntersectionObserver(
      (es) => {
        const e = es[es.length - 1];
        if (e.isIntersecting && $('pilotCard').open) wakeOn();
        else wakeOff();
      },
      { threshold: 0.4 }
    ).observe($('pilot'));
  $('pilot').addEventListener('click', wakeOn);
  // le navigateur rend le verrou quand l'appli passe en arrière-plan : on le reprend au retour s'il reste du temps
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) wakeGet();
  });
}
