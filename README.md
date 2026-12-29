# GPS ESAM

Convertisseur de coordonnées GPS de l'Équipe de Secours Animalier en Montagne (ESAM).

**Appli en ligne : https://julok35.github.io/esam-gps/** (à ouvrir sur le téléphone, puis « Ajouter à l'écran d'accueil » pour l'installer).

## En bref

- **Point** : photo de l'écran du GPS (Garmin, téléphone), lot de photos, texte collé ou lien Google Maps ; l'appli trouve les coordonnées, les lit, note sa confiance. Un point douteux n'est jamais transmis tant qu'il n'est pas corrigé ou confirmé.
- **Envoyer** : partage, WhatsApp, QR code, fichier GPX, ouverture dans Cartes IGN, Google Maps ou une autre appli GPS ; autres formats (DD, DMM, DMS, UTM).
- **Drone** : saisie DJI Pilot 2 (RC Plus du M30T), dans l'ordre de l'écran « Modifier les repères ».
- **Situer** (à l'essai) : l'animal par rapport au secouriste sur corde (plus haut ou plus bas, à gauche ou à droite), d'après deux visées au télémètre du drone, prises en photo ou avec la caméra de l'appli sur l'écran de la radiocommande, ou tapées, et la phrase à dire à la radio.
- **Carte** : fonds IGN, relief LiDAR, 3D, repères, mesure entre deux points, vue directe du drone depuis un décollage, boussole vers le point.
- **Suivi** : signalements successifs d'un même animal, distances, cap, vitesse, relief, lien ou GPX pour le poursuivre ailleurs.
- **Aide** : les écrans, l'installation, le hors-ligne, le favori Pat'rouille.

La liste complète, fonction par fonction : [docs/fonctionnalites.md](docs/fonctionnalites.md).

## Organisation

Site statique sans build, servi tel quel (GitHub Pages).

```
index.html, app.css    la page et ses styles
sw.js                  service worker : appli hors ligne (version V, liste SHELL des fichiers)
js/app.js              point d'entrée : relie les écrans
js/core/               socle : outils, lecture des coordonnées (parser), confiance, types de points, écrans
js/photo/              lecture d'une photo : photo affichée, chaîne de lecture, lot, traitement d'image
js/point/              tuile du point affiché, AirOps et itinéraire, correction aux molettes, liens Google Maps, historique
js/drone/              saisie DJI Pilot 2
js/situer/             l'animal par rapport au secouriste sur corde : photo ou saisie, calcul, phrase radio
js/map/                carte à plat et en 3D, mesure, vue directe du drone, lieu, boussole
js/track/              suivi de plusieurs points
js/share/              partage, QR code, favori Pat'rouille
test/                  tests Node (npm test)
e2e/                   scénarios de bout en bout dans un navigateur (Playwright)
favori/                source du favori Pat'rouille (réduite dans js/share/favori-code.js)
relais/                relais des liens courts Google Maps (Cloudflare Worker, installé à part)
outils/                outils de développement (index des modules, compte rendu des tests)
vendor/                Leaflet, MapLibre, qrcode-generator, tesseract.js, polices
docs/                  documentation détaillée
```

| Pour                                                                             | Lire                                                             |
| -------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Savoir quel module fait quoi et ce qu'il exporte                                 | [js/CLAUDE.md](js/CLAUDE.md), index fabriqué par `npm run index` |
| Comprendre le chemin d'un point, de la photo à l'écran ; les écrans ; les styles | [docs/architecture.md](docs/architecture.md)                     |
| Tests et scénarios de bout en bout                                               | [docs/tests.md](docs/tests.md)                                   |
| Favori Pat'rouille                                                               | [docs/favori.md](docs/favori.md)                                 |
| Relais des liens courts (installation, vérification)                             | [docs/relais.md](docs/relais.md)                                 |
| Travailler avec Claude Code                                                      | [CLAUDE.md](CLAUDE.md)                                           |

## Développer

Les modules ES et le service worker ne fonctionnent pas en ouvrant `index.html` directement (`file://`) : il faut un serveur HTTP, par exemple :

```
python3 -m http.server 8000
```

puis http://localhost:8000. Le service worker garde les fichiers en cache : en cas de doute après une modification, recharger deux fois ou cocher « Bypass for network » (outils de développement › Application › Service workers). La boussole, la géolocalisation et l'appareil photo demandent un téléphone ; ils marchent sur `localhost` ou en HTTPS uniquement.

```
npm install          # une fois : ESLint, Prettier, terser (outils de développement seulement, Node 20.19 ou plus)
npm test             # tests Node, sans dépendance
npm run check        # tout ce que vérifie la CI : lint, mise en forme, tests
npm run format       # mise en forme Prettier
npm run index        # après l'ajout ou le retrait d'un module ou d'une fonction exportée : refait js/CLAUDE.md
npm run favori       # après une modification de favori/patrouille.js : refait js/share/favori-code.js
npm run e2e          # scénarios de bout en bout (Playwright, hors dépôt : npm i -g playwright)
```

La CI refuse un push qui ne passe pas le lint, la mise en forme ou les tests. Le site lui-même n'a aucune dépendance ni étape de build.

Conventions, vérifiées par ESLint : `const` / `let` (jamais `var`), fonctions fléchées pour les rappels, `===`, pas d'import en double. Tout texte venu de l'extérieur (lecture, fichier GPX, lien, réponse d'un service) passe par `esc()` avant d'entrer dans du HTML ; la page n'accepte ni script ni style en ligne (Content-Security-Policy de `index.html`). Dependabot propose chaque mois les mises à jour des outils et des actions de la CI.

## Mise en ligne

Après une modification des fichiers de l'appli, changer la version `V` en tête de `sw.js` (et la liste `SHELL` si un fichier est ajouté, retiré ou déplacé) pour que les téléphones récupèrent la nouvelle version, et la même version dans `VERSION` de `js/core/util.js` (affichée dans le bandeau). Les tests vérifient que les deux concordent, que chaque module de `js/` et chaque fichier appelé par `index.html` est dans `SHELL`, et que chaque fichier de `SHELL` existe.

## Licence

Code de l'appli sous licence MIT (fichier `LICENSE`). Les bibliothèques et polices de `vendor/` gardent leurs propres licences : Leaflet (BSD 2 clauses), MapLibre (BSD 3 clauses) et Tesseract (Apache 2.0) dans leurs dossiers, qrcode-generator (MIT) en tête de son fichier, polices sous SIL OFL 1.1.
