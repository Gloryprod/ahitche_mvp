// Groupes du SCA couverts par chaque pack (écran de la nutritionniste) : familles des fiches nutritionnelles, quantités
// du catalogue, compléments à proposer ; aucune donnée de client, aucun score. Données fictives.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');

let ctx;
const ROUTE = '/api/admin/nutrition/groupes-packs';

before(async () => {
  ctx = await demarrer();
  const Product = require(path.join(BACK, 'src/models/product'));
  const FicheNutrition = require(path.join(BACK, 'src/models/ficheNutrition'));
  const [riz, haricot, huile, sel, , banane, mangue, yaourt] = await Product.create([
    { reference: 'P01', name: 'Riz test', type: 'base fixe', unit: 'kg', priceUnit: 1, quantites: { essentiel: 2 } },
    { reference: 'P02', name: 'Haricot test', type: 'base fixe', unit: 'kg', priceUnit: 1, quantites: { essentiel: 1 } },
    { reference: 'P03', name: 'Huile test', type: 'base fixe', unit: 'L', priceUnit: 1, quantites: { essentiel: 1 } },
    { reference: 'P04', name: 'Sel test', type: 'base fixe', unit: 'kg', priceUnit: 1, quantites: { essentiel: 1 } },
    { reference: 'P05', name: 'Lait sans fiche', type: 'base fixe', unit: 'boîte', priceUnit: 1, quantites: { essentiel: 1 } },
    { reference: 'V01', name: 'Banane test', type: 'extra', unit: 'kg', priceUnit: 1, quantites: {}, cetteSemaine: true },
    { reference: 'V02', name: 'Mangue indisponible', type: 'extra', unit: 'kg', priceUnit: 1, quantites: {}, statut: 'indisponible' },
    { reference: 'V03', name: 'Yaourt test', type: 'extra', unit: 'pot', priceUnit: 1, quantites: { essentiel: 2 } },
  ]);
  await FicheNutrition.create([
    { produitId: riz._id, famille: 'cereales' }, { produitId: haricot._id, famille: 'legumineuses' },
    { produitId: huile._id, famille: 'huiles' }, { produitId: sel._id, famille: 'divers' },
    { produitId: banane._id, famille: 'fruits' }, { produitId: mangue._id, famille: 'fruits' },
    { produitId: yaourt._id, famille: 'laitiers' },
  ]);
  await mongoose.connection.collection('formules').updateOne({ slug: 'ahi-reserve' }, { $set: { statut: 'inactif' } });
});

after(async () => { await ctx?.arreter(); });

test('droits : admin et nutritionniste ; gestionnaire et client 403 ; visiteur 401', async () => {
  for (const [role, statut] of [['admin', 200], ['nutritionniste', 200], ['gestionnaire', 403], ['user', 403]]) {
    assert.strictEqual((await ctx.appel(await ctx.connexion(role), 'GET', ROUTE)).statut, statut, role);
  }
  assert.strictEqual((await ctx.appel(null, 'GET', ROUTE)).statut, 401);
});

test('groupes présents et absents, condiments, produits à classer, compléments à proposer', async () => {
  const r = await ctx.appel(await ctx.connexion('nutritionniste'), 'GET', ROUTE);
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.deepStrictEqual(r.json.groupes.map((g) => [g.code, g.poids]), [
    ['feculents', 2], ['legumineuses', 3], ['legumes', 1], ['fruits', 1], ['viandes-poissons-oeufs', 4], ['laitiers', 4], ['sucres', 0.5], ['huiles', 0.5],
  ]);
  assert.deepStrictEqual(r.json.packs.map((p) => p.type), ['essentiel', 'equilibre', 'confort', 'fraicheur'], 'packs actifs seulement');

  const [essentiel, equilibre] = r.json.packs;
  assert.deepStrictEqual(Object.keys(essentiel).sort(), ['aClasser', 'absents', 'bientotDisponible', 'complements', 'condiments', 'groupes', 'nom', 'type'], 'aucun score');
  assert.deepStrictEqual(essentiel.groupes, [
    { code: 'feculents', produits: [{ nom: 'Riz test', quantite: 2, unite: 'kg' }] },
    { code: 'legumineuses', produits: [{ nom: 'Haricot test', quantite: 1, unite: 'kg' }] },
    { code: 'laitiers', produits: [{ nom: 'Yaourt test', quantite: 2, unite: 'pot' }] }, // Un extra (V) du pack compte aussi
    { code: 'huiles', produits: [{ nom: 'Huile test', quantite: 1, unite: 'L' }] },
  ]);
  assert.deepStrictEqual(essentiel.absents, ['legumes', 'fruits', 'viandes-poissons-oeufs', 'sucres']);
  assert.deepStrictEqual(essentiel.condiments, ['Sel test'], '« Divers » hors des 8 groupes');
  assert.deepStrictEqual(essentiel.aClasser, ['Lait sans fiche']);
  // Extras disponibles hors du pack, d'un groupe absent (la mangue indisponible n'est pas proposée)
  assert.deepStrictEqual(essentiel.complements, [{ code: 'fruits', produits: [{ nom: 'Banane test', cetteSemaine: true }] }]);

  // Pack sans produit : 8 groupes absents ; le yaourt, hors de ce pack, devient un complément à proposer
  assert.deepStrictEqual([equilibre.groupes, equilibre.absents.length], [[], 8]);
  assert.deepStrictEqual(equilibre.complements.map((c) => [c.code, c.produits.map((p) => p.nom)]), [['fruits', ['Banane test']], ['laitiers', ['Yaourt test']]]);
});
