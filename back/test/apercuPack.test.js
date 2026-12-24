// Aperçu d'un pack avant la commande (GET /api/auth/formules/:slug/contenu) : comptes connectés, packs ouverts à la
// commande seulement, produits vendus du catalogue avec leurs quantités, jamais le prix du catalogue. Données fictives.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');

let ctx, client;
const col = (nom) => mongoose.connection.collection(nom);
const route = (slug) => `/api/auth/formules/${slug}/contenu`;

before(async () => {
  ctx = await demarrer();
  const Product = require(path.join(BACK, 'src/models/product'));
  await Product.create([
    { reference: 'P01', name: 'Riz test', type: 'base fixe', unit: 'kg', priceUnit: 777, quantites: { essentiel: 2, confort: 4 } },
    { reference: 'P02', name: 'Sucre test', type: 'base fixe', unit: 'kg', priceUnit: 333, quantites: { essentiel: 0.5 } },
    { reference: 'V01', name: 'Extra du pack', type: 'extra', unit: 'paquet', priceUnit: 555, quantites: { essentiel: 3 } },
    { reference: 'V02', name: 'Extra à la demande', type: 'extra', unit: 'kg', priceUnit: 444, quantites: {} },
    { reference: 'M01', name: 'Maïs grain', type: 'matière première', unit: 'kg', priceUnit: 111, quantites: { essentiel: 5 } },
    { reference: 'P03', name: 'Produit supprimé', type: 'base fixe', unit: 'kg', priceUnit: 222, quantites: { essentiel: 1 }, deletedAt: new Date() },
    { reference: 'P04', name: 'Hors pack', type: 'base fixe', unit: 'kg', priceUnit: 666, quantites: { essentiel: 0 } },
  ]);
  await col('formules').updateOne({ slug: 'ahi-essentiel' }, { $set: { prixActuel: 9000, prixCommercial: 9999 } });
  await col('formules').updateOne({ slug: 'ahi-confort' }, { $set: { prixActuel: 20000, bientotDisponible: true } });
  await col('formules').updateOne({ slug: 'ahi-reserve' }, { $set: { prixActuel: 30000, statut: 'inactif' } });
  client = await ctx.connexion('user');
});

after(async () => { await ctx?.arreter(); });

test('contenu d’un pack ouvert : produits vendus et quantités, prix de vente, jamais le prix du catalogue', async () => {
  const r = await ctx.appel(client, 'GET', route('ahi-essentiel'));
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.deepStrictEqual(r.json, {
    slug: 'ahi-essentiel',
    nom: 'AHI essentiel',
    prix: 9999, // Prix fixé par l'admin, comme la vitrine
    lignes: [
      { nom: 'Riz test', quantite: 2, unite: 'kg' },
      { nom: 'Sucre test', quantite: 0.5, unite: 'kg' },
      { nom: 'Extra du pack', quantite: 3, unite: 'paquet' },
    ],
  });
  for (const prixCatalogue of ['777', '333', '555']) assert.ok(!JSON.stringify(r.json).includes(prixCatalogue), `prix du catalogue ${prixCatalogue} renvoyé`);
});

test('pack sans aperçu : sans prix, bientôt disponible, inactif, inconnu ou mal écrit', async () => {
  for (const slug of ['ahi-equilibre', 'ahi-confort', 'ahi-reserve', 'ahi-inconnu', 'essentiel', 'ahi-Essentiel', 'ahi-a%24b']) {
    const r = await ctx.appel(client, 'GET', route(slug));
    assert.strictEqual(r.statut, 404, `${slug} -> ${JSON.stringify(r)}`);
  }
});

test('aperçu réservé aux comptes connectés', async () => {
  assert.strictEqual((await ctx.appel(null, 'GET', route('ahi-essentiel'))).statut, 401);
});
