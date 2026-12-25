// Après la commande d'un pack, dans l'espace client : contenu (GET /api/auth/orders/:id/contenu) et modification
// (PUT /api/auth/orders/:id : autre pack, compléments de la semaine) tant que la commande est « En attente » et pas
// encore composée par l'équipe ; à la confirmation, la composition du pack s'ajoute aux compléments. Données fictives.
// Limite des commandes : 10 par heure et par compte, 30 par adresse IP (créations et modifications ensemble).
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const { demarrer, BACK } = require('./aide');

let ctx, c, P;
const col = (nom) => mongoose.connection.collection(nom);
const contenu = (cookie, id) => ctx.appel(cookie, 'GET', `/api/auth/orders/${id}/contenu`);
const modifier = (cookie, id, corps) => ctx.appel(cookie, 'PUT', `/api/auth/orders/${id}`, corps);
async function commander(cookie, formule = 'ahi-essentiel') {
  const r = await ctx.appel(cookie, 'POST', '/api/auth/save/orders', { formule });
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  return r.json.commande._id;
}
const modifiableDansLaListe = async (cookie, id) => (await ctx.appel(cookie, 'GET', '/api/auth/my-orders')).json.find(o => o._id === id)?.modifiable;
// Tous les nombres d'une réponse (pas les chiffres des identifiants)
const nombres = (v) => (typeof v === 'number' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(nombres) : []);

before(async () => {
  ctx = await demarrer();
  const Product = require(path.join(BACK, 'src/models/product'));
  const User = require(path.join(BACK, 'src/models/user'));
  const [riz, sucre, fromage, jus, cache, indispo] = await Product.create([
    { reference: 'P01', name: 'Riz test', type: 'base fixe', unit: 'kg', priceUnit: 777, quantites: { essentiel: 2, equilibre: 3 } },
    { reference: 'P02', name: 'Sucre test', type: 'base fixe', unit: 'kg', priceUnit: 333, quantites: { essentiel: 0.5, equilibre: 1 } },
    { reference: 'V01', name: 'Fromage test', type: 'extra', unit: 'paquet de 500 g', priceUnit: 1500, cetteSemaine: true },
    { reference: 'V02', name: 'Jus test', type: 'extra', unit: 'bouteille', priceUnit: 800, cetteSemaine: true },
    { reference: 'V03', name: 'Extra pas de la semaine', type: 'extra', unit: 'kg', priceUnit: 900, cetteSemaine: false },
    { reference: 'V04', name: 'Extra indisponible', type: 'extra', unit: 'kg', priceUnit: 700, cetteSemaine: true, statut: 'indisponible' },
  ]);
  P = { riz, sucre, fromage, jus, cache, indispo };
  await col('formules').updateOne({ slug: 'ahi-essentiel' }, { $set: { prixActuel: 9000 } });
  await col('formules').updateOne({ slug: 'ahi-equilibre' }, { $set: { prixActuel: 15000, prixCommercial: 14500 } });
  await col('formules').updateOne({ slug: 'ahi-confort' }, { $set: { prixActuel: 20000, bientotDisponible: true } });
  // Deux clients de plus, avec le mot de passe des comptes de demarrer()
  const hash = await bcrypt.hash('Essai-Local-2026', 4);
  for (const nom of ['client2', 'client3']) await User.create({ username: `Test ${nom}`, email: `${nom}@essai.local`, password: hash, role: 'user' });
  c = {};
  for (const role of ['admin', 'user', 'client2', 'client3']) c[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

let commandeUser;

test('commande en attente : contenu actuel du pack sans prix du catalogue, compléments de la semaine au prix du site', async () => {
  commandeUser = await commander(c.user);
  const r = await contenu(c.user, commandeUser);
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  const { reference, ...reste } = r.json;
  assert.match(reference, /^CMD-/);
  assert.deepStrictEqual(reste, {
    formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', statut: 'En attente', total: 9000,
    source: 'catalogue',
    lignes: [{ nom: 'Riz test', quantite: 2, unite: 'kg' }, { nom: 'Sucre test', quantite: 0.5, unite: 'kg' }],
    complements: [],
    modifiable: true,
    complementsDisponibles: [
      { produit: String(P.fromage._id), nom: 'Fromage test', prix: 1500, unite: 'paquet de 500 g' },
      { produit: String(P.jus._id), nom: 'Jus test', prix: 800, unite: 'bouteille' },
    ],
  });
  for (const prixCatalogue of [777, 333]) assert.ok(!nombres(r.json).includes(prixCatalogue), `prix du catalogue ${prixCatalogue} renvoyé`);
  assert.strictEqual(await modifiableDansLaListe(c.user, commandeUser), true, 'la liste des commandes dit « modifiable »');
});

test('modification : autre pack et compléments, prix fixé par le serveur, compléments gardés dans le contenu', async () => {
  const r = await modifier(c.user, commandeUser, {
    formule: 'ahi-equilibre',
    complements: [{ produit: String(P.fromage._id), quantite: 2 }, { produit: String(P.jus._id), quantite: 1 }],
    total: 1, // Ignoré : le client ne fixe jamais le prix
  });
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.strictEqual(r.json.commande.formule, 'AHI equilibre');
  assert.strictEqual(r.json.commande.total, 14500 + 2 * 1500 + 800);

  const enBase = await col('orders').findOne({ _id: new mongoose.Types.ObjectId(commandeUser) });
  assert.deepStrictEqual([enBase.formuleSlug, enBase.prixFormule, enBase.montantExtras, enBase.total], ['ahi-equilibre', 14500, 3800, 18300]);
  assert.strictEqual(await col('orderproductsnapshots').countDocuments({ orderId: enBase._id, isExtra: true }), 2);

  const lu = await contenu(c.user, commandeUser);
  assert.deepStrictEqual(lu.json.lignes, [{ nom: 'Riz test', quantite: 3, unite: 'kg' }, { nom: 'Sucre test', quantite: 1, unite: 'kg' }]);
  assert.deepStrictEqual(lu.json.complements, [
    { produit: String(P.fromage._id), nom: 'Fromage test', quantite: 2, unite: 'paquet de 500 g' },
    { produit: String(P.jus._id), nom: 'Jus test', quantite: 1, unite: 'bouteille' },
  ]);
  assert.strictEqual(lu.json.total, 18300);
  assert.strictEqual(lu.json.modifiable, true);
});

test('modifications refusées : pack fermé ou inconnu, complément non proposé, quantités ou liste invalides', async () => {
  const id2 = await commander(c.client2);
  const id3 = await commander(c.client3);
  const avec = (produit, quantite = 1) => ({ formule: 'ahi-essentiel', complements: [{ produit: String(produit), quantite }] });
  const cas = [
    [c.client2, id2, { formule: 'ahi-confort' }, 409],
    [c.client2, id2, { formule: 'ahi-inconnu' }, 404],
    [c.client2, id2, avec(P.cache._id), 400],
    [c.client2, id2, avec(P.indispo._id), 400],
    [c.client2, id2, avec(P.jus._id, 0), 400],
    [c.client3, id3, avec(P.jus._id, 11), 400],
    [c.client3, id3, avec(P.jus._id, 1.5), 400],
    [c.client3, id3, { formule: 'ahi-essentiel', complements: [{ produit: String(P.jus._id), quantite: 1 }, { produit: String(P.jus._id), quantite: 2 }] }, 400],
    [c.client3, id3, { formule: 'ahi-essentiel', complements: [{ produit: 'abc', quantite: 1 }] }, 400],
    [c.client3, id3, { complements: [] }, 400],
  ];
  for (const [cookie, id, corps, attendu] of cas) {
    const r = await modifier(cookie, id, corps);
    assert.strictEqual(r.statut, attendu, `${JSON.stringify(corps)} -> ${JSON.stringify(r)}`);
  }
  // Rien n'a changé
  const enBase = await col('orders').findOne({ _id: new mongoose.Types.ObjectId(id2) });
  assert.deepStrictEqual([enBase.formuleSlug, enBase.total], ['ahi-essentiel', 9000]);
});

test('la commande d’un autre client reste invisible, et un visiteur doit se connecter', async () => {
  const id2 = String((await col('orders').findOne({ userId: (await col('users').findOne({ email: 'client2@essai.local' }))._id }))._id);
  assert.strictEqual((await contenu(c.user, id2)).statut, 404);
  assert.strictEqual((await modifier(c.user, id2, { formule: 'ahi-essentiel' })).statut, 404);
  assert.strictEqual((await contenu(c.user, 'pas-un-id')).statut, 404);
  assert.strictEqual((await contenu(null, id2)).statut, 401);
  assert.strictEqual((await modifier(null, id2, { formule: 'ahi-essentiel' })).statut, 401);
});

test('commande déjà composée par l’équipe : plus modifiable par le client, contenu préparé affiché', async () => {
  // Ligne du pack posée par l'équipe (formulaire de l'admin) alors que la commande est encore « En attente »
  await col('orderproductsnapshots').insertOne({ orderId: new mongoose.Types.ObjectId(commandeUser), productId: P.riz._id, name: 'Riz test', quantity: 5, unit: 'kg', unitPrice: 777, totalPrice: 3885, isExtra: false });
  const r = await modifier(c.user, commandeUser, { formule: 'ahi-essentiel' });
  assert.strictEqual(r.statut, 409, JSON.stringify(r));
  assert.match(r.json.message, /WhatsApp/);
  const lu = await contenu(c.user, commandeUser);
  assert.strictEqual(lu.json.source, 'commande');
  assert.strictEqual(lu.json.modifiable, false);
  assert.deepStrictEqual(lu.json.complementsDisponibles, []);
  assert.deepStrictEqual(lu.json.lignes, [{ nom: 'Riz test', quantite: 5, unite: 'kg' }]);
  assert.strictEqual(await modifiableDansLaListe(c.user, commandeUser), false, 'composée par l’équipe : plus « modifiable » dans la liste');
});

test('confirmation par l’équipe : la composition du pack s’ajoute aux compléments du client, puis la commande est figée', async () => {
  const id3 = String((await col('orders').findOne({ userId: (await col('users').findOne({ email: 'client3@essai.local' }))._id }))._id);
  const ajout = await modifier(c.client3, id3, { formule: 'ahi-essentiel', complements: [{ produit: String(P.fromage._id), quantite: 1 }] });
  assert.strictEqual(ajout.statut, 200, JSON.stringify(ajout));

  const confirme = await ctx.appel(c.admin, 'PATCH', `/api/admin/orders/${id3}/status`, { statut: 'Confirmée' });
  assert.strictEqual(confirme.statut, 200, JSON.stringify(confirme));

  const enBase = await col('orders').findOne({ _id: new mongoose.Types.ObjectId(id3) });
  const lignes = await col('orderproductsnapshots').find({ orderId: enBase._id }).toArray();
  assert.strictEqual(enBase.productsSnapshot.length, 3);
  assert.deepStrictEqual(lignes.map(l => [l.name, l.quantity, l.isExtra]).sort(), [['Fromage test', 1, true], ['Riz test', 2, false], ['Sucre test', 0.5, false]]);
  assert.strictEqual(enBase.total, 9000 + 1500);

  const lu = await contenu(c.client3, id3);
  assert.strictEqual(lu.json.source, 'commande');
  assert.deepStrictEqual(lu.json.lignes, [{ nom: 'Riz test', quantite: 2, unite: 'kg' }, { nom: 'Sucre test', quantite: 0.5, unite: 'kg' }]);
  assert.deepStrictEqual(lu.json.complements.map(x => [x.nom, x.quantite]), [['Fromage test', 1]]);
  assert.strictEqual(lu.json.modifiable, false);
  assert.strictEqual(await modifiableDansLaListe(c.client3, id3), false);

  const refus = await modifier(c.client3, id3, { formule: 'ahi-equilibre' });
  assert.strictEqual(refus.statut, 409);
  assert.match(refus.json.message, /confirmée/);
});
