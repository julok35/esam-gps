/* Essai de lecture de l'écran vidéo de la radiocommande, partie exécutée dans la page (chargée par essai-photos.js) :
   lance la lecture de l'appli (js/situer/visee.js) sur une photo, abîmée au besoin, ou sur un écran dessiné
   (essai-ecrans.js). Rien ici ne connaît les valeurs justes d'une photo : la comparaison se fait dans essai-photos.js. */
import * as image from '../js/photo/image.js';
import * as pipeline from '../js/photo/pipeline.js';
import * as reader from '../js/photo/reader.js';
import { readVisee } from '../js/situer/visee.js';
import { dessine } from './essai-ecrans.js';

// Photo abîmée à la main ; « grande » : à la taille d'une photo de téléphone
function abime(img, quoi) {
  if (quoi === 'penchee') return image.rotateCanvas(img, 5);
  if (quoi === 'reduite') return image.rotateCanvas(img, 0, 0.75);
  if (quoi === 'grande') return image.rotateCanvas(img, 0, 3000 / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const g = c.getContext('2d'),
    flou = /^floue(\d*)$/.exec(quoi);
  if (flou) g.filter = `blur(${flou[1] || 1}px)`;
  g.drawImage(img, 0, 0);
  if (quoi === 'reflet') {
    const d = g.createLinearGradient(0, 0, c.width, c.height);
    d.addColorStop(0, 'rgba(255,255,255,0.5)');
    d.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = d;
    g.fillRect(0, 0, c.width, c.height);
  }
  return c;
}

// Lecture de l'appli, moteur chargé d'avance (son premier chargement ne compte pas). images : garde la photo droite et
// le morceau de chaque valeur, comme l'écran les montrera
async function lis(img, images) {
  await reader.getWorker(3);
  const etapes = [],
    t0 = performance.now(),
    r = await readVisee(img, { onStep: (e, etat, msg, det) => etapes.push({ e, etat, msg, det }) }),
    ms = performance.now() - t0,
    vues = {};
  if (images) {
    vues.photo = img.toDataURL('image/png');
    vues.droite = r.img.toDataURL('image/png');
    for (const [nom, v] of Object.entries(r.values)) {
      if (!v.box) continue;
      const c = document.createElement('canvas'),
        b = v.box,
        w = b.w * r.img.width,
        h = b.h * r.img.height;
      c.width = Math.max(1, w * 3);
      c.height = Math.max(1, h * 3);
      c.getContext('2d').drawImage(r.img, b.x * r.img.width, b.y * r.img.height, w, h, 0, 0, c.width, c.height);
      vues[nom] = c.toDataURL('image/png');
    }
  }
  // la photo droite (un canevas) reste dans la page
  return { ...r, img: null, taille: [img.width, img.height], etapes, ms, vues };
}

// Pour mémoire : la chaîne de l'écran Point (pipeline.readPhoto) sur la photo droite
async function lisChaine(droite) {
  const t0 = performance.now(),
    r = await pipeline.readPhoto(droite, { wi: 0 }),
    res = r.res,
    ms = performance.now() - t0;
  if (!res || res.none || !res.p.ok) return { point: null, zone: r.found, total: res ? res.total : 0, ms };
  const t = pipeline.trust(res).t;
  return {
    point: [res.p.best.lat, res.p.best.lon],
    n: res.p.agree ? res.p.agree.n : 0,
    total: res.total,
    pct: t.pct,
    fiable: t.level === 'ok',
    ms
  };
}

/** Une photo (adresse url). o : { abime, images, sens : quart de tour de la photo, pour lire aussi par la chaîne de
 * l'écran Point ; null : pas de chaîne }. */
export async function lisPhoto(url, o) {
  let img = await image.loadCanvas(await (await fetch(url)).blob());
  if (o.abime) img = abime(img, o.abime);
  const r = await lis(img, o.images);
  if (o.sens !== null) r.chaine = await lisChaine(o.sens ? image.rotateCanvas(img, o.sens) : img);
  return r;
}
/** Un écran dessiné : { ...lecture, vrai : ce qui a été dessiné }. */
export async function lisDessin(graine, images) {
  const d = await dessine(graine);
  return { ...(await lis(d.img, images)), vrai: d.vrai };
}
