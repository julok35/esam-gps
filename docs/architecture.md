# Architecture

Site statique sans build, servi tel quel par GitHub Pages : des modules ES dans `js/`, une page (`index.html`), une
feuille de styles (`app.css`), un service worker (`sw.js`). L'index des modules, avec ce que chacun exporte, est dans
[`js/CLAUDE.md`](../js/CLAUDE.md) (fabriqué par `npm run index`).

## Rangement de js/

- Un dossier par domaine : `core/` (socle), `photo/`, `point/`, `drone/`, `situer/`, `map/`, `track/`, `share/`. `js/app.js`, le
  point d'entrée, relie les écrans entre eux ; ce qui n'appartient qu'à un écran va dans le module de cet écran.
- Un calcul ne touche pas à la page : il vit dans un module sans DOM, testé sous Node (`*-calc.js` quand l'écran du même
  nom existe : `track-calc.js` et `track.js`, `los-calc.js` et `los.js`...). Le module de l'écran ne garde que l'affichage,
  les réglages et l'enregistrement sur le téléphone.
- Un module importe vers le socle, jamais l'inverse : `core/` n'importe aucun autre dossier ; un module `*-calc.js`
  n'importe pas son écran.
- Aucun module ne dépasse 600 lignes : au-delà, il est à découper par rôle avant d'y ajouter une fonction (`test/structure.test.js` le refuse).

## Hors de js/

| Fichier                                                 | Rôle                                                                                                                                                                                                                                                                                                    |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `index.html`, `app.css`                                 | Page et styles                                                                                                                                                                                                                                                                                          |
| `relais/worker.js`                                      | Relais des liens courts Google Maps : Cloudflare Worker à installer à part (voir [relais.md](relais.md))                                                                                                                                                                                                |
| `favori/patrouille.js`                                  | Source lisible du favori, lancée dans la page d'une fiche Pat'rouille (elle n'est pas chargée par l'appli)                                                                                                                                                                                              |
| `favori/build.js`                                       | Fabrique `js/share/favori-code.js` à partir de la source (terser, outil de développement)                                                                                                                                                                                                               |
| `sw.js`                                                 | Service worker : appli hors ligne, moteur de lecture et tuiles en cache                                                                                                                                                                                                                                 |
| `test/`                                                 | Tests Node (`node --test`), dont une vraie photo d'écran Garmin en niveaux de gris                                                                                                                                                                                                                      |
| `e2e/`                                                  | Scénario de bout en bout dans un navigateur (Playwright, hors dépôt) : photo seule et lot de photos, étape par étape (`parcours.js`) ; favori Pat'rouille sur une fausse fiche (`favori.js`)                                                                                                            |
| `eslint.config.js`, `.prettierrc.json`, `.editorconfig` | Règles de qualité et de mise en forme                                                                                                                                                                                                                                                                   |
| `vendor/`                                               | Leaflet 1.9.4, MapLibre GL JS 5.24.2 (version « csp », sans code évalué), qrcode-generator 1.4.4, tesseract.js 7.0.0 (bibliothèque, worker, moteur WebAssembly et langue), polices (licence OFL ; Montserrat et Roboto Condensed sont variables, de 100 à 900, déclarées comme telles dans `fonts.css`) |
| `outils/`                                               | Outils de développement : index des modules (`index.js`), compte rendu court des tests (`rapport-tests.js`)                                                                                                                                                                                             |

Le moteur WebAssembly de Tesseract (`vendor/tesseract/core-7`, tesseract.js-core 7.0.0) et la langue (`vendor/tesseract/lang`, @tesseract.js-data/eng 1.0.0, modèle `4.0.0_best_int`) sont hébergés avec l'appli : aucun code ni donnée ne vient d'un autre site. Ces 7 Mo ne sont téléchargés qu'au premier usage ou par le bouton « Préparer la lecture de photo sans réseau », puis gardés par le service worker d'une version de l'appli à l'autre. Pour changer de version de Tesseract : remplacer les fichiers, renommer le dossier du moteur (`core-7`) dans `js/photo/reader.js` et `sw.js`, puis vérifier les lectures sur de vraies photos.

## Chemin des données

```
Saisie / collage ──────────────────────────────────────────────────────┐
                                                                       ▼
Photo(s) ─► pipeline.js, la même chaîne pour une photo seule (auto.js l'affiche étape par étape) et pour un lot (batch.js) :
                   1. redressement  warp.findQuad (bords de l'écran) ─► image.warpCanvas ; skew.skewAngle ─► image.rotateCanvas
                   2. contraste     enhance.autoParams (plage de gris, flou)
                   3. zone          reader.findZone : vues successives de la photo (entière, fond égalisé, écran recadré)
                                    lues par Tesseract ─► zone.coordZone ; zone mal lue : cadre élargi aux lignes voisines
                   4. lecture       reader.readFound : jusqu'à 11 lectures du cadre (dont 3 au fond égalisé) ─► parse() sur
                                    chacune ─► vote (votes, firm) ; sans accord net : second essai, cadre élargi
                   5. confiance     trust.confidence (concordance, confiance du moteur, avertissements)
                                                                       │
                                                                       ▼
              parser.parse(texte) : normalize ─► tokenize ─► fenêtres ─► lectures notées (SCORE, PEN)
                               │                                        ─► meilleur candidat + autres lectures
                               ▼
              app.js render() ─► trust.trusted ? ─► state.current ─► map.js (carte, distance, suivi), place.js,
                               │   non : rien n'est partagé           compass.js, share.js, history.js, track.js
                               ▲
              fix.js (molettes) : texte corrigé ─► parse() à nouveau, point vérifié à la main
```

- `js/app.js` garde la lecture en cours et décide de ce qui est montré (`render`) ; la tuile du point est dessinée par `js/point/point.js`, à partir des calculs de `js/point/point-calc.js` (format de la source, avertissements, autres formats), avec `goblock.js` (AirOps, itinéraire), `intrack.js` (place dans le suivi) et `lookup.js` (lien court, lieu désigné par son nom).
- `js/core/parser.js` est le cœur : son en-tête décrit l'algorithme, le barème des candidats (`SCORE`, `PEN`) et les structures de données (`Candidate`, `ParseResult`). À côté de lui : `gmaps.js` (liens Google Maps remplacés par leur position avant l'analyse), `geo.js` (distance, cap, zone d'intervention), `formats.js` (conversions DMM, DMS, UTM).
- Une photo, seule ou dans un lot, a une fiche (`js/photo/shot.js`) et passe par les mêmes fonctions à chaque étape : `newShot` (date : EXIF, sinon fichier), `readShot` (chaîne de `pipeline.js`), `auto.openShot` (photo affichée telle que lue), `app.showShot` (point de l'animal, ou `clearPoint` si rien n'est lu), `fixShot` (correction, confirmation), `sendShot` (suivi). Le lot n'ajoute qu'une liste et une boucle. Toute évolution d'une étape se fait dans sa fonction, jamais dans un seul des deux parcours.
- Le point affiché est effacé dès qu'une lecture commence et chaque fois qu'elle ne donne rien : le point d'une photo précédente ne reste jamais à l'écran.
- Au suivi, le point d'une photo porte la clé de sa photo (`track-calc.placePoint`) : une correction le remplace sur place, une relecture ne le double pas. Sans clé (texte saisi), un même signalement (moins de 3 m, même minute) n'est pas ajouté deux fois. Tant que la question du démarrage (continuer le suivi déjà sur le téléphone ou repartir de zéro) attend sa réponse, rien n'entre au suivi : les points sûrs lus entre-temps y sont versés une fois la réponse donnée.
- Chaque étape de la chaîne rend deux textes : `msg`, en mots du terrain (ce qui a été fait, ce qu'il reste à faire), et `det`, ses mesures techniques, montrées seulement sous « Détail ». La note de confiance est la seule valeur en pourcentage à l'écran ; `trust.why` en donne les raisons en clair, la plus grave d'abord.
- Un résultat de `parse()` porte en plus `trust` ({ pct, level, why }, calculé par `auto.js` après une photo, par `app.js` pour un texte saisi), `ocr` (vient d'une photo), `verified` (vérifié à la main) et `byHand` (`'fix'` : corrigé aux molettes, `'confirm'` : confirmé). `trust.trusted()` décide de ce qui peut être transmis. La confirmation marque une copie de la lecture : la lecture d'origine reste douteuse, ce qui permet d'annuler la vérification.
- Un point repris du suivi ou d'un repère (`app.usePoint`) passe par le même affichage qu'un point lu : `parse()` de ses coordonnées, `verified`, et `from` ({ lat, lon, t, key, mark }), qui dit d'où il vient. `from` disparaît dès que le texte est modifié ou qu'une photo est affichée.
- `state` (`js/core/util.js`) est le seul état partagé : point affiché et position du téléphone. Après un changement, `updateMap()` met à jour la carte, le dénivelé et la boussole.
- L'écran Situer ne passe pas par `parse()` ni par `state.current` : ses deux mesures, tapées au pavé (`js/situer/saisie.js`, règles dans `saisie-calc.js`) ou lues sur une photo (`relire.js`, règles dans `relire-calc.js`), forment une fiche gardée sur le téléphone (clé `esam-gps-situer`, nettoyée par `readStore`). `announce()` (`js/situer/situer-calc.js`) y est la seule porte vers le résultat et la phrase radio, comme `trusted()` pour les points : sans son accord, `situer.js` n'affiche que ce qui manque. Pour un point lu sur photo (`photo` : distance laser, altitude du drone, nacelle, lectures douteuses), `js/situer/visee-calc.js` ajoute ses contrôles à ceux de `checks` : recoupement des valeurs d'une visée, place du drone donnée par les deux visées, comparaison à la photo (`eye`) de ce qui n'est pas confirmé ; des valeurs qui ne se recoupent pas (`triangle`) ferment la porte. `readStore` garde ces valeurs et les nettoie : un point photo sans distance laser est à refaire, jamais pris pour un point tapé. `relire.js` enchaîne lecture (`openFile`), relecture (`openReading`, qui reçoit un résultat de `readVisee` d'où qu'il vienne) et comparaison d'un point déjà dans la fiche (`openAgain`) ; les morceaux de photo y restent en mémoire, jamais dans le stockage. Les molettes sont celles de l'écran Point (`js/core/wheels.js`). La photo de l'écran vidéo est lue par `readVisee()` (`js/situer/visee.js`, seule entrée) : repères verts et place des valeurs (`js/photo/hud-find.js`, `hud.js`), lectures par les formes de la police et par Tesseract (`hud-read.js`, `glyphs.js`, `strokes.js`), vote (`visee-calc.js`).
- Les bibliothèques de `vendor/` (Leaflet, qrcode, Tesseract ; MapLibre au premier passage en 3D) sont chargées en scripts classiques et utilisées comme variables globales (`L`, `qrcode`, `Tesseract`).

## Écrans

Écrans (`js/core/nav.js`, `.pager` et `.scr` dans `app.css`) : `main` est une rangée de sept sections `#scr-<nom>` d'une largeur d'écran chacune, que le navigateur fait défiler à crans (`scroll-snap`) ; le glissement du doigt est donc le sien, sans code. La page elle-même ne défile pas : bandeau en haut, écrans au milieu (chacun défile en hauteur pour lui), barre en bas. `nav.js` tient la barre à jour pendant le glissement, mène à un écran (`goScreen`, et tout élément `data-nav="<nom>"`), et calcule les pastilles d'après les tuiles affichées. Un `scrollIntoView` vers une tuile d'un autre écran y mène aussi. Ajouter un écran : une section, un onglet, son nom dans `SCREENS` (un test vérifie que les trois concordent). Les pictogrammes des boutons sont des symboles d'une planche en tête d'`index.html` (`<symbol id="i-nom">`), appelés par `<use href="#i-nom">` (`ico('nom')` dans les modules) ; un test refuse un symbole appelé qui n'existe pas.

## Styles

Styles (`app.css`) : lisibles au soleil et avec des gants. Les valeurs viennent des jetons de `:root` : tailles de texte `--fs-*` (rien sous 13 px, consignes et boutons à 15 px), cible tactile `--hit` (48 px pour toute commande ; une zone de prise invisible plus large que le dessin est admise quand la place manque), texte d'alerte `--alerte` (le rouge vif `--rouge` reste pour les fonds et les bordures), contour de commande `--ctl` (3:1 au moins sur toutes les surfaces), état désactivé `--dis-*`, anneau de focus `--ring`, rayons `--r-*`, épaisseurs `--b-*`. Une règle par ligne.
