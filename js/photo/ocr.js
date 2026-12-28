/* Photo affichée : chargement, recadrage au doigt, zoom, redressement (inclinaison, perspective), image préparée pour
   la lecture et zone lue montrée. La lecture elle-même (Tesseract, vote) est dans reader.js, l'enchaînement
   automatique des étapes dans auto.js ; ce module garde la photo et le cadre. */
import { $, flash } from '../core/util.js';
import { skewAngle } from './skew.js';
import { toGray, stretchBounds, enhance, autoParams } from './enhance.js';
import { findQuad, homography, invert, warp, rectFor, grow } from './warp.js';

export const AUTO_GAIN = 1.5; // Auto : inclinaison appliquée seulement si la mesure est nette
export const QUAD_GAIN = 3; // perspective : cadre d'écran appliqué seulement si ses bords sont nets

// orig : photo telle que prise (aux quarts de tour près : turns) ; base : la même, redressée en perspective si demandé
// (applied : les coins appliqués, en pixels de orig) ;
// work : base tournée de angle degrés, refaite à la demande ; zone : la zone lue, agrandie et contrastée
// gen : numéro de la photo, incrémenté à chaque nouvelle photo, quart de tour ou perspective (une lecture en cours se sait périmée)
// sel : cadre de lecture, en fractions (0 à 1) de la photo affichée ; quad : coins du cadre de perspective (pixels de base)
// enh : réglages de contraste (gain) et de netteté (null : choisie d'elle-même selon le flou de la zone)
let orig = null,
  base = null,
  angle = 0,
  work = null,
  zone = null,
  gen = 0,
  sel = { x: 0.1, y: 0.3, w: 0.8, h: 0.4 },
  quad = null,
  applied = null,
  turns = 0,
  enh = { contrast: 1, sharp: null },
  cv,
  stage,
  selEl,
  drag = null,
  filesCb = function () {};
// Vue de la photo : zoom z (1 = photo entière) et décalage en pixels de l'écran ; doigts posés sur la photo
let view = { z: 1, tx: 0, ty: 0 };
const ptrs = new Map();
const ZMAX = 8, // zoom maximal
  MIN_SIDE = 0.02, // plus petit côté du cadre (fraction de la photo)
  DEAD = 8; // mouvement ignoré (px) avant de bouger quoi que ce soit

// Grand côté d'une photo de travail, au plus (pixels) : la même pour une photo seule et pour un lot. Au-delà, une photo
// tournée de 45° dépasserait la taille de canevas que les iPhone acceptent (16,7 millions de pixels).
export const PHOTO_MAX = 3200;
// Fichier image -> canevas (orientation EXIF appliquée), grand côté max pixels au plus
export function loadCanvas(file, max) {
  const done = function (img) {
    const s = Math.min(1, (max || PHOTO_MAX) / Math.max(img.width, img.height)),
      c = document.createElement('canvas');
    c.width = Math.round(img.width * s);
    c.height = Math.round(img.height * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    if (img.close) img.close();
    return c;
  };
  return (
    window.createImageBitmap
      ? createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => viaImg(file))
      : viaImg(file)
  ).then(done);
}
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
  enh = { contrast: 1, sharp: null };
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
function viaImg(file) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(file),
      im = new Image();
    im.onload = function () {
      URL.revokeObjectURL(u);
      res(im);
    };
    im.onerror = function () {
      URL.revokeObjectURL(u);
      rej(new Error('image illisible'));
    };
    im.src = u;
  });
}
// Photo tournée de deg degrés autour de son centre, dans un canevas agrandi pour n'en rien perdre ; échelle s.
// Les coins laissés vides prennent la teinte moyenne de la photo, pour ne pas fausser le contraste de la lecture.
function rotDimsOf(img, deg) {
  const a = (deg * Math.PI) / 180,
    c = Math.abs(Math.cos(a)),
    si = Math.abs(Math.sin(a));
  return { w: img.width * c + img.height * si, h: img.width * si + img.height * c };
}
function rotDims(deg) {
  return rotDimsOf(base, deg);
}
function meanColor(img) {
  const g = document.createElement('canvas').getContext('2d');
  g.canvas.width = g.canvas.height = 1;
  g.drawImage(img, 0, 0, 1, 1);
  return g.getImageData(0, 0, 1, 1).data;
}
export function rotateCanvas(img, deg, s) {
  const r = rotDimsOf(img, deg),
    c = document.createElement('canvas');
  s = s || 1;
  c.width = Math.max(1, Math.round(r.w * s));
  c.height = Math.max(1, Math.round(r.h * s));
  const g = c.getContext('2d');
  if (deg) {
    const m = meanColor(img);
    g.fillStyle = `rgb(${m[0]},${m[1]},${m[2]})`;
    g.fillRect(0, 0, c.width, c.height);
  }
  g.imageSmoothingQuality = 'high';
  g.translate(c.width / 2, c.height / 2);
  g.rotate((deg * Math.PI) / 180);
  g.scale(s, s);
  g.drawImage(img, -img.width / 2, -img.height / 2);
  return c;
}
// Cadre box (fractions de img) retrouvé dans turned, la même image tournée de deg degrés par rotateCanvas :
// même endroit de la photo, même taille en pixels
export function turnBox(box, img, turned, deg) {
  const a = (deg * Math.PI) / 180,
    c = Math.cos(a),
    s = Math.sin(a),
    cx = (box.x + box.w / 2 - 0.5) * img.width,
    cy = (box.y + box.h / 2 - 0.5) * img.height,
    w = Math.min(1, (box.w * img.width) / turned.width),
    h = Math.min(1, (box.h * img.height) / turned.height),
    mx = (cx * c - cy * s) / turned.width + 0.5,
    my = (cx * s + cy * c) / turned.height + 0.5;
  return { x: clamp(mx - w / 2, 0, 1 - w), y: clamp(my - h / 2, 0, 1 - h), w, h };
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

function clamp(v, a, b) {
  return Math.max(a, Math.min(b, v));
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
function local(e) {
  const r = stage.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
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
// Niveaux de gris du cadre box (fractions) de img, à la taille de la photo ou en dessous (jamais agrandi : l'agrandissement
// floute les contours et fausse les mesures), maxW pixels de large au plus. Retour : { g, w, h, k : échelle appliquée }
export function grayOf(img, box, maxW) {
  const b = box || { x: 0, y: 0, w: 1, h: 1 },
    sx = b.x * img.width,
    sy = b.y * img.height,
    sw = Math.max(8, b.w * img.width),
    sh = Math.max(8, b.h * img.height);
  const k = Math.min(1, (maxW || 800) / Math.max(sw, sh)),
    c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  return { g: toGray(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height), w: c.width, h: c.height, k };
}
// Inclinaison du texte dans le cadre de img : { deg, gain }
export function leanIn(img, box, max) {
  const G = grayOf(img, box, 800);
  return skewAngle(G.g, G.w, G.h, max);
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
function two() {
  const p = Array.from(ptrs.values());
  return {
    d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1,
    m: { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }
  };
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
// Cadre de l'écran trouvé dans la photo : { quad, gain, tilt, cover } ou null
export function detectQuadIn(img) {
  const G = grayOf(img, null, 480),
    q = findQuad(G.g, G.w, G.h);
  if (!q) return null;
  q.quad = q.quad.map((p) => [p[0] / G.k, p[1] / G.k]);
  return q;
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
// La photo d'origine redressée : le quadrilatère q (pixels de orig) devient un rectangle, avec une marge de 3 %
// autour pour ne rien perdre si un bord est un peu à côté. Les pixels hors photo prennent sa teinte moyenne.
export function warpCanvas(img, q, max) {
  const src = grow(q, 0.03),
    r = rectFor(src, max || PHOTO_MAX),
    H = homography(src, [
      [0, 0],
      [r.w, 0],
      [r.w, r.h],
      [0, r.h]
    ]),
    Hi = H && invert(H);
  if (!Hi) return null;
  const g = img.getContext('2d', { willReadFrequently: true }),
    d = g.getImageData(0, 0, img.width, img.height),
    m = meanColor(img),
    out = warp(d.data, img.width, img.height, 4, Hi, r.w, r.h, [m[0], m[1], m[2], 255]);
  const c = document.createElement('canvas');
  c.width = r.w;
  c.height = r.h;
  c.getContext('2d').putImageData(new ImageData(out, r.w, r.h), 0, 0);
  return c;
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

// Un doigt : coin = redimensionner, intérieur du cadre = déplacer, coin de perspective = le déplacer, ailleurs = faire
// glisser la photo zoomée. Deux doigts : zoom, sans toucher au cadre. Rien ne bouge avant DEAD px.
function initCrop() {
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.zoombar')) return;
    ptrs.set(e.pointerId, local(e));
    try {
      stage.setPointerCapture(e.pointerId);
    } catch (err) {}
    e.preventDefault();
    if (ptrs.size === 2) {
      // second doigt : le geste du premier sur le cadre est annulé, place au zoom
      if (drag && drag.s) {
        sel = drag.s;
        drawSel();
      }
      if (drag && drag.q) {
        quad = drag.q;
        drawQuad();
      }
      const t = two();
      drag = { mode: 'pinch', d0: t.d, m0: t.m, z0: view.z, tx0: view.tx, ty0: view.ty };
      return;
    }
    if (ptrs.size > 2) return;
    const qh = e.target.closest('.qh');
    const md = qh ? 'quad' : e.target.dataset.h || (e.target === selEl ? 'move' : 'pan');
    drag = {
      mode: md,
      qi: qh ? +qh.dataset.q : -1,
      p0: local(e),
      s: { x: sel.x, y: sel.y, w: sel.w, h: sel.h },
      q: quad && quad.map((p) => p.slice()),
      tx0: view.tx,
      ty0: view.ty,
      live: false
    };
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag || !ptrs.has(e.pointerId)) return;
    const p = local(e);
    ptrs.set(e.pointerId, p);
    if (drag.mode === 'pinch') {
      if (ptrs.size < 2) return;
      const t = two(),
        nz = clamp((drag.z0 * t.d) / drag.d0, 1, ZMAX);
      // le point de la photo sous les doigts au départ suit le milieu des doigts
      view.tx = t.m.x - ((drag.m0.x - drag.tx0) * nz) / drag.z0;
      view.ty = t.m.y - ((drag.m0.y - drag.ty0) * nz) / drag.z0;
      view.z = nz;
      applyView();
      return;
    }
    if (ptrs.size > 1 || !drag.s) return;
    const dx = p.x - drag.p0.x,
      dy = p.y - drag.p0.y;
    if (!drag.live) {
      if (Math.hypot(dx, dy) < DEAD) return;
      drag.live = true;
      drag.p0 = p;
      return; // départ du geste ici : pas de saut
    }
    if (drag.mode === 'pan') {
      view.tx = drag.tx0 + dx;
      view.ty = drag.ty0 + dy;
      applyView();
      return;
    }
    const d = dims();
    if (drag.mode === 'quad') {
      const q0 = drag.q[drag.qi];
      quad[drag.qi] = [
        clamp(q0[0] + (dx * base.width) / (d.W * view.z), -base.width * 0.1, base.width * 1.1),
        clamp(q0[1] + (dy * base.height) / (d.H * view.z), -base.height * 0.1, base.height * 1.1)
      ];
      drawQuad();
      return;
    }
    const s = drag.s,
      ux = dx / (d.W * view.z),
      uy = dy / (d.H * view.z);
    if (drag.mode === 'move') {
      sel.x = clamp(s.x + ux, 0, 1 - s.w);
      sel.y = clamp(s.y + uy, 0, 1 - s.h);
    } else {
      // coin : seul le coin tenu bouge, le cadre ne se retourne pas et garde une taille minimale
      let x0 = s.x,
        y0 = s.y,
        x1 = s.x + s.w,
        y1 = s.y + s.h;
      if (drag.mode.charAt(1) === 'l') x0 = clamp(s.x + ux, 0, x1 - MIN_SIDE);
      else x1 = clamp(x1 + ux, x0 + MIN_SIDE, 1);
      if (drag.mode.charAt(0) === 't') y0 = clamp(s.y + uy, 0, y1 - MIN_SIDE);
      else y1 = clamp(y1 + uy, y0 + MIN_SIDE, 1);
      sel = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    drawSel();
  });
  ['pointerup', 'pointercancel'].forEach((ev) => {
    stage.addEventListener(ev, (e) => {
      ptrs.delete(e.pointerId);
      // après un zoom à deux doigts, le doigt qui reste ne fait rien jusqu'à ce qu'il soit levé
      if (!ptrs.size) drag = null;
      else if (drag && drag.mode === 'pinch') drag = { mode: 'none' };
    });
  });
  stage.addEventListener(
    'wheel',
    (e) => {
      if (!base) return;
      e.preventDefault();
      zoomAt(view.z * (e.deltaY < 0 ? 1.25 : 0.8), local(e));
    },
    { passive: false }
  );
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
// Cadre ramené dans la photo, avec une taille minimale (fractions)
export function fitBox(s) {
  const x = clamp(s.x, 0, 1),
    y = clamp(s.y, 0, 1);
  return { x, y, w: clamp(s.w, MIN_SIDE, 1 - x), h: clamp(s.h, MIN_SIDE, 1 - y) };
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
export function getEnh() {
  return { contrast: enh.contrast, sharp: enh.sharp };
}
export function setEnh(e) {
  enh = { contrast: e.contrast || 1, sharp: e.sharp === undefined ? null : e.sharp };
}

// Image préparée pour la lecture : cadre (box) de l'image img, agrandi vers targetW pixels, niveaux de gris étirés,
// contraste et netteté selon enh (netteté choisie d'elle-même si enh.sharp est null : d'après le flou du cadre à sa
// taille réelle), pad : marge blanche autour du texte, shrink : réduction permise (lecture de toute la photo).
// Retour : { c : canevas, p : réglages appliqués }
export function prepared(img, box, targetW, pad, shrink) {
  const sx = Math.round(box.x * img.width),
    sy = Math.round(box.y * img.height),
    sw = Math.max(8, Math.round(box.w * img.width)),
    sh = Math.max(8, Math.round(box.h * img.height));
  const k = Math.max(shrink ? 0.1 : 1, Math.min(8, targetW / sw));
  const c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
  const d = g.getImageData(0, 0, c.width, c.height),
    gray = toGray(d.data, c.width, c.height),
    b = stretchBounds(gray),
    p = { lo: b.lo, hi: b.hi, contrast: enh.contrast, sharp: enh.sharp };
  if (p.sharp === null) {
    const G = grayOf(img, box, 800);
    p.sharp = autoParams(G.g, G.w, G.h).sharp;
  }
  const out = enhance(gray, c.width, c.height, p, Math.max(2, Math.round(k * 1.5)));
  for (let i = 0; i < out.length; i++) d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = out[i];
  g.putImageData(d, 0, 0);
  if (!pad) return { c, p };
  const m = Math.round(c.height / 4),
    o = document.createElement('canvas');
  o.width = c.width + 2 * m;
  o.height = c.height + 2 * m;
  const go = o.getContext('2d');
  go.fillStyle = '#fff';
  go.fillRect(0, 0, o.width, o.height);
  go.drawImage(c, m, m);
  return { c: o, p };
}

// Zone lue pour l'œil : exactement le cadre lu, plus net (masque flou), contraste en S
function zoneImage(img, box) {
  const c = prepared(img, box, 1400, 0).c,
    W = c.width,
    H = c.height,
    g = c.getContext('2d'),
    d = g.getImageData(0, 0, W, H),
    p = d.data,
    gray = toGray(p, W, H),
    sharp = enhance(gray, W, H, { lo: 0, hi: 255, contrast: 1, sharp: 1.2 }, Math.max(2, Math.round(W / 300)));
  const lut = new Uint8Array(256);
  for (let v = 0; v < 256; v++) lut[v] = Math.round(255 / (1 + Math.exp(-(v - 128) / 30)));
  for (let i = 0; i < sharp.length; i++) p[i * 4] = p[i * 4 + 1] = p[i * 4 + 2] = lut[sharp[i]];
  g.putImageData(d, 0, 0);
  return c;
}
export function readZone() {
  return zone;
}
// zone oubliée (nouvelle photo, texte effacé, autre point) ; le cadrage revient
export function clearZone() {
  zone = null;
  $('cropBox').classList.remove('read');
  $('zoneView').hidden = true;
}
export function showZone(z) {
  zone = z;
  const c = $('zoneCv');
  c.width = z.width;
  c.height = z.height;
  c.getContext('2d').drawImage(z, 0, 0);
  $('cropBox').hidden = false;
  $('cropBox').classList.add('read');
  $('zoneView').hidden = false;
}

// Zone lue affichée pour vérification (après une lecture du cadre box de img)
export function showZoneOf(img, box) {
  try {
    showZone(zoneImage(img, box));
  } catch (err) {
    console.error('Zone lue :', err);
  }
}

// onFiles(fichiers) : appelé avec la photo prise ou les photos choisies
export function initOcr(onFiles) {
  cv = $('cv');
  stage = $('stage');
  selEl = $('sel');
  filesCb = onFiles || filesCb;
  initCrop();
}
