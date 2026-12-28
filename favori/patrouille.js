/* Favori « GPS ESAM » pour Pat'rouille : source lisible. Lancé sur une fiche intervention ouverte
   (patrouille.esam-secours.fr/inter/<numéro>), il liste dans un panneau les points de la carte de la fiche et le centre
   de ses zones, chacun avec sa description, un bouton pour copier ses coordonnées et un lien qui l'ouvre dans GPS ESAM.

   Confidentialité, vérifiée par test/favori.test.js et e2e/favori.js :
   - aucune requête réseau, aucun stockage, aucun fichier ; rien n'est modifié dans Pat'rouille ;
   - seule la carte est lue : ni l'appelant, ni son téléphone, ni le reste de la fiche ;
   - les téléphones et e-mails écrits dans une description sont masqués (un nom de personne, lui, reste visible) ;
   - le lien vers GPS ESAM ne porte que « lat,lon », après le # de l'adresse (jamais envoyé à un serveur), sans
     description, et ne dit pas à l'appli de quelle page il vient (rel="noreferrer") ;
   - tout disparaît à la fermeture du panneau.

   Ce fichier n'est pas chargé par l'appli : `npm run favori` en tire js/share/favori-code.js (version réduite), que la tuile
   « Favori Pat'rouille » transforme en adresse javascript:. L'adresse doit rester sous 5 000 caractères : au-delà, le
   champ « URL » d'un favori de Chrome sur Android la coupe au collage. */
(() => {
  const APPLI = 'APPLI_URL'; // remplacé par l'adresse de l'appli qui fournit le favori (js/share/favori.js)
  if (!/^patrouille\.esam-secours\.fr\/inter\/\d/.test(location.host + location.pathname)) {
    alert("Ouvrez d'abord une fiche intervention Pat'rouille.");
    return;
  }
  // `map` : la carte Leaflet de la fiche, variable globale de la page
  if (typeof map === 'undefined' || !map.eachLayer) {
    alert('Carte introuvable. Attendez la fin du chargement, puis relancez.');
    return;
  }

  // Texte brut d'un contenu HTML. DOMParser est inerte : il ne charge aucune image et n'exécute rien.
  const enTexte = (contenu) => {
    const d = new DOMParser().parseFromString(
      ((contenu && contenu.outerHTML) || contenu || '').toString().replace(/</g, ' <'),
      'text/html'
    );
    d.querySelectorAll('script,style,button,select').forEach((e) => e.remove());
    return d.body.textContent;
  };

  // Description d'un élément de la carte : bulle, étiquette, texte saisi sur la carte. Téléphones et e-mails masqués.
  const libelle = (couche, prefixe) => {
    const o = couche.options,
      p = (couche.feature && couche.feature.properties) || {},
      bulle = couche.getPopup && couche.getPopup(),
      etiquette = couche.getTooltip && couche.getTooltip(),
      saisie = couche._icon && couche._icon.querySelector('textarea'),
      vus = [];
    [
      prefixe,
      bulle && bulle.getContent(),
      etiquette && etiquette.getContent(),
      o.title,
      o.text,
      saisie ? saisie.value : couche._icon,
      p.text,
      p.name,
      p.title,
      p.description
    ].forEach((t) => {
      t = enTexte(t)
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\S+@\S+/g, '[e-mail masqué]')
        .replace(/(\+\d\d[\s.-]?(\(0\))?|\b0)\d([\s.-]?\d){8,11}(?![\d:])/g, '[tél. masqué]');
      if (t && !vus.includes(t)) vus.push(t);
    });
    return vus.join(' / ');
  };

  // Centre de gravité d'un contour ; dit s'il tombe hors de la zone (zone en creux)
  const centre = (contour) => {
    const o = contour[0],
      cotes = (f) => contour.forEach((a, i) => f(a, contour[(i + 1) % contour.length]));
    let aire = 0,
      x = 0,
      y = 0,
      dedans = false;
    cotes((a, b) => {
      const k = (a.lng - o.lng) * (b.lat - o.lat) - (b.lng - o.lng) * (a.lat - o.lat);
      aire += 3 * k;
      x += k * (a.lng + b.lng - 2 * o.lng);
      y += k * (a.lat + b.lat - 2 * o.lat);
    });
    x = o.lng + (aire && x / aire);
    y = o.lat + (aire && y / aire);
    cotes((a, b) => {
      if (a.lat > y !== b.lat > y && x < ((b.lng - a.lng) * (y - a.lat)) / (b.lat - a.lat) + a.lng) dedans = !dedans;
    });
    return { lat: y, lng: x, t: `Centre de la zone${dedans ? '' : ' (tombe hors de la zone)'}` };
  };

  // Une ligne par description différente, même à coordonnées identiques ; les vrais doublons sont fusionnés.
  const lieux = {},
    tout = [];
  let traces = 0,
    total = 0;
  const ajouter = (c, texte) => {
    const cle = `${c.lat.toFixed(6)}, ${c.lng.toFixed(6)}`,
      textes = (lieux[cle] = lieux[cle] || []);
    if (texte && !textes.includes(texte)) textes.push(texte);
  };
  map.eachLayer((couche) => {
    if (couche._pmTempLayer || couche.getContent) return; // poignées d'édition, bulles ouvertes
    if (couche.getLatLng) {
      // rayon en mètres : un cercle tracé (un marqueur rond, lui, a un rayon en pixels)
      const r = couche._mRadius;
      ajouter(couche.getLatLng(), libelle(couche, r && `Centre du cercle (rayon ${Math.round(r)} m)`));
    } else if (couche.getLatLngs) {
      const g = couche.getLatLngs();
      if (couche instanceof L.Polygon) {
        // un polygone : [contour, trous...] ; plusieurs : [[contour, trous...], ...]
        (g[0] && g[0][0] && g[0][0].length ? g : [g]).forEach((z) => {
          if (z[0] && z[0].length) {
            const c = centre(z[0]);
            ajouter(c, libelle(couche, c.t));
          }
        });
      } else traces++;
    }
  });

  // Panneau, isolé des styles de la page. Tout texte entre par textContent, jamais en HTML.
  const BOUTON =
    'box-sizing:border-box;font:700 15px system-ui;min-height:44px;padding:0 14px;border:2px solid #111;border-radius:6px;color:#111;';
  const creer = (parent, balise, style, texte) => {
    const e = document.createElement(balise);
    e.style.cssText = style;
    e.textContent = texte || '';
    parent.appendChild(e);
    return e;
  };
  const copieur = (parent, style, texte, valeur) => {
    const b = creer(parent, 'button', `${BOUTON}background:#FFD400;${style}`, texte);
    b.onclick = () => {
      navigator.clipboard.writeText(valeur).then(
        () => (b.textContent = 'Copié'),
        () => (b.textContent = 'Échec')
      );
      setTimeout(() => (b.textContent = texte), 1500);
    };
  };
  const ID = 'esam-points-gps',
    ancien = document.getElementById(ID);
  if (ancien) ancien.remove();
  const hote = creer(
    document.body,
    'div',
    'all:initial;position:fixed;z-index:2147483647;top:12px;right:12px;width:min(380px,calc(100vw - 24px))'
  );
  hote.id = ID;
  const boite = creer(
    hote.attachShadow({ mode: 'open' }),
    'div',
    'max-height:calc(100vh - 24px);overflow:auto;background:#fff;color:#111;border-radius:10px;box-shadow:0 6px 30px #0008;font:14px/1.4 system-ui'
  );
  const tete = creer(
    boite,
    'div',
    'position:sticky;top:0;background:#111;color:#fff;display:flex;align-items:center;padding:6px 6px 6px 14px;font-size:16px'
  );
  const titre = creer(tete, 'b', 'flex:1');
  creer(tete, 'button', 'font:22px system-ui;width:44px;height:44px;border:0;background:none;color:#fff', '×').onclick =
    () => hote.remove();

  Object.keys(lieux).forEach((cle) => {
    const textes = lieux[cle];
    (textes.length ? textes : ['']).forEach((texte, i) => {
      total++;
      tout.push(cle + (texte && ` - ${texte}`));
      const ligne = creer(boite, 'div', 'padding:10px 14px;border-bottom:1px solid #ddd;overflow-wrap:anywhere');
      creer(ligne, 'b', 'font-size:16px', cle);
      creer(ligne, 'div', '', texte || 'Sans description');
      if (textes.length > 1) creer(ligne, 'div', 'color:#666', `Même endroit : ${i + 1} sur ${textes.length}`);
      const actions = creer(ligne, 'div', 'display:flex;gap:8px;margin-top:8px');
      copieur(actions, '', 'Copier', cle);
      const lien = creer(
        actions,
        'a',
        `${BOUTON}flex:1;display:flex;align-items:center;justify-content:center;text-decoration:none`,
        'Ouvrir dans GPS ESAM'
      );
      lien.href = `${APPLI}#${cle.replace(' ', '')}`;
      lien.target = '_blank';
      lien.rel = 'noreferrer';
    });
  });
  titre.textContent = total ? `${total} position${total > 1 ? 's' : ''} GPS` : 'Aucun point sur cette carte';
  if (traces) creer(boite, 'div', 'padding:10px 14px', `Tracés non repris : ${traces}`);
  if (total > 1) copieur(boite, 'margin:10px 14px;width:calc(100% - 28px)', 'Tout copier', tout.join('\n'));
})();
