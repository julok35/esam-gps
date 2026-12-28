/* Favori « GPS ESAM » pour Pat'rouille : la tuile qui le fournit. Le favori (source : favori/patrouille.js) se lance
   sur une fiche intervention de Pat'rouille et liste les points de sa carte ; il renvoie ici par un lien « #lat,lon ». */
import { $, copy } from '../core/util.js';
import { CODE } from './favori-code.js';

// Au-delà, le champ « URL » d'un favori de Chrome sur Android coupe l'adresse au collage
export const FAVORI_MAX = 5000;

// Adresse javascript: du favori, qui renverra vers l'appli servie à l'adresse `app`. Sont encodés les caractères qu'un
// navigateur transforme ou refuse dans une adresse ; le navigateur les décode avant d'exécuter le script.
export function favoriUrl(app) {
  return `javascript:${CODE.replace('APPLI_URL', app).replace(/[%#\s"<>`\\^|\u0080-\uffff]/g, encodeURIComponent)}`;
}

export function initFavori() {
  const url = favoriUrl(location.origin + location.pathname),
    lien = $('favLink'),
    msg = $('favMsg');
  // glissé dans la barre de favoris, jamais ouvert ici (la page refuse d'ailleurs tout script en ligne)
  lien.href = url;
  lien.addEventListener('click', (e) => {
    e.preventDefault();
    msg.hidden = false;
    msg.textContent = 'Ce bouton ne se touche pas : faites-le glisser dans la barre de favoris du navigateur.';
  });
  $('favCopy').addEventListener('click', () => {
    copy(url, $('favCopy')).then((done) => {
      msg.hidden = false;
      msg.textContent = done
        ? 'Script copié : collez-le à la place de l’adresse du favori. Le texte collé doit finir par })()'
        : 'Copie refusée par le navigateur : installez le favori depuis un ordinateur.';
    });
  });
}
