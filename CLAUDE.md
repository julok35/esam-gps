# GPS ESAM

Appli web de l'Équipe de Secours Animalier en Montagne : lit les coordonnées GPS d'une photo d'écran, d'un texte ou d'un
lien, et les transmet (partage, drone, carte, suivi d'un animal). Site statique sans build (modules ES, GitHub Pages),
utilisé sur téléphone en intervention. Tout est en français : interface, commentaires, commits.

## Commandes

```
npm test                                # une ligne de bilan, détail des seuls échecs (ne pas utiliser test:detail : 40 Ko)
npm run check                           # lint + mise en forme + tests : ce que vérifie la CI, à passer avant tout commit
npm run format                          # Prettier
npm run index                           # refait js/CLAUDE.md après ajout, retrait ou déplacement d'un module ou d'un export
npm run favori                          # refait js/share/favori-code.js après modification de favori/patrouille.js
npm run e2e:parcours -- --only <mot>    # scénarios navigateur dont le titre contient <mot> (30 s à 1 min)
npm run e2e                             # tous les scénarios (3 à 4 min) : seulement avant de livrer
npm run essai                           # lit les photos d'écran de test/photos (1 min) : ce qui est lu juste, faux, pas lu
```

## Où chercher

| Besoin                                                                           | Où                                                                          |
| -------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Quel module fait quoi, ce qu'il exporte, ses tests                               | `js/CLAUDE.md` (index fabriqué, à lire avant d'ouvrir du code)              |
| Chemin d'un point, structure d'un résultat de `parse()`, écrans, jetons de style | `docs/architecture.md`                                                      |
| Ce que fait l'appli pour l'utilisateur, fonction par fonction                    | `docs/fonctionnalites.md` (16 Ko : chercher par mot, ne pas lire en entier) |
| Tests, scénarios de bout en bout                                                 | `docs/tests.md`, `e2e/CLAUDE.md`                                            |
| Favori Pat'rouille, relais des liens courts                                      | `docs/favori.md`, `docs/relais.md`                                          |

Dossiers de `js/` : `core/` socle (util, parser, geo, formats, trust, kinds, nav) · `photo/` lecture d'une photo ·
`point/` tuile du point, correction, liens, historique · `drone/` Pilot 2 · `situer/` animal par rapport au secouriste
sur corde · `map/` carte, 3D, mesure, vue directe · `track/` suivi · `share/` partage, favori. `js/app.js` relie les
écrans.

## Lire peu

- Partir de l'index (`js/CLAUDE.md`), puis `grep -n` le nom cherché, puis Read avec `offset` et `limit` autour de la ligne.
  Ne pas lire en entier un fichier de plus de 400 lignes.
- Gros fichiers et leurs repères : `app.css` (une règle par ligne, sections `grep -n "^/\* " app.css`) ; `index.html`
  (écrans `id="scr-<nom>"`, tuiles `<details class="block tile" id="...">`, pictogrammes `<symbol id="i-...">` en tête) ;
  `e2e/parcours.js` (scénarios `grep -n "scene(" e2e/parcours.js`) ; modules JS (sections `// ---------- Titre`).
- Hors lecture et hors recherche (refusés par `.claude/settings.json`) : `vendor/` (17 Mo de bibliothèques réduites),
  `package-lock.json`, `js/share/favori-code.js` (fabriqué), `test/*.gz`. Si une tâche demande vraiment d'y lire
  (mise à jour d'une bibliothèque), le dire à l'utilisateur plutôt que de passer par une autre commande.
- Une recherche large (« où est géré X ? ») se confie à un sous-agent Explore, qui ne rend que la conclusion.

## Règles à tenir

1. **Rien de douteux n'est transmis.** Seul `trusted()` (`js/core/trust.js`) ouvre copie, partage, drone, formats et
   suivi. Ne jamais contourner ce contrôle.
2. **Version.** Toute modification d'un fichier de l'appli (`index.html`, `app.css`, `js/`, `sw.js`, `vendor/`) change
   `V` dans `sw.js` et `VERSION` dans `js/core/util.js`, à la même valeur. Fichier ajouté, retiré ou déplacé : liste
   `SHELL` de `sw.js`. Les tests le vérifient.
3. **Rangement.** Un calcul va dans un module sans DOM (`*-calc.js` à côté de l'écran du même nom), avec son test dans
   `test/`. `core/` n'importe aucun autre dossier. Aucun module de plus de 600 lignes : le découper
   par rôle avant d'y ajouter, sans changer le comportement (un test le refuse sinon). Un nouveau module commence par
   un commentaire `/* Rôle. */` (repris par l'index), puis `npm run index`.
4. **Photo seule et lot : les mêmes fonctions** à chaque étape (`js/photo/CLAUDE.md`).
5. **Texte venu de l'extérieur** (lecture, GPX, lien, réponse d'un service) : `esc()` avant d'entrer dans du HTML. Ni
   script ni style en ligne (Content-Security-Policy d'`index.html`) ; un nouveau service appelé s'ajoute à `connect-src`.
6. **Terrain.** Commandes de 48 px au moins (`--hit`), aucun texte sous 13 px, valeurs prises dans les jetons de `:root`.
   Textes de l'interface en mots simples, sans jargon.
7. **Module d'écran modifié** (tout ce qui n'est pas « sans DOM ») ou ordre des tuiles changé : rejouer les scénarios
   concernés (`npm run e2e:parcours -- --only <mot>`), la CI ne le fait pas. Un nom déplacé d'un module à l'autre : vérifier
   son import dans chaque fichier qui s'en sert (un nom qui existe aussi dans le navigateur échappe au lint).
8. **Favori Pat'rouille** : règles de confidentialité dans `favori/CLAUDE.md`. `relais/worker.js` ne se déploie pas
   tout seul (`docs/relais.md`).

## Commits

Message en français, une phrase qui dit ce qui change pour l'utilisateur, terminée par « version X.YY » quand l'appli
change. Une modification de la documentation ou des outils seule ne change pas la version.
