/* Moteur de détection de coordonnées dans un texte bruité (lecture OCR, copier-coller, saisie).
   Sans DOM : testé sous Node (test/parser.test.js).

   Chemin d'un texte dans parse() :
   1. normalize : symboles unifiés (°, ', "), lettres mal lues par l'OCR remplacées par des chiffres (O -> 0, l -> 1...).
   2. tokenize : suite d'éléments (nombre avec son symbole éventuel, lettre d'hémisphère, mot). Un mot inconnu coupe
      la suite ; runs() en tire des « séquences » de nombres et d'hémisphères consécutifs.
   3. Fenêtres : dans chaque séquence, chaque sous-suite de 2 à 10 éléments est essayée (candidatesFromWindow).
      Elle est coupée en un groupe latitude et un groupe longitude, par les lettres d'hémisphère si elles sont là,
      sinon par splitNums (au milieu, ou au second symbole °), dans les deux ordres.
   4. interpretGroup : chaque groupe donne une ou plusieurs lectures (DD, DMM, DMS, NMEA, ou ° lu comme un 0), chacune
      avec une pénalité (PEN) et une explication pour l'utilisateur.
   5. build : chaque couple latitude / longitude devient un candidat noté (SCORE, voir plus bas).
      parseUTM ajoute en parallèle les candidats UTM.
   6. Le meilleur score l'emporte ; les candidats à moins d'un point et à plus de 50 m sont proposés comme
      autres lectures.

   À part : liens Google Maps remplacés par leur position avant l'analyse (gmaps.js), distance et zone d'intervention
   (geo.js), conversions DMM, DMS et UTM (formats.js).

   Le barème (SCORE, PEN) est empirique : il a été réglé sur les cas de test/parser.test.js (pièges de lecture
   rencontrés). Toute modification d'un poids doit être suivie de « npm test ».
*/
import { ALPES, FRANCE, inBox, inRegion, distM } from './geo.js';
import { utmToLatLon } from './formats.js';
import { mapsLinks } from './gmaps.js';

// ---------- Structures de données (JSDoc, lues par les éditeurs) ----------
/**
 * Élément du texte normalisé. s / e : positions de début et de fin dans le texte ; line : numéro de ligne.
 * num : raw (chiffres, point décimal), neg (signe -), sym (°, ' ou " collé derrière). hemi : v (N, S, E, W ou O).
 * @typedef {{ k: 'num'|'hemi'|'word', s: number, e: number, line: number,
 *             raw?: string, neg?: boolean, sym?: string, v?: string }} Token
 */
/**
 * Lecture d'un groupe de nombres pour un axe : valeur en degrés décimaux, format, pénalité (PEN),
 * explication de la correction supposée, nombre de symboles d'unité présents, nombre de décimales (DD).
 * @typedef {{ val: number, fmt: string, pen: number, fix?: string, syms: number, dec?: number }} Reading
 */
/**
 * Avertissement affiché sous le résultat.
 * @typedef {{ lvl?: 'warn', t: string }} Note
 */
/**
 * Position candidate. s / e : passage du texte normalisé d'où elle vient ; seg : ce passage, affiché « Lu : ».
 * hemi : lue avec ses lettres d'hémisphère ; lonFirst : écrite longitude d'abord, au format DJI (voir isDji).
 * @typedef {{ lat: number, lon: number, fmt: string, score: number, notes: Note[], s: number, e: number,
 *             hemi: boolean, lonFirst: boolean, seg?: string }} Candidate
 */
/**
 * Résultat de parse(). conf : 'check' dès qu'il y a un avertissement ou une autre lecture possible ;
 * norm : texte normalisé ; agree : ajouté par reader.js (« 5/8 » lectures concordantes) pour une photo.
 * reader.js modifie aussi best.notes et alts après le vote entre lectures.
 * short : le texte ne contient qu'un lien court Google Maps (maps.app.goo.gl), sans position ; place : il ne contient
 * qu'un lien Google Maps de lieu désigné par son nom, sans position (voir mapsPlace), la position est à chercher.
 * @typedef {{ ok: false, empty?: true, short?: true, place?: string, norm?: string }
 *         | { ok: true, best: Candidate, alts: Candidate[], conf: 'ok'|'check', norm: string, agree?: string }} ParseResult
 */

// Barème des candidats (build, parseUTM, parse). Ordres de grandeur à garder en tête :
// une lecture parfaite dans les Alpes avec hémisphères et symboles vaut environ 3 + 3 + 1 + 4 = 11 ;
// une lecture douteuse (pénalités cumulées de 3 à 5) doit pouvoir perdre face à une lecture propre,
// mais la position géographique (jusqu'à 4) doit rester capable de départager deux lectures également propres.
const SCORE = {
  hemi: 3, // lettres N / S / E / O présentes : l'axe de chaque valeur est certain
  sym: 0.75, // par symbole d'unité (°, ', ") présent : la structure DMM / DMS est confirmée...
  symMax: 4, // ... compté au plus 4 fois (3 points), pour ne pas écraser le reste
  sameFmt: 1, // latitude et longitude dans le même format : cohérent avec un même écran
  alpes: 4, // dans les Alpes : zone d'intervention habituelle
  france: 2, // ailleurs en France métropolitaine : plausible
  swapped: 1.5, // retiré si latitude et longitude sont lues dans l'ordre inverse (sans hémisphère pour le dire)
  unusedNum: 1.2, // retiré par nombre de la séquence laissé de côté : préférer la lecture qui explique tout le texte
  utm: 6, // base d'un candidat UTM : son motif (zone, bande, 6-7 chiffres, 7 chiffres) est très peu ambigu
  djiDec: 7, // décimales à partir desquelles une longitude écrite d'abord est le format DJI (voir isDji)
  altGap: 1, // une autre lecture à moins de 1 point du meilleur est proposée à l'utilisateur...
  altDist: 50 // ... si elle est à plus de 50 m de celui-ci et des autres propositions
};

// Pénalités des lectures d'un groupe (interpretGroup) : plus la correction supposée est hasardeuse, plus elle coûte
const PEN = {
  ddShort: 1.5, // DD à 1 ou 2 décimales : position à 1 km près au mieux
  ddInt: 5, // degrés entiers seuls : presque sûrement une valeur tronquée, à n'utiliser qu'en dernier recours
  nmea: 1, // degrés et minutes collés (4512.345) : format réel de certains GPS, ° simplement absent
  degAsZero: 3, // 45012.345 lu comme 45°12.345 : le 0 est un ° mal lu par l'OCR, correction plus risquée
  dmmFix: 0.5 // DMM : par symbole mal lu ou minutes à moins de 3 décimales
};

/**
 * Texte unifié pour l'analyse : guillemets et symboles de degré ramenés à ' " °, erreurs courantes de l'OCR corrigées.
 * @param {string} t
 * @returns {string}
 */
export function normalize(t) {
  t = t.normalize('NFKC');
  t = t.replace(/[′’‘´`ʹʼ]/g, "'");
  t = t.replace(/[″“”ʺ]/g, '"');
  t = t.replace(/''/g, '"');
  t = t.replace(/[º˚ᵒ⁰°]/g, '°');
  t = t.replace(/\bdeg(r[eé]s?)?\b/gi, '°');
  t = t.replace(/(\d)\s*\*/g, '$1°');
  t = t.replace(/(^|[^A-Za-z0-9.,])[oO]{1,2}(?=\d)/g, (m, p) => p + m.slice(p.length).replace(/[oO]/g, '0'));
  // o / O collé entre un nombre de 1 à 3 chiffres et des minutes : symbole degré mal lu
  t = t.replace(/(^|[^\d.,])(\d{1,3})[oO](?=\s?\d{1,2}(?:[.,][\dOo]|\s*'|\s+\d))/g, '$1$2°');
  // O / o / l / I / | collés à des chiffres : chiffres mal lus (plusieurs passes : un remplacement peut en rendre possible un autre juste à côté)
  for (let i = 0; i < 3; i++) {
    t = t.replace(/(\d)[oO](?=[\d.,°'"])/g, '$10').replace(/([\d.,])[oO](?=\d)/g, '$10');
    t = t.replace(/(\d)[lI|](?=[\d.,])/g, '$11').replace(/([\d.,])[lI|](?=\d)/g, '$11');
  }
  return t;
}

// Tokenisation : nombres, symboles d'unité, lettres d'hémisphère, mots (coupent les séquences).
// Mots-clés (lat, lon, gps...) et ponctuation neutre ignorés. Retourne des Token, symboles déjà rattachés aux nombres.
function tokenize(t) {
  // si le texte contient un point décimal, une virgule entre chiffres sépare deux valeurs (45.1,6.2) ;
  // sinon c'est une virgule décimale (45,1 6,2)
  const dotDecimal = /\d\.\d/.test(t);
  const toks = [];
  const re = /(-?)(\d+(?:[.,]\d+)?)|([°'"])|([A-Za-zÀ-ÿ]+)|(\S)/g;
  let m;
  while ((m = re.exec(t))) {
    const s = m.index,
      e = re.lastIndex;
    if (m[2] !== undefined) {
      let raw = m[2];
      if (raw.indexOf(',') >= 0) {
        if (dotDecimal) {
          // virgule = séparateur : couper
          const parts = raw.split(',');
          toks.push({ k: 'num', raw: parts[0], neg: !!m[1], s, e: s + m[1].length + parts[0].length });
          re.lastIndex = s + m[1].length + parts[0].length + 1;
          continue;
        }
        raw = raw.replace(',', '.');
      }
      toks.push({ k: 'num', raw, neg: !!m[1], s, e });
    } else if (m[3]) {
      toks.push({ k: 'sym', v: m[3], s, e });
    } else if (m[4]) {
      const w = m[4];
      if (/^[NSEWO]$/i.test(w)) toks.push({ k: 'hemi', v: w.toUpperCase(), s, e });
      else if (/^(nord|north)$/i.test(w)) toks.push({ k: 'hemi', v: 'N', s, e });
      else if (/^(sud|south)$/i.test(w)) toks.push({ k: 'hemi', v: 'S', s, e });
      else if (/^(est|east)$/i.test(w)) toks.push({ k: 'hemi', v: 'E', s, e });
      else if (/^(ouest|west)$/i.test(w)) toks.push({ k: 'hemi', v: 'W', s, e });
      else if (
        /^(lat|latitude|lon|lng|long|longitude|position|pos|gps|coord|coordonn[ée]es?|wgs|wgs84|point)$/i.test(w)
      )
        continue;
      else toks.push({ k: 'word', s, e });
    } else {
      const c = m[5];
      if (/[,;/\s:()[\]=@&?#+_|!.~*-]/.test(c)) continue; // séparateurs neutres
      toks.push({ k: 'word', s, e });
    }
  }
  // numéro de ligne de chaque élément (une valeur sur la ligne suivante ne prolonge pas un groupe)
  const nl = [];
  let q = -1;
  while ((q = t.indexOf('\n', q + 1)) >= 0) nl.push(q);
  toks.forEach((x) => {
    let L = 0;
    while (L < nl.length && nl[L] < x.s) L++;
    x.line = L;
  });
  // rattacher les symboles aux nombres
  for (let i = 0; i < toks.length; i++) {
    if (toks[i].k === 'sym' && i > 0 && toks[i - 1].k === 'num' && !toks[i - 1].sym) {
      toks[i - 1].sym = toks[i].v;
      toks[i - 1].e = toks[i].e;
      toks[i].k = 'drop';
    }
  }
  return toks.filter((x) => x.k !== 'drop' && x.k !== 'sym');
}

// Séquences d'éléments consécutifs sans mot inconnu entre eux : seules ces séquences peuvent former une position
function runs(toks) {
  const out = [];
  let cur = [];
  toks.forEach((t) => {
    if (t.k === 'word') {
      if (cur.length) out.push(cur);
      cur = [];
    } else cur.push(t);
  });
  if (cur.length) out.push(cur);
  return out;
}

function isInt(raw) {
  return raw.indexOf('.') < 0;
}

// Lectures possibles (Reading[]) d'un groupe de 1 à 3 nombres pour un axe (max : 90 pour la latitude, 180 pour la longitude)
function interpretGroup(nums, max) {
  const c = [],
    n = nums.length;
  const v = nums.map((x) => parseFloat(x.raw));
  const syms = nums.map((x) => x.sym || '');
  if (n === 1) {
    // un seul nombre : DD (45.123456), NMEA (4507.4074) ou DMM dont le ° est lu comme un 0 (45007.4074 pour 45°07.4074)
    const raw = nums[0].raw,
      ip = raw.split('.')[0],
      fr = raw.indexOf('.') >= 0 ? `.${raw.split('.')[1]}` : '';
    if (Math.abs(v[0]) <= max && syms[0] !== "'" && syms[0] !== '"') {
      const dec = fr.length - 1;
      if (dec >= 3) c.push({ val: v[0], fmt: 'DD', pen: 0, dec });
      else if (dec >= 1)
        c.push({
          val: v[0],
          fmt: 'DD',
          pen: PEN.ddShort,
          fix: `seulement ${dec} décimale(s), position imprécise`
        });
      else
        c.push({
          val: v[0],
          fmt: 'DD',
          pen: PEN.ddInt,
          fix: 'degrés entiers sans minutes, valeur probablement tronquée'
        });
    }
    if (ip.length >= 3 && !syms[0]) {
      const d = parseInt(ip.slice(0, -2), 10),
        mn = parseFloat(ip.slice(-2) + fr);
      if (d <= max && mn < 60)
        c.push({ val: d + mn / 60, fmt: 'NMEA', pen: PEN.nmea, fix: 'degrés et minutes collés (symbole ° absent ?)' });
    }
    if (ip.length >= 4 && ip.charAt(ip.length - 3) === '0') {
      const d2 = parseInt(ip.slice(0, -3), 10),
        mn2 = parseFloat(ip.slice(-2) + fr);
      if (d2 <= max && mn2 < 60)
        c.push({ val: d2 + mn2 / 60, fmt: 'DMM', pen: PEN.degAsZero, fix: 'symbole ° probablement lu comme un 0' });
    }
  } else if (n === 2) {
    // deux nombres : degrés entiers et minutes décimales (DMM)
    if (isInt(nums[0].raw) && v[0] <= max && v[1] < 60) {
      const fixes = [];
      let pn = 0;
      const md = nums[1].raw.indexOf('.') >= 0 ? nums[1].raw.split('.')[1].length : 0;
      if (syms[0] === "'") {
        fixes.push('symbole ° lu comme une apostrophe');
        pn += PEN.dmmFix;
      }
      // ° suivi de minutes décimales puis " : apostrophe lue comme guillemets, sans ambiguïté
      if (syms[1] === '"' && !(syms[0] === '\u00B0' && md >= 3)) {
        fixes.push('symbole des minutes lu comme des guillemets');
        pn += PEN.dmmFix;
      }
      if (md < 3) {
        fixes.push(`minutes à ${md} décimale(s) seulement, chiffre manquant ?`);
        pn += PEN.dmmFix;
      }
      c.push({ val: v[0] + v[1] / 60, fmt: 'DMM', pen: pn, fix: fixes.join(', ') || undefined });
    }
  } else if (n === 3) {
    // trois nombres : degrés, minutes entières, secondes (DMS)
    if (isInt(nums[0].raw) && isInt(nums[1].raw) && v[0] <= max && v[1] < 60 && v[2] < 60)
      c.push({ val: v[0] + v[1] / 60 + v[2] / 3600, fmt: 'DMS', pen: 0 });
  }
  c.forEach((x) => {
    if (nums[0].neg) x.val = -x.val;
    x.syms = syms.join('').length;
  });
  return c;
}

// Suite de nombres sans hémisphère : indices où la couper en deux groupes (au second °, et au milieu si pair)
function splitNums(nums) {
  const res = [],
    degIdx = [];
  nums.forEach((x, i) => {
    if (x.sym === '°') degIdx.push(i);
  });
  if (degIdx.length === 2 && degIdx[0] === 0) res.push(degIdx[1]);
  if (nums.length % 2 === 0 && nums.length <= 6) res.push(nums.length / 2);
  return res.filter((v, i, a) => v > 0 && v < nums.length && a.indexOf(v) === i);
}

// Candidats d'une fenêtre win (sous-suite d'une séquence). prev / next : éléments qui l'encadrent dans la séquence.
// Avec hémisphères : exactement deux, tous deux devant (N 45 E 6) ou tous deux derrière (45 N 6 E) leurs nombres ;
// une fenêtre qui couperait un groupe en deux sur la même ligne est refusée. Sans hémisphère : splitNums, puis
// les deux ordres (lat, lon) et (lon, lat), le second pénalisé.
function candidatesFromWindow(win, prev, next) {
  const hemis = win.filter((t) => t.k === 'hemi');
  const nums = win.filter((t) => t.k === 'num');
  if (nums.length < 2 || nums.length > 6) return [];
  const pairs = []; // [{a:{nums,hemi}, b:{nums,hemi}}]
  if (hemis.length === 2) {
    const prefix = win[0].k === 'hemi',
      suffix = win[win.length - 1].k === 'hemi';
    const groups = [];
    let cur = null;
    if (prefix) {
      if (next && next.k === 'num' && next.line === win[win.length - 1].line) return [];
      win.forEach((t) => {
        if (t.k === 'hemi') {
          cur = { hemi: t.v, nums: [] };
          groups.push(cur);
        } else cur.nums.push(t);
      });
    } else if (suffix) {
      if (prev && prev.k === 'num' && prev.line === win[0].line) return [];
      cur = { nums: [] };
      win.forEach((t) => {
        if (t.k === 'hemi') {
          cur.hemi = t.v;
          groups.push(cur);
          cur = { nums: [] };
        } else cur.nums.push(t);
      });
      if (cur.nums.length) return [];
    } else return [];
    if (groups.length === 2 && groups[0].nums.length && groups[1].nums.length)
      pairs.push({ a: groups[0], b: groups[1], hemi: true });
  } else if (hemis.length === 0) {
    splitNums(nums).forEach((k) => {
      pairs.push({ a: { nums: nums.slice(0, k) }, b: { nums: nums.slice(k) }, hemi: false });
    });
  } else return [];

  const out = [];
  pairs.forEach((p) => {
    let latG, lonG;
    if (p.hemi) {
      const axA = /[NS]/.test(p.a.hemi) ? 'lat' : 'lon',
        axB = /[NS]/.test(p.b.hemi) ? 'lat' : 'lon';
      if (axA === axB) return;
      latG = axA === 'lat' ? p.a : p.b;
      lonG = axA === 'lat' ? p.b : p.a;
    } else {
      latG = p.a;
      lonG = p.b;
    }
    const tryOrder = function (L, G, sw) {
      interpretGroup(L.nums, 90).forEach((la) => {
        interpretGroup(G.nums, 180).forEach((lo) => {
          let lat = la.val,
            lon = lo.val;
          if (L.hemi === 'S') lat = -Math.abs(lat);
          if (G.hemi === 'W' || G.hemi === 'O') lon = -Math.abs(lon);
          out.push(build(lat, lon, la, lo, p.hemi, sw, win));
        });
      });
    };
    tryOrder(latG, lonG, false);
    if (!p.hemi) tryOrder(lonG, latG, true);
  });
  return out;
}

// Format DJI (fiche d'un repère : « 5.618990807,45.225886233 ») : longitude puis latitude, en degrés décimaux à
// 9 décimales. Écrit par une machine, toujours dans cet ordre : le remettre dans l'ordre n'est pas un doute. Aucune
// confusion possible dans la zone d'intervention : une latitude y dépasse toujours 41, une longitude jamais 17.
// Avec moins de décimales, le texte a pu être tapé à la main : l'inversion reste à vérifier.
function isDji(lat, lon, la, lo) {
  return la.dec >= SCORE.djiDec && lo.dec >= SCORE.djiDec && inRegion(lat, lon);
}

// Candidate noté à partir des lectures la (latitude) et lo (longitude). Barème : SCORE et PEN, en tête du fichier.
function build(lat, lon, la, lo, hemi, swapped, win) {
  let score = 0;
  const notes = [],
    lonFirst = swapped && isDji(lat, lon, la, lo);
  if (hemi) score += SCORE.hemi;
  score += Math.min(SCORE.symMax, la.syms + lo.syms) * SCORE.sym;
  if (la.fmt === lo.fmt) score += SCORE.sameFmt;
  score -= la.pen + lo.pen;
  if (inBox(ALPES, lat, lon)) score += SCORE.alpes;
  else if (inBox(FRANCE, lat, lon)) score += SCORE.france;
  else notes.push({ lvl: 'warn', t: 'Position hors de France métropolitaine : vérifier la lecture.' });
  if (swapped && !lonFirst) {
    score -= SCORE.swapped;
    notes.push({ lvl: 'warn', t: "Latitude et longitude saisies dans l'ordre inverse : remises dans l'ordre." });
  }
  if (la.fix) notes.push({ lvl: 'warn', t: `Latitude : ${la.fix} (vérifier sur la photo).` });
  if (lo.fix) notes.push({ lvl: 'warn', t: `Longitude : ${lo.fix} (vérifier sur la photo).` });
  if (lon < 0 && hemi)
    notes.push({ lvl: 'warn', t: "Longitude Ouest : inhabituel dans les Alpes. Un « O » lu à la place d'un 0 ?" });
  if (la.fmt !== lo.fmt)
    notes.push({ lvl: 'warn', t: 'Latitude et longitude lues dans deux formats différents : vérifier sur la photo.' });
  const fmt = la.fmt === lo.fmt ? la.fmt : `${la.fmt} / ${lo.fmt}`;
  return {
    lat,
    lon,
    fmt,
    score,
    notes,
    s: win[0].s,
    e: win[win.length - 1].e,
    hemi,
    lonFirst
  };
}

// ---------- UTM ----------
// Candidats UTM : « 32T 274729 5009234 », avec ou sans E / N / m entre les valeurs
function parseUTM(t) {
  const re =
    /(?:^|[^\dA-Za-z])(\d{1,2})\s?([C-HJ-NP-X])(?![A-Za-z])\s*(?:E\s*:?\s*)?(\d{6,7})(?:[.,]\d+)?\s*(?:m\b\s*)?(?:E\b\s*)?(?:N\s*:?\s*)?(\d{7})(?:[.,]\d+)?/g;
  let m;
  const out = [];
  while ((m = re.exec(t))) {
    const zone = +m[1];
    if (zone < 1 || zone > 60) continue;
    const ll = utmToLatLon(zone, m[2].toUpperCase(), +m[3], +m[4]);
    if (Math.abs(ll.lat) > 84) continue;
    const notes = [];
    let score = SCORE.utm;
    if (inBox(ALPES, ll.lat, ll.lon)) score += SCORE.alpes;
    else if (inBox(FRANCE, ll.lat, ll.lon)) score += SCORE.france;
    else notes.push({ lvl: 'warn', t: 'Position hors de France métropolitaine : vérifier la zone UTM.' });
    const off = m[0].search(/\d/);
    out.push({
      lat: ll.lat,
      lon: ll.lon,
      fmt: `UTM ${zone}${m[2].toUpperCase()}`,
      score,
      notes,
      s: m.index + off,
      e: m.index + m[0].length,
      hemi: true
    });
  }
  return out;
}

/**
 * Position la plus probable dans un texte, avec les autres lectures plausibles.
 * @param {string} text
 * @returns {ParseResult}
 */
export function parse(text) {
  if (!text || !text.trim()) return { ok: false, empty: true };
  const links = mapsLinks(text);
  const t = normalize(links.text);
  let cands = parseUTM(t);
  runs(tokenize(t)).forEach((run) => {
    for (let i = 0; i < run.length; i++)
      for (let j = i + 1; j < run.length && j < i + 10; j++) {
        const win = run.slice(i, j + 1);
        candidatesFromWindow(win, run[i - 1], run[j + 1]).forEach((c) => {
          const unused = run.filter((x) => x.k === 'num').length - win.filter((x) => x.k === 'num').length;
          c.score -= unused * SCORE.unusedNum;
          cands.push(c);
        });
      }
  });
  cands = cands.filter((c) => Math.abs(c.lat) <= 90 && Math.abs(c.lon) <= 180 && !(c.lat === 0 && c.lon === 0));
  if (!cands.length)
    return links.short
      ? { ok: false, short: true, norm: t }
      : links.place
        ? { ok: false, place: links.place, norm: t }
        : { ok: false, norm: t };
  cands.sort((a, b) => b.score - a.score);
  const best = cands[0];
  const alts = [];
  cands.slice(1).forEach((c) => {
    if (
      c.score >= best.score - SCORE.altGap &&
      distM(best, c) > SCORE.altDist &&
      alts.every((a) => distM(a, c) > SCORE.altDist)
    )
      alts.push(c);
  });
  best.seg = t.slice(best.s, best.e).replace(/\s+/g, ' ').trim();
  alts.forEach((a) => {
    a.seg = t.slice(a.s, a.e).replace(/\s+/g, ' ').trim();
  });
  const conf = best.notes.some((n) => n.lvl === 'warn') || alts.length ? 'check' : 'ok';
  return { ok: true, best, alts: alts.slice(0, 2), conf, norm: t };
}
