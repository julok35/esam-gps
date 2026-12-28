# GPS ESAM

Convertisseur de coordonnées GPS de l'Équipe de Secours Animalier en Montagne (ESAM).

**Appli en ligne : https://julok35.github.io/esam-gps/** (à ouvrir sur le téléphone, puis « Ajouter à l'écran d'accueil » pour l'installer).

- Photo de l'écran (Garmin, téléphone) ou capture d'écran : tout s'enchaîne seul, étape par étape, chacune affichée avec ce qu'elle a fait en mots simples et reprenable à la main : redressement (perspective d'après les bords de l'écran, inclinaison du texte), contraste et netteté, zone des coordonnées trouvée par une première lecture de toute la photo, lecture du texte sur le téléphone (Tesseract.js, plusieurs lectures et vote), note de confiance (une seule, avec sa raison et la conduite à tenir). Une lecture fiable se replie en une ligne (« Photo lue · fiable ») : « Détail » montre les étapes, leurs mesures techniques et la partie de la photo lue. En cours, douteuse, sans point ou arrêtée, la lecture garde ses étapes visibles, la reprise proposée d'abord à l'étape en doute
- Lot de photos : plusieurs photos choisies d'un coup, triées par date de prise de vue (EXIF, sinon date du fichier), réordonnables au doigt par leur poignée, ou au clavier avec les flèches (la date suit), lues en parallèle par plusieurs moteurs ; les points sûrs rejoignent le suivi datés de la photo, les autres portent un bouton « Vérifier » qui les ouvre pour être reprises à la main. Une fois le lot lu, la carte se centre sur les points lus (plusieurs), ou sur le point lu et votre position (un seul) ; le bouton « Les deux » montre toujours votre position et l'ensemble des points (point affiché, lot lu, suivi)
- Un point douteux (lectures discordantes, moteur hésitant, avertissement) n'est jamais transmis : copie, partage, drone, autres formats et suivi restent fermés tant qu'il n'est pas corrigé ou confirmé. Un seul bloc d'alerte dit ce qui cloche, ce qui est bloqué et quoi faire, avec la preuve à comparer : la zone lue de la photo et, juste dessous, la lecture en grand au format de l'écran GPS (« N 45°06.199' »), ligne à ligne ; pour un texte collé ou saisi, la comparaison se fait avec la source, sans recadrage proposé. Un point vérifié à la main garde le rappel discret de l'alerte d'origine, et « Annuler la vérification » le rend de nouveau douteux (il sort alors du suivi). L'état du point (vide, sûr, douteux, vérifié) se lit sur la bordure et l'en-tête de la tuile
- Correction de la lecture chiffre par chiffre, avec des molettes comme un cadenas à code : toucher une molette la choisit (bande jaune), deux grands boutons − et + la font tourner, ‹ › passent à la voisine ; glisser et clavier aussi. La lettre d'hémisphère (N, S, E, O) a sa propre molette, arrondie, bleu glacier et dans une autre police, pour ne pas confondre un « O » avec un 0. Reprise de la photo en trois réglages, un à la fois : cadrer (cadre au doigt, zoom au pincement), redresser (réglette d'inclinaison), perspective (quatre coins sur les bords de l'écran), puis « Lire les coordonnées »
- Suivi de plusieurs points : signalements successifs d'un même animal (nommé), distance parcourue, cap, durée et vitesse entre les points, tracé numéroté sur la carte, message de suivi à partager ; le suivi se poursuit plus tard ou sur un autre téléphone par un lien (`#s=...`, qui l'installe à l'ouverture) ou un fichier GPX (export et import, lisible aussi par les applis de carte comme Whympr ; bouton « Fichier GPX du suivi » sous « Partager le suivi »). La tuile du suivi reste repliée (son résumé donne le nom, le nombre de points et la distance) ; le nom de l'animal s'y saisit, juste avant « Partager le suivi », dans un champ neutre : il n'est pas nécessaire pour lire ou transmettre un point, un rappel s'affiche seulement là où il sert (ajout au suivi, partage du suivi, lien, GPX). À l'ouverture, un suivi déjà enregistré est rappelé en tête de page avec ce nom, à continuer ou à effacer pour repartir de zéro ; tant que la question attend, elle est aussi posée sous le point affiché
- Point du suivi repris sans nouvelle photo : « Drone », « Envoyer » et « Carte » sous chaque point du suivi (et « Drone », « Envoyer » dans sa bulle sur la carte, comme pour un repère posé à la main) en font le point affiché ; saisie Pilot 2, partage, QR code et formats servent alors pour lui. L'écran Drone et le message partagé disent de quel point il s'agit (« Point 2 du suivi · Animal aperçu · 02/11 08:12 »)
- Type de chaque point du suivi et de chaque repère, avec un pictogramme : Garmin confirmé, Garmin ancien, animal aperçu, animal entendu, requérant, secouriste. Le type se choisit à la main (jamais déduit de la photo), suit le point dans le lien, le GPX (`<type>`) et le message. Le trait, les distances, la vitesse et le relief ne portent que sur les positions de l'animal : une personne garde son numéro dans la liste, hors du trajet
- Étiquettes à côté des points de la carte (étiquette ou type, date), à plat et en 3D, chacune placée où elle ne couvre ni un point, ni un bouton, ni une autre étiquette (sans place libre, elle attend un zoom ou la carte en grand) ; affichées ou masquées depuis le menu « Outils » ; le choix est gardé sur le téléphone
- Détection automatique du format : DD, DMM, DMS, NMEA, UTM, liens Google Maps et Cartes IGN. Le format des repères DJI (« 5.618990807,45.225886233 » : longitude d'abord, 9 décimales) est reconnu à ses 7 décimales ou plus et remis dans l'ordre sans doute, avec une ligne qui le dit ; avec moins de décimales, une inversion reste à vérifier. D'un lien Google Maps complet, c'est la position du repère qui est retenue (`!3d…!4d…`, `q=`, `query=`, `destination=`, virgule encodée `%2C` comprise), le centre de la carte affichée (`@lat,lon`, parfois à plusieurs centaines de mètres) seulement à défaut (`mapsPin`, `js/core/parser.js`). Un lien court (`maps.app.goo.gl`, `goo.gl/maps`, celui que donne le partage de l'appli Google Maps) ne contient pas la position : il est lu par le relais des liens courts, qui suit ses redirections, et remplacé dans le champ par le lien complet ou la position. Sans relais installé, sans réseau ou si la lecture échoue, l'appli le dit et explique comment copier les coordonnées depuis Google Maps. Un lien de lieu désigné par son nom, sans coordonnées (partage d'un commerce, d'une mairie... dans l'appli Google Maps : « Nom, adresse, code postal commune », `mapsPlace`), donne la position de son adresse, cherchée dans la Base Adresse Nationale (géocodage de la Géoplateforme de l'IGN, `js/point/geocode.js`, numéro ou rue seulement, jamais une commune) : le point est toujours « à vérifier » sur la carte avant d'être transmis
- Sortie en degrés décimaux pour la RC Plus du M30T, saisie DJI Pilot 2 : longitude, latitude (degrés, minutes) et altitude ASL dans l'ordre de l'écran « Modifier les repères », chiffres noir sur blanc quel que soit le thème, animal et heure du point rappelés en tête ; sans altitude connue, la tuile dit où la lire
- Un toucher copie une valeur (coordonnées, Pilot 2, autres formats) : « Copié » s'affiche en pastille sur le bord du bouton, la valeur reste lisible et rien ne bouge
- Texte tapé : pas d'état d'erreur pendant la frappe, seulement après une courte pause ou le champ quitté
- Carte (Plan IGN, topo, photo aérienne, OSM) avec la position du téléphone, distance, cap et dénivelé
- Carte bord à bord, sur toute la hauteur de son écran, sans bouton par-dessus : une barre dessous porte le zoom, « Centrer » (point et moi, point, moi, suivi, ligne vers le drone), « 3D », « Outils » (repère, décollage du drone, étiquettes, fonds et relief LiDAR) et « Agrandir » ; à l'horizontale, la barre passe à droite
- Carte en grand : « Agrandir » lui donne tout l'écran (barre du navigateur comprise là où il le permet, pas sur iPhone), les boutons et les mesures restant dessous ; le même bouton, la touche retour ou Échap la réduisent
- Relief LiDAR HD de l'IGN, par-dessus le fond choisi (menu « Outils » sous la carte) : « LiDAR sol » (MNT, le terrain nu, sans végétation ni bâtiments : talus, barres, anciens chemins sous la forêt) ou « LiDAR sursol » (MNS, cimes des arbres et toits), l'un ou l'autre. Rien ne s'affiche hors de France ni dans les secteurs que l'IGN n'a pas encore publiés
- Fond « Plan IGN relief » (menu « Outils ») : le plan IGN ombré à mi-force par le LiDAR du sol, noms, chemins et courbes restant lisibles ; plan seul là où l'IGN n'a pas publié le LiDAR
- Carte en 3D : le bouton « 3D » drape le fond et le relief LiDAR choisis sur le terrain, hauteurs non exagérées, avec le point, le téléphone, le suivi et les repères. Vue ouverte dans la direction du point, un peu de biais ; un doigt déplace, deux doigts tournent et inclinent, l'aiguille remet le nord en haut. Altitudes de l'IGN en France, SRTM ailleurs. Il faut du réseau la première fois (1,5 Mo) ; ensuite, sans réseau, seules les zones déjà vues en 3D s'affichent
- Repères posés à la main : « Outils », « Poser un repère » (à plat ou en 3D), puis un toucher à l'endroit voulu ; lettres A à Z, nom facultatif, gardés sur le téléphone, distincts du suivi de l'animal
- Mesure entre deux points au choix (point affiché, téléphone, repères, points du suivi) : distance à plat et dans la pente, dénivelé, pente moyenne, azimut, temps à pied hors sentier, profil, passages à 30° ou plus, barre ou falaise signalée (55° ou plus, sans temps à pied) ; copiable en texte. Réseau nécessaire pour les altitudes ; hors de France, altitudes trop espacées pour dire les passages raides
- Ligne droite entre la radiocommande et le drone, en 3D : elle relie en l'air les deux points choisis pour la mesure (départ à 1,5 m du sol, arrivée à la hauteur de vol choisie, 20 à 120 m), verte tant que rien ne gêne, rouge après l'obstacle, visible en transparence là où elle passe sous le relief. « Centrer », « Ligne vers le drone, vue de côté » la montre de profil, depuis le versant dégagé. Le constat est écrit avec la mesure et dit sur la carte. Jusqu'à 3 km ; terrain nu seulement. La ligne de vue d'une coupe (ci-dessous) se dessine de la même façon
- Vue directe du drone : « Outils », « Décollage drone » (à plat ou en 3D), puis un toucher à l'endroit du décollage. L'appli dit si le relief coupe la liaison radio avec la zone de recherche (100 m à 1 km autour du point, drone à 20 à 120 m du sol), hachure en rouge ce qui est masqué, grise ce qui est à plus de 3 km ou de 1 500 m au-dessus du décollage, et donne la hauteur de vol d'où toute la zone est en vue. Ce qui bloque est montré : points orange sur le relief en cause, trois obstacles principaux numérotés (distance, direction, altitude, part de la zone masquée), coupe du terrain ; un toucher dans la zone donne la coupe jusque-là. Terrain nu seulement : arbres, bâtiments et lignes électriques ne sont pas comptés. Hors de France, résultat indicatif ; altitudes non reçues, rien n'est affirmé. Un secteur déjà vérifié se vérifie à nouveau sans réseau
- Lieu du point : commune, altitude du terrain, lieux nommés à moins de 2 km (sommet, col, lac, cascade, refuge...), avec du réseau ; sans réseau ou sans réponse, une seule ligne discrète
- Boussole active d'elle-même dans le bandeau du haut : on pointe le téléphone vers l'animal, le repère jaune (gauche / droite selon le cap, haut / bas selon la hauteur du point) entre dans le viseur, « Tournez à gauche / droite » quand il est hors champ
- Six écrans côte à côte, dans l'ordre de la mission, que l'on fait glisser du doigt ou que l'on choisit par la barre de pictogrammes du bas : **Point** (lire les coordonnées, lot de photos, correction, point de l'animal, historique), **Envoyer** (transmettre le point, autres formats), **Drone** (saisie DJI Pilot 2), **Carte** (carte et guidage), **Suivi** (suivi des points), **Aide** (les écrans de l'appli, « envoyer le point vers mon appli », installation, suivi pas à pas, hors ligne, favori Pat'rouille). L'écran ne change jamais tout seul après une lecture : une pastille sur le pictogramme dit ce qui attend (« ! » point à vérifier, « ✓ » point prêt à envoyer ou à saisir dans Pilot 2, nombre de points du suivi). Un écran qui n'a encore rien (pas de point sûr, suivi vide) dit ce qui manque et mène à la lecture ; l'écran Suivi vide propose aussi d'importer un suivi. Toucher le pictogramme de l'écran affiché le remet en haut. Sur la carte, sur une réglette, sur le cadre de la photo ou sur les molettes, le doigt agit sur ce qu'il touche et ne change pas d'écran. Un lien de suivi (`#s=...`) ouvre l'appli sur l'écran Suivi
- Dans chaque écran, des tuiles repliables (icône, titre, résumé une fois repliée). L'état ouvert / replié de chaque tuile est gardé sur le téléphone ; quand l'état par défaut d'une tuile change, l'état gardé par une version précédente est oublié pour cette tuile seulement (`tilesFor`, `js/core/util.js`)
- Pictogrammes sur les boutons principaux (photographier, choisir des photos, AirOps, itinéraire, partager, WhatsApp, QR code, copier, GPX), dessin au-dessus du libellé : reconnus avant d'être lus
- AirOps sous le point : un toucher copie « lat, lon » et ouvre la carte AirOps centrée ; dans AirOps, loupe, coller, choisir le résultat, puis toucher le repère rouge pour les restrictions de vol (AirOps ne pose pas de repère par lien, d'où la copie). Aide « ? » à côté du bouton ; si la copie est refusée, les coordonnées s'affichent en gros avec un bouton Copier
- Itinéraire : Google Maps en voiture depuis la position du téléphone (l'appli Maps sur Android), ou « Autre appli GPS » par un lien geo: (OsmAnd, Waze...). AirOps et Itinéraire n'apparaissent qu'avec un point ; ils restent grisés, la raison dite une fois, tant que le point est douteux, hors de France métropolitaine (latitude 41 à 51,5, longitude -5,5 à 10) ou semble inversé (l'inversion est alors proposée)
- Transmettre le point : partage natif, WhatsApp, QR code (appli, Google Maps, autre appli GPS par un lien geo:), copie du message, fichier GPX du point (Whympr, applis de carte : le point en waypoint, et un repère tracé autour, cercle de 25 m et croix centrée sur le point, car Whympr n'affiche que les traces ; sur Android, Chrome refuse de partager un fichier .gpx, il est donc téléchargé, et l'appli dit de l'ouvrir depuis le bandeau du navigateur avec son appli de carte, sans en nommer aucune), ouverture dans l'appli Cartes IGN (lien `cartes-ign.ign.fr?lng=…&lat=…&titre=Point ESAM`, que l'appli ouvre elle-même, centrée sur le point avec un repère ; ce lien est aussi dans le message partagé, car Cartes IGN n'accepte en partage que des fichiers : choisie dans « Partager le point », elle s'ouvre sans le point), cartes.gouv.fr, Google Maps ou « Autre appli GPS » (le même lien geo: que sous le point, aux mêmes conditions : toutes les applis de carte sont ainsi listées au même endroit, avec une ligne qui dit quel bouton prendre pour Waze, OsmAnd ou Whympr) ; une fois le point parti, la tuile le dit (« Point partagé », « Message copié », avec l'heure) jusqu'au point suivant
- Autres formats (DD, DMM, DMS, UTM), chacun copié d'un toucher, avec une aide courte sur ces sigles
- Favori Pat'rouille (tuile du même nom) : un favori du navigateur à lancer sur une fiche intervention de Pat'rouille. Il liste les points de la carte de la fiche (et le centre des zones et des cercles), chacun avec sa description, un bouton « Copier » et un lien « Ouvrir dans GPS ESAM » qui affiche le point ici. Il ne lit que la carte, n'envoie rien et ne modifie rien dans Pat'rouille (voir « Favori Pat'rouille »)
- Installable sur l'écran d'accueil, fonctionne hors ligne une fois préparée

## Organisation

Site statique sans build, servi tel quel (GitHub Pages).

| Fichier | Rôle |
| --- | --- |
| `index.html`, `app.css` | Page et styles |
| `js/app.js` | Point d'entrée : résultat, liens, événements |
| `js/core/parser.js` | Détection et conversion des coordonnées (sans DOM, testé sous Node) |
| `js/photo/pipeline.js` | Chaîne de lecture d'une photo, de la perspective à la confiance : la même pour une photo seule et pour un lot |
| `js/photo/shot.js` | Fiche d'une photo, seule ou d'un lot : date, lecture gardée, état, point retenu, versement au suivi (règles sans DOM testées sous Node) |
| `js/photo/auto.js` | Photo affichée : la lire (`runShot`), l'afficher telle que lue (`openShot`), étapes de la chaîne, reprise à la main de chacune |
| `js/photo/ocr.js` | Photo, zoom, cadre et coins de perspective, lecture Tesseract (pleine photo puis cadre, plusieurs moteurs) et vote entre lectures |
| `js/photo/batch.js` | Lot de photos : la liste (ordre, glisser-déposer, retrait) et une boucle de lecture sur les fonctions d'une photo seule (plusieurs moteurs en parallèle) |
| `js/photo/exif.js` | Date de prise de vue dans les métadonnées JPEG (sans DOM, testé sous Node) |
| `js/photo/skew.js` | Mesure de l'inclinaison du texte (sans DOM, testé sous Node) |
| `js/photo/warp.js` | Perspective : bords de l'écran (Hough), homographie, redressement (sans DOM, testé sous Node) |
| `js/photo/enhance.js` | Contraste, netteté, mesure du flou, fond égalisé (éclairage inégal effacé) et repérage de l'écran lumineux (sans DOM, testé sous Node) |
| `js/photo/zone.js` | Zone des coordonnées parmi les lignes lues sur toute la photo (sans DOM, testé sous Node) |
| `js/core/trust.js` | Note de confiance et règle « rien de douteux n'est transmis » (sans DOM, testé sous Node) |
| `js/track/track.js` | Suivi de plusieurs points : étapes, bilan, message (calcul sans DOM, testé sous Node) et tuile |
| `js/core/kinds.js` | Types de points (collier, animal vu ou entendu, personnes) : nom, pictogramme, règle « une personne n'entre pas dans le trajet », boutons pour reprendre un point (sans DOM, testé sous Node) |
| `js/point/fix.js` | Correction de la lecture par molettes |
| `js/map/map.js` | Carte (fonds, relief LiDAR, carte en grand), position du téléphone, distance et cap |
| `js/map/map3d.js` | Vue 3D (MapLibre, chargé au premier usage) : tuiles d'altitude de l'IGN, fond et relief fondus, lignes de vue en l'air (calcul sans DOM testé sous Node) |
| `js/map/los.js` | Vue directe du drone : relief entre le décollage et la zone de recherche, marge de Fresnel à 2,4 GHz (calcul sans DOM testé sous Node) |
| `js/map/measure.js` | Repères posés à la main et mesure entre deux points (calcul sans DOM testé sous Node) |
| `js/map/place.js` | Commune (geo.api.gouv.fr, Nominatim hors de France), lieux proches (Overpass, OpenStreetMap), altitude du terrain (IGN RGE ALTI, Copernicus via Open-Meteo hors de France) et dénivelé |
| `js/map/compass.js` | Bandeau boussole (capteurs d'orientation, déclinaison magnétique approchée) |
| `js/core/go.js` | AirOps et Itinéraire : contrôle du point (France métropolitaine, ordre lat / lon) et liens (sans DOM, testé sous Node) |
| `js/point/shortlink.js` | Lien court Google Maps : appel du relais et contrôle de sa réponse (adresse du relais : `RELAY`) |
| `relais/worker.js` | Relais des liens courts Google Maps : Cloudflare Worker à installer à part (voir « Relais des liens courts ») |
| `js/point/geocode.js` | Lieu désigné par son nom dans un lien Google Maps : recherche de son adresse dans la Base Adresse Nationale (sans DOM, testé sous Node) |
| `js/map/profile.js` | Relief du suivi : échantillons le long du parcours, dénivelés, profil en SVG (sans DOM, testé sous Node) |
| `js/core/nav.js` | Écrans de l'appli : barre de pictogrammes, écran affiché d'après le glissement, pastilles, écrans vides (calcul sans DOM testé sous Node) |
| `js/share/favori.js` | Tuile « Favori Pat'rouille » : adresse `javascript:` du favori (sans DOM, testée sous Node), bouton à glisser, copie du script |
| `js/share/favori-code.js` | Version réduite du favori, fabriquée par `npm run favori` : ne pas modifier à la main |
| `favori/patrouille.js` | Source lisible du favori, lancée dans la page d'une fiche Pat'rouille (elle n'est pas chargée par l'appli) |
| `favori/build.js` | Fabrique `js/share/favori-code.js` à partir de la source (terser, outil de développement) |
| `js/share/share.js`, `js/point/history.js`, `js/core/util.js` | Partage et QR, historique, outils communs |
| `sw.js` | Service worker : appli hors ligne, moteur de lecture et tuiles en cache |
| `test/` | Tests Node (`node --test`), dont une vraie photo d'écran Garmin en niveaux de gris |
| `e2e/` | Scénario de bout en bout dans un navigateur (Playwright, hors dépôt) : photo seule et lot de photos, étape par étape (`parcours.js`) ; favori Pat'rouille sur une fausse fiche (`favori.js`) |
| `eslint.config.js`, `.prettierrc.json`, `.editorconfig` | Règles de qualité et de mise en forme |
| `vendor/` | Leaflet 1.9.4, MapLibre GL JS 5.24.2 (version « csp », sans code évalué), qrcode-generator 1.4.4, tesseract.js 7.0.0 (bibliothèque, worker, moteur WebAssembly et langue), polices (licence OFL ; Montserrat et Roboto Condensed sont variables, de 100 à 900, déclarées comme telles dans `fonts.css`) |

Le moteur WebAssembly de Tesseract (`vendor/tesseract/core-7`, tesseract.js-core 7.0.0) et la langue (`vendor/tesseract/lang`, @tesseract.js-data/eng 1.0.0, modèle `4.0.0_best_int`) sont hébergés avec l'appli : aucun code ni donnée ne vient d'un autre site. Ces 7 Mo ne sont téléchargés qu'au premier usage ou par le bouton « Préparer la lecture de photo sans réseau », puis gardés par le service worker d'une version de l'appli à l'autre. Pour changer de version de Tesseract : remplacer les fichiers, renommer le dossier du moteur (`core-7`) dans `js/photo/ocr.js` et `sw.js`, puis vérifier les lectures sur de vraies photos.

## Développer

### Lancer l'appli en local

Les modules ES et le service worker ne fonctionnent pas en ouvrant `index.html` directement (`file://`) : il faut un serveur HTTP, par exemple :

```
python3 -m http.server 8000
```

puis http://localhost:8000. Le service worker garde les fichiers en cache : en cas de doute après une modification, recharger deux fois ou cocher « Bypass for network » (outils de développement › Application › Service workers). La boussole, la géolocalisation et l'appareil photo demandent un téléphone ; ils marchent sur `localhost` ou en HTTPS uniquement.

### Chemin des données

```
Saisie / collage ──────────────────────────────────────────────────────┐
                                                                       ▼
Photo(s) ─► pipeline.js, la même chaîne pour une photo seule (auto.js l'affiche étape par étape) et pour un lot (batch.js) :
                   1. redressement  warp.findQuad (bords de l'écran) ─► ocr.warpCanvas ; skew.skewAngle ─► ocr.rotateCanvas
                   2. contraste     enhance.autoParams (plage de gris, flou)
                   3. zone          ocr.findZone : vues successives de la photo (entière, fond égalisé, écran recadré)
                                    lues par Tesseract ─► zone.coordZone ; zone mal lue : cadre élargi aux lignes voisines
                   4. lecture       ocr.readFound : jusqu'à 11 lectures du cadre (dont 3 au fond égalisé) ─► parse() sur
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

- `js/core/parser.js` est le cœur : son en-tête décrit l'algorithme, le barème des candidats (`SCORE`, `PEN`) et les structures de données (`Candidate`, `ParseResult`).
- Une photo, seule ou dans un lot, a une fiche (`js/photo/shot.js`) et passe par les mêmes fonctions à chaque étape : `newShot` (date : EXIF, sinon fichier), `readShot` (chaîne de `pipeline.js`), `auto.openShot` (photo affichée telle que lue), `app.showShot` (point de l'animal, ou `clearPoint` si rien n'est lu), `fixShot` (correction, confirmation), `sendShot` (suivi). Le lot n'ajoute qu'une liste et une boucle. Toute évolution d'une étape se fait dans sa fonction, jamais dans un seul des deux parcours.
- Le point affiché est effacé dès qu'une lecture commence et chaque fois qu'elle ne donne rien : le point d'une photo précédente ne reste jamais à l'écran.
- Au suivi, le point d'une photo porte la clé de sa photo (`track.placePoint`) : une correction le remplace sur place, une relecture ne le double pas. Sans clé (texte saisi), un même signalement (moins de 3 m, même minute) n'est pas ajouté deux fois. Tant que la question du démarrage (continuer le suivi déjà sur le téléphone ou repartir de zéro) attend sa réponse, rien n'entre au suivi : les points sûrs lus entre-temps y sont versés une fois la réponse donnée.
- Chaque étape de la chaîne rend deux textes : `msg`, en mots du terrain (ce qui a été fait, ce qu'il reste à faire), et `det`, ses mesures techniques, montrées seulement sous « Détail ». La note de confiance est la seule valeur en pourcentage à l'écran ; `trust.why` en donne les raisons en clair, la plus grave d'abord.
- Un résultat de `parse()` porte en plus `trust` ({ pct, level, why }, calculé par `auto.js` après une photo, par `app.js` pour un texte saisi), `ocr` (vient d'une photo), `verified` (vérifié à la main) et `byHand` (`'fix'` : corrigé aux molettes, `'confirm'` : confirmé). `trust.trusted()` décide de ce qui peut être transmis. La confirmation marque une copie de la lecture : la lecture d'origine reste douteuse, ce qui permet d'annuler la vérification.
- Un point repris du suivi ou d'un repère (`app.usePoint`) passe par le même affichage qu'un point lu : `parse()` de ses coordonnées, `verified`, et `from` ({ lat, lon, t, key, mark }), qui dit d'où il vient. `from` disparaît dès que le texte est modifié ou qu'une photo est affichée.
- `state` (`js/core/util.js`) est le seul état partagé : point affiché et position du téléphone. Après un changement, `updateMap()` met à jour la carte, le dénivelé et la boussole.
- Les bibliothèques de `vendor/` (Leaflet, qrcode, Tesseract) sont chargées en scripts classiques et utilisées comme variables globales (`L`, `qrcode`, `Tesseract`).

### Favori Pat'rouille

L'appli ne peut pas lire une fiche de Pat'rouille : un navigateur interdit à un site de lire la page d'un autre, et passer par un relais ferait sortir la session et la fiche de Pat'rouille. La lecture se fait donc dans la page de la fiche, par un favori dont l'adresse est un script (`javascript:...`). L'appli ne fait que fournir ce favori (tuile « Favori Pat'rouille ») et recevoir le point choisi, par le même lien `#lat,lon` que le QR code « Appli ESAM ».

- Source : `favori/patrouille.js`. Après toute modification, `npm run favori` refait `js/share/favori-code.js` ; un test refuse une version réduite qui ne correspond plus à la source. Une mise à jour de terser peut changer la version réduite : relancer alors la commande.
- L'adresse du favori doit rester sous 5 000 caractères (`FAVORI_MAX`, vérifié par les tests) : au-delà, le champ « URL » d'un favori de Chrome sur Android la coupe au collage, et le favori ne se lance plus. Le texte collé doit finir par `})()`.
- Règles de confidentialité, à tenir à chaque évolution (`test/favori.test.js` et `e2e/favori.js` les vérifient) : aucune requête ni stockage ; seule la carte est lue (points, zones, leurs bulles et étiquettes), jamais le reste de la fiche ; téléphones et e-mails masqués dans les descriptions ; tout texte inséré par `textContent` ; le lien vers l'appli ne porte que les coordonnées, après le `#`, sans page d'origine (`rel="noreferrer"`).
- Le favori dépend de la page de Pat'rouille : une carte Leaflet dans la variable globale `map`. Si elle change, il affiche « Carte introuvable » ; adapter alors la source.
- Sur téléphone, un favori de ce type ne se lance que depuis la barre d'adresse (taper son nom, toucher la proposition marquée d'une étoile), pas depuis la liste des favoris.
- Une copie de l'appli servie à une autre adresse fournit un favori qui renvoie vers cette copie.

### Qualité du code

```
npm install          # une fois : ESLint et Prettier (outils de développement seulement, Node 20.19 ou plus)
npm run lint         # règles ESLint
npm run format       # mise en forme Prettier (format:check pour vérifier sans modifier)
npm run check        # tout ce que vérifie la CI : lint, mise en forme, tests
npm run favori       # après une modification de favori/patrouille.js : refait js/share/favori-code.js
```

La CI refuse un push qui ne passe pas le lint ou la mise en forme. Le site lui-même n'a aucune dépendance ni étape de build.

Écrans (`js/core/nav.js`, `.pager` et `.scr` dans `app.css`) : `main` est une rangée de six sections `#scr-<nom>` d'une largeur d'écran chacune, que le navigateur fait défiler à crans (`scroll-snap`) ; le glissement du doigt est donc le sien, sans code. La page elle-même ne défile pas : bandeau en haut, écrans au milieu (chacun défile en hauteur pour lui), barre en bas. `nav.js` tient la barre à jour pendant le glissement, mène à un écran (`goScreen`, et tout élément `data-nav="<nom>"`), et calcule les pastilles d'après les tuiles affichées. Un `scrollIntoView` vers une tuile d'un autre écran y mène aussi. Ajouter un écran : une section, un onglet, son nom dans `SCREENS` (un test vérifie que les trois concordent). Les pictogrammes des boutons sont des symboles d'une planche en tête d'`index.html` (`<symbol id="i-nom">`), appelés par `<use href="#i-nom">` (`ico('nom')` dans les modules) ; un test refuse un symbole appelé qui n'existe pas.

Styles (`app.css`) : lisibles au soleil et avec des gants. Les valeurs viennent des jetons de `:root` : tailles de texte `--fs-*` (rien sous 13 px, consignes et boutons à 15 px), cible tactile `--hit` (48 px pour toute commande ; une zone de prise invisible plus large que le dessin est admise quand la place manque), texte d'alerte `--alerte` (le rouge vif `--rouge` reste pour les fonds et les bordures), contour de commande `--ctl` (3:1 au moins sur toutes les surfaces), état désactivé `--dis-*`, anneau de focus `--ring`, rayons `--r-*`, épaisseurs `--b-*`. Une règle par ligne.

Conventions, vérifiées par ESLint : `const` / `let` (jamais `var`), fonctions fléchées pour les rappels, `===`, pas d'import en double. Tout texte venu de l'extérieur (lecture, fichier GPX, lien, réponse d'un service) passe par `esc()` avant d'entrer dans du HTML ; la page n'accepte ni script ni style en ligne (Content-Security-Policy de `index.html`). Dependabot propose chaque mois les mises à jour des outils et des actions de la CI.

## Tests

```
npm test
```

Les tests n'ont besoin d'aucune dépendance (sans `npm install`, seule la comparaison du favori réduit avec sa source est sautée). Ils tournent aussi à chaque push et à chaque pull request (GitHub Actions). Tout nouveau piège de lecture rencontré sur le terrain doit devenir un cas dans `test/parser.test.js`. Le barème du parser a été réglé sur ces cas : après toute modification d'un poids, relancer les tests.

### Scénario de bout en bout

```
npm run e2e                    # option : -- --shots dossier, pour garder des captures au format téléphone
```

`e2e/parcours.js` ouvre l'appli dans Chromium et vérifie que la même photo, lue seule puis dans un lot, donne la même chose (point, étapes, zone lue, date, suivi), et que les règles de sécurité tiennent dans les deux parcours : aucun point affiché pendant une lecture ni après une photo sans coordonnées, lecture fiable repliée en une ligne avec « Point de l'animal » à l'écran, lecture douteuse dépliée et jamais transmise (preuve affichée dans le bloc de retenue, vérification annulable), correction faite sur place au suivi, relance sans doublon ; pour un texte tapé : pas d'erreur pendant la frappe, ni AirOps ni Itinéraire sans point, valeur copiée toujours lisible ; et que la page tient son ordre : après un point sûr l'écran ne change pas, les pictogrammes Envoyer et Drone le disent prêt, l'écran Envoyer s'ouvre sur « Transmettre le point » avec tous ses boutons visibles sans défiler, rien de rouge à l'ouverture, titres et zones annoncées ; les écrans eux-mêmes : pictogrammes, doigt glissé à gauche et à droite, doigt sur la carte qui ne change pas d'écran, écrans vides expliqués, téléphone tourné, aide, point de l'historique repris, suivi reçu par lien ; il vérifie aussi les molettes (choix, − et +, ‹ ›) et la lisibilité terrain (commandes de 48 px au moins, aucun texte sous 13 px, pas de défilement de côté, en 390 et 360 de large). Playwright n'est pas une dépendance du dépôt (`npm i -g playwright`) : le scénario n'est pas lancé par la CI, il est à rejouer à la main après toute modification de `js/photo/shot.js`, `js/photo/auto.js`, `js/photo/batch.js`, `js/app.js`, `js/track/track.js`, `js/core/nav.js`, ou de l'ordre des tuiles dans `index.html`.

`e2e/favori.js` suit le favori Pat'rouille de bout en bout : l'appli le fournit (bouton à glisser, copie du script), puis il est lancé sur une fausse fiche intervention servie sous l'adresse de Pat'rouille, avec des données personnelles autour de la carte. Le scénario vérifie la liste obtenue (points, points superposés, doublons, cercle, zones, zone en creux, tracé signalé), qu'aucune donnée personnelle n'en sort, qu'aucune requête ne part et que rien n'est gardé ni modifié, puis que le lien « Ouvrir dans GPS ESAM » affiche le point dans l'appli sans lui dire de quelle fiche il vient, et que le favori se refuse hors d'une fiche avec carte.

## Mise en ligne

Après une modification des fichiers de l'appli, changer la version `V` en tête de `sw.js` (et la liste `SHELL` si un fichier est ajouté) pour que les téléphones récupèrent la nouvelle version, et la même version dans `VERSION` de `js/core/util.js` (affichée dans le bandeau). Les tests vérifient que les deux concordent, que chaque module de `js/` et chaque fichier appelé par `index.html` est dans `SHELL`, et que chaque fichier de `SHELL` existe.

## Relais des liens courts

Un lien court Google Maps ne contient pas la position : il faut suivre ses redirections, ce que le navigateur interdit à une page web (Google n'autorise pas les requêtes venues d'autres sites). `relais/worker.js` le fait à la place de l'appli : c'est un Cloudflare Worker d'un seul fichier, gratuit (100 000 requêtes par jour), sans données gardées. Il ne suit que les liens courts Google Maps (ce n'est pas un relais ouvert), et seules les pages de l'appli (`ORIGINS` en tête du fichier) peuvent lire sa réponse.

Installation, une fois :

1. Sur https://dash.cloudflare.com (compte gratuit), Workers et Pages, Créer, Worker « Hello World », nommé par exemple `esam-gps-relais`, puis Déployer. Le tableau de bord attribue de lui-même un sous-domaine `workers.dev` tiré du nom du compte (souvent le nom de la personne) : le changer dans les réglages du compte Workers (ici `esam-gps`).
2. Modifier le code, remplacer tout le contenu par celui de `relais/worker.js`, Déployer. L'adresse est de la forme `https://esam-gps-relais.<sous-domaine>.workers.dev/`.
3. Dans l'appli : cette adresse dans `RELAY` de `js/point/shortlink.js`, et son origine (sans le `/` final) ajoutée au `connect-src` de la Content-Security-Policy de `index.html` (un test le vérifie), puis nouvelle version (`V` de `sw.js` et `VERSION` de `js/core/util.js`).

Relais en service : `https://esam-gps-relais.esam-gps.workers.dev/` (Worker `esam-gps-relais`, plan Free). Après une modification de `relais/worker.js`, recopier le fichier dans l'éditeur du Worker (tout sélectionner, coller) et Déployer : le relais ne suit pas le dépôt tout seul.

Vérification : `https://esam-gps-relais.esam-gps.workers.dev/?u=<lien court>` doit répondre `{"url": "https://www.google.com/maps/..."}`, ou sur le domaine national de Google (`https://www.google.fr/maps/...`), que le relais suit aussi. Les réponses réussies sont gardées en cache 24 h (`Cache-Control`) : retester le même lien ne relance pas forcément le Worker, prendre un nouveau lien pour vérifier une modification. Le relais s'arrête dès qu'une redirection porte la position (`HAS_POS`) : repère `!3d…!4d…`, paramètre `q=` / `query=` / `ll=` / `destination=`, chemin `/maps/search/lat,+lon` (celui du partage de l'appli Google Maps), `/maps/place/lat,lon` ou `/maps/dir//lat,lon`, centre de carte `/@lat,lon`. Il ne télécharge alors aucune page. Pour un lieu désigné par son nom, sans position dans le lien (`/maps/place/Auberge+de+Clément,+80+route+du+Grand-Serre,+26350+Valherbasse/data=…`), il faudrait lire la page Google Maps : depuis les adresses de Cloudflare, Google répond par son contrôle anti-robot (`/sorry/`, 429). Le relais renvoie alors ce lien sans position, et l'appli cherche l'adresse du lieu (voir plus haut). Le contrôle anti-robot sur le lien court lui-même donne l'erreur « Google bloque le relais (contrôle anti-robot) ». Google change parfois ses liens : si les liens courts ne se lisent plus, c'est `HAS_POS` qu'il faut regarder.

## Licence

Code de l'appli sous licence MIT (fichier `LICENSE`). Les bibliothèques et polices de `vendor/` gardent leurs propres licences : Leaflet (BSD 2 clauses), MapLibre (BSD 3 clauses) et Tesseract (Apache 2.0) dans leurs dossiers, qrcode-generator (MIT) en tête de son fichier, polices sous SIL OFL 1.1.
