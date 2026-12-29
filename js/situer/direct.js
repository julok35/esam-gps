/* Écran Situer, caméra en direct : la personne cadre l'écran vidéo de la radiocommande, touche « Prendre », et plusieurs
   images sont prises à la suite ; les plus nettes partent à la lecture (relire.js). Caméra refusée, absente ou en panne :
   l'appareil photo du téléphone prend le relais, et il reste toujours à portée d'un bouton. La caméra s'arrête dès que
   la vue se ferme, que l'écran change ou que l'appli passe derrière ; les images ne vivent qu'en mémoire. */
import { $, say } from '../core/util.js';
import { grayOf, PHOTO_MAX } from '../photo/image.js';
import { sharpness } from '../photo/enhance.js';
import { TAKEN, EVERY, keepSharp } from './rafale-calc.js';

const WHO = { sec: 'Secouriste', ani: 'Animal' },
  // la plus haute définition que le téléphone accepte : il prend ce qu'il a de plus proche
  WISH = {
    audio: false,
    video: { facingMode: { ideal: 'environment' }, width: { ideal: 3840 }, height: { ideal: 2160 } }
  },
  STALL = 8000, // ms : caméra ouverte, mais aucune image
  FRAME = 1000, // ms : une image qui n'arrive pas n'arrête pas la prise
  ASK = 'Ouverture de la caméra. Si le téléphone le demande, autorisez-la.',
  AIM =
    '<b>Cadrez tout l’écran vidéo, de près.</b> <span class="live-turn">Tournez le téléphone comme la radiocommande.</span>',
  HOLD = '<b>Ne bougez plus.</b>',
  OTHER = 'Prenez la photo avec l’appareil photo du téléphone.',
  // erreur de getUserMedia -> ce qui se passe, en mots simples
  WHY = {
    NotAllowedError: 'Caméra non autorisée pour cette appli.',
    SecurityError: 'Caméra non autorisée pour cette appli.',
    NotFoundError: 'Aucune caméra trouvée.',
    NotReadableError: 'Caméra déjà prise par une autre appli.'
  },
  // pas la peine de redemander avant que l'appli soit rouverte
  FINAL = ['NotAllowedError', 'SecurityError', 'NotFoundError'];
let who = 'sec',
  my = 0, // ouverture en cours : une caméra autorisée trop tard est rendue aussitôt
  stream = null,
  timer = 0,
  shots = [], // images gardées : { cv : canevas, sharp }
  never = false, // refusée ou absente : l'appareil photo ordinaire s'ouvre directement
  onShots = () => {},
  onPhoto = () => {};

/** La caméra en direct peut-elle être essayée ? Non : navigateur ancien, page non sûre, ou refus déjà reçu. */
export function canLive() {
  return !never && !!navigator.mediaDevices?.getUserMedia && !!$('sitLive').showModal;
}
const free = (list) => list.forEach((x) => (x.cv.width = x.cv.height = 0));

function stop() {
  my++;
  clearTimeout(timer);
  for (const t of stream?.getTracks() || []) {
    t.onended = null;
    t.stop();
  }
  stream = null;
  $('sitLiveV').srcObject = null;
}
/** Referme la vue en direct et arrête la caméra. Sans effet si elle n'est pas ouverte. */
export function closeLive() {
  stop();
  free(shots);
  shots = [];
  if ($('sitLive').open) $('sitLive').close();
}
// Ce que montre la vue : 'ask' (caméra demandée), 'aim' (cadrer), 'hold' (prise en cours), 'fail' (caméra impossible)
function show(st, html) {
  $('sitLive').dataset.st = st;
  $('sitLiveM').innerHTML = html;
  $('sitLiveGo').disabled = st !== 'aim';
}
function fail(e) {
  stop();
  never = never || FINAL.includes(e?.name);
  const why = WHY[e?.name] || 'La caméra ne s’ouvre pas ici.';
  show('fail', `<b>${why}</b> ${OTHER}`);
  say(`${why} ${OTHER}`);
  $('sitLivePh').focus({ preventScroll: true });
}

/** Vue en direct pour le point w (canLive d'abord). */
export async function openLive(w) {
  closeLive();
  who = w;
  const id = my,
    v = $('sitLiveV');
  $('sitLiveT').textContent = WHO[w];
  show('ask', ASK);
  $('sitLive').showModal();
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia(WISH);
  } catch (e) {
    if (id === my) fail(e);
    return;
  }
  if (id !== my) {
    for (const t of s.getTracks()) t.stop();
    return;
  }
  stream = s;
  // caméra reprise par le téléphone ou une autre appli
  for (const t of s.getTracks()) t.onended = () => fail({ name: 'NotReadableError' });
  timer = setTimeout(fail, STALL);
  v.srcObject = s;
  v.play().catch(() => {});
}
// Première image reçue : on peut cadrer et prendre
function ready() {
  if (!stream || $('sitLive').dataset.st !== 'ask' || !$('sitLiveV').videoWidth) return;
  clearTimeout(timer);
  show('aim', AIM);
  $('sitLiveGo').focus({ preventScroll: true });
}

// ---------- Prise ----------
// Prochaine image de la vidéo, au plus tôt dans EVERY ms
const nextFrame = (v) =>
  new Promise((ok) => {
    setTimeout(() => {
      if (v.requestVideoFrameCallback) v.requestVideoFrameCallback(ok);
      else ok();
      setTimeout(ok, FRAME);
    }, EVERY);
  });
function grab(v) {
  const cv = document.createElement('canvas'),
    k = Math.min(1, PHOTO_MAX / Math.max(v.videoWidth, v.videoHeight));
  cv.width = Math.round(v.videoWidth * k);
  cv.height = Math.round(v.videoHeight * k);
  cv.getContext('2d').drawImage(v, 0, 0, cv.width, cv.height);
  const g = grayOf(cv, null, 800);
  return { cv, sharp: sharpness(g.g, g.w, g.h) };
}
async function shoot() {
  const id = my,
    v = $('sitLiveV'),
    t = Date.now(); // heure de la mesure : celle de la prise
  show('hold', HOLD);
  for (let i = 0; i < TAKEN; i++) {
    if (i) await nextFrame(v);
    if (id !== my) return;
    const x = grab(v),
      // téléphone tourné pendant la prise : les images d'avant n'ont plus la même forme
      same = shots.filter((s) => s.cv.width === x.cv.width && s.cv.height === x.cv.height),
      { list, out } = keepSharp(same, x);
    free([...shots.filter((s) => !same.includes(s)), ...out]);
    shots = list;
    $('sitLiveM').innerHTML = `${HOLD} Image ${i + 1} sur ${TAKEN}.`;
  }
  const list = shots.map((s) => s.cv);
  shots = [];
  closeLive();
  onShots(who, list, t);
}

const ACT = {
  close: closeLive,
  shoot: () => shoot().catch(fail),
  photo() {
    closeLive();
    onPhoto(who);
  }
};
/** o.shots(who, canevas de la plus nette à la moins nette, t) : images prises ; o.photo(who) : appareil photo du
 * téléphone demandé. */
export function initLive(o) {
  onShots = o.shots;
  onPhoto = o.photo;
  const d = $('sitLive');
  d.addEventListener('click', (e) => {
    const b = e.target.closest('[data-live]');
    if (b) ACT[b.dataset.live]();
  });
  // fermée par le téléphone (touche retour, Échap)
  d.addEventListener('close', () => {
    if (!d.open) closeLive();
  });
  for (const e of ['loadeddata', 'playing', 'resize']) $('sitLiveV').addEventListener(e, ready);
  // l'appli passe derrière, ou la page se ferme : la caméra ne reste pas allumée
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) closeLive();
  });
  window.addEventListener('pagehide', closeLive);
}
