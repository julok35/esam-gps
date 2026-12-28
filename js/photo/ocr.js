/* Photo affichée : la photo choisie, son cadre de lecture, le zoom, les redressements (quart de tour, inclinaison,
   perspective) et les réglages sous la photo. Ce module garde la photo et le cadre ; à part : outils d'image sans état
   (image.js), gestes des doigts (gestures.js), image préparée et zone lue (prep.js), lecture (reader.js),
   enchaînement automatique des étapes (auto.js). */
import { $, flash } from '../core/util.js';
import {
  AUTO_GAIN,
  clamp,
  loadCanvas,
  rotDimsOf,
  rotateCanvas,
  leanIn,
  detectQuadIn,
  warpCanvas,
  fitBox
} from './image.js';
import { ZMAX, initGestures } from './gestures.js';
import { setEnh, clearZone } from './prep.js';

// orig : photo telle que prise (aux quarts de tour près : turns) ; base : la même, redressée en perspective si demandé
// (applied : les coins appliqués, en pixels de orig) ;
// work : base tournée de angle degrés, refaite à la demande
// gen : numéro de la photo, incrémenté à chaque nouvelle photo, quart de tour ou perspective (une lecture en cours se sait périmée)
// sel : cadre de lecture, en fractions (0 à 1) de la photo affichée ; quad : coins du cadre de perspective (pixels de base)
let orig = null,
  base = null,
  angle = 0,
  work = null,
  gen = 0,
  sel = { x: 0.1, y: 0.3, w: 0.8, h: 0.4 },
  quad = null,
  applied = null,
  turns = 0,
  cv,
  stage,
  selEl,
  filesCb = function () {};
// Vue de la photo : zoom z (1 = photo entière) et décalage en pixels de l'écran
let view = { z: 1, tx: 0, ty: 0 };
let loading = 0;
function photoMsg(t) {
  $('photoMsg').textContent = t || '';
  $('photoMsg').hidden = !t;
}
// Photo chargée et affichée, sans la lire (la lecture et la fiche de la photo : auto.js, shot.js).
// Retour : promesse, vrai si la photo est affichée (faux : illisible, ou une autre photo choisie entre-temps)
export function loadFile(file) {
  if (!file) return Promise.resolve(false);
  const mine = ++loading;
  photoMsg('');
  return loadCanvas(file).then(
    (c) => {
      if (mine !== loading) return false;
      showPhoto(c);
      return true;
    },
    (err) => {
      console.error('Photo :', err);
      if (mine === loading)
        photoMsg(
          'Photo illisible sur ce téléphone (format non reconnu ou fichier abîmé) : essayez une capture d’écran, ou tapez le texte.'
        );
      return false;
    }
  );
}
// Photo chargée : affichée, réglages et cadre remis à zéro
function showPhoto(c) {
  orig = c;
  base = orig;
  angle = 0;
  work = null;
  quad = null;
  applied = null;
  turns = 0;
  setEnh({ contrast: 1 }); // réglages de lecture remis à zéro (netteté choisie d'elle-même)
  gen++;
  showAngle();
  clearZone();
  tab = 'frame';
  setMode('frame');
  sel = { x: 0.15, y: 0.35, w: 0.7, h: 0.35 };
  $('cropBox').hidden = false;
  $('prog').hidden = true;
  showWork();
}
function rotDims(deg) {
  return rotDimsOf(base, deg);
}
function drawRotated(deg, s) {
  return rotateCanvas(base, deg, s);
}
export function getWork() {
  if (!work) work = angle ? drawRotated(angle, 1) : base;
  return work;
}
export function hasPhoto() {
  return !!base;
}
export function photoSize() {
  return orig ? { w: orig.width, h: orig.height } : null;
}
export function photoGen() {
  return gen;
}
function showWork(keep) {
  // affichage assez fin pour rester net une fois zoomé
  const r = rotDims(angle),
    s = Math.min(1, 2000 / Math.max(r.w, r.h)),
    c = drawRotated(angle, s);
  cv.width = c.width;
  cv.height = c.height;
  cv.getContext('2d').drawImage(c, 0, 0);
  if (!keep) view = { z: 1, tx: 0, ty: 0 };
  applyView();
}

// taille de la photo à l'écran sans zoom (le zoom est une transformation, il ne change pas la mise en page)
function dims() {
  return { W: cv.offsetWidth || 1, H: cv.offsetHeight || 1 };
}
function applyView() {
  const d = dims();
  view.z = clamp(view.z, 1, ZMAX);
  view.tx = clamp(view.tx, d.W - d.W * view.z, 0);
  view.ty = clamp(view.ty, d.H - d.H * view.z, 0);
  cv.style.transform = `translate(${view.tx}px,${view.ty}px) scale(${view.z})`;
  $('zOut').disabled = view.z <= 1;
  $('zIn').disabled = view.z >= ZMAX;
  drawSel();
  drawQuad();
}
// cadre en coordonnées de la photo (0 à 1), placé à l'écran selon le zoom
function drawSel() {
  const d = dims(),
    kx = d.W * view.z,
    ky = d.H * view.z;
  selEl.style.left = `${view.tx + sel.x * kx}px`;
  selEl.style.top = `${view.ty + sel.y * ky}px`;
  selEl.style.width = `${sel.w * kx}px`;
  selEl.style.height = `${sel.h * ky}px`;
}
// zoom vers z en gardant immobile le point p de l'écran
function zoomAt(z, p) {
  const nz = clamp(z, 1, ZMAX);
  view.tx = p.x - ((p.x - view.tx) * nz) / view.z;
  view.ty = p.y - ((p.y - view.ty) * nz) / view.z;
  view.z = nz;
  applyView();
}
// centre du cadre à l'écran (ramené dans la photo visible) : les boutons zooment vers lui
function selCenter() {
  const d = dims();
  return {
    x: clamp(view.tx + (sel.x + sel.w / 2) * d.W * view.z, 0, d.W),
    y: clamp(view.ty + (sel.y + sel.h / 2) * d.H * view.z, 0, d.H)
  };
}
// Redressement : la photo tourne de nd degrés ; le cadre reste sur le même endroit de la photo, au même endroit de l'écran
const TILT = 45;
export function setAngle(nd) {
  nd = clamp(Math.round(nd * 10) / 10, -TILT, TILT);
  if (!base || nd === angle) {
    showAngle();
    return;
  }
  const o = rotDims(angle);
  const n = rotDims(nd);
  let d = dims();
  const a = ((nd - angle) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  let mx = sel.x + sel.w / 2;
  let my = sel.y + sel.h / 2;
  const sp = { x: view.tx + mx * d.W * view.z, y: view.ty + my * d.H * view.z };
  const cx = (mx - 0.5) * o.w,
    cy = (my - 0.5) * o.h,
    w = Math.min(1, (sel.w * o.w) / n.w),
    h = Math.min(1, (sel.h * o.h) / n.h);
  mx = (cx * c - cy * s) / n.w + 0.5;
  my = (cx * s + cy * c) / n.h + 0.5;
  sel = { x: clamp(mx - w / 2, 0, 1 - w), y: clamp(my - h / 2, 0, 1 - h), w, h };
  angle = nd;
  work = null;
  showAngle();
  showWork(true);
  d = dims();
  view.tx = sp.x - (sel.x + sel.w / 2) * d.W * view.z;
  view.ty = sp.y - (sel.y + sel.h / 2) * d.H * view.z;
  applyView();
}
export function getAngle() {
  return angle;
}
function showAngle() {
  $('tilt').value = angle;
  $('tVal').textContent = `${(angle > 0 ? '+' : angle < 0 ? '−' : '') + String(Math.abs(angle)).replace('.', ',')}°`;
}
// lignes horizontales sur la photo pendant le réglage, pour aligner le texte à l'œil
let guideT;
function guides() {
  stage.classList.add('leveling');
  clearTimeout(guideT);
  guideT = setTimeout(() => {
    stage.classList.remove('leveling');
  }, 1500);
}
function autoLevel() {
  if (!base) return;
  const r = leanIn(getWork(), sel, TILT);
  if (r.gain < AUTO_GAIN) {
    flash($('tAuto'), 'Texte pas assez net');
    return;
  }
  if (Math.abs(r.deg) < 0.3) {
    flash($('tAuto'), 'Déjà droite');
    return;
  }
  setAngle(angle - r.deg);
  guides();
}

// ---------- Perspective ----------
// Mode de la scène : 'frame' (cadre de lecture, réglette d'inclinaison) ou 'persp' (quatre coins sur les bords de l'écran)
// Réglage affiché sous la photo, un groupe de commandes à la fois : 'frame' (cadrer), 'tilt' (redresser) ou 'persp'
let mode = 'frame',
  tab = 'frame';
export function setMode(m) {
  mode = m;
  if (m === 'persp') tab = 'persp';
  else if (tab === 'persp') tab = 'frame';
  const box = $('cropBox');
  box.classList.toggle('persp', m === 'persp');
  box.dataset.tab = tab;
  box.querySelectorAll('.crop-tabs [data-tab]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.tab === tab));
  });
  if (m === 'persp' && !quad) defaultQuad();
  drawQuad();
}
// Réglage choisi : cadrer, redresser (la photo garde son cadre) ou perspective (coins posés sur la photo non tournée)
function setTab(t) {
  if (t === 'persp' && angle) setAngle(0);
  tab = t;
  setMode(t === 'persp' ? 'persp' : 'frame');
}
export function getMode() {
  return mode;
}
function defaultQuad() {
  const w = base.width,
    h = base.height;
  quad = [
    [w * 0.1, h * 0.1],
    [w * 0.9, h * 0.1],
    [w * 0.9, h * 0.9],
    [w * 0.1, h * 0.9]
  ];
}
// coins (pixels de base, photo non tournée) placés à l'écran : en mode perspective la réglette est à 0
function drawQuad() {
  const svg = $('quadSvg');
  if (!svg || !base || mode !== 'persp' || !quad) {
    if (svg) svg.setAttribute('hidden', ''); // un élément SVG n'a pas de propriété hidden

    stage.querySelectorAll('.qh').forEach((h) => {
      h.hidden = true;
    });
    return;
  }
  const d = dims(),
    kx = (d.W * view.z) / base.width,
    ky = (d.H * view.z) / base.height,
    pts = quad.map((p) => [view.tx + p[0] * kx, view.ty + p[1] * ky]);
  svg.removeAttribute('hidden');
  svg.setAttribute('viewBox', `0 0 ${d.W} ${d.H}`);
  $('quadPoly').setAttribute('points', pts.map((p) => `${p[0]},${p[1]}`).join(' '));
  stage.querySelectorAll('.qh').forEach((h) => {
    const p = pts[+h.dataset.q];
    h.hidden = false;
    h.style.left = `${p[0]}px`;
    h.style.top = `${p[1]}px`;
  });
}
export function detectQuad() {
  return base ? detectQuadIn(base) : null;
}
export function setQuad(q) {
  quad = q;
  drawQuad();
}
export function getQuad() {
  return quad;
}
export function applyQuad(q) {
  if (!orig || !q) return false;
  const c = warpCanvas(orig, q);
  if (!c) return false;
  base = c;
  quad = q;
  applied = q.map((p) => p.slice());
  angle = 0;
  work = null;
  gen++;
  showAngle();
  sel = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  setMode('frame');
  showWork();
  return true;
}
export function hasQuad() {
  return base !== orig;
}
// Coins de la perspective appliquée (pixels de orig), ou null
export function getApplied() {
  return base !== orig ? applied : null;
}
// Retour à la photo d'origine (perspective annulée)
export function resetQuad() {
  if (!orig || base === orig) return;
  base = orig;
  applied = null;
  angle = 0;
  work = null;
  gen++;
  showAngle();
  sel = { x: 0.15, y: 0.35, w: 0.7, h: 0.35 };
  showWork();
}

// Quart de tour à droite de la photo d'origine : perspective, inclinaison et cadre repartent de zéro
export function quarterTurn() {
  if (!base) return;
  const c = document.createElement('canvas');
  c.width = orig.height;
  c.height = orig.width;
  const g = c.getContext('2d');
  g.translate(c.width, 0);
  g.rotate(Math.PI / 2);
  g.drawImage(orig, 0, 0);
  orig = base = c;
  gen++;
  angle = 0;
  work = null;
  quad = null;
  applied = null;
  turns = (turns + 1) % 4;
  showAngle();
  sel = { x: 0.1, y: 0.1, w: 0.8, h: 0.8 };
  setMode('frame');
  showWork();
}
export function getTurns() {
  return turns;
}

// Scène : gestes des doigts (gestures.js), puis boutons de zoom, de redressement et de cadrage
function initCrop() {
  initGestures(stage, selEl, {
    get sel() {
      return sel;
    },
    set sel(s) {
      sel = s;
    },
    get quad() {
      return quad;
    },
    set quad(q) {
      quad = q;
    },
    get view() {
      return view;
    },
    get base() {
      return base;
    },
    dims,
    applyView,
    drawSel,
    drawQuad,
    zoomAt
  });
  $('zIn').addEventListener('click', () => {
    zoomAt(view.z * 1.6, selCenter());
  });
  $('zOut').addEventListener('click', () => {
    zoomAt(view.z / 1.6, selCenter());
  });
  window.addEventListener('resize', () => {
    if (base && !$('cropBox').hidden) applyView();
  });
  $('rot').addEventListener('click', quarterTurn);
  // réglette : rendu au plus une fois par image affichée ; boutons : pas d'un demi-degré
  let pend = null;
  $('tilt').addEventListener('input', (e) => {
    guides();
    if (pend === null)
      requestAnimationFrame(() => {
        const v = pend;
        pend = null;
        setAngle(v);
      });
    pend = +e.target.value;
  });
  $('tL').addEventListener('click', () => {
    setAngle(angle - 0.5);
    guides();
  });
  $('tR').addEventListener('click', () => {
    setAngle(angle + 0.5);
    guides();
  });
  $('tAuto').addEventListener('click', autoLevel);
  $('cropBox')
    .querySelector('.crop-tabs')
    .addEventListener('click', (e) => {
      const b = e.target.closest('[data-tab]');
      if (!b || !base) return;
      setTab(b.dataset.tab);
      applyView();
    });
  $('cropAll').addEventListener('click', () => {
    sel = { x: 0, y: 0, w: 1, h: 1 };
    view = { z: 1, tx: 0, ty: 0 };
    applyView();
  });
  $('cropClose').addEventListener('click', () => {
    $('cropBox').hidden = true;
  });
  $('reCrop').addEventListener('click', () => {
    openStage('frame');
  });
  // photo prise ou photos choisies : remises à qui les lit (une seule : lue tout de suite ; plusieurs : un lot)
  ['cam', 'gal'].forEach((id) => {
    $(id).addEventListener('change', (e) => {
      const fs = Array.from(e.target.files || []);
      e.target.value = '';
      if (fs.length) filesCb(fs);
    });
  });
}
// Scène visible, sur le réglage demandé ('frame', 'tilt' ou 'persp'), cadrage à la place de la zone lue
export function openStage(m) {
  if (!base) return;
  $('cropBox').hidden = false;
  $('cropBox').classList.remove('read');
  $('zoneView').hidden = true;
  $('enhBox').hidden = true; // un réglage à la fois : un seul « Fermer » à l'écran
  setTab(m || 'frame'); // les coins de perspective se posent sur la photo non tournée
  applyView();
  $('cropBox').scrollIntoView({ behavior: 'smooth', block: 'start' });
}
export function getSel() {
  return { x: sel.x, y: sel.y, w: sel.w, h: sel.h };
}
export function setSel(s) {
  sel = fitBox(s);
  view = { z: 1, tx: 0, ty: 0 };
  applyView();
}
/**
 * Résultat de la chaîne de lecture (pipeline.js) repris à l'écran, pour que chaque étape se reprenne à la main :
 * o.base (photo redressée en perspective) et o.quad, o.angle (inclinaison), o.img (photo de travail déjà tournée),
 * o.box (cadre de lecture). Un champ absent garde sa valeur.
 */
export function adopt(o) {
  if (o.base) {
    base = o.base;
    quad = o.quad || null;
    applied = quad && quad.map((p) => p.slice());
  }
  if (typeof o.angle === 'number') angle = o.angle;
  work = o.img || null;
  if (o.box) sel = fitBox(o.box);
  showAngle();
  setMode('frame');
  showWork();
}
export function getOrig() {
  return orig;
}
export function getBase() {
  return base;
}

// onFiles(fichiers) : appelé avec la photo prise ou les photos choisies
export function initOcr(onFiles) {
  cv = $('cv');
  stage = $('stage');
  selEl = $('sel');
  filesCb = onFiles || filesCb;
  initCrop();
}
