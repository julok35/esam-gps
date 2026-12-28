/* Doigts sur la photo affichée : cadre déplacé ou redimensionné, coins de perspective, photo zoomée glissée, zoom.
   Un doigt : coin du cadre = le redimensionner, intérieur = le déplacer, coin de perspective = le déplacer, ailleurs =
   faire glisser la photo zoomée. Deux doigts ou molette : zoom, sans toucher au cadre. Rien ne bouge avant DEAD px.
   La photo, le cadre et la vue sont ceux d'ocr.js. */
import { clamp, MIN_SIDE } from './image.js';

export const ZMAX = 8; // zoom maximal
const DEAD = 8; // mouvement ignoré (px) avant de bouger quoi que ce soit

/**
 * stage : la scène ; selEl : le cadre de lecture ; sc : ce que les gestes lisent et changent (tenu par ocr.js) : sel
 * (cadre, fractions de la photo affichée), quad (coins de perspective, pixels de base), view (zoom z, décalage tx, ty),
 * base (photo, ou null), dims(), applyView(), drawSel(), drawQuad(), zoomAt(z, p).
 */
export function initGestures(stage, selEl, sc) {
  const ptrs = new Map(); // doigts posés sur la photo
  let drag = null;
  function local(e) {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function two() {
    const p = Array.from(ptrs.values());
    return {
      d: Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1,
      m: { x: (p[0].x + p[1].x) / 2, y: (p[0].y + p[1].y) / 2 }
    };
  }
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
        sc.sel = drag.s;
        sc.drawSel();
      }
      if (drag && drag.q) {
        sc.quad = drag.q;
        sc.drawQuad();
      }
      const t = two();
      drag = { mode: 'pinch', d0: t.d, m0: t.m, z0: sc.view.z, tx0: sc.view.tx, ty0: sc.view.ty };
      return;
    }
    if (ptrs.size > 2) return;
    const qh = e.target.closest('.qh');
    const md = qh ? 'quad' : e.target.dataset.h || (e.target === selEl ? 'move' : 'pan');
    drag = {
      mode: md,
      qi: qh ? +qh.dataset.q : -1,
      p0: local(e),
      s: { x: sc.sel.x, y: sc.sel.y, w: sc.sel.w, h: sc.sel.h },
      q: sc.quad && sc.quad.map((p) => p.slice()),
      tx0: sc.view.tx,
      ty0: sc.view.ty,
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
      sc.view.tx = t.m.x - ((drag.m0.x - drag.tx0) * nz) / drag.z0;
      sc.view.ty = t.m.y - ((drag.m0.y - drag.ty0) * nz) / drag.z0;
      sc.view.z = nz;
      sc.applyView();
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
      sc.view.tx = drag.tx0 + dx;
      sc.view.ty = drag.ty0 + dy;
      sc.applyView();
      return;
    }
    const d = sc.dims();
    if (drag.mode === 'quad') {
      const q0 = drag.q[drag.qi];
      sc.quad[drag.qi] = [
        clamp(q0[0] + (dx * sc.base.width) / (d.W * sc.view.z), -sc.base.width * 0.1, sc.base.width * 1.1),
        clamp(q0[1] + (dy * sc.base.height) / (d.H * sc.view.z), -sc.base.height * 0.1, sc.base.height * 1.1)
      ];
      sc.drawQuad();
      return;
    }
    const s = drag.s,
      ux = dx / (d.W * sc.view.z),
      uy = dy / (d.H * sc.view.z);
    if (drag.mode === 'move') {
      sc.sel.x = clamp(s.x + ux, 0, 1 - s.w);
      sc.sel.y = clamp(s.y + uy, 0, 1 - s.h);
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
      sc.sel = { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    sc.drawSel();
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
      if (!sc.base) return;
      e.preventDefault();
      sc.zoomAt(sc.view.z * (e.deltaY < 0 ? 1.25 : 0.8), local(e));
    },
    { passive: false }
  );
}
