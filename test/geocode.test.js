// Lieu désigné par son nom dans un lien Google Maps : lecture du lien et recherche de son adresse (service simulé).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addressQuery, pickAddress, geocode, addressNote } from '../js/point/geocode.js';
import { parse } from '../js/core/parser.js';
import { mapsPlace } from '../js/core/gmaps.js';

// Cas réel du 14/12/2026 : lien suivi par le relais, puis le même lieu une fois la page chargée dans un navigateur
const NAMED =
  'https://www.google.com/maps/place/Auberge+de+Cl%C3%A9ment,+80+route+du+Grand-Serre,+26350+Valherbasse/data=!4m2!3m1!1s0x478acb6ab8d8a559:0xda7ecaf359f20174!18m1!1e1?entry=gps&coh=192189&g_ep=CAESBzI2LjUwLjEYACCenQoqTyw5NDIwNzM5NCwxMDA4NDgxMDIsMTAwODM4NTU4LDEwMDgyNzk3NSwxMDA4MzgzNTksMTIxODE2NDYxLDEwMDg0NTkzOCwxMDA4NDc0NDVCAkZS&skid=80f18c55-22b6-4d89-95e4-3be87681f070&g_st=ac';
const LOADED =
  'https://www.google.com/maps/place/Auberge+de+Cl%C3%A9ment/@45.2189744,5.1314072,799m/data=!3m2!1e3!4b1!4m6!3m5!1s0x478acb6ab8d8a559:0xda7ecaf359f20174!8m2!3d45.2189744!4d5.1314072!16s%2Fg%2F11vx65rs2m?entry=ttu&g_ep=EgoyMDI2MTIwOS4wIKXMDSoASAFQAw%3D%3D';

// réponse du service de géocodage de la Géoplateforme (même format que la Base Adresse Nationale)
function answer(type, score, lon = 5.13145, lat = 45.21893, label = '80 Route du Grand Serre 26350 Valherbasse') {
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: [lon, lat] }, properties: { label, score, type } }
    ]
  };
}

test('lien de lieu sans position : nom et adresse lus, aucun nombre du lien pris pour une coordonnée', () => {
  const r = parse(NAMED);
  assert.equal(r.ok, false);
  assert.equal(r.place, 'Auberge de Clément, 80 route du Grand-Serre, 26350 Valherbasse');
  assert.equal(mapsPlace('https://www.google.com/maps/search/Mairie+de+Biviers/data=!4m2'), 'Mairie de Biviers');
  assert.equal(mapsPlace('https://maps.google.com/maps?q=Refuge+de+la+Pra&ftid=0x1:0x2'), 'Refuge de la Pra');
  assert.equal(mapsPlace('https://www.google.com/maps/@45.1,5.2,14z'), null);
});

test('le même lieu, page chargée dans un navigateur : position exacte, fiable', () => {
  const r = parse(LOADED);
  assert.ok(r.ok);
  assert.equal(r.conf, 'ok');
  assert.equal(r.best.lat.toFixed(6), '45.218974');
  assert.equal(r.best.lon.toFixed(6), '5.131407');
});

test('adresse cherchée sans le nom du lieu', () => {
  assert.equal(
    addressQuery('Auberge de Clément, 80 route du Grand-Serre, 26350 Valherbasse'),
    '80 route du Grand-Serre, 26350 Valherbasse'
  );
  assert.equal(addressQuery('12 rue de la Gare, 38000 Grenoble'), '12 rue de la Gare, 38000 Grenoble');
  assert.equal(addressQuery('Mairie de Biviers'), 'Mairie de Biviers');
  assert.equal(addressQuery('Refuge de la Pra, Chamrousse'), 'Refuge de la Pra, Chamrousse');
});

test('seules une adresse ou une rue assez sûres sont retenues', () => {
  assert.deepEqual(pickAddress(answer('housenumber', 0.92)), {
    lat: 45.21893,
    lon: 5.13145,
    label: '80 Route du Grand Serre 26350 Valherbasse',
    kind: 'adresse'
  });
  assert.equal(pickAddress(answer('street', 0.8)).kind, 'rue seulement');
  assert.equal(pickAddress(answer('municipality', 0.95)), null); // commune : trop vague
  assert.equal(pickAddress(answer('locality', 0.9)), null);
  assert.equal(pickAddress(answer('housenumber', 0.4)), null); // peu sûr
  assert.equal(pickAddress(answer('housenumber', 0.9, 500, 45)), null);
  assert.equal(pickAddress({ features: [] }), null);
  assert.equal(pickAddress(null), null);
});

test('recherche en ligne : requête et réponse', async () => {
  let asked = '';
  globalThis.fetch = async (u) => {
    asked = String(u);
    return new Response(JSON.stringify(answer('housenumber', 0.92)), { status: 200 });
  };
  const a = await geocode('Auberge de Clément, 80 route du Grand-Serre, 26350 Valherbasse');
  assert.equal(
    asked,
    'https://data.geopf.fr/geocodage/search?q=80%20route%20du%20Grand-Serre%2C%2026350%20Valherbasse&index=address&limit=1'
  );
  assert.equal(a.lat, 45.21893);
  assert.match(addressNote(a), /80 Route du Grand Serre 26350 Valherbasse.*pas la position exacte du lieu/);
  globalThis.fetch = async () => new Response(JSON.stringify(answer('municipality', 0.9)), { status: 200 });
  await assert.rejects(geocode('Mairie de Biviers'), /introuvable ou trop vague/);
  globalThis.fetch = async () => {
    throw new TypeError('réseau');
  };
  await assert.rejects(geocode('x'), /injoignable/);
});
