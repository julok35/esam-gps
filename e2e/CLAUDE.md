# Scénarios de bout en bout

Playwright (hors dépôt) ; la CI ne les lance pas. Description : `docs/tests.md`.

- `npm run e2e:parcours -- --only <mot>` ne joue que les scénarios dont le titre contient `<mot>` (carte, suivi, lot,
  sécurité, écrans, molettes, terrain, vue directe...). `npm run e2e` joue tout (3 à 4 minutes) : avant de livrer.
- `parcours.js` fait 1 500 lignes : ne pas le lire en entier. `grep -n "scene(" e2e/parcours.js` liste les scénarios ;
  les outils communs (`open`, `goTab`, `readOne`, `readLot`, `tool`) sont avant « // ---------- Scénarios ».
- Un scénario qui échoue affiche son titre et les six premières lignes de l'erreur. Une erreur de script dans la page
  compte comme un échec (`pageerror`), sauf si l'appli la rattrape (`try` / `catch` autour d'un appel réseau) : elle se
  voit alors comme une attente dépassée (`Timeout ... waiting for locator`). La chercher en écrivant l'erreur rattrapée
  dans la console le temps du diagnostic, pas en relisant le code.
- Tout appel hors de la page est coupé (`open`) ; un scénario qui a besoin d'altitudes ou de tuiles les simule par
  `page.route`.
