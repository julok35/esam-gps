/* Molettes : une valeur dont chaque chiffre se tourne, comme un cadenas à code. Sert à la correction de l'écran Point
   (point/fix.js) et à la relecture d'une visée (situer/relire.js) ; le dessin est dans app.css (.whs, .wh). */
import { esc } from './util.js';

const STEP = 40; // hauteur d'un chiffre sur la molette (px), voir .wh dans app.css
export const DIGITS = '0123456789';

/** Un caractère : molette qui tourne sur opts (chiffres, lettres d'hémisphère), ou signe fixe sans opts. */
export function cell(ch, opts) {
  return opts ? { ch, orig: ch, opts, i: opts.indexOf(ch) } : { ch };
}

function wheelHtml(c, ri, ci) {
  if (!c.opts) return `<span class="wst${c.ch === ' ' ? ' sp' : ''}">${esc(c.ch)}</span>`;
  const digit = c.opts === DIGITS;
  return (
    `<span class="wh${digit ? '' : ' hemi'}" role="spinbutton" tabindex="0" aria-label="${
      digit ? 'Chiffre' : 'Hémisphère'
    }" data-r="${ri}" data-c="${ci}">` + `<span class="wh-strip"><i></i><b></b><i></i></span></span>`
  );
}

/**
 * Molettes dans la boîte box ; onTurn() : un chiffre a tourné. Retour : set(lignes [{ k : libellé ou '', cells }]) les
 * dessine et choisit le premier chiffre ; turn(cran) tourne la molette choisie ; move(pas) en choisit une autre ;
 * text() : les lignes telles qu'elles se lisent, séparées par une espace.
 *
 * Toucher une molette la choisit ; glisser vers le haut fait monter le chiffre suivant (+1), vers le bas le précédent ;
 * toucher le haut ou le bas d'une molette déjà choisie : un cran ; molette de souris et flèches du clavier aussi. Un
 * toucher entre deux molettes choisit la plus proche.
 */
export function initWheels(box, onTurn) {
  let rows = [],
    sel = null; // molette choisie
  const cellOf = (el) => rows[+el.dataset.r].cells[+el.dataset.c],
    wheels = () => Array.from(box.querySelectorAll('.wh'));
  function paint(el) {
    const c = cellOf(el),
      n = c.opts.length,
      s = el.firstChild.children;
    s[0].textContent = c.opts.charAt((c.i + n - 1) % n);
    s[1].textContent = c.ch;
    s[2].textContent = c.opts.charAt((c.i + 1) % n);
    el.classList.toggle('chg', c.ch !== c.orig);
    el.setAttribute('aria-valuetext', c.ch);
  }
  // Choisir une molette : bien visible (bande jaune), et c'est sur elle qu'agissent − et +
  function pick(el) {
    if (!el || el === sel) return;
    if (sel) {
      sel.classList.remove('on');
      sel.removeAttribute('aria-current');
    }
    sel = el;
    el.classList.add('on');
    el.setAttribute('aria-current', 'true');
  }
  function turnEl(el, by) {
    if (!el) return;
    const c = cellOf(el),
      n = c.opts.length;
    c.i = (((c.i + by) % n) + n) % n;
    c.ch = c.opts.charAt(c.i);
    paint(el);
    onTurn();
  }
  let g = null;
  box.addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.wh');
    if (!el || g) return;
    g = { el, id: e.pointerId, y0: e.clientY, done: 0, moved: false, was: el === sel };
    pick(el);
    el.focus({ preventScroll: true });
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) {}
    el.classList.add('drag');
    e.preventDefault();
  });
  box.addEventListener('pointermove', (e) => {
    if (!g || e.pointerId !== g.id) return;
    const dy = e.clientY - g.y0,
      steps = Math.round(-dy / STEP);
    if (Math.abs(dy) > 6) g.moved = true;
    if (steps !== g.done) {
      turnEl(g.el, steps - g.done);
      g.done = steps;
    }
    g.el.firstChild.style.transform = `translateY(${dy + g.done * STEP}px)`;
  });
  const end = function (e) {
    if (!g || e.pointerId !== g.id) return;
    const el = g.el;
    if (!g.moved && g.was && e.type === 'pointerup') {
      const r = el.getBoundingClientRect(),
        y = (e.clientY - r.top) / r.height;
      if (y < 0.36) turnEl(el, -1);
      else if (y > 0.64) turnEl(el, 1);
    }
    el.classList.remove('drag');
    el.firstChild.style.transform = '';
    g = null;
  };
  box.addEventListener('pointerup', end);
  box.addEventListener('pointercancel', end);
  box.addEventListener('click', (e) => {
    const row = e.target.closest('.whs');
    if (!row || e.target.closest('.wh')) return;
    let best = null,
      bd = Infinity;
    for (const w of row.querySelectorAll('.wh')) {
      const r = w.getBoundingClientRect(),
        d = Math.abs(e.clientX - (r.left + r.right) / 2);
      if (d < bd) {
        bd = d;
        best = w;
      }
    }
    pick(best);
  });
  box.addEventListener('focusin', (e) => {
    if (e.target.classList.contains('wh')) pick(e.target);
  });
  box.addEventListener(
    'wheel',
    (e) => {
      const el = e.target.closest('.wh');
      if (!el) return;
      e.preventDefault();
      pick(el);
      turnEl(el, e.deltaY > 0 ? 1 : -1);
    },
    { passive: false }
  );
  box.addEventListener('keydown', (e) => {
    const el = e.target.closest('.wh');
    if (!el) return;
    if (e.key === 'ArrowUp') {
      turnEl(el, 1);
      e.preventDefault();
    } else if (e.key === 'ArrowDown') {
      turnEl(el, -1);
      e.preventDefault();
    } else if (/^\d$/.test(e.key) && cellOf(el).opts === DIGITS) {
      const c = cellOf(el);
      turnEl(el, +e.key - c.i);
      const all = Array.from(box.querySelectorAll('.wh')),
        nx = all[all.indexOf(el) + 1];
      if (nx) nx.focus();
      e.preventDefault();
    }
  });

  return {
    set(next) {
      rows = next;
      box.innerHTML = rows
        .map(
          (r, ri) =>
            `<div class="fix-row">${r.k ? `<span class="fix-k">${esc(r.k)}</span>` : ''}<div class="whs">${r.cells
              .map((c, ci) => wheelHtml(c, ri, ci))
              .join('')}</div></div>`
        )
        .join('');
      wheels().forEach(paint);
      sel = null;
      // au départ : le premier chiffre de la première ligne
      pick(box.querySelector('.wh:not(.hemi)'));
    },
    turn: (by) => turnEl(sel, by),
    move(by) {
      const all = wheels(),
        i = all.indexOf(sel);
      pick(all[Math.max(0, Math.min(all.length - 1, i + by))]);
    },
    text: () => rows.map((r) => r.cells.map((c) => c.ch).join('')).join(' ')
  };
}
