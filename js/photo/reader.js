/* Lecture du texte d'une photo par Tesseract.js : moteurs (chargés au premier usage), recherche de la zone des
   coordonnées sur toute la photo, lectures successives du cadre, vote entre lectures. La photo affichée, son cadre et
   son redressement sont dans ocr.js ; l'enchaînement des étapes dans pipeline.js. */
import { $, flash } from '../core/util.js';
import { parse } from '../core/parser.js';
import { inRegion, distM } from '../core/geo.js';
import { toGray, flatten, screenBox } from './enhance.js';
import { coordZone } from './zone.js';
import { grayOf } from './image.js';
import { prepared } from './prep.js';

// Tout Tesseract est hébergé avec l'appli (vendor/tesseract) : aucun code ni donnée ne vient d'un autre site.
// Bibliothèque et worker sont dans le cache de l'appli ; le moteur WebAssembly et la langue (7 Mo) ne sont téléchargés
// qu'au premier usage ou par « Préparer la lecture de photo sans réseau », puis gardés par le service worker.
const TESS = {
  lib: 'vendor/tesseract/tesseract.min.js',
  worker: 'vendor/tesseract/worker.min.js',
  core: 'vendor/tesseract/core-7', // dossier au numéro de version : un moteur d'une autre version déjà en cache ne sert plus
  lang: 'vendor/tesseract/lang'
};
// Sorties demandées au moteur : le texte et les blocs (lignes, mots, boîtes, confiances), désactivés par défaut depuis
// tesseract.js 6
const OUT = { text: true, blocks: true };
// Adresse complète : le worker résout les chemins relatifs depuis son propre dossier, pas depuis la page
function abs(path) {
  return new URL(path, document.baseURI).href;
}
// Lectures successives : [largeur visée, marge blanche, mode de segmentation, fond égalisé]. Toutes lisent exactement
// le cadre affiché, avec la photo telle que redressée à l'écran : rien n'est élargi ni tourné en coulisse. Les lectures
// au fond égalisé (voir flatten dans enhance.js) préparent l'image autrement : elles rattrapent les photos difficiles
// (écran lumineux dans le noir, reflet) et donnent au vote des lectures vraiment indépendantes.
const PASSES = [
  [900, 0, '6'],
  [900, 0, '11'],
  [1800, 0, '11'],
  [900, 0, '6', true],
  [900, 0, '4'],
  [1200, 0, '11', true],
  [1200, 0, '6'],
  [1200, 0, '11'],
  [1800, 0, '6', true],
  [1800, 1, '6'],
  [900, 1, '6']
];
const NEED = 3; // lectures concordantes nécessaires
const TOL = 0.00002; // deux lectures à moins de ~2 m sur un axe votent ensemble
const FULL_W = 1200; // largeur de la lecture pleine image (recherche de la zone des coordonnées)
let progCb = function () {};
function loadScript(u) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = u;
    s.onload = res;
    s.onerror = rej;
    document.head.appendChild(s);
  });
}
// Chien de garde : Tesseract ne signale pas toujours un moteur qui ne se charge pas ; sans aucun progrès pendant STALL ms, échec
const STALL = 60000;
// Moteurs de lecture : le premier sert à la photo affichée, les suivants au lot de photos (lectures en parallèle)
const workers = [];
export function workerCount() {
  const n = (navigator.hardwareConcurrency || 2) - 1;
  return Math.max(1, Math.min(3, n));
}
export function getWorker(i) {
  i = i || 0;
  if (workers[i]) return workers[i];
  let timer;
  let settled = false;
  const kick = function (fail) {
    if (settled) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      fail(new Error('bloqué'));
    }, STALL);
  };
  const pr = new Promise((resolve, reject) => {
    kick(reject);
    (window.Tesseract ? Promise.resolve() : loadScript(TESS.lib))
      .then(() =>
        Tesseract.createWorker('eng', 1, {
          workerPath: TESS.worker,
          workerBlobURL: false,
          corePath: abs(TESS.core),
          langPath: abs(TESS.lang),
          logger(m) {
            kick(reject);
            if (!i) progCb(m);
          }
        })
      )
      .then(resolve, reject);
  });
  workers[i] = pr;
  pr.then(
    () => {
      settled = true;
      clearTimeout(timer);
    },
    () => {
      settled = true;
      clearTimeout(timer);
      workers[i] = null;
    }
  );
  return pr;
}
// Avancement du moteur, en mots du terrain : son chargement au premier usage est une « préparation de la lecture »
const LBL = { 'recognizing text': 'Lecture du texte' };
export const PREP = 'Préparation de la lecture (premier usage)';
// Suivi d'avancement : onProg(texte, fraction 0 à 1) ; texte commençant par PREP pendant le chargement du moteur
export function setProgress(onProg, label) {
  progCb = function (m) {
    onProg(`${(LBL[m.status] || PREP) + (m.status === 'recognizing text' && label ? ` · ${label}` : '')}…`, m.progress);
  };
}

// ---------- Vote entre lectures ----------
// Chaque lecture (passe de PASSES) vote séparément pour sa latitude et sa longitude : une lecture qui rate la latitude
// peut encore confirmer la longitude. Groupe de vote : { v : valeur retenue, w : poids cumulé, n : nombre de lectures,
// runs : indices des lectures, vals : poids par valeur exacte }. Les valeurs à moins de TOL degré votent ensemble.
function addVote(list, v, w, idx) {
  let o = null;
  for (let i = 0; i < list.length; i++)
    if (Math.abs(list[i].v - v) < TOL) {
      o = list[i];
      break;
    }
  if (!o) {
    o = { v, w: 0, n: 0, runs: [], vals: {} };
    list.push(o);
  }
  o.w += w;
  o.n++;
  o.runs.push(idx);
  const k = v.toFixed(6);
  o.vals[k] = (o.vals[k] || 0) + w;
  // valeur retenue pour le groupe : la plus lue
  o.v = +Object.keys(o.vals).sort((a, b) => o.vals[b] - o.vals[a])[0];
}
// runs : [{ txt, p : résultat de parse() }]. Une lecture hors zone d'intervention ne vote pas ; une lecture avec
// avertissements vote pour 0,6. Retour : pour chaque axe, le groupe en tête (best) et son suivant (second), par poids.
export function votes(runs) {
  const V = { lat: [], lon: [] };
  runs.forEach((r, idx) => {
    if (!r.p.ok) return;
    const b = r.p.best;
    if (!inRegion(b.lat, b.lon)) return;
    const w = b.notes.length ? 0.6 : 1;
    addVote(V.lat, b.lat, w, idx);
    addVote(V.lon, b.lon, w, idx);
  });
  const win = function (list) {
    const s = list.slice().sort((a, b) => b.w - a.w);
    return { best: s[0] || null, second: s[1] || null };
  };
  return { lat: win(V.lat), lon: win(V.lon) };
}
// Axe confirmé : au moins NEED lectures d'accord, et 2 de plus que la valeur concurrente
export function firm(x) {
  return x.best && x.best.n >= NEED && (!x.second || x.second.n <= x.best.n - 2);
}

// ---------- Recherche de la zone des coordonnées ----------
// Cadre box de img à targetW pixels de large, fond égalisé (voir flatten) : pour les photos que l'étirement du
// contraste ne suffit pas à rendre lisibles (écran lumineux dans le noir, reflets)
function flatView(img, box, targetW, maxK) {
  const sw = Math.max(8, box.w * img.width),
    sh = Math.max(8, box.h * img.height),
    k = Math.max(0.1, Math.min(maxK || 4, targetW / sw)),
    c = document.createElement('canvas');
  c.width = Math.round(sw * k);
  c.height = Math.round(sh * k);
  const g = c.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, box.x * img.width, box.y * img.height, sw, sh, 0, 0, c.width, c.height);
  // voisinage : plus large que l'épaisseur d'un trait, plus étroit qu'un dégradé d'éclairage
  const R = Math.max(8, Math.min(Math.round(c.width / 30), Math.round(c.height / 6))),
    d = g.getImageData(0, 0, c.width, c.height),
    out = flatten(toGray(d.data, c.width, c.height), c.width, c.height, R);
  for (let i = 0; i < out.length; i++) d.data[i * 4] = d.data[i * 4 + 1] = d.data[i * 4 + 2] = out[i];
  g.putImageData(d, 0, 0);
  return { c, p: { flat: true } };
}
const FULL = { x: 0, y: 0, w: 1, h: 1 };
/**
 * Vues successives de la photo pour y chercher les coordonnées, de la plus simple à la plus travaillée :
 * la photo entière, la même au fond égalisé, puis l'écran seul (zone claire recadrée et agrandie), des deux façons.
 * Vue : { name, box : cadre en fractions de img, flat : fond égalisé }.
 */
export function zoneViews(img) {
  const views = [
    { name: 'photo entière', box: FULL, flat: false },
    { name: 'photo entière, fond égalisé', box: FULL, flat: true }
  ];
  const G = grayOf(img, null, 160),
    s = screenBox(G.g, G.w, G.h);
  if (s)
    views.push(
      { name: 'écran recadré', box: s, flat: false },
      { name: 'écran recadré, fond égalisé', box: s, flat: true }
    );
  return views;
}
// Zone nette : position lue sans avertissement ni autre lecture possible, dans la zone d'intervention
function cleanZone(z) {
  const b = z.p.best;
  return !b.notes.length && !z.p.alts.length && inRegion(b.lat, b.lon);
}
/**
 * Zone des coordonnées dans img : chaque vue (zoneViews) est lue en entier jusqu'à en trouver une où les coordonnées
 * se lisent nettement ; à défaut, la meilleure zone trouvée. onView(nom, i, total) : vue en cours.
 * Retour (promesse) : résultat de coordZone (boîte en pixels de img) avec view (nom de la vue) et clean (les
 * coordonnées s'y lisent nettement), ou null ;
 * undefined si la photo a changé entre-temps (stale).
 */
export function findZone(img, stale, wi, onView) {
  const views = zoneViews(img);
  let best = null,
    i = 0;
  const next = function () {
    if (stale()) return undefined;
    if (i >= views.length) return best;
    const v = views[i++];
    if (onView) onView(v.name, i, views.length);
    return recognizeFull(img, stale, wi, v).then((full) => {
      if (!full) return undefined;
      const z = coordZone(full.lines, parse);
      if (z) {
        z.view = v.name;
        z.clean = cleanZone(z);
        z.rank = z.p.best.score - 0.5 * z.p.best.notes.length - 0.5 * z.p.alts.length;
        if (!best || z.rank > best.rank) best = z;
        if (z.clean) return z;
      }
      return next();
    });
  };
  return getWorker(wi).then(next);
}

// Lecture d'une vue de la photo (mode texte épars) : { lines, text } (lignes avec mots, boîtes en pixels de img et
// confiances). view : voir zoneViews (photo entière par défaut). stale() : vrai si la photo a changé entre-temps.
export function recognizeFull(img, stale, wi, view) {
  const v = view || { box: FULL, flat: false },
    pr = v.flat ? flatView(img, v.box, FULL_W) : prepared(img, v.box, FULL_W, 0, true),
    k = pr.c.width / (v.box.w * img.width),
    ox = v.box.x * img.width,
    oy = v.box.y * img.height;
  const fix = function (b) {
    return { x0: ox + b.x0 / k, y0: oy + b.y0 / k, x1: ox + b.x1 / k, y1: oy + b.y1 / k };
  };
  return getWorker(wi).then((w) => {
    if (stale()) return null;
    return w
      .setParameters({ tessedit_pageseg_mode: '11' })
      .then(() => w.recognize(pr.c, {}, OUT))
      .then((r) => {
        const lines = [];
        (r.data.blocks || []).forEach((bl) => {
          (bl.paragraphs || []).forEach((pa) => {
            (pa.lines || []).forEach((l) => {
              lines.push({
                text: l.text,
                confidence: l.confidence,
                bbox: fix(l.bbox),
                words: (l.words || []).map((wd) => ({ text: wd.text, confidence: wd.confidence, bbox: fix(wd.bbox) }))
              });
            });
          });
        });
        if (!lines.length && r.data.lines)
          r.data.lines.forEach((l) => {
            lines.push({
              text: l.text,
              confidence: l.confidence,
              bbox: fix(l.bbox),
              words: (l.words || []).map((wd) => ({ text: wd.text, confidence: wd.confidence, bbox: fix(wd.bbox) }))
            });
          });
        return { lines, text: r.data.text || '', p: pr.p };
      });
  });
}

/**
 * Lecture du cadre box de img : passes successives (PASSES) jusqu'à NEED lectures concordantes, vote entre lectures.
 * onPass(i) : passe en cours ; stale() : la photo a changé ; limit : nombre de passes au plus. Retour (promesse) :
 * { runs, v : votes, text, p : résultat retenu (notes, alts et agree ajustés), sure : les deux axes confirmés,
 *   rival : une valeur concurrente aussi lue, tess : confiance moyenne du moteur sur les mots de la lecture retenue,
 *   none : aucune coordonnée dans aucune lecture, enh : réglages appliqués }
 */
export function readBox(img, box, onPass, stale, wi, limit) {
  const imgs = {};
  const runs = [];
  let p0 = null;
  const done = function () {
    const v = votes(runs);
    return firm(v.lat) && firm(v.lon);
  };
  return getWorker(wi).then((w) => {
    let i = 0;
    const step = function () {
      if (i >= (limit || PASSES.length) || done() || stale()) return;
      const ps = PASSES[i++],
        ik = `${ps[0]}_${ps[1]}_${ps[3] ? 1 : 0}`;
      onPass(i);
      if (!imgs[ik]) {
        const pr = ps[3] ? flatView(img, box, ps[0], 8) : prepared(img, box, ps[0], ps[1]);
        imgs[ik] = pr.c;
        p0 = p0 || pr.p;
      }
      return w
        .setParameters({ tessedit_pageseg_mode: ps[2] })
        .then(() => w.recognize(imgs[ik], {}, OUT))
        .then((r) => {
          const txt = (r.data.text || '').trim();
          let words = [];
          (r.data.blocks || []).forEach((bl) => {
            (bl.paragraphs || []).forEach((pa) => {
              (pa.lines || []).forEach((l) => {
                (l.words || []).forEach((wd) => {
                  words.push({ text: wd.text, confidence: wd.confidence });
                });
              });
            });
          });
          if (!words.length && r.data.words) words = r.data.words;
          runs.push({ txt, p: parse(txt), words });
        })
        .then(step);
    };
    return step().then(() => {
      if (stale()) return null;
      return settle(runs, p0);
    });
  });
}
const WIDE_PASSES = 6; // second essai sur le cadre élargi : moins de lectures, pour ne pas faire attendre
// Cadre élargi d'une ligne de texte au-dessus et au-dessous, et un peu sur les côtés (fractions de la photo)
export function widen(box) {
  const x = Math.max(0, box.x - box.w * 0.15),
    y = Math.max(0, box.y - box.h),
    x1 = Math.min(1, box.x + box.w * 1.15),
    y1 = Math.min(1, box.y + box.h * 2);
  return { x, y, w: x1 - x, h: y1 - y };
}
/**
 * Lecture de la zone trouvée d'elle-même, en deux temps : le cadre box, puis, sans accord net entre les lectures
 * (souvent : la recherche n'a cadré qu'une des deux lignes), le cadre élargi aux lignes voisines. Le second essai
 * n'est retenu que s'il donne un accord net, ou une position là où le premier n'en donnait aucune.
 * onWiden() : second essai lancé. Retour : comme readBox, avec box (le cadre retenu).
 */
export function readFound(img, box, onPass, stale, wi, onWiden) {
  return readBox(img, box, onPass, stale, wi).then((res) => {
    if (!res || res.sure) return res && Object.assign(res, { box });
    const wide = widen(box);
    if (onWiden) onWiden();
    return readBox(img, wide, onPass, stale, wi, WIDE_PASSES).then((r2) => {
      if (!r2) return r2;
      return r2.sure || (res.none && !r2.none) ? Object.assign(r2, { box: wide }) : Object.assign(res, { box });
    });
  });
}
// Résultat d'une série de lectures (voir readBox)
export function settle(runs, enhUsed) {
  const v = votes(runs),
    total = runs.length,
    out = { runs, v, total, enh: enhUsed, rival: false, tess: null, sure: false, none: false };
  if (!v.lat.best || !v.lon.best) {
    const r0 = runs[0] || { txt: '', p: parse('') };
    out.text = r0.txt;
    out.p = r0.p;
    out.none = true;
    return out;
  }
  const LA = v.lat.best;
  const LO = v.lon.best;
  let text;
  let lastParse;
  let chosen = -1;
  // une lecture qui contient les deux valeurs gagnantes sert de texte de référence (de préférence exactement les valeurs retenues)
  const both = LA.runs.filter((x) => LO.runs.indexOf(x) >= 0);
  const rank = function (x) {
    const b = runs[x].p.best;
    return (
      (b.lat.toFixed(6) === LA.v.toFixed(6) ? 0 : 10) + (b.lon.toFixed(6) === LO.v.toFixed(6) ? 0 : 10) + b.notes.length
    );
  };
  both.sort((a, b) => rank(a) - rank(b));
  if (both.length) {
    chosen = both[0];
    text = runs[chosen].txt;
    lastParse = runs[chosen].p;
  } else {
    text = `${LA.v.toFixed(6)}, ${LO.v.toFixed(6)}`;
    lastParse = parse(text);
    if (lastParse.ok)
      lastParse.best.notes.push({ lvl: 'warn', t: 'Latitude et longitude prises dans deux lectures différentes.' });
  }
  const sure = firm(v.lat) && firm(v.lon);
  const rival = function (x) {
    return x.second && x.second.n >= x.best.n;
  };
  out.rival = !!(rival(v.lat) || rival(v.lon));
  if (lastParse.ok) {
    if (sure) {
      lastParse.best.notes = lastParse.best.notes.filter((x) => !/symbole|deux lectures/.test(x.t));
      lastParse.alts = [];
    } else {
      const alts = [];
      if (v.lat.second || v.lon.second) {
        const a2 = {
          lat: (v.lat.second || LA).v,
          lon: (v.lon.second || LO).v,
          seg: 'autre lecture',
          notes: [],
          fmt: lastParse.best.fmt
        };
        if (distM(a2, lastParse.best) > 5) alts.push(a2);
      }
      lastParse.alts = alts.concat(lastParse.alts).slice(0, 3);
      lastParse.best.notes.push({
        lvl: 'warn',
        t: `Lectures concordantes : latitude ${LA.n}/${total}, longitude ${LO.n}/${total}${
          out.rival ? ', avec des lectures concurrentes' : ''
        }. Comparez avec la photo.`
      });
    }
    lastParse.agree = { n: Math.min(LA.n, LO.n), total };
  }
  // confiance du moteur : mots porteurs de chiffres de la lecture retenue, sinon moyenne des lectures gagnantes
  const confOf = function (idx) {
    let cw = 0,
      cn = 0;
    (runs[idx].words || []).forEach((wd) => {
      if (typeof wd.confidence !== 'number' || !/\d/.test(wd.text || '')) return;
      const wgt = Math.max(1, wd.text.replace(/\s/g, '').length);
      cw += wd.confidence * wgt;
      cn += wgt;
    });
    return cn ? cw / cn : null;
  };
  if (chosen >= 0) out.tess = confOf(chosen);
  else {
    const cs = LA.runs
      .concat(LO.runs)
      .map(confOf)
      .filter((x) => x !== null);
    if (cs.length) out.tess = cs.reduce((a, b) => a + b, 0) / cs.length;
  }
  if (out.tess !== null) out.tess = Math.round(out.tess);
  out.text = text;
  out.p = lastParse;
  out.sure = sure;
  return out;
}
// Préparation hors ligne : moteur et langue téléchargés une fois, gardés par le service worker
function prepareOffline() {
  const b = $('prepOff');
  b.disabled = true;
  $('prepMsg').textContent = 'Téléchargement du moteur de lecture (environ 7 Mo)...';
  // même choix que le worker de Tesseract : moteur le plus rapide que le téléphone sait exécuter
  const can = (bytes) => typeof WebAssembly === 'object' && WebAssembly.validate(new Uint8Array(bytes));
  const relaxed = can([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 15, 1, 13, 0, 65, 1, 253, 15, 65, 2, 253, 15,
    253, 128, 2, 11
  ]);
  const simd = can([
    0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11
  ]);
  const urls = [
    TESS.lib,
    TESS.worker,
    `${TESS.core}/tesseract-core-${relaxed ? 'relaxedsimd-' : simd ? 'simd-' : ''}lstm.wasm.js`,
    `${TESS.lang}/eng.traineddata.gz`
  ];
  Promise.all(
    urls.map((u) =>
      fetch(u).then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.blob();
      })
    )
  )
    .then(() => getWorker())
    .then(() => {
      $('prepMsg').textContent = 'Prêt : la lecture de photo fonctionne maintenant sans réseau sur ce téléphone.';
      flash(b, 'Prêt');
    })
    .catch(() => {
      $('prepMsg').textContent = 'Échec du téléchargement : réessayez avec du réseau.';
    })
    .then(() => {
      b.disabled = false;
    });
}

export function initReader() {
  $('prepOff').addEventListener('click', prepareOffline);
}
