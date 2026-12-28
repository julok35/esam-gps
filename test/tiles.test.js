import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tilesFor } from '../js/core/util.js';

test('tuiles : état gardé par une version précédente, les nouveaux défauts s’appliquent', () => {
  // page d'un seul tenant, puis six écrans : les tuiles seules ou premières sur leur écran (transmettre, suivi, autres
  // formats, drone, carte) reprennent leur défaut, ouvertes ; les autres choix restent
  assert.deepEqual(
    tilesFor({ shareCard: false, trackCard: false, mapCard: false, eqCard: false, pilotCard: false, inCard: false }),
    { _v: 3, inCard: false }
  );
  assert.deepEqual(tilesFor({ _v: 2, mapCard: false, histCard: true }), { _v: 3, histCard: true });
  // état déjà à la version courante : gardé tel quel, y compris une tuile repliée depuis
  const cur = { _v: 3, shareCard: false, trackCard: false };
  assert.equal(tilesFor(cur), cur);
  // rien ou n'importe quoi : les défauts de la page
  assert.deepEqual(tilesFor(null), { _v: 3 });
  assert.deepEqual(tilesFor([]), { _v: 3 });
  assert.deepEqual(tilesFor({ histCard: 'oui' }), { _v: 3 });
});
