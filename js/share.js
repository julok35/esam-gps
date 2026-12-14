/* Partage du point : message, partage natif, WhatsApp, QR code, et ce qui a été transmis. */
import { $, f6, copy, state } from './util.js';
import { toDMM } from './parser.js';
import { placeText } from './place.js';
import { toGPX } from './track.js';
import { ignUrl } from './go.js';

let qrMode = 'app',
  gpxHow = '',
  sentFor = ''; // point (« lat,lon ») dont la transmission est affichée sous les boutons

function appUrl(c) {
  return `${location.origin + location.pathname}#${f6(c.lat)},${f6(c.lon)}`;
}
function mapsUrl(c) {
  return `https://www.google.com/maps/search/?api=1&query=${f6(c.lat)},${f6(c.lon)}`;
}
function message(c) {
  const p = placeText(c);
  return `Point ESAM\n${f6(c.lat)}, ${f6(c.lon)}\nDMM : ${toDMM(c.lat, true)} ${toDMM(c.lon, false)}${
    p ? `\n${p}` : ''
  }\nCarte : ${mapsUrl(c)}\nCartes IGN : ${ignUrl(c.lat, c.lon)}\nAppli GPS ESAM : ${appUrl(c)}`;
}

// Transmission faite : dite en clair sous les boutons et dans le résumé de la tuile repliée. Effacée dès qu'un autre
// point est affiché (drawQR, appelé à chaque point sûr affiché).
function hhmm() {
  return new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}
function keyOf(c) {
  return c ? `${f6(c.lat)},${f6(c.lon)}` : '';
}
function sent(how) {
  const c = state.current;
  if (!c) return;
  const t = hhmm();
  sentFor = keyOf(c);
  $('shareDone').textContent =
    how === 'wa'
      ? `${t} · WhatsApp ouvert avec le message : choisissez la conversation et envoyez.`
      : how === 'copied'
        ? `${t} · Message copié : collez-le dans la conversation.`
        : how === 'gpx'
          ? `${t} · ${gpxSaid(gpxHow)}.`
          : `${t} · Point partagé.`;
  $('shareDone').hidden = false;
  $('shareSum').textContent =
    how === 'wa' ? `WhatsApp ${t}` : how === 'copied' ? `copié ${t}` : how === 'gpx' ? `GPX ${t}` : `partagé ${t}`;
}
function unsent() {
  if (sentFor === keyOf(state.current)) return;
  sentFor = '';
  $('shareDone').hidden = true;
  $('shareDone').textContent = '';
  $('shareSum').textContent = '';
}

export function drawQR() {
  const current = state.current;
  unsent();
  if (!current || $('qrBox').hidden) return;
  const data =
    qrMode === 'app'
      ? appUrl(current)
      : qrMode === 'maps'
        ? mapsUrl(current)
        : `geo:${f6(current.lat)},${f6(current.lon)}`;
  if (typeof qrcode === 'undefined') {
    $('qrImg').innerHTML = '<p class="hint">QR indisponible (bibliothèque non chargée).</p>';
    return;
  }
  const q = qrcode(0, 'M');
  q.addData(data);
  q.make();
  $('qrImg').innerHTML = `<img alt="QR code du point" src="${q.createDataURL(8, 0)}">`;
  $('qrTxt').textContent =
    (qrMode === 'app'
      ? 'Ouvre cette appli sur le point. '
      : qrMode === 'maps'
        ? 'Ouvre Google Maps sur le point. '
        : 'Ouvre le point dans l’appli GPS du téléphone (lien « geo: », surtout Android). ') + data;
}

// Partage natif, sinon copie (btn affiche « Copié »). o.title : titre du partage (« Point ESAM » par défaut) ;
// o.done(how) : appelé une fois le texte parti, how = 'shared' (partage natif mené à son terme) ou 'copied'
export function shareText(text, btn, o) {
  const title = (o && o.title) || 'Point ESAM',
    done = (o && o.done) || function () {},
    copied = function () {
      copy(text, btn).then((ok) => {
        if (ok) done('copied');
      });
    };
  if (navigator.share)
    navigator.share({ title, text }).then(
      () => done('shared'),
      (e) => {
        if (e && e.name !== 'AbortError') copied();
      }
    );
  else copied();
}

// Fichier GPX (Whympr, applis de carte) : partage natif du fichier, sinon téléchargement. Un partage refusé par le
// téléphone (Chrome sur Android refuse les .gpx, certains navigateurs refusent tout fichier) bascule sur le
// téléchargement au lieu de ne rien faire. done(how) : 'shared', 'downloaded' ou 'cancel' (partage fermé).
// Whympr n'a ni lien direct ni lecture des liens geo: (vérifié sur Android) : le chemin le plus court reste le
// bouton « Ouvrir » du bandeau de téléchargement de Chrome, d'où gpxSaid.
export function shareFile(text, name, done) {
  const type = 'application/gpx+xml';
  let file = null,
    can = false;
  try {
    file = new File([text], name, { type });
    can = !!(navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
  } catch (e) {}
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    done('downloaded');
  };
  if (!can) {
    download();
    return;
  }
  navigator.share({ files: [file], title: name }).then(
    () => done('shared'),
    (e) => {
      if (e && e.name === 'AbortError') done('cancel');
      else download();
    }
  );
}
export function gpxSaid(how) {
  return how === 'shared'
    ? 'Fichier GPX partagé'
    : 'Fichier GPX téléchargé : touchez « Ouvrir » dans le bandeau de Chrome, choisissez Whympr (« Toujours » : la question ne revient plus), puis dans Whympr Importer et Enregistrer';
}

// onUse : appelé quand le point est partagé (pour l'historique)
export function initShare(onUse) {
  $('qrBtn').addEventListener('click', () => {
    $('qrBox').hidden = !$('qrBox').hidden;
    $('qrBtn').setAttribute('aria-expanded', String(!$('qrBox').hidden));
    drawQR();
  });
  document.querySelectorAll('[data-qr]').forEach((b) => {
    b.addEventListener('click', () => {
      qrMode = b.dataset.qr;
      document.querySelectorAll('[data-qr]').forEach((x) => {
        x.classList.toggle('on', x === b);
        x.setAttribute('aria-pressed', String(x === b));
      });
      drawQR();
    });
  });
  $('shareBtn').addEventListener('click', () => {
    const current = state.current;
    if (!current) return;
    onUse();
    shareText(message(current), $('shareBtn'), { done: sent });
  });
  // WhatsApp : message prêt à envoyer, l'utilisateur choisit le contact ou le groupe
  $('waBtn').addEventListener('click', () => {
    if (!state.current) return;
    onUse();
    window.open(`https://wa.me/?text=${encodeURIComponent(message(state.current))}`, '_blank', 'noopener');
    sent('wa');
  });
  // Fichier GPX du point seul (un waypoint) : à ouvrir dans Whympr
  $('gpxBtn').addEventListener('click', () => {
    const c = state.current;
    if (!c) return;
    onUse();
    const d = new Date(),
      z = (n) => String(n).padStart(2, '0'),
      when = `${z(d.getDate())}/${z(d.getMonth() + 1)} ${z(d.getHours())}:${z(d.getMinutes())}`,
      file = `point-esam-${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}.gpx`;
    shareFile(toGPX(`Point ESAM ${when}`, [{ lat: c.lat, lon: c.lon, t: d.getTime(), label: '' }]), file, (how) => {
      if (how === 'cancel') return;
      gpxHow = how;
      sent('gpx');
    });
  });
  $('copyMsg').addEventListener('click', () => {
    if (state.current) {
      onUse();
      copy(message(state.current), $('copyMsg')).then((ok) => {
        if (ok) sent('copied');
      });
    }
  });
}
