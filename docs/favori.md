# Favori Pat'rouille

L'appli ne peut pas lire une fiche de Pat'rouille : un navigateur interdit à un site de lire la page d'un autre, et passer par un relais ferait sortir la session et la fiche de Pat'rouille. La lecture se fait donc dans la page de la fiche, par un favori dont l'adresse est un script (`javascript:...`). L'appli ne fait que fournir ce favori (tuile « Favori Pat'rouille ») et recevoir le point choisi, par le même lien `#lat,lon` que le QR code « Appli ESAM ».

- Source : `favori/patrouille.js`. Après toute modification, `npm run favori` refait `js/share/favori-code.js` ; un test refuse une version réduite qui ne correspond plus à la source. Une mise à jour de terser peut changer la version réduite : relancer alors la commande.
- L'adresse du favori doit rester sous 5 000 caractères (`FAVORI_MAX`, vérifié par les tests) : au-delà, le champ « URL » d'un favori de Chrome sur Android la coupe au collage, et le favori ne se lance plus. Le texte collé doit finir par `})()`.
- Règles de confidentialité, à tenir à chaque évolution (`test/favori.test.js` et `e2e/favori.js` les vérifient) : aucune requête ni stockage ; seule la carte est lue (points, zones, leurs bulles et étiquettes), jamais le reste de la fiche ; téléphones et e-mails masqués dans les descriptions ; tout texte inséré par `textContent` ; le lien vers l'appli ne porte que les coordonnées, après le `#`, sans page d'origine (`rel="noreferrer"`).
- Le favori dépend de la page de Pat'rouille : une carte Leaflet dans la variable globale `map`. Si elle change, il affiche « Carte introuvable » ; adapter alors la source.
- Sur téléphone, un favori de ce type ne se lance que depuis la barre d'adresse (taper son nom, toucher la proposition marquée d'une étoile), pas depuis la liste des favoris.
- Une copie de l'appli servie à une autre adresse fournit un favori qui renvoie vers cette copie.
