/* Écran vidéo de la radiocommande dans une photo, partie calcul (sans DOM, testée sous Node) : repères verts, sens et
   inclinaison, place de chaque valeur par rapport à eux, format des valeurs, texte lu vers valeur.

   Repérage. Les deux gros nombres verts, de part et d'autre de la boussole (vitesse à gauche, hauteur à droite), se
   voient de loin et ne se lisent que dans le bon sens : ils donnent le sens de la photo, son inclinaison, l'échelle.
   Chaque autre valeur est cherchée par son libellé dans une fenêtre large placée par rapport à eux ; le contour de
   l'écran ne sert pas. Un seul nombre vert visible : l'autre est supposé à la distance habituelle, et le cadre n'est
   retenu que si un libellé se trouve à sa place (hud-find.js).

   Repère « droit » : la photo tournée de angle degrés autour de son centre (image.rotateCanvas), en pixels. */

// ---------- Géométrie ----------
const RAD = Math.PI / 180;
/** Taille de la photo w x h une fois tournée de deg degrés (comme image.rotDimsOf). */
export function turnedSize(w, h, deg) {
  const c = Math.abs(Math.cos(deg * RAD)),
    s = Math.abs(Math.sin(deg * RAD));
  return { w: w * c + h * s, h: w * s + h * c };
}
/** Point { x, y } d'une image w x h, retrouvé dans cette image tournée de deg degrés autour de son centre. */
export function turnPoint(p, w, h, deg) {
  const c = Math.cos(deg * RAD),
    s = Math.sin(deg * RAD),
    r = turnedSize(w, h, deg),
    x = p.x - w / 2,
    y = p.y - h / 2;
  return { x: x * c - y * s + r.w / 2, y: x * s + y * c + r.h / 2 };
}

/** Point p du repère droit d'une photo w x h tournée de from degrés, dans celui de la même photo tournée de to. */
export function turnPlace(p, w, h, from, to) {
  const a = turnedSize(w, h, from),
    b = turnedSize(w, h, to),
    c = Math.cos((to - from) * RAD),
    s = Math.sin((to - from) * RAD),
    x = p.x - a.w / 2,
    y = p.y - a.h / 2;
  return { x: x * c - y * s + b.w / 2, y: x * s + y * c + b.h / 2 };
}

// ---------- Repères verts ----------
/**
 * Nombres possibles parmi des taches (strokes.blobs) : taches de même hauteur, sur une même ligne, serrées.
 * Retour : [{ x, w, h : hauteur des chiffres, cx, cy, tilt : pente de la ligne en degrés, mesurée sur ses chiffres }]
 */
export function groups(list) {
  const out = [];
  // une tache peut réunir plusieurs chiffres collés par le flou ; plus plate, ce n'est pas un chiffre
  for (const t of list.filter((t) => t.h > 9 && t.h > t.w / 4.4).sort((p, q) => p.x - q.x)) {
    const cy = t.y + t.h / 2,
      g = out.find(
        (u) => Math.abs(u.h - t.h) < 0.3 * u.h && t.x - (u.x + u.w) < 0.6 * u.h && Math.abs(cy - u.cy) < 0.35 * u.h
      );
    if (!g) out.push({ x: t.x, w: t.w, h: t.h, cy, parts: [t] });
    else {
      g.w = Math.max(g.x + g.w, t.x + t.w) - g.x;
      g.h = Math.max(g.h, t.h);
      g.cy = cy;
      g.parts.push(t);
    }
  }
  return out
    .filter((g) => g.w > 1.2 * g.h && g.w < 4.5 * g.h)
    .map((g) => {
      const P = g.parts.map((t) => ({ x: t.x + t.w / 2, y: t.y + t.h / 2 })),
        mx = P.reduce((s, p) => s + p.x, 0) / P.length,
        cy = P.reduce((s, p) => s + p.y, 0) / P.length,
        sxx = P.reduce((s, p) => s + (p.x - mx) ** 2, 0),
        sxy = P.reduce((s, p) => s + (p.x - mx) * (p.y - cy), 0);
      return { x: g.x, w: g.w, h: g.h, cx: g.x + g.w / 2, cy, tilt: sxx ? Math.atan(sxy / sxx) / RAD : 0 };
    });
}
// Écart entre les milieux des deux nombres verts, en hauteurs de chiffre : 10 sur la photo de référence (421 px pour 42)
const REACH = 10,
  REACH_MIN = 7,
  REACH_MAX = 14,
  TILT_MAX = 15; // degrés : au-delà, la photo est à reprendre droite

/**
 * Cadres possibles pour les taches list d'une photo w x h, dans ses quatre sens. Retour : { pairs, singles }, chaque
 * cadre { turn, angle, h : hauteur des gros chiffres, mid : milieu entre les deux nombres, span : leur écart,
 * speed, height : { x, y, w } (milieu et largeur du nombre) ou null }, dans le repère droit, les plus gros d'abord.
 * Un nombre seul donne deux cadres : pris pour la vitesse, puis pour la hauteur.
 */
export function frames(list, w, h) {
  const pairs = [],
    singles = [];
  for (const turn of [0, 90, 180, 270]) {
    const T = turnedSize(w, h, turn),
      G = groups(
        list.map((b) => {
          const p = turnPoint({ x: b.x + b.w / 2, y: b.y + b.h / 2 }, w, h, turn),
            [bw, bh] = turn % 180 ? [b.h, b.w] : [b.w, b.h];
          return { x: p.x - bw / 2, y: p.y - bh / 2, w: bw, h: bh };
        })
      ),
      place = (g, tilt) => ({ ...turnPoint({ x: g.cx, y: g.cy }, T.w, T.h, -tilt), w: g.w });
    for (const a of G)
      for (const b of G) {
        const u = Math.max(a.h, b.h),
          dx = b.cx - a.cx,
          tilt = Math.atan2(b.cy - a.cy, dx) / RAD;
        if (dx < REACH_MIN * u || dx > REACH_MAX * u || Math.abs(a.h - b.h) > 0.3 * u || Math.abs(tilt) > TILT_MAX)
          continue;
        const speed = place(a, tilt),
          height = place(b, tilt);
        pairs.push({
          turn,
          angle: turn - tilt,
          h: (a.h + b.h) / 2,
          mid: { x: (speed.x + height.x) / 2, y: speed.y },
          span: height.x - speed.x,
          speed,
          height
        });
      }
    for (const g of G) {
      if (Math.abs(g.tilt) > TILT_MAX) continue;
      const p = place(g, g.tilt),
        span = REACH * g.h,
        common = { turn, angle: turn - g.tilt, h: g.h, span };
      singles.push(
        { ...common, mid: { x: p.x + span / 2, y: p.y }, speed: p, height: null },
        { ...common, mid: { x: p.x - span / 2, y: p.y }, speed: null, height: p }
      );
    }
  }
  const big = (p, q) => q.h - p.h;
  return { pairs: pairs.sort(big), singles: singles.sort(big) };
}

/** Cadre f recalé sur les chiffres lus : speed, height : { x, w } lus, ou null. */
export function onDigits(f, speed, height) {
  const at = (g, l) => g && { ...g, x: l.x, w: l.w },
    s = at(f.speed, speed),
    h = at(f.height, height),
    span = s && h ? h.x - s.x : f.span;
  return { ...f, speed: s, height: h, span, mid: { x: s ? s.x + span / 2 : h.x - span / 2, y: f.mid.y } };
}

// ---------- Place et format des valeurs ----------
// Petits chiffres (blancs) : 0,42 fois la hauteur des gros, que le halo grandit parfois ; 0,0425 fois l'écart entre les
// deux nombres verts, plus sûr une fois le cadre recalé (0,041 à 0,043 sur sept photos). LINE : interligne, même unité
export const SMALL = 0.42,
  SMALL_SPAN = 0.0425,
  LINE = 0.083;
/**
 * Où chercher chaque valeur, et sous quel format (glyphs.parseFormat). win : [gauche, droite, haut, bas], origine au
 * milieu des deux nombres verts, unité : leur écart ; relevée sur douze photos, volontairement large. near : plus juste,
 * une fois le cadre recalé (refit), pour laisser moins de fond à prendre pour des chiffres. usual : places habituelles,
 * essayées avant toute la fenêtre. mark : libellé cherché ; reach : place à lire de part et d'autre du libellé (hauteurs
 * de petit chiffre) ; sans libellé, la valeur se cherche par son format seul. green : chiffres verts.
 * Un chiffre impossible n'est pas dans le format : minutes sous 60, cap sous 400.
 * pos : la première ligne admet « E », pour ne pas prendre la longitude pour une latitude (valuesOf l'écarte).
 */
export const FIELDS = {
  rng: {
    win: [-1.75, 1.5, -1.45, -0.3],
    // plein écran, puis moitié droite d'un écran partagé
    usual: [
      [-0.08, 0.6, -1.12, -0.62],
      [1, 1.75, -1.12, -0.62]
    ],
    mark: 'RNG',
    reach: [0.6, 8.5],
    format: 'RNG ##?#?#?[.,]# m'
  },
  alt: {
    win: [-2.35, -1.1, -0.72, -0.08],
    near: [-1.92, -1.4, -0.52, -0.375],
    mark: 'MSL',
    reach: [0.6, 7],
    format: 'MSL ##?#?#?[.,]?#? m'
  },
  pos: { win: [-2.35, -1.1, -0.72, -0.08], format: "##°[012345]#[.,]###' [NE], ##?°[012345]#[.,]###' [EW]" },
  asl: {
    win: [0.38, 0.97, -0.07, 0.24],
    near: [0.42, 0.85, 0.05, 0.19],
    mark: 'ASL',
    reach: [6.5, 0.8],
    format: '####[.,]# ASL'
  },
  dist: { win: [0.08, 0.48, -0.44, -0.16], near: [0.1, 0.47, -0.345, -0.2], format: '##?#?#? m' },
  tilt: { win: [-0.62, -0.22, -0.21, 0], near: [-0.54, -0.27, -0.18, -0.06], format: '-?##?°' },
  cap: { win: [-0.16, 0.16, -0.47, -0.25], near: [-0.11, 0.14, -0.41, -0.285], format: '[0123]##', green: true },
  height: { win: null, format: '#?###[.,]#', green: true },
  speed: { win: null, format: '##[.,]#', green: true }
};
/**
 * Fenêtre d'un champ dans le cadre f, en pixels du repère droit : { x, y, w, h }. loose : élargie (cadre supposé) ;
 * win : place à prendre au lieu de celle du champ.
 */
export function windowOf(field, f, loose, win) {
  const F = FIELDS[field],
    [x0, x1, y0, y1] = win || (f.fixed && F.near) || F.win,
    m = loose ? 0.1 : 0;
  return {
    x: f.mid.x + (x0 - m) * f.span,
    y: f.mid.y + (y0 - m) * f.span,
    w: (x1 - x0 + 2 * m) * f.span,
    h: (y1 - y0 + 2 * m) * f.span
  };
}

// Bout de chaque ligne à libellé, du côté où le libellé la tient en place (0 : gauche, 1 : droite), mêmes unités que win
const ANCHORS = { alt: [0, -1.815, -0.443], asl: [1, 0.745, 0.119] };
/**
 * Cadre f recalé sur les libellés trouvés (photo prise de biais, ou un seul nombre vert). places : { alt, asl }
 * ({ x0, x1, y } ou null) ; w, h : taille de la photo. Meilleure similitude (échelle, rotation, place) entre les places
 * habituelles et celles trouvées. Retour : un cadre de même forme (fixed : recalé sur deux libellés, ou sur un seul et
 * les deux nombres verts), ou f sans libellé.
 */
export function refit(f, places, w, h) {
  const pts = [];
  if (f.speed) pts.push({ n: [-0.5, 0], p: [f.speed.x, f.speed.y] });
  if (f.height) pts.push({ n: [0.5, 0], p: [f.height.x, f.height.y] });
  for (const [k, [end, x, y]] of Object.entries(ANCHORS))
    if (places[k]) pts.push({ n: [x, y], p: [end ? places[k].x1 : places[k].x0, places[k].y] });
  const marks = Object.keys(ANCHORS).filter((k) => places[k]).length;
  if (!marks) return f;
  const avg = (key, i) => pts.reduce((s, q) => s + q[key][i], 0) / pts.length,
    [nx, ny, px, py] = [avg('n', 0), avg('n', 1), avg('p', 0), avg('p', 1)];
  let re = 0,
    im = 0,
    e = 0;
  for (const { n, p } of pts) {
    const [a, b, c, d] = [n[0] - nx, n[1] - ny, p[0] - px, p[1] - py];
    re += a * c + b * d;
    im += a * d - b * c;
    e += a * a + b * b;
  }
  re /= e;
  im /= e;
  const rot = Math.atan2(im, re) / RAD,
    move = (q) => ({ ...q, ...turnPlace(q, w, h, f.angle, f.angle - rot) });
  return {
    ...f,
    fixed: marks + (f.speed && f.height ? 1 : 0) > 1,
    loose: f.loose && marks < 2,
    angle: f.angle - rot,
    span: Math.hypot(re, im),
    mid: move({ x: px - re * nx + im * ny, y: py - im * nx - re * ny }),
    speed: f.speed && move(f.speed),
    height: f.height && move(f.height)
  };
}

// ---------- Images suivantes d'une même visée ----------
// Au-delà, ce n'est plus la même prise de vue : rotation (degrés), changement de taille
const TURN_MAX = 6,
  ZOOM_MAX = 1.1;
/**
 * Cadre f et places d'une première image, ramenés sur une autre prise juste après, de même taille (w x h) : le téléphone
 * a un peu bougé. pts : [{ from, to }], mêmes repères (nombres verts) dans l'une et l'autre, dans le repère droit de f ;
 * un seul : déplacement sans rotation. Retour : { f, places }, dans le repère droit de la nouvelle image, ou null si le
 * mouvement est trop grand, ou sans repère.
 */
export function follow(f, places, pts, w, h) {
  if (!pts.length) return null;
  const avg = (k, c) => pts.reduce((s, p) => s + p[k][c], 0) / pts.length,
    [ax, ay, bx, by] = [avg('from', 'x'), avg('from', 'y'), avg('to', 'x'), avg('to', 'y')];
  let re = 1,
    im = 0;
  if (pts.length > 1) {
    let e = 0;
    re = 0;
    for (const { from, to } of pts) {
      const [a, b, c, d] = [from.x - ax, from.y - ay, to.x - bx, to.y - by];
      re += a * c + b * d;
      im += a * d - b * c;
      e += a * a + b * b;
    }
    re /= e;
    im /= e;
  }
  const zoom = Math.hypot(re, im),
    rot = Math.atan2(im, re) / RAD,
    angle = f.angle - rot;
  if (Math.abs(rot) > TURN_MAX || zoom > ZOOM_MAX || zoom < 1 / ZOOM_MAX) return null;
  const move = (x, y) =>
      turnPlace({ x: bx + re * (x - ax) - im * (y - ay), y: by + im * (x - ax) + re * (y - ay) }, w, h, f.angle, angle),
    spot = (q) => q && { ...q, ...move(q.x, q.y), ...(q.w && { w: q.w * zoom }) },
    line = (p) => {
      if (!p) return null;
      const m = move((p.x0 + p.x1) / 2, p.y),
        r = ((p.x1 - p.x0) * zoom) / 2;
      return { ...p, x0: m.x - r, x1: m.x + r, y: m.y, hs: p.hs * zoom };
    };
  return {
    f: {
      ...f,
      angle,
      h: f.h * zoom,
      span: f.span * zoom,
      mid: spot(f.mid),
      speed: spot(f.speed),
      height: spot(f.height)
    },
    places: Object.fromEntries(Object.entries(places).map(([k, p]) => [k, line(p)]))
  };
}

// ---------- Texte lu ----------
const DMM = (d, m, k, l) => `${d}°${m}.${k}'${l}`;
/**
 * Valeurs d'une ligne lue par les formes (glyphs.readLine) : [{ field, text, chars }], text sans libellé ni unité. Les
 * coordonnées donnent deux valeurs, 'lat' et 'lon', chacune avec ses caractères : l'une peut être nette sans l'autre.
 */
export function valuesOf(field, chars) {
  if (field === 'pos') {
    const cut = chars.findIndex((c) => 'NE'.includes(c.c)) + 1,
      txt = (l) => l.map((c) => c.c).join(''),
      one = (name, l, end) => {
        const m = /^(\d+)°(\d\d)[.,](\d{3})'(\w)$/.exec(txt(l));
        return m && end.includes(m[4]) ? [{ field: name, text: DMM(m[1], m[2], m[3], m[4]), chars: l, rest: [] }] : [];
      };
    return cut ? [...one('lat', chars.slice(0, cut), 'N'), ...one('lon', chars.slice(cut + 1), 'EW')] : [];
  }
  const own = chars.filter((c) => /[\d.,-]/.test(c.c));
  return [
    {
      field,
      text: own
        .map((c) => c.c)
        .join('')
        .replace(',', '.'),
      chars: own,
      rest: chars.filter((c) => !own.includes(c))
    }
  ];
}
// Texte rendu par Tesseract -> valeurs. Rien n'est rattrapé : un format qui ne va pas ne donne rien
const LOOSE = {
  rng: /R?NG[\s.]{0,2}(\d{1,4}\s?[.,]\s?\d)[\s.]{0,2}m/i,
  alt: /M[S5]L[\s.:-]{0,2}(\d{1,4}(?:[.,]\d)?)[\s.-]{0,2}m/i,
  asl: /(?:^|\s)[^\w\s]?(\d{4}\s?[.,:]\s?\d)[\s.:]{0,2}A[S5]L/i,
  dist: /^\W{0,3}(\d{1,4})\s?m\W{0,3}$/,
  tilt: /^[^\w+—-]{0,3}[-+—]?(\d{1,2})[°"*'’]\W{0,3}$/,
  cap: /^\W{0,2}(\d{3})\W{0,2}$/,
  height: /^\W{0,2}(\d{3,4}[.,]\d)\W{0,2}$/
};
/** Texte de Tesseract pour un champ : [{ field, text }], comme valuesOf. */
export function looseValues(field, text) {
  const t = text.trim().replace(/\s+/g, ' ');
  if (field === 'pos') {
    const m = [...t.matchAll(/(\d{1,2})\s?[°"*º'’]\s?(\d\d)\s?[.,]\s?(\d{3})\s?['’"`*]?\s?([NEW])/g)];
    return m
      .filter((x) => x[4] !== 'N' || x[1].length === 2)
      .map((x) => ({ field: x[4] === 'N' ? 'lat' : 'lon', text: DMM(x[1], x[2], x[3], x[4]) }));
  }
  const m = LOOSE[field].exec(t);
  return m ? [{ field, text: m[1].replace(/\s/g, '').replace(/[,:]/, '.') }] : [];
}
