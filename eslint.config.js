// Règles de qualité (npm run lint). La mise en forme relève de Prettier (npm run format), pas d'ESLint.
import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['vendor/', 'node_modules/'] },
  js.configs.recommended,
  {
    rules: {
      // catch (e) {} volontaire : presse-papier, stockage local ou capteurs indisponibles ne doivent rien bloquer
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
      // JavaScript actuel : const / let (portée de bloc), fonctions fléchées pour les rappels, propriétés abrégées
      'no-var': 'error',
      'prefer-const': 'error',
      'prefer-arrow-callback': 'error',
      'object-shorthand': 'error',
      'arrow-body-style': ['error', 'as-needed'],
      // pièges classiques
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'prefer-template': 'error',
      'no-duplicate-imports': 'error',
      'no-throw-literal': 'error',
      'no-implicit-coercion': ['error', { allow: ['!!', '+'] }],
      'no-console': ['error', { allow: ['error', 'warn'] }]
    }
  },
  {
    files: ['js/**/*.js'],
    languageOptions: {
      sourceType: 'module',
      // L (Leaflet), qrcode et Tesseract : bibliothèques de vendor/ chargées en script classique
      // HID (constante de map/los-calc.js) est aussi un nom du navigateur (WebHID) : retiré d'ici, pour qu'un import
      // oublié soit une erreur de lint et non une valeur fausse à l'écran
      globals: { ...globals.browser, L: 'readonly', qrcode: 'readonly', Tesseract: 'readonly', HID: 'off' }
    }
  },
  { files: ['sw.js'], languageOptions: { sourceType: 'script', globals: globals.serviceworker } },
  // relais des liens courts : Cloudflare Worker (module, API fetch des workers)
  { files: ['relais/**/*.js'], languageOptions: { sourceType: 'module', globals: globals.serviceworker } },
  {
    files: ['test/**/*.js', 'eslint.config.js', 'favori/build.js', 'outils/**/*.js'],
    languageOptions: { globals: globals.node }
  },
  // favori Pat'rouille : script classique lancé dans la page d'une fiche, qui y trouve sa carte (map) et Leaflet (L)
  {
    files: ['favori/patrouille.js'],
    languageOptions: { sourceType: 'script', globals: { ...globals.browser, map: 'readonly', L: 'readonly' } }
  },
  // essai de lecture : ces deux modules s'exécutent dans la page
  {
    files: ['outils/essai-page.js', 'outils/essai-ecrans.js'],
    languageOptions: { globals: globals.browser }
  },
  { files: ['favori/build.js', 'outils/index.js'], rules: { 'no-console': 'off' } },
  // scénario de bout en bout : script Node qui rend compte dans la console, et code exécuté dans la page
  {
    files: ['e2e/**/*.js'],
    languageOptions: { globals: { ...globals.node, ...globals.browser } },
    rules: { 'no-console': 'off' }
  }
];
