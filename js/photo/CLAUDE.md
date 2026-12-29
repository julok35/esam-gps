# Lecture d'une photo

Règles propres à ce dossier ; le détail de la chaîne est dans `docs/architecture.md` (« Chemin des données »).

- Une photo, seule ou dans un lot, a une fiche (`shot.js`) et passe par les mêmes fonctions à chaque étape : `newShot`,
  `readShot` (chaîne de `pipeline.js`), `auto.openShot`, `app.showShot`, `fixShot`, `sendShot`. Le lot (`batch.js`)
  n'ajoute qu'une liste et une boucle. Toute évolution d'une étape se fait dans sa fonction, jamais dans un seul des
  deux parcours.
- Le point affiché est effacé dès qu'une lecture commence et chaque fois qu'elle ne donne rien : le point d'une photo
  précédente ne reste jamais à l'écran.
- Chaque étape de la chaîne rend deux textes : `msg`, en mots du terrain, et `det`, ses mesures techniques, montrées
  seulement sous « Détail ». La note de confiance est la seule valeur en pourcentage à l'écran.
- `ocr.js` garde la photo affichée, son cadre et son redressement (gestes des doigts : `gestures.js`). `image.js` :
  outils d'image sans état (fichier devenu canevas, rotation, perspective), les mêmes pour la photo affichée et pour
  la chaîne de lecture. `prep.js` : image préparée pour la lecture, zone lue montrée. `reader.js` lit (Tesseract, vote).
- La chaîne de lecture (`image.js`, `prep.js`, `reader.js`, `pipeline.js`, `shot.js`) n'importe pas `ocr.js` : une photo
  d'un lot se lit sans être affichée. `test/structure.test.js` le vérifie.
- Le traitement d'image (`enhance.js`, `skew.js`, `warp.js`, `zone.js`, `exif.js`) est sans DOM.
- Tesseract est dans `vendor/tesseract/` : dossier du moteur (`core-7`) nommé dans `reader.js` et `sw.js`, vérifié par
  `test/version.test.js`.
- Écran vidéo de la radiocommande (écran Situer) : `hud*.js`, `glyphs.js`, `strokes.js`. `hud-forms.js` et `hud-spots.js`
  tournent aussi dans un fil : sans DOM, et toute forme demandée à `glyphOf` doit être annoncée par `shapesFor`. Aucun
  seuil ne change sans `npm run essai` avant et après.
- Après une modification ici : `npm run e2e:parcours -- --only lot`, `--only sécurité`, `--only correction`.
