/* Faux écrans vidéo de la radiocommande, dessinés puis abîmés (exécuté dans la page, voir essai-page.js) : fond de
   rocher, de forêt ou infrarouge, libellés aux places et aux formats relevés sur les vraies photos, valeurs tirées au
   hasard mais cohérentes entre elles, gouttes d'eau parfois. Ce sont des dessins : ils montrent ce qui casse la lecture (formats, valeurs, flou), pas ce qu'elle vaut
   sur le terrain. La police n'est jamais exactement celle des formes de l'appli : autre graisse, autre chasse. */
import { rotateCanvas, warpCanvas } from '../js/photo/image.js';

// Hasard rejouable (mulberry32)
export function hasard(graine) {
  let a = graine * 7919 + 13;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.de = (min, max) => min + (max - min) * r();
  r.ent = (min, max) => Math.floor(r.de(min, max + 1));
  r.ou = (...l) => l[Math.floor(r() * l.length)];
  r.si = (p) => r() < p;
  return r;
}

// ---------- Valeurs ----------
function valeurs(r) {
  const nacelle = r.si(0.15) ? r.ent(0, 9) : r.ent(10, 90),
    rng = Math.round(10 * Math.exp(r.de(Math.log(3), Math.log(1200)))) / 10,
    a = (nacelle * Math.PI) / 180,
    msl = r.si(0.25) ? (r.si(0.5) ? r.ent(120, 999) : r.ent(1200, 9990) / 10) : r.ent(1000, 3900),
    asl = Math.round((msl + rng * Math.sin(a)) * 10) / 10,
    dm = (d, chiffres) => {
      const m = r.ent(0, 59999);
      return { v: d + m / 60000, t: `${String(d).padStart(chiffres, '0')}°${(m / 1000).toFixed(3).padStart(6, '0')}'` };
    },
    lat = dm(r.ent(43, 47), 2),
    lon = dm(r.si(0.85) ? r.ent(4, 9) : r.ent(10, 13), 2),
    cap = r.si(0.35) ? r.ent(0, 99) : r.ent(100, 359);
  return {
    nacelle,
    rng,
    msl,
    asl,
    lat,
    lon,
    cap,
    plat: Math.round(rng * Math.cos(a)),
    hauteur: Math.max(0, Math.round((asl - r.de(Math.max(0, asl - 990), asl)) * 10) / 10),
    vitesse: r.si(0.6) ? 0 : r.ent(1, 150) / 10,
    signe: nacelle && r.si(0.85) ? '-' : ''
  };
}

// ---------- Dessin ----------
const L = 1456, // la vraie photo, droite : largeur, hauteur, milieu entre les deux nombres verts
  H = 820,
  MX = 863,
  MY = 715;
function fond(r, forme) {
  const c = document.createElement('canvas');
  c.width = L;
  c.height = H;
  const g = c.getContext('2d'),
    sorte = r.ou('foret', 'roche', 'infrarouge');
  g.fillStyle = sorte === 'foret' ? '#2c3420' : sorte === 'roche' ? '#4a4640' : '#a8a8a8';
  g.fillRect(0, 0, L, H);
  // blocs, feuillages : du plus gros au plus fin
  for (const [n, t] of [
    [60, 120],
    [500, 40],
    [4000, 11],
    [9000, 4]
  ])
    for (let i = 0; i < n * forme; i++) {
      const v = r.de(-1, 1),
        base = {
          foret: [60 + 50 * v, 85 + 60 * v, 40 + 35 * v],
          roche: [125 + 105 * v, 122 + 103 * v, 115 + 100 * v],
          infrarouge: [175 + 70 * v, 175 + 70 * v, 175 + 70 * v]
        }[sorte],
        ecart = sorte === 'infrarouge' ? 0 : 14;
      g.fillStyle = `rgba(${base.map((x) => Math.max(0, Math.round(x + r.de(-ecart, ecart)))).join(',')},${r.de(0.25, 0.9)})`;
      g.beginPath();
      g.ellipse(r.de(0, L), r.de(0, H), t * r.de(0.3, 1.2), t * r.de(0.3, 1), r.de(0, 3), 0, 7);
      g.fill();
    }
  return c;
}
function ecran(r, v, o) {
  const k = 1.6, // dessiné plus grand que la photo, réduit ensuite
    c = document.createElement('canvas');
  c.width = L * k;
  c.height = H * k;
  const g = c.getContext('2d'),
    graisse = r.ou(500, 600, 800, 900),
    // une fois sur six, une tout autre police, resserrée à la même largeur
    autre = o.autre,
    chasse = r.de(0.95, 1.08) * (autre ? 0.8 : 1),
    serre = r.de(0, 0.5),
    corps = 18 / 0.711;
  g.scale(k, k);
  g.drawImage(fond(r, 1), 0, 0);
  // texte clair, ombre sombre ; x : bord gauche, droit ou milieu ; y : milieu des chiffres, par rapport au milieu des nombres verts
  const ecrit = (t, x, y, cote, haut, couleur) => {
      const px = (haut / 18) * corps;
      g.save();
      g.translate(MX + x, MY + y + haut / 2);
      g.scale(chasse, 1);
      g.font = `${autre ? 700 : graisse} ${px}px ${autre ? "'Liberation Sans', Arial" : "'Roboto Condensed'"}`;
      g.letterSpacing = `${serre}px`;
      g.textAlign = cote;
      g.strokeStyle = 'rgba(30,30,30,0.7)';
      g.lineWidth = 0.13 * px;
      g.lineJoin = 'round';
      g.strokeText(t, 0, 0);
      g.fillStyle = couleur || '#f2f2f2';
      g.fillText(t, 0, 0);
      g.restore();
    },
    vert = '#19c866',
    droite = r.si(0.25) ? 490 : 0, // écran partagé : la croix et sa distance sont dans la moitié droite
    n1 = (x, sep) => x.toFixed(1).replace('.', sep);
  g.fillStyle = 'rgba(20,20,20,0.85)';
  g.fillRect(35, 645, 367, 175);
  g.beginPath();
  g.arc(MX + 5, MY, 112, 0, 7);
  g.fill();
  g.fillStyle = '#fff';
  g.beginPath();
  g.moveTo(MX + 5, MY - 16);
  g.lineTo(MX - 9, MY + 20);
  g.lineTo(MX + 19, MY + 20);
  g.fill();
  if (o.laser) {
    g.fillStyle = 'rgba(70,66,66,0.6)';
    g.fillRect(35, 490, 367, 100);
    ecrit(`MSL ${String(v.msl).replace('.', ',')} m`, -778, -188, 'left', 18);
    ecrit(`${v.lat.t} N, ${v.lon.t} E`, -778, -152, 'left', 18);
    ecrit(`RNG ${n1(v.rng, ',')} m`, droite + 34, -347, 'left', 18);
    ecrit(`${v.plat}m`, 112, -115, 'center', 19.5);
    g.strokeStyle = '#e02020';
    g.lineWidth = 3;
    g.strokeRect(MX + droite - 36, MY - 381, 30, 1);
    g.strokeRect(MX + droite - 6, MY - 411, 1, 30);
  }
  ecrit(`WS ${r.ent(0, 150) / 10}`, -313, -48, 'left', 18);
  ecrit(r.ou('↑', '↗', '↓', '←'), -211, -48, 'center', 20);
  ecrit(`${v.signe}${v.nacelle}°`, -142, -47, 'right', 18);
  ecrit(String(v.cap).padStart(3, '0'), 0, -145, 'center', 20, vert);
  // les deux autres distances sous la boussole : au décollage (jaune), à un repère (blanche)
  ecrit(`${r.ent(5, 990)}m`, 80, 120, 'center', 18, '#f0c000');
  if (r.si(0.3)) ecrit(`${r.ent(5, 990)}m`, -85, 116, 'center', 18);
  ecrit('0.0  VS', 312, -50, 'right', 17);
  ecrit(`${v.asl.toFixed(1).padStart(6, '0')} ASL`, 317, 50, 'right', 18);
  if (o.verts !== 'droit') {
    ecrit('SPD', -313, -10, 'left', 14, vert);
    ecrit(r.ou('km/h', 'm/s'), -313, 11, 'left', 14, vert);
    ecrit(n1(v.vitesse, ',').padStart(4, '0'), -166, 0, 'right', 38, vert);
  }
  if (o.verts !== 'gauche') {
    ecrit(n1(v.hauteur, ',').padStart(5, '0'), 265, 0, 'right', 38, vert);
    ecrit('ALT', 278, -12, 'left', 14, vert);
    ecrit('m', 292, 9, 'left', 14, vert);
  }
  return c;
}

// ---------- Photo de l'écran ----------
// Copie de img en w x h, avec un tracé libre avant ou après
function copie(img, w, h, filtre, apres) {
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.filter = filtre || 'none';
  g.drawImage(img, 0, 0, c.width, c.height);
  g.filter = 'none';
  if (apres) apres(g, c.width, c.height);
  return c;
}
/** Écran dessiné et photographié : { img, vrai : { laser, ecran, valeurs, turn, abime : description } }. */
export async function dessine(graine) {
  const r = hasard(graine),
    // un sur douze sans écran, un sur douze télémètre éteint, un sur dix avec un seul nombre vert
    sorte = graine % 12 === 7 ? 'sans écran' : graine % 12 === 11 ? 'laser éteint' : 'écran',
    verts = sorte === 'écran' && r.si(0.1) ? r.ou('gauche', 'droit') : 'deux',
    v = valeurs(r),
    // un sur trois est une mauvaise photo : très floue, petite, bruitée, délavée
    dur = graine % 3 === 0,
    autre = r.si(1 / 6);
  await document.fonts.load("700 40px 'Roboto Condensed'", '0123456789');
  let img = sorte === 'sans écran' ? fond(r, 1) : ecran(r, v, { laser: sorte !== 'laser éteint', verts, autre });
  // vue un peu de biais
  const j = (x) => x * r.de(0, 0.035),
    { width: w, height: h } = img;
  img = warpCanvas(
    img,
    [
      [j(w), j(h)],
      [w - j(w), j(h)],
      [w - j(w), h - j(h)],
      [j(w), h - j(h)]
    ],
    2400
  );
  const pente = r.de(-8, 8),
    tour = r.ou(0, 90, 180, 270),
    large = L * (dur ? r.de(0.55, 1) : r.de(0.75, 1.3)),
    flou = dur ? r.de(0.8, 2.2) : r.si(0.5) ? r.de(0.3, 1.1) : 0,
    reflet = dur ? r.de(0.3, 0.75) : r.si(0.6) ? r.de(0.15, 0.5) : 0,
    gouttes = r.si(0.25) ? r.ent(30, 250) : 0,
    bruit = dur ? r.de(5, 25) : r.de(0, 6),
    coupe = [0, 0, 0, 0].map(() => (r.si(0.3) ? r.de(0, 0.09) : 0)),
    ech = large / img.width;
  img = copie(img, large, img.height * ech, flou ? `blur(${flou}px)` : '', (g, W, HH) => {
    if (reflet) {
      const x = r.de(0, W),
        y = r.de(0, HH),
        d = g.createRadialGradient(x, y, 0, x, y, W * r.de(0.2, 0.6));
      d.addColorStop(0, `rgba(235,235,255,${reflet})`);
      d.addColorStop(1, 'rgba(235,235,255,0)');
      g.fillStyle = d;
      g.fillRect(0, 0, W, HH);
    }
    // gouttes d'eau sur l'écran : des ronds gris qui cachent ce qu'ils couvrent
    for (let i = 0; i < gouttes; i++) {
      const t = W * r.de(0.002, 0.014),
        x = r.de(0, W),
        y = r.de(0, HH),
        d = g.createRadialGradient(x, y, 0, x, y, t);
      d.addColorStop(0, `rgba(${[0, 0, 0].map(() => r.ent(90, 190)).join(',')},0.95)`);
      d.addColorStop(0.8, `rgba(${[0, 0, 0].map(() => r.ent(60, 170)).join(',')},0.95)`);
      d.addColorStop(1, 'rgba(40,40,40,0)');
      g.fillStyle = d;
      g.fillRect(x - t, y - t, 2 * t, 2 * t);
    }
    const p = g.getImageData(0, 0, W, HH);
    for (let i = 0; i < p.data.length; i += 4) {
      const n = (r() + r() - 1) * bruit;
      for (let c = 0; c < 3; c++) p.data[i + c] += n + (r() - 0.5) * bruit;
    }
    g.putImageData(p, 0, 0);
  });
  img = rotateCanvas(img, pente);
  // bords coupés, puis quart de tour et compression de l'appareil photo
  const cw = img.width * (1 - coupe[0] - coupe[1]),
    ch = img.height * (1 - coupe[2] - coupe[3]),
    cc = document.createElement('canvas');
  cc.width = Math.round(cw);
  cc.height = Math.round(ch);
  cc.getContext('2d').drawImage(img, -img.width * coupe[0], -img.height * coupe[2]);
  img = tour ? rotateCanvas(cc, tour) : cc;
  const blob = await new Promise((ok) => img.toBlob(ok, 'image/jpeg', r.de(0.6, 0.92)));
  img = copie(await createImageBitmap(blob), img.width, img.height);
  return {
    img,
    vrai: {
      sorte: dur && sorte === 'écran' ? 'écran, mauvaise photo' : sorte,
      verts,
      sens: (360 - tour) % 360,
      abime: `${autre ? 'autre police, ' : ''}penchée ${pente.toFixed(1)}°, tournée ${tour}°, largeur ${Math.round(large)}, flou ${flou.toFixed(1)}, reflet ${reflet.toFixed(2)}, bruit ${Math.round(bruit)}, ${gouttes} gouttes, bords coupés ${coupe.map((x) => Math.round(x * 100)).join('/')} %`,
      valeurs: {
        lat: v.lat.v,
        lon: v.lon.v,
        alt: v.msl,
        rng: v.rng,
        cap: v.cap,
        dist: v.plat,
        asl: v.asl,
        tilt: v.nacelle,
        height: v.hauteur
      }
    }
  };
}
