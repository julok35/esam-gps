/* Correction de la lecture à la main : chaque chiffre devient une molette, comme un cadenas à code. */
import { $, f6 } from '../core/util.js';
import { parse } from '../core/parser.js';
import { distM } from '../core/geo.js';
import { DIGITS, cell, initWheels } from '../core/wheels.js';
import { toDMM, toDMS, toUTM } from '../core/formats.js';
import { readZone } from '../photo/prep.js';

const HEMI = { N: 'NS', S: 'NS', E: 'EO', O: 'EO' };
let wh = null, // molettes de la tuile (core/wheels.js)
  from = null,
  onApply = function () {};

function pad(s, w) {
  s = String(s);
  while (s.length < w) s = `0${s}`;
  return s;
}
function hemiDD(v, isLat) {
  return `${isLat ? (v < 0 ? 'S' : 'N') : v < 0 ? 'O' : 'E'} ${pad(Math.abs(v).toFixed(6), isLat ? 9 : 10)}`;
}

// Lignes à corriger, dans le format lu sur la photo (degrés sur 2 / 3 chiffres pour pouvoir tout changer)
function linesFor(c) {
  const f = c.fmt || '';
  if (/UTM/.test(f)) {
    const u = toUTM(c.lat, c.lon).split(' ');
    return [
      ['Zone', u[0]],
      ['Est', pad(u[1], 7)],
      ['Nord', pad(u[2], 7)]
    ];
  }
  if (/DMS/.test(f))
    return [
      ['Latitude', toDMS(c.lat, true)],
      ['Longitude', toDMS(c.lon, false)]
    ];
  if (/DMM|NMEA/.test(f))
    return [
      ['Latitude', toDMM(c.lat, true)],
      ['Longitude', toDMM(c.lon, false)]
    ];
  return [
    ['Latitude', hemiDD(c.lat, true)],
    ['Longitude', hemiDD(c.lon, false)]
  ];
}

// Un caractère : molette (chiffre, hémisphère) ou signe fixe
function cellOf(ch, hemi) {
  return cell(ch, DIGITS.includes(ch) ? DIGITS : hemi ? HEMI[ch] : null);
}

// Résultat de la correction en direct ; Valider seulement si la valeur se relit
function preview() {
  const r = parse(wh.text()),
    ok = r.ok && !r.alts.length,
    out = $('fixOut');
  $('fixOk').disabled = !ok;
  if (!ok) {
    out.className = 'fix-out bad';
    out.textContent = 'Valeur impossible : vérifiez les chiffres.';
    return;
  }
  const d = distM(from, r.best);
  out.className = 'fix-out';
  out.innerHTML = `<b>${f6(r.best.lat)}, ${f6(r.best.lon)}</b> <small>${
    d < 1
      ? 'inchangé'
      : `déplacé de ${d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1).replace('.', ',')} km`}`
  }</small>`;
}

export function openFix(c) {
  if (!c) return;
  from = c;
  const utm = /UTM/.test(c.fmt || ''); // en UTM, les lettres sont des bandes de latitude, pas des hémisphères
  wh.set(
    linesFor(c).map((l) => ({
      k: l[0],
      cells: l[1].split('').map((ch) => cellOf(ch, !utm))
    }))
  );
  preview();
  // zone lue sur la photo, juste au-dessus des molettes
  const z = readZone(),
    zc = $('fixZone');
  zc.hidden = !z;
  if (z) {
    zc.width = z.width;
    zc.height = z.height;
    zc.getContext('2d').drawImage(z, 0, 0);
  }
  $('fixCard').hidden = false;
  $('fixCard').open = true;
  $('fixCard').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
export function closeFix() {
  $('fixCard').hidden = true;
}

// apply(texte) : le texte corrigé remplace la lecture
export function initFix(apply) {
  onApply = apply;
  wh = initWheels($('fixRows'), preview);
  $('fixMinus').addEventListener('click', () => wh.turn(-1));
  $('fixPlus').addEventListener('click', () => wh.turn(1));
  $('fixPrev').addEventListener('click', () => wh.move(-1));
  $('fixNext').addEventListener('click', () => wh.move(1));
  $('fixOk').addEventListener('click', () => {
    const t = wh.text();
    closeFix();
    onApply(t);
  });
  $('fixReset').addEventListener('click', () => {
    openFix(from);
  });
  $('fixCancel').addEventListener('click', closeFix);
}
