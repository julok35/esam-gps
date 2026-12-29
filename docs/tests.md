# Tests

## Tests Node

```
npm test               # une ligne de bilan, et le détail des seuls tests en échec
npm run test:detail    # le compte rendu complet de Node, test par test
```

Les tests n'ont besoin d'aucune dépendance (sans `npm install`, seule la comparaison du favori réduit avec sa source est sautée). Ils tournent aussi à chaque push et à chaque pull request (GitHub Actions). Tout nouveau piège de lecture rencontré sur le terrain doit devenir un cas dans `test/parser.test.js`. L'écran Situer a les siens dans `test/situer.test.js` (calcul, porte vers la phrase radio), `test/saisie.test.js` (pavé, fiche gardée), `test/visee.test.js` (valeurs lues sur photo, recoupements) et `test/relire.test.js` (relecture d'une photo : ce qui reste à régler, molettes, découpe). La lecture d'une photo de l'écran vidéo se mesure avec `npm run essai` (photos de `test/photos/`, valeurs justes dans `verite.json` ; `--abimer`, `--dessines <n>`), hors de la CI. Le barème du parser a été réglé sur ces cas : après toute modification d'un poids, relancer les tests.

Ils ne chargent que les modules sans DOM (`js/core/`, les `*-calc.js`, le traitement d'image de `js/photo/`) : un calcul écrit dans un module d'écran n'est pas testable, il va dans le module sans DOM voisin. Trois tests tiennent le dépôt en ordre : `test/version.test.js` (version et liste des fichiers hors ligne de `sw.js`), `test/index.test.js` (index des modules à jour) et `test/structure.test.js` (sens des imports entre dossiers, aucun module de plus de 600 lignes).

## Scénario de bout en bout

```
npm run e2e                                # tout : parcours.js puis favori.js (3 à 4 minutes)
npm run e2e:parcours -- --only carte       # seulement les scénarios dont le titre contient « carte »
npm run e2e:parcours -- --shots dossier    # garde des captures au format téléphone
```

`e2e/parcours.js` ouvre l'appli dans Chromium et vérifie que la même photo, lue seule puis dans un lot, donne la même chose (point, étapes, zone lue, date, suivi), et que les règles de sécurité tiennent dans les deux parcours : aucun point affiché pendant une lecture ni après une photo sans coordonnées, lecture fiable repliée en une ligne avec « Point de l'animal » à l'écran, lecture douteuse dépliée et jamais transmise (preuve affichée dans le bloc de retenue, vérification annulable), correction faite sur place au suivi, relance sans doublon ; pour un texte tapé : pas d'erreur pendant la frappe, ni AirOps ni Itinéraire sans point, valeur copiée toujours lisible ; et que la page tient son ordre : après un point sûr l'écran ne change pas, les pictogrammes Envoyer et Drone le disent prêt, l'écran Envoyer s'ouvre sur « Transmettre le point » avec tous ses boutons visibles sans défiler, rien de rouge à l'ouverture, titres et zones annoncées ; les écrans eux-mêmes : pictogrammes, doigt glissé à gauche et à droite, doigt sur la carte qui ne change pas d'écran, écrans vides expliqués, téléphone tourné, aide, point de l'historique repris, suivi reçu par lien ; il vérifie aussi les molettes (choix, − et +, ‹ ›) et la lisibilité terrain (commandes de 48 px au moins, aucun texte sous 13 px, pas de défilement de côté, en 390 et 360 de large). Le scénario « situer » joue l'exemple de référence au pavé (rien de chiffré avant la relecture des deux mesures, phrase radio exacte, fiche retrouvée après rechargement, mesure ancienne signalée, question du drone, nouvelle intervention) ; ceux de la photo lisent de vraies photos de `test/photos/` : deux photos du drone immobile jusqu'à la phrase radio, avec une correction aux molettes et des valeurs à taper, puis la page rechargée ; photo refusée et repli sur la saisie, lecture abandonnée ; contrôles propres aux photos (comparer, corriger, reprendre, drone déplacé, cap face à la paroi). Playwright n'est pas une dépendance du dépôt (`npm i -g playwright`) : le scénario n'est pas lancé par la CI, il est à rejouer à la main après toute modification d'un module d'écran de `js/` (tout ce qui n'est pas « sans DOM » dans l'index), ou de l'ordre des tuiles dans `index.html`.

`e2e/favori.js` suit le favori Pat'rouille de bout en bout : l'appli le fournit (bouton à glisser, copie du script), puis il est lancé sur une fausse fiche intervention servie sous l'adresse de Pat'rouille, avec des données personnelles autour de la carte. Le scénario vérifie la liste obtenue (points, points superposés, doublons, cercle, zones, zone en creux, tracé signalé), qu'aucune donnée personnelle n'en sort, qu'aucune requête ne part et que rien n'est gardé ni modifié, puis que le lien « Ouvrir dans GPS ESAM » affiche le point dans l'appli sans lui dire de quelle fiche il vient, et que le favori se refuse hors d'une fiche avec carte.
