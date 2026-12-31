/* Petits outils partagés : DOM, échappement, formats, copie. */
// Version affichée dans le bandeau ; doit suivre le cache V de sw.js (vérifié par les tests)
export const VERSION = '1.65';

export const $ = function (id) {
  return document.getElementById(id);
};

export function esc(s) {
  return String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );
}
export function f6(v) {
  return v.toFixed(6);
}
export function fmtDist(d) {
  return Math.round(d) < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(d < 10000 ? 2 : 1).replace('.', ',')} km`;
}
export const CARD = [
  'N',
  'NNE',
  'NE',
  'ENE',
  'E',
  'ESE',
  'SE',
  'SSE',
  'S',
  'SSO',
  'SO',
  'OSO',
  'O',
  'ONO',
  'NO',
  'NNO'
];

/**
 * État partagé entre les modules. current : point affiché (Candidate de parser.js, null sans résultat), écrit par
 * app.js ; me : position du téléphone (acc : précision en mètres), écrite par map.js à chaque relevé GPS.
 * about : ce qu'est le point affiché s'il est au suivi ou vient d'un repère (« Pirate · Point 2 du suivi · Requérant... »),
 * sinon '' : ajouté au message partagé.
 * Après un changement, appeler updateMap() (map.js), qui met à jour distance, dénivelé et boussole.
 * @type {{ current: import('./parser.js').Candidate | null, me: { lat: number, lon: number, acc: number } | null, about: string }}
 */
export const state = { current: null, me: null, about: '' };

// Date et heure courtes : « 02/11 08:12 »
export function fmtWhen(t) {
  const d = new Date(t);
  return `${d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' })} ${d.toLocaleTimeString('fr-FR', {
    hour: '2-digit',
    minute: '2-digit'
  })}`;
}

// Message bref sur un bouton (« Copié »), 1,6 s : une pastille posée sur son bord (attribut data-flash, voir
// [data-flash]::after dans app.css), jamais à la place de son contenu. La valeur copiée reste lisible pendant qu'on la
// recopie, et le bouton garde sa taille. bad : échec (pastille rouge). Un second message pendant le premier le
// remplace. Le message est aussi dit aux lecteurs d'écran.
const flashing = new WeakMap();
export function flash(btn, txt, bad) {
  clearTimeout(flashing.get(btn));
  const t = txt || 'Copié';
  btn.dataset.flash = t;
  btn.classList.toggle('done', !bad);
  btn.classList.toggle('flash-bad', !!bad);
  const live = $('announce');
  if (live) live.textContent = t;
  flashing.set(
    btn,
    setTimeout(() => {
      flashing.delete(btn);
      delete btn.dataset.flash;
      btn.classList.remove('done', 'flash-bad');
    }, 1600)
  );
}
// Annonce courte pour les lecteurs d'écran, une fois la saisie posée
let sayTimer = null;
export function say(t) {
  clearTimeout(sayTimer);
  sayTimer = setTimeout(() => {
    $('announce').textContent = t;
  }, 800);
}
// Copie puis message sur btn : « Copié », ou « Copie impossible » si le navigateur la refuse
export function copy(text, btn) {
  return clip(text).then((done) => {
    flash(btn, done ? 'Copié' : 'Copie impossible', !done);
    return done;
  });
}
// Copie par un champ caché (navigateurs sans presse-papiers asynchrone) ; vrai si le navigateur dit avoir copié
export function execCopy(text) {
  let done = false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  try {
    done = document.execCommand('copy');
  } catch (e) {}
  document.body.removeChild(ta);
  return !!done;
}
// Copie avec résultat : Promise<boolean>, presse-papiers asynchrone d'abord, champ caché ensuite
export function clip(text) {
  return new Promise((res) => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          () => {
            res(true);
          },
          () => {
            res(execCopy(text));
          }
        );
        return;
      }
    } catch (e) {}
    res(execCopy(text));
  });
}

// Tuiles repliables : chacune garde son état (ouverte / repliée) sur ce téléphone, sous TILES : { id : ouverte, _v }.
// _v : version de l'ordre de la page. Quand l'état par défaut d'une tuile change (TILES_RESET), l'état gardé par un
// téléphone sous une version précédente est oublié pour cette tuile seulement : le nouveau défaut s'applique.
// v2 : « Transmettre le point » ouvert par défaut, « Suivi des points » replié (il s'ouvrait à chaque point).
// v3 : la page devient six écrans. Une tuile seule sur son écran, ou la première de son écran, est ouverte par
// défaut (transmettre, suivi, autres formats, drone, carte) : un écran ne s'ouvre pas sur une tuile repliée.
const TILES = 'esam-gps-tiles',
  TILES_V = 3,
  TILES_RESET = ['shareCard', 'trackCard', 'eqCard', 'pilotCard', 'mapCard'];
export function tilesFor(st) {
  if (st && typeof st === 'object' && st._v === TILES_V) return st;
  const out = { _v: TILES_V };
  Object.keys(st && typeof st === 'object' ? st : {}).forEach((k) => {
    if (k !== '_v' && !TILES_RESET.includes(k) && typeof st[k] === 'boolean') out[k] = st[k];
  });
  return out;
}
function tileState() {
  try {
    return tilesFor(JSON.parse(localStorage.getItem(TILES) || '{}'));
  } catch (e) {
    return tilesFor({});
  }
}
function saveTiles(s) {
  try {
    localStorage.setItem(TILES, JSON.stringify(s));
  } catch (e) {}
}
export function initTiles() {
  const st = tileState();
  saveTiles(st);
  document.querySelectorAll('details.tile').forEach((d) => {
    if (d.id in st) d.open = st[d.id];
    d.addEventListener('toggle', () => {
      const s = tileState();
      s[d.id] = d.open;
      saveTiles(s);
    });
  });
}
// Icône d'un état, lecture d'une photo et relecture (tracé SVG 24 × 24, même trait que les icônes des tuiles)
export const ST_ICON = {
  wait: '<path d="M12 12h.01"/>',
  run: '<path d="M7 12h.01M12 12h.01M17 12h.01"/>',
  ok: '<path d="M5.5 12.5l4 4 9-9"/>',
  warn: '<path d="M12 6.5v7M12 17.5h.01"/>',
  fail: '<path d="M7.5 7.5l9 9M16.5 7.5l-9 9"/>',
  info: '<path d="M7 12h10"/>'
};
// Pictogramme d'un bouton : un symbole de la planche d'index.html (<symbol id="i-nom">), sans texte pour les
// lecteurs d'écran (le libellé du bouton suffit)
export function ico(name) {
  return `<svg class="bi" aria-hidden="true"><use href="#i-${name}"/></svg>`;
}
// Le téléphone demande moins de mouvement (réglage d'accessibilité) : rien ne glisse, tout se place d'un coup
export const calm = () => !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
// Amène un élément en haut de son écran
export function reveal(el) {
  if (el) el.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth', block: 'start' });
}
// Ouvre la tuile qui contient un élément (avant d'y faire défiler l'écran)
export function openTile(id) {
  let d = $(id);
  d = d && d.closest('details');
  if (d && !d.open) d.open = true;
}
