# Modules de js/

Index fabriqué par `npm run index` : ne pas le modifier à la main. Chaque module y a son rôle, ce qu'il exporte et ses
tests ; le chercher ici avant d'ouvrir des fichiers. Une fonction se lit sans lire tout le module :
`grep -n "function nom" js/dossier/module.js`, puis Read à partir de cette ligne (offset, limit).

« Sans DOM » : module importable sous Node, donc testé par `npm test`. Un calcul va dans un module sans DOM
(`*-calc.js` quand l'écran du même nom existe), jamais dans le module de l'écran.

## js/ (point d'entrée)

- `app.js` : Point d'entrée de l'appli : texte saisi ou collé, lecture affichée (render : ce qui est montré et ouvert selon la confiance), point repris du suivi ou…

## core/ (socle commun à tous les écrans : outils, coordonnées, confiance, types de points, écrans)

- `core/formats.js` : Formats de coordonnées (sans DOM, testés sous Node) : degrés décimaux vers DMM (degrés, minutes), DMS (degrés, minutes, secondes) et UTM, et UTM vers…
  Exporte : utmToLatLon, toDMM, toDMS, toUTM.
  Tests : parser.test.js.
- `core/geo.js` : Géométrie sur le globe (sans DOM, testée sous Node) : distance et cap entre deux points, zone d'intervention (Alpes, France métropolitaine).
  Exporte : ALPES, FRANCE, inBox, inRegion, distM, bearing.
  Tests : map.test.js, measure.test.js.
- `core/gmaps.js` : Liens Google Maps dans un texte (sans DOM, testés sous Node) : position du repère d'un lien complet, liens courts sans position, lieu désigné par son…
  Exporte : mapsPin, shortLinks, mapsPlace, mapsLinks.
  Tests : geocode.test.js, shortlink.test.js.
- `core/go.js` : Aller sur place : contrôle du point, liens AirOps, itinéraire Google Maps, Cartes IGN et autre appli GPS (sans DOM, testé sous Node).
  Exporte : FR, checkPoint, ddText, airopsUrl, routeUrl, ignUrl, geoUrl.
  Tests : go.test.js.
- `core/kinds.js` : Type d'un point du suivi ou d'un repère : ce qu'il montre (collier, animal vu, personne), avec son pictogramme et sa couleur (.k-* dans app.css), les…
  Exporte : KINDS, cleanKind, kindName, kindFrom, isAnimal, kindPin, kindCls, kindSelect, useButtons.
  Tests : kinds.test.js.
- `core/nav.js` : Écrans de l'appli : sept écrans côte à côte (Point, Envoyer, Drone, Situer, Carte, Suivi, Aide), que l'on fait glisser du doigt ou que l'on choisit…
  Exporte : SCREENS, screenAt, badges, waiting, screen, goScreen, initNav.
  Tests : nav.test.js.
- `core/parser.js` : Moteur de détection de coordonnées dans un texte bruité (lecture OCR, copier-coller, saisie).
  Exporte : normalize, parse.
  Tests : parser.test.js.
- `core/trust.js` : Confiance dans un point et règle de transmission (sans DOM, testé sous Node).
  Exporte : confidence, trusted, carryDoubt.
  Tests : trust.test.js.
- `core/util.js` : Petits outils partagés : DOM, échappement, formats, copie.
  Exporte : VERSION, $, esc, f6, fmtDist, CARD, state, fmtWhen, flash, say, copy, execCopy, clip, tilesFor, initTiles, ST_ICON, ico, calm, reveal, openTile.
  Tests : tiles.test.js, version.test.js.
- `core/wheels.js` : Molettes : une valeur dont chaque chiffre se tourne, comme un cadenas à code.
  Exporte : DIGITS, cell, initWheels.

## photo/ (écran Point, lecture d'une photo : photo affichée, chaîne de lecture, lot, traitement d'image)

- `photo/auto.js` : Photo affichée : enchaînement automatique après une photo (redressement, contraste et netteté, zone des coordonnées, lecture, confiance), étapes…
  Exporte : setFilesHandler, runShot, openShot, initAuto, forget, noPoint.
- `photo/batch.js` : Lot de photos : la liste (ordre des dates de prise de vue, réordonnable au doigt, retrait) et une boucle de lecture.
  Exporte : initBatch.
- `photo/enhance.js` : Amélioration de l'image avant lecture (sans DOM, testé sous Node) : niveaux de gris, contraste, netteté, mesures.
  Exporte : toGray, histogram, stretchBounds, stretch, boxBlur, unsharp, sharpness, autoParams, enhance, flatten, otsu, screenBox.
  Tests : enhance.test.js.
- `photo/exif.js` : Date de prise de vue d'une photo JPEG (sans DOM, testé sous Node) : segment APP1 « Exif », IFD0 puis sous-IFD Exif, étiquette DateTimeOriginal…
  Exporte : exifDate, parseDate.
  Tests : exif.test.js.
- `photo/gestures.js` : Doigts sur la photo affichée : cadre déplacé ou redimensionné, coins de perspective, photo zoomée glissée, zoom.
  Exporte : ZMAX, initGestures.
- `photo/glyphs.js` : Lecture par comparaison de formes (sans DOM, testé sous Node).
  Exporte : GH, CELL, TOP, parseFormat, toGlyph, withSums, match, readLine, SOUND, confirm, denied, findShape.
  Tests : glyphs.test.js.
- `photo/hud-find.js` : Écran vidéo de la radiocommande sur une photo, repérage : découpes de la photo, les deux nombres verts (sens, inclinaison, échelle), place de chaque…
  Exporte : shrink, cut, pinBig, findFrames, scaled, tune, locate.
- `photo/hud-font.js` : Écran vidéo de la radiocommande, formes des caractères : dessinées dans la police de l'appli DJI, au gré des tailles demandées, et gardées.
  Exporte : loadFont, glyphOf, glyphs.
- `photo/hud-forms.js` : Écran vidéo de la radiocommande, lecture d'une valeur par ses formes (sans DOM, testée sous Node) : préparations de l'image essayées, lecture de…
  Exporte : WHITE, GREEN, prepsOf, view, SCALES, shapeKey, charsOf, readForms.
  Tests : glyphs.test.js.
- `photo/hud-next.js` : Écran vidéo de la radiocommande, images suivantes d'une même visée : la première (hud-read.js) a trouvé l'écran et la place de chaque valeur ; celles…
  Exporte : readNext.
- `photo/hud-pool.js` : Calculs de la lecture de l'écran vidéo partagés entre plusieurs fils (hud-worker.js) : les valeurs d'une photo se cherchent et se lisent en même…
  Exporte : startPool, run.
- `photo/hud-read.js` : Lecture de l'écran vidéo de la radiocommande sur une photo : étapes, refus, valeurs lues plusieurs fois.
  Exporte : BLUR, FAILS, eyes, warm, readPlaces, readHud.
- `photo/hud-spots.js` : Écran vidéo de la radiocommande, recherche d'un libellé ou d'une valeur dans une découpe de la photo (sans DOM, testée sous Node) : du calcul seul,…
  Exporte : LH, MH, MARK_NOTE, FOUND, CLEAR, SEEK, bestMarks, OPS, shapesFor.
  Tests : glyphs.test.js.
- `photo/hud-worker.js` : Fil de calcul de la lecture de l'écran vidéo : cherche et lit une valeur dans une découpe (hud-spots.js, hud-forms.js) hors de la page, qui reste…
- `photo/hud.js` : Écran vidéo de la radiocommande dans une photo, partie calcul (sans DOM, testée sous Node) : repères verts, sens et inclinaison, place de chaque…
  Exporte : turnedSize, turnPoint, turnPlace, groups, frames, onDigits, SMALL, SMALL_SPAN, LINE, FIELDS, windowOf, refit, follow, valuesOf, looseValues.
  Tests : hud.test.js.
- `photo/image.js` : Image d'une photo, outils sans état : fichier devenu canevas, rotation, cadre retrouvé après rotation, niveaux de gris d'un cadre, inclinaison du…
  Exporte : AUTO_GAIN, QUAD_GAIN, MIN_SIDE, clamp, PHOTO_MAX, loadCanvas, rotDimsOf, rotateCanvas, turnBox, grayOf, leanIn, detectQuadIn, warpCanvas, fitBox.
  Tests : ocr-vote.test.js.
- `photo/ocr.js` : Photo affichée : la photo choisie, son cadre de lecture, le zoom, les redressements (quart de tour, inclinaison, perspective) et les réglages sous la…
  Exporte : loadFile, getWork, hasPhoto, photoSize, photoGen, setAngle, getAngle, setMode, getMode, detectQuad, setQuad, getQuad, applyQuad, hasQuad, getApplied, resetQuad, quarterTurn, getTurns, openStage, getSel, setSel, adopt, getOrig, getBase, initOcr.
- `photo/pipeline.js` : Chaîne de lecture d'une photo, la même pour une photo seule (auto.js, étapes affichées) et pour un lot (batch.js) : redressement (perspective,…
  Exporte : NO_ZONE, NO_READ, viewWords, RUN, deg, level, enhInfo, zone, read, trust, readPhoto.
  Tests : shot.test.js.
- `photo/prep.js` : Image préparée pour la lecture : cadre agrandi, niveaux de gris étirés, contraste et netteté selon les réglages (enh), et zone lue montrée sous la…
  Exporte : getEnh, setEnh, prepared, readZone, clearZone, showZone, showZoneOf.
- `photo/reader.js` : Lecture du texte d'une photo par Tesseract.js : moteurs (chargés au premier usage), recherche de la zone des coordonnées sur toute la photo, lectures…
  Exporte : workerCount, getWorker, PREP, setProgress, votes, firm, zoneViews, findZone, recognizeFull, readBox, widen, readFound, settle, initReader.
  Tests : ocr-vote.test.js, version.test.js.
- `photo/shot.js` : Fiche d'une photo : tout ce que l'appli sait d'elle (date, lecture, correction, état), et les étapes communes à une photo seule et à un lot de photos…
  Exporte : SRC, BAD, FAIL, shotKey, dateOf, newShot, stateOf, shotPoint, pointOf, readShot, fixShot, unfixShot, sendShot, flushHeld, watch, touch, shown, setShown, busyWith, setBusy.
  Tests : shot.test.js.
- `photo/skew.js` : Inclinaison du texte dans une image (sans DOM, testé sous Node).
  Exporte : skewAngle.
  Tests : skew.test.js.
- `photo/strokes.js` : Traits clairs d'une incrustation sur une image vidéo (sans DOM, testé sous Node) : couleurs, préparations de l'image avant lecture, taches d'une…
  Exporte : CHANNELS, channel, centile, extreme, thin, prepare, blobs.
  Tests : strokes.test.js.
- `photo/warp.js` : Perspective (sans DOM, testé sous Node) : cadre de l'écran dans la photo, homographie, redressement.
  Exporte : homography, apply, invert, warp, rectFor, grow, tiltOf, area, findQuad.
  Tests : warp.test.js.
- `photo/zone.js` : Zone des coordonnées dans une lecture pleine image (sans DOM, testé sous Node).
  Exporte : coordZone, wordsConf.
  Tests : zone.test.js.

## point/ (écran Point, hors photo : tuile du point affiché, AirOps et itinéraire, correction aux molettes, liens Google Maps, historique)

- `point/fix.js` : Correction de la lecture à la main : chaque chiffre devient une molette, comme un cadenas à code.
  Exporte : openFix, closeFix, initFix.
- `point/geocode.js` : Position d'un lieu désigné par son nom dans un lien Google Maps (« Nom, adresse, code postal commune »), sans coordonnées : son adresse est cherchée…
  Exporte : addressQuery, pickAddress, geocode, addressNote.
  Tests : geocode.test.js.
- `point/goblock.js` : AirOps et Itinéraire, sous le point affiché : les deux boutons et « Autre appli GPS », grisés tant que le point est retenu, hors de France ou inversé…
  Exporte : goBlock, initGoBlock, airopsGo, toggleGoHelp.
- `point/history.js` : Historique des 10 derniers points (stockage local du téléphone).
  Exporte : loadHist, scheduleHist, flushHist, cancelHist, dropHist, drawHist.
- `point/intrack.js` : Sous le point affiché : sa place dans le suivi (son numéro et son type, ou le bouton pour l'y ajouter), d'où il est repris (suivi, repère), et…
  Exporte : fromLabel, trackSlot, sayTrack.
- `point/lookup.js` : Lien Google Maps sans coordonnées : lien court (maps.app.goo.gl) lu par le relais, lieu désigné par son nom dont l'adresse est cherchée.
  Exporte : initLookup, shortHtml, withSpot, spotHtml, shortBusy, spotBusy, retryLookup.
- `point/point-calc.js` : Point affiché, partie calcul (sans DOM, testée sous Node) : lecture dans le format de sa source, ce qui ferme AirOps et Itinéraire, ce qu'une lecture…
  Exporte : srcLines, goStop, warnings, eqRows, eqText, undoable.
  Tests : point.test.js.
- `point/point.js` : Tuile « Point de la victime », son dessin : état de la tuile, point absent (attente, lecture en cours, lien sans coordonnées), point sûr, point…
  Exporte : hideSend, drawEmpty, drawPoint, drawOthers.
- `point/shortlink.js` : Liens courts Google Maps (maps.app.goo.gl) : lus par le relais relais/worker.js, qui suit leurs redirections (une page web ne le peut pas).
  Exporte : RELAY, relayText, expandShort.
  Tests : shortlink.test.js.

## drone/ (écran Drone)

- `drone/pilot.js` : Écran Drone : saisie DJI Pilot 2 (longitude, latitude, altitude ASL dans l'ordre de l'écran « Modifier les repères ») et écran du téléphone gardé…
  Exporte : pilotDM, drawPilot, pilotCtx, initPilot.
  Tests : pilot.test.js.

## situer/ (écran Situer : l'animal par rapport au secouriste sur corde (dénivelé, gauche ou droite), phrase radio)

- `situer/direct.js` : Écran Situer, caméra en direct : la personne cadre l'écran vidéo de la radiocommande, touche « Prendre », et plusieurs images sont prises à la suite ;…
  Exporte : canLive, closeLive, openLive, initLive.
- `situer/rafale-calc.js` : Écran Situer, rafale d'images d'une même visée (sans DOM, testée sous Node) : images gardées, vote entre images.
  Exporte : TAKEN, EVERY, KEPT, NEED, BUDGET, near, keepSharp, join, inTime, unsettled.
  Tests : rafale.test.js.
- `situer/relire-calc.js` : Écran Situer, relecture d'une visée lue sur photo (sans DOM, testée sous Node) : état de chaque valeur, ce qu'il reste à régler, chiffres des molettes…
  Exporte : ROWS, textFor, reviewOf, reviewAgain, askedRows, confirmRow, setRow, skipRow, stateOf, pending, reviewedPoint, clashes, wheelCells, fromWheels, newTyping, extraKey, typedValue, typeKey, checkTyping, typedText, cropRect.
  Tests : relire.test.js.
- `situer/relire.js` : Écran Situer, photo d'une visée : photo ou rafale (direct.js) prise ou choisie, étapes de la lecture, relecture de chaque valeur à côté du morceau de…
  Exporte : relireOpen, takePhoto, hasPhoto, forgetPhotos, closeRelire, openAgain, initRelire.
- `situer/saisie-calc.js` : Écran Situer, saisie et fiche gardée (sans DOM, testées sous Node) : chiffres tapés au pavé vers valeurs, champ plein, minutes valides, relecture,…
  Exporte : FIELDS, fieldError, shownDigits, newEntry, reviewEntry, pickField, flipHemi, nextField, typeDigit, eraseDigit, editAgain, textOf, letterOf, reviewLines, degOf, presetDeg, newFiche, withHow, withPoint, withPhotoCap, otherCap, withReview, withMoved, pointOf, applyEntry, NAMES, readStore.
  Tests : saisie.test.js.
- `situer/saisie.js` : Écran Situer, saisie d'une mesure : champs, pavé numérique à l'écran (gants, plein soleil), relecture en grand.
  Exporte : saisieOpen, openSaisie, closeSaisie, initSaisie.
- `situer/situer-calc.js` : Écran Situer, partie calcul (sans DOM, testée sous Node) : l'animal par rapport au secouriste sur corde, contrôles, phrase radio.
  Exporte : LIMITS, wallCap, delta, locate, checks, announce, roundM, cardinal, headline, phrase.
  Tests : situer.test.js.
- `situer/situer.js` : Écran Situer : l'animal par rapport au secouriste sur corde, à dire à la radio.
  Exporte : initSituer.
- `situer/visee-calc.js` : Écran Situer, visées lues sur photo (sans DOM, testées sous Node) : valeurs lues, vote des lectures, recoupements et contrôles propres aux photos.
  Exporte : within, value, vote, READ, judge, pointFrom, triangle, drop, altSure, suspect, droneAt, sameDrone, photoChecks.
  Tests : visee.test.js.
- `situer/visee.js` : Écran Situer, lecture d'une visée sur une photo de l'écran vidéo, ou sur les images d'une rafale : la seule fonction d'entrée, readVisee.
  Exporte : readVisee.

## map/ (écran Carte : carte à plat et en 3D, mesure, vue directe du drone, lieu, boussole)

- `map/compass.js` : Boussole vers le point, dans le bandeau sous l'en-tête : on pointe le téléphone vers l'animal comme pour la photographier.
  Exporte : headingOf, pitchOf, sightAngle, declination, turn, updateCompass, initCompass.
  Tests : compass.test.js.
- `map/los-calc.js` : Vue directe du drone, partie calcul (sans DOM, testée sous Node) : grille d'altitudes, ligne de vue et marge de Fresnel à 2,4 GHz, zone de recherche,…
  Exporte : Z, PX, RANGE, CLIMB, OK, HID, FAR, UNK, toGrid, fromGrid, tilesOf, mosaic, ground, sight, survey, verdict, obstacles, section, saysCut, openSide, saysLine, cutSvg, pct, says.
  Tests : los.test.js.
- `map/los.js` : Vue directe du drone, l'écran : depuis un point de décollage, le relief coupe-t-il la liaison radio avec la zone de recherche ? Altitudes de l'IGN…
  Exporte : initLos.
- `map/map-calc.js` : Carte, partie calcul (sans DOM, testée sous Node) : adresse des fonds et du relief LiDAR, place des étiquettes, pastilles du suivi regroupées, points…
  Exporte : lidarUrl, FONDS, placeTags, groupPins, pinLabel, focusView, bothView.
  Tests : map.test.js.
- `map/map-full.js` : Carte en grand : la carte prend tout l'écran (classe map-full, voir app.css) ; le navigateur passe aussi en plein écran, sans sa barre d'adresse, là…
  Exporte : initFull, leaveFull.
- `map/map-overlays.js` : Ce qui se pose sur la carte en plus du point et du suivi : repères posés à la main, trait de la mesure, zone de recherche vue du décollage, obstacles…
  Exporte : initOverlays, setMarks, setMeasure, setZone, setBlock, setSight, cancelSide, sideView, offerSight, lines3d, overlays.
- `map/map-pins.js` : Repères de la carte, leur dessin : pastille, étiquette, bulle et nom d'un point du suivi ou d'un repère posé à la main, les mêmes à plat et en 3D.
  Exporte : named, POP, moveButton, handPin, near, pinInfo.
- `map/map-tags.js` : Étiquettes à côté des points de la carte (type, étiquette, date), à plat et en 3D : affichées ou masquées, chacune placée où elle ne couvre rien…
  Exporte : initTags, toggleTags, layTags.
- `map/map.js` : Carte Leaflet, le cœur : fonds (IGN, topo, photo aérienne, OSM) et relief LiDAR, barre sous la carte, pose d'un repère, passage en 3D (dessin :…
  Exporte : initMap, hookMap, setPlacing, mapSay, lookAt, updateMap, setTrack, probe, fitTrack, focusPoints, startGeo.
- `map/map3d-calc.js` : Carte en 3D, partie calcul (sans DOM, testée sous Node) : adresse des tuiles d'altitude de l'IGN, trous comblés, codage du relief pour MapLibre, fond…
  Exporte : DEM_PX, DEM_MAX, VOID, demUrl, fillVoids, terrarium, blend, ring, strip.
  Tests : map.test.js.
- `map/map3d.js` : Carte en 3D : le fond choisi (plan, topo, photo...) drapé sur le relief, à l'échelle (hauteurs non exagérées).
  Exporte : in3d, open3d, close3d, setFond3d, draw3d, me3d, zone3d, sight3d, block3d, probe3d, px3d, look3d, side3d, zoom3d, north3d.
  Tests : version.test.js.
- `map/mark-move.js` : Repère posé à la main que l'on déplace : « Déplacer » (dans sa bulle ou sous la carte), un toucher au nouvel endroit, refait autant de fois qu'il…
  Exporte : moveNow, stopMove, moveDone, moveTo, initMove.
- `map/measure-calc.js` : Mesure entre deux points, partie calcul (sans DOM, testée sous Node) : tronçons de la ligne, distance dans la pente, dénivelé, passages raides, temps…
  Exporte : LETTERS, sampleLine, measure, walk, nextLetter, moveLine, around, cleanMarks, glue, n1, measureLines.
  Tests : measure.test.js.
- `map/measure.js` : Repères posés à la main sur la carte (piste, parking, point d'écoute...) et mesure entre deux points, l'écran : repères gardés sur le téléphone, choix…
  Exporte : hookTakeoff, points, markOf, initMeasure.
- `map/place.js` : Lieu du point : commune, lieux nommés proches (sommet, col, lac, cascade...), altitude du terrain, dénivelé avec le téléphone.
  Exporte : fmtAlt, fmtDelta, altitudes, knownAlt, altitude, commune, kindOf, nearby, lieux, showPlace, updateRelief, reliefNow, placeText, initPlace.
  Tests : place.test.js.
- `map/profile.js` : Relief du suivi (sans DOM, testé sous Node) : échantillons le long du parcours en ligne droite entre les points, dénivelés entre points, profil du…
  Exporte : samplePath, pointAlts, climbs, slope, PW, PH, PAD, profileWidth, profileSvg.
  Tests : profile.test.js.

## track/ (écran Suivi)

- `track/track-calc.js` : Suivi de plusieurs points, partie calcul (sans DOM, testée sous Node) : étapes entre deux signalements, bilan, message, lien de reprise (#s=...),…
  Exporte : legs, animalIds, stats, card, fmtDur, fmtSpeed, trackText, whatText, encodeTrack, validPos, decodeTrack, targetPath, toGPX, parseGPX, isDup, mergeTracks, placePoint.
  Tests : track.test.js.
- `track/track.js` : Suivi de plusieurs points, la tuile : un animal perdu signalé le matin, puis à nouveau le soir.
  Exporte : trackName, resumeText, askResume, importTrack, loadTrack, resumePending, putPoint, dropPoint, findPoint, pointText, kindOfPoint, setPointKind, trackInfo, drawTrack, initTrack.
  Tests : track.test.js.

## share/ (écrans Envoyer et Aide : partage, QR code, favori Pat'rouille)

- `share/favori-code.js` : Version réduite de favori/patrouille.js, fabriquée par `npm run favori` : ne pas modifier à la main.
  Tests : favori.test.js.
- `share/favori.js` : Favori « GPS ESAM » pour Pat'rouille : la tuile qui le fournit.
  Exporte : FAVORI_MAX, favoriUrl, initFavori.
  Tests : favori.test.js.
- `share/share.js` : Partage du point : message, partage natif, WhatsApp, QR code, et ce qui a été transmis.
  Exporte : drawQR, shareText, shareFile, gpxSaid, initShare.
