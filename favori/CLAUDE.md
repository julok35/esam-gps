# Favori Pat'rouille

Source : `favori/patrouille.js`, lancée dans la page d'une fiche Pat'rouille (pas dans l'appli). Explications :
`docs/favori.md`.

- Après toute modification de la source : `npm run favori` (refait `js/share/favori-code.js`, à ne pas modifier à la
  main), puis `npm test`.
- L'adresse du favori reste sous 5 000 caractères (`FAVORI_MAX`, `js/share/favori.js`).
- Confidentialité, à tenir à chaque évolution (`test/favori.test.js` et `e2e/favori.js` le vérifient) : aucune requête
  ni stockage ; seule la carte est lue, jamais le reste de la fiche ; téléphones et e-mails masqués ; tout texte inséré
  par `textContent` ; le lien vers l'appli ne porte que les coordonnées, après le `#`, avec `rel="noreferrer"`.
