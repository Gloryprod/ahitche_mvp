// Unités modifiables dans l'écran Référentiel (conversion du stock, des quantités non envoyées et de la fiche
// nutritionnelle, historique des unités, repères sur une livraison dans l'ancienne unité), blocage d'un changement
// d'unité dangereux dans Produits, garde-fou à l'ouverture d'un pack et route « preparation » (partie 1) ; nouveau
// pack créé à partir des quantités d'un pack existant et produits variables (V) dans un pack (partie 2).
// Données et prix fictifs.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');
const { syntheseCouts } = require(path.join(BACK, 'src/services/compositionService'));
const { facteurUnite } = require(path.join(BACK, 'src/services/referentielService'));

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const R = '/api/admin/referentiel';
const F = '/api/admin/formulas';
const JOUR = 86400 * 1000;
let ctx, c, Product, FicheNutrition, Order, Snap, LotStockFifo, MouvementStock, AuditLog, four;
const P = {};
const col = (nom) => mongoose.connection.collection(nom);
const enregistrer = (cookie, lignes, appliquer = false) => ctx.appel(cookie, 'POST', `${R}/enregistrer`, { lignes, appliquer });
const etat = async () => JSON.stringify(await Promise.all(['products', 'lotstockfifos', 'mouvementstocks', 'fichenutritions', 'auditlogs'].map((n) => col(n).find({}).sort({ _id: 1 }).toArray())));
const produit = (cle) => Product.findById(P[cle]._id).lean();
const entree = (cle, quantiteRecue, prix) => ctx.appel(c.admin, 'POST', '/api/admin/stock/lots', { productId: P[cle]._id, fournisseurId: four._id, quantiteRecue, prixAchatUnitaire: prix, creerDepense: false });
// Formulaire complet de l'écran Produits (un champ absent y vaut « vide »)
const modifier = async (cle, modif) => {
  const p = await produit(cle);
  return ctx.appel(c.admin, 'PUT', `/api/admin/products/${p._id}`, {
    reference: p.reference, name: p.name, unit: p.unit, type: p.type, priceUnit: p.priceUnit, seuilAlerte: p.seuilAlerte, quantites: p.quantites, ...modif,
  });
};
const composition = async (type) => (await ctx.appel(c.admin, 'GET', `${F}/${type}`)).json;

before(async () => {
  ctx = await demarrer();
  [Product, FicheNutrition, Order, Snap, AuditLog] = ['product', 'ficheNutrition', 'order', 'orderProductSnapshot', 'auditLog'].map(modele);
  ({ LotStockFifo, MouvementStock } = modele('stock'));
  for (const [cle, champs] of Object.entries({
    coq: { reference: 'P01', name: 'Coquillettes test', unit: 'kg', priceUnit: 1000, quantites: { essentiel: 1, equilibre: 2, confort: 3 }, seuilAlerte: 2, prixVip: 900 },
    riz: { reference: 'P02', name: 'Riz test', unit: 'kg', priceUnit: 500, quantites: { essentiel: 2, equilibre: 4 } },
    sel: { reference: 'P03', name: 'Sel test', unit: 'kg', priceUnit: 100, quantites: { essentiel: 1 } },
    huile: { reference: 'P04', name: 'Huile test', unit: 'L', priceUnit: 900, quantites: { confort: 1 } }, // Dans un pack, sans stock
    sucre: { reference: 'P05', name: 'Sucre test', unit: 'kg', priceUnit: 600 }, // Seulement dans une commande
    poisson: { reference: 'V01', name: 'Poisson test', type: 'extra', unit: 'kg', priceUnit: 300 },
    ancien: { reference: 'P09', name: 'Ancien test', unit: 'kg', priceUnit: 50, quantites: { essentiel: 1 }, deletedAt: new Date() },
    mais: { reference: 'MP01', name: 'Maïs test', type: 'matière première', unit: 'kg', priceUnit: 80 },
    carton: { reference: 'EMB01', name: 'Carton test', type: 'fourniture', unit: 'unité', priceUnit: 50 },
  })) P[cle] = await Product.create({ type: 'base fixe', ...champs });
  four = await modele('partner').create({ nom: 'Fournisseur test', type: 'Fournisseur', actif: true });
  await FicheNutrition.create({
    produitId: P.coq._id, famille: 'cereales', poidsUniteG: 1000, partComestiblePct: 100,
    pour100g: { energieKcal: 350, proteinesG: 12, lipidesG: 1, glucidesG: 70 }, source: { base: 'Autre', note: 'Valeur fictive des tests' }, etat: 'Validée',
  });
  c = {};
  for (const role of ['admin', 'comptable', 'coordinateur', 'gestionnaire', 'nutritionniste', 'user']) c[role] = await ctx.connexion(role);
  assert.strictEqual((await entree('coq', 3, 1000)).statut, 201); // 3 kg à 1 000
  // Coquillettes livrées en kilos il y a 10 jours ; sucre dans une commande en attente
  const livree = await Order.create({ userId: ctx.comptes.user._id, reference: 'CMD-T1', formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', total: 1000, modePaiement: 'Espèces', statut: 'Livrée', dateLivraison: new Date(Date.now() - 10 * JOUR) });
  await Snap.create({ orderId: livree._id, productId: P.coq._id, name: 'Coquillettes test', quantity: 2, unit: 'kg' });
  const attente = await Order.create({ userId: ctx.comptes.user._id, reference: 'CMD-T2', formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', total: 1000, modePaiement: 'Espèces', statut: 'En attente' });
  await Snap.create({ orderId: attente._id, productId: P.sucre._id, name: 'Sucre test', quantity: 1, unit: 'kg' });
});

after(async () => { await ctx?.arreter(); });

// ---------------------------------------------------------------- Partie 1

test('écran : corps forgés (unité, conversion) refusés, rien n’est écrit ; droits inchangés', async () => {
  const avant = await etat();
  const L = { reference: 'P01', produit: 'Coquillettes test', prix: 200 };
  for (const [ligne, motif] of [
    [{ ...L, unite: 5 }, /unité invalide/], [{ ...L, unite: '' }, /unité invalide/], [{ ...L, unite: ' \t ' }, /unité invalide/],
    [{ ...L, unite: 'x'.repeat(41) }, /unité invalide/], [{ ...L, unite: { $ne: '' } }, /unité invalide/], [{ ...L, unite: ['kg'] }, /unité invalide/],
    [{ ...L, unite: 'sachet', conversion: '5' }, /conversion invalide/], [{ ...L, unite: 'sachet', conversion: 0 }, /conversion invalide/],
    [{ ...L, unite: 'sachet', conversion: -2 }, /conversion invalide/], [{ ...L, unite: 'sachet', conversion: 1001 }, /conversion invalide/],
    [{ ...L, unite: 'sachet', conversion: { $gt: 0 } }, /conversion invalide/], [{ ...L, unite: 'sachet', conversion: true }, /conversion invalide/],
  ]) {
    const r = await enregistrer(c.admin, [ligne], true);
    assert.ok(r.statut === 400 && motif.test(r.json?.message) && !r.json.lignes, `${JSON.stringify(ligne)} : ${JSON.stringify(r)}`);
  }
  const conv = { ...L, unite: 'sachet de 200 g', conversion: 5 };
  for (const role of ['gestionnaire', 'nutritionniste', 'coordinateur', 'user']) assert.strictEqual((await enregistrer(c[role], [conv], true)).statut, 403, role);
  assert.strictEqual((await enregistrer(null, [conv], true)).statut, 401);
  assert.strictEqual(await etat(), avant);
});

test('écran : simple changement d’écriture accepté sans conversion, sans historique', async () => {
  const sim = await enregistrer(c.admin, [{ reference: 'P02', produit: 'Riz test', unite: ' KG ' }]);
  assert.strictEqual(sim.statut, 200, JSON.stringify(sim));
  assert.deepStrictEqual([sim.json.lignes[0].statut, sim.json.lignes[0].changements], ['modification', ["libellé de l'unité « kg » → « KG »"]]);
  const r = await enregistrer(c.admin, [{ reference: 'P02', produit: 'Riz test', unite: 'KG' }], true);
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  const riz = await produit('riz');
  assert.deepStrictEqual([riz.unit, riz.quantites.essentiel, riz.quantites.equilibre, riz.priceUnit, riz.historiqueUnites], ['KG', 2, 4, 500, []]);
});

test('écran : unité changée sans conversion, ou conversion sans prix : ligne refusée', async () => {
  const avant = await etat();
  const r = await enregistrer(c.admin, [
    { reference: 'P01', produit: 'Coquillettes test', unite: 'sachet de 200 g', prix: 200 },
    { reference: 'P03', produit: 'Sel test', unite: 'sachet de 500 g', conversion: 2 },
  ], true);
  assert.strictEqual(r.statut, 400, JSON.stringify(r));
  assert.deepStrictEqual(r.json.lignes.map((l) => l.messages), [
    ['Unité « kg » en base, « sachet de 200 g » dans le tableau, sans conversion'],
    ['Une conversion exige le prix de la nouvelle unité'],
  ]);
  assert.strictEqual(await etat(), avant);
});

const CONVERSION = [{ reference: 'P01', produit: 'Coquillettes test', unite: 'sachet de 200 g', conversion: 5, prix: 200 }];

test('écran : conversion, aperçu complet sans écriture, puis application par le comptable (stock, quantités, fiche, historique, journal)', async () => {
  const avant = await etat();
  const sim = await enregistrer(c.admin, CONVERSION);
  assert.strictEqual(sim.statut, 200, JSON.stringify(sim));
  assert.deepStrictEqual(sim.json.lignes[0].changements, [
    'unité kg → sachet de 200 g (×5)',
    'prix 1000 → 200',
    'quantités Ess 1 · Équ 2 · Conf 3 · Rés — · Fra — → Ess 5 · Équ 10 · Conf 15 · Rés — · Fra —',
    "seuil d'alerte 2 → 10",
    'prix VIP : 900 → 180',
    "fiche nutritionnelle : poids d'une unité 1000 → 200 g",
    '1 lot(s), 1 mouvement(s), 0 manque(s), 0 bon(s) convertis',
  ]);
  assert.strictEqual(await etat(), avant, 'aperçu : rien n’est écrit');

  const r = await enregistrer(c.comptable, CONVERSION, true);
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.ok(r.json.lignes[0].changements.includes('prix VIP modifié') && !JSON.stringify(r.json).includes('180'), 'prix VIP masqué pour le comptable');
  const coq = await produit('coq');
  assert.deepStrictEqual([coq.unit, coq.priceUnit, coq.seuilAlerte, coq.prixVip, coq.quantites.essentiel, coq.quantites.equilibre, coq.quantites.confort, coq.quantites.reserve],
    ['sachet de 200 g', 200, 10, 180, 5, 10, 15, null]);
  assert.deepStrictEqual(coq.historiqueUnites.map(({ ancienne, nouvelle, facteur }) => ({ ancienne, nouvelle, facteur })), [{ ancienne: 'kg', nouvelle: 'sachet de 200 g', facteur: 5 }]);
  assert.ok(coq.historiqueUnites[0].date instanceof Date);
  const lot = await LotStockFifo.findOne({ product: P.coq._id }).lean();
  assert.deepStrictEqual([lot.quantiteInitiale, lot.quantiteRestante, lot.prixAchatUnitaire], [15, 15, 200]);
  assert.strictEqual((await MouvementStock.findOne({ product: P.coq._id }).lean()).quantite, 15);
  const fiche = await FicheNutrition.findOne({ produitId: P.coq._id }).lean();
  assert.deepStrictEqual([fiche.poidsUniteG, fiche.etat, fiche.pour100g.energieKcal], [200, 'Validée', 350], 'fiche convertie, état et valeurs pour 100 g inchangés');
  const journal = await AuditLog.findOne({ entite: 'Produit', entiteId: String(P.coq._id), role: 'comptable' }).lean();
  assert.match(journal.resume, /^Produit P01 · Coquillettes test \(écran Référentiel\) : unité kg → sachet de 200 g \(×5\) ;.*fiche nutritionnelle : poids d'une unité 1000 → 200 g/);

  const relance = await enregistrer(c.admin, CONVERSION, true);
  assert.strictEqual(relance.statut, 200, 'relance : rien à convertir');
  assert.strictEqual((await produit('coq')).historiqueUnites.length, 1, 'jamais converti deux fois');
});

test('écran : quantités envoyées prises telles quelles, les autres converties', async () => {
  const r = await enregistrer(c.admin, [{ reference: 'P02', produit: 'Riz test', unite: 'sac de 5 kg', conversion: 0.2, prix: 2500, quantites: { essentiel: 0.5 } }], true);
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.ok(r.json.lignes[0].changements.includes('quantités Ess 2 · Équ 4 · Conf — · Rés — · Fra — → Ess 0,5 · Équ 0,8 · Conf — · Rés — · Fra —'), JSON.stringify(r.json.lignes[0]));
  const riz = await produit('riz');
  assert.deepStrictEqual([riz.unit, riz.priceUnit, riz.quantites.essentiel, riz.quantites.equilibre], ['sac de 5 kg', 2500, 0.5, 0.8]);
  assert.deepStrictEqual(riz.historiqueUnites.map((h) => [h.ancienne, h.nouvelle, h.facteur]), [['KG', 'sac de 5 kg', 0.2]]);
});

test('import par collage : règle inchangée (quantités « = » gardées sans conversion), historique enregistré', async () => {
  const texte = 'reference;produit;unite;prix_unitaire_fcfa;conversion;quantite_essentiel\nP03;Sel test;sachet de 500 g;50;2;=';
  const r = await ctx.appel(c.admin, 'POST', '/api/admin/products/referentiel/import', { texte, appliquer: true });
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  const sel = await produit('sel');
  assert.deepStrictEqual([sel.unit, sel.priceUnit, sel.quantites.essentiel], ['sachet de 500 g', 50, 1]);
  assert.deepStrictEqual(sel.historiqueUnites.map((h) => [h.ancienne, h.nouvelle, h.facteur]), [['kg', 'sachet de 500 g', 2]]);
});

test('repères : une livraison dans l’ancienne unité est comptée après conversion (historique des unités)', async () => {
  // Calcul du facteur : chemin dans l'historique, unités normalisées, sans chemin = null
  const h = [{ ancienne: 'kg', nouvelle: 'sachet', facteur: 5 }, { ancienne: 'Sachet', nouvelle: 'boîte', facteur: 0.5 }];
  assert.deepStrictEqual([facteurUnite(h, 'KG', 'boite'), facteurUnite(h, 'sachet', 'boîte'), facteurUnite(h, 'boîte', 'boîte'), facteurUnite(h, 'sac', 'boîte'), facteurUnite([], 'kg', 'sac')], [2.5, 0.5, 1, null, null]);

  const valeurs = {
    coefficients: { '6-12': 0.5, '13-17': 0.8, '18-59': 1, '60+': 0.9 },
    energieReferenceKcal: 2000, sourceEnergie: 'Source fictive des tests',
    fruitsLegumesMinG: 100, sourceFruitsLegumes: 'Source fictive', lipidesMaxPct: 40, sourceLipides: 'Source fictive',
    regles: [
      { id: 'fl', indicateur: 'fruitsLegumes', seuil: null, texte: '{valeur} g/{repere} g', famillesSuggerees: ['legumes'] },
      { id: 'poisson', indicateur: 'familleAbsente', famille: 'poissons', seuil: null, texte: 'Pas de poisson.', famillesSuggerees: ['poissons'] },
    ],
    objectifs: [],
  };
  assert.strictEqual((await ctx.appel(c.nutritionniste, 'PUT', '/api/admin/nutrition/reperes', { valeurs })).statut, 200);
  assert.strictEqual((await ctx.appel(c.admin, 'POST', '/api/admin/nutrition/reperes/publier')).statut, 200);
  assert.strictEqual((await ctx.appel(c.admin, 'PATCH', '/api/admin/nutrition/reperes/ouverture', { ouvert: true })).statut, 200);
  assert.strictEqual((await ctx.appel(c.user, 'PUT', '/api/auth/nutrition', { foyer: { '18-59': 1 }, consentement: true })).statut, 201);
  const activation = await ctx.appel(c.user, 'POST', '/api/auth/nutrition/analyse', { consentement: true, version: modele('nutrition').VERSION_ANALYSE, accordWhatsApp: false });
  assert.strictEqual(activation.statut, 200, JSON.stringify(activation));

  const r = await ctx.appel(c.user, 'GET', '/api/auth/nutrition/reperes');
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  // 2 kg livrés = 10 sachets de 200 g (fiche convertie) = 2 000 g, comme avant le changement d'unité
  assert.strictEqual(r.json.familles.find((f) => f.code === 'cereales').grammes, 2000, JSON.stringify(r.json.familles));
  assert.deepStrictEqual(r.json.produitsNonComptes, []);
});

test('Produits : 409 si l’unité change vraiment sur un produit qui a un historique ; libre sinon', async () => {
  const MESSAGE = "Ce produit a déjà du stock ou des commandes : changez son unité depuis l'écran Référentiel, qui convertit le stock et les quantités.";
  for (const [cle, unit] of [['coq', 'kg'], ['huile', 'bidon'], ['sucre', 'sac']]) { // stock ; quantité dans un pack ; ligne de commande
    const r = await modifier(cle, { unit });
    assert.ok(r.statut === 409 && r.json.message === MESSAGE, `${cle} : ${JSON.stringify(r)}`);
  }
  assert.strictEqual((await produit('coq')).unit, 'sachet de 200 g');
  const ecriture = await modifier('coq', { unit: 'Sachet De 200 G', commentaire: 'Écriture seulement' });
  assert.strictEqual(ecriture.statut, 200, JSON.stringify(ecriture));
  assert.strictEqual((await modifier('huile', { priceUnit: 950 })).statut, 200, 'autres champs : libres');
  const cree = await ctx.appel(c.admin, 'POST', '/api/admin/products', { name: 'Nouveau test', unit: 'kg', type: 'base fixe', priceUnit: 10 });
  assert.strictEqual(cree.statut, 201, JSON.stringify(cree));
  const libre = await ctx.appel(c.admin, 'PUT', `/api/admin/products/${cree.json._id}`, { name: 'Nouveau test', unit: 'boîte', type: 'base fixe', priceUnit: 10 });
  assert.ok(libre.statut === 200 && libre.json.unit === 'boîte', 'sans historique : libre');
});

test('ouverture d’un pack : refus sans prix, sans produit ; ouverture quand tout est prêt ; retour « bientôt disponible » toujours possible', async () => {
  const cree = await ctx.appel(c.admin, 'POST', F, { type: 'ouvtest', nom: 'AHI Ouverture test', cible: 'test', bientotDisponible: true });
  assert.ok(cree.statut === 201 && cree.json.copies === 0, JSON.stringify(cree));
  const ouvrir = () => ctx.appel(c.admin, 'PATCH', `${F}/ouvtest/disponibilite`, { bientotDisponible: false });
  const preparation = async () => (await ctx.appel(c.admin, 'GET', `${F}/ouvtest/preparation`)).json;

  let r = await ouvrir();
  assert.ok(r.statut === 409 && r.json.message === 'Pour ouvrir AHI Ouverture test à la commande, il manque : le prix de vente ; les produits du pack (Référentiel).', JSON.stringify(r));
  assert.deepStrictEqual(await preparation(), { prixVente: null, nbProduits: 0, carteSiteVisible: false, ouvert: false, carteSite: 'fermee', champsManquants: [] });
  assert.strictEqual((await ctx.appel(c.admin, 'PATCH', `${F}/ouvtest/price`, { prixFixe: 4000 })).statut, 200);
  // Matière première ou produit supprimé avec une quantité : jamais comptés
  await col('products').updateMany({ _id: { $in: [P.mais._id, P.ancien._id] } }, { $set: { 'quantites.ouvtest': 2 } });
  r = await ouvrir();
  assert.ok(r.statut === 409 && r.json.message === 'Pour ouvrir AHI Ouverture test à la commande, il manque : les produits du pack (Référentiel).', JSON.stringify(r));
  assert.strictEqual((await col('formules').findOne({ slug: 'ahi-ouvtest' })).bientotDisponible, true, 'refus : rien de changé');

  assert.strictEqual((await enregistrer(c.admin, [{ reference: 'P04', produit: 'Huile test', quantites: { ouvtest: 1 } }], true)).statut, 201);
  assert.deepStrictEqual(await preparation(), { prixVente: 4000, nbProduits: 1, carteSiteVisible: false, ouvert: false, carteSite: 'fermee', champsManquants: [] });
  r = await ouvrir();
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.ok(await col('auditlogs').findOne({ entite: 'Formule', resume: 'AHI Ouverture test : ouvert à la commande' }));
  assert.strictEqual((await preparation()).ouvert, true);

  // Retour « bientôt disponible » : toujours possible, même sans prix ni produit
  await col('formules').updateOne({ slug: 'ahi-ouvtest' }, { $set: { prixCommercial: null, prixActuel: null } });
  r = await ctx.appel(c.admin, 'PATCH', `${F}/ouvtest/disponibilite`, { bientotDisponible: true });
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.strictEqual((await preparation()).ouvert, false);
  assert.strictEqual((await ctx.appel(c.gestionnaire, 'PATCH', `${F}/ouvtest/disponibilite`, { bientotDisponible: false })).statut, 403);
});

test('preparation : forme, droits (données de base en lecture), entrées invalides, carte du site', async () => {
  for (const role of ['admin', 'gestionnaire', 'comptable', 'coordinateur', 'nutritionniste']) {
    const r = await ctx.appel(c[role], 'GET', `${F}/essentiel/preparation`);
    assert.strictEqual(r.statut, 200, `${role} : ${JSON.stringify(r)}`);
  }
  assert.strictEqual((await ctx.appel(c.user, 'GET', `${F}/essentiel/preparation`)).statut, 403);
  assert.strictEqual((await ctx.appel(null, 'GET', `${F}/essentiel/preparation`)).statut, 401);
  assert.strictEqual((await ctx.appel(c.admin, 'GET', `${F}/Ess!/preparation`)).statut, 400);
  assert.strictEqual((await ctx.appel(c.admin, 'GET', `${F}/inconnu/preparation`)).statut, 404);
  // Essentiel : prix vide dans les tests, 3 produits (P01, P02, P03), carte par défaut affichée (rien de publié)
  assert.deepStrictEqual((await ctx.appel(c.admin, 'GET', `${F}/essentiel/preparation`)).json, { prixVente: null, nbProduits: 3, carteSiteVisible: true, ouvert: true, carteSite: 'fermee', champsManquants: [] });
  const ContenuSite = modele('contenuSite');
  await ContenuSite.collection.insertOne({ cle: 'formules', valeurs: 'illisible', versions: [] });
  assert.strictEqual((await ctx.appel(c.admin, 'GET', `${F}/essentiel/preparation`)).json.carteSiteVisible, null, 'contenu illisible : inconnu');
  await ContenuSite.collection.deleteOne({ cle: 'formules' });
});

// ---------------------------------------------------------------- Partie 2

let avant3;
const resumeComposition = (compo) => compo.items.map((i) => [i.name, i.quantity]);

test('création avec « depuis » : copie exacte dans la transaction, journal, copies ; « depuis » inconnu ; sans « depuis »', async () => {
  // Matière première et fourniture avec une quantité forcée en base : jamais copiées
  await col('products').updateMany({ _id: { $in: [P.mais._id, P.carton._id] } }, { $set: { 'quantites.essentiel': 4 } });
  avant3 = await Promise.all(['essentiel', 'equilibre', 'confort'].map(async (t) => resumeComposition(await composition(t))));

  const PACK = { type: 'etudiant', nom: 'AHI Étudiant test', cible: '1 étudiant · par mois', prix: 5000 };
  for (const depuis of ['inconnu', '', 'Essentiel', 12, { $gt: '' }, ['essentiel'], 'etudiant']) {
    const r = await ctx.appel(c.admin, 'POST', F, { ...PACK, depuis });
    assert.ok(r.statut === 400 && r.json.message === 'Pack de départ inconnu : choisissez un pack existant, ou aucun (pack vide).', `${JSON.stringify(depuis)} : ${JSON.stringify(r)}`);
  }
  assert.strictEqual(await col('formules').countDocuments({ slug: 'ahi-etudiant' }), 0, 'refus : pack non créé');
  assert.strictEqual((await ctx.appel(c.comptable, 'POST', F, { ...PACK, depuis: 'essentiel' })).statut, 403);

  const r = await ctx.appel(c.admin, 'POST', F, { ...PACK, depuis: 'essentiel' });
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.deepStrictEqual([r.json.copies, r.json.pack.type, r.json.message], [3, 'etudiant', 'Pack AHI Étudiant test créé.']);
  const produits = await col('products').find({}).toArray();
  const copies = produits.filter((p) => p.quantites?.etudiant !== undefined);
  assert.deepStrictEqual(copies.map((p) => [p.reference, p.quantites.etudiant]).sort(), [['P01', 5], ['P02', 0.5], ['P03', 1]], 'P et V non supprimés, quantités identiques');
  assert.ok(await col('auditlogs').findOne({ entite: 'Formule', action: 'Création', resume: 'Pack AHI Étudiant test (ahi-etudiant) créé : prix 5000, cycle 30 jours, bientôt disponible, textes de la carte à compléter (accroche, repas, heures) ; quantités copiées depuis AHI essentiel : 3 produits' }));

  // Créé déjà ouvert : même garde-fou que « Ouvrir à la commande », contrôlé après la copie (annulée en cas de refus)
  const OUVERT = { type: 'ouvert', nom: 'AHI Ouvert test', cible: 'test', bientotDisponible: false };
  for (const [corps, manque] of [
    [OUVERT, 'le prix de vente ; les produits du pack (Référentiel)'],
    [{ ...OUVERT, prix: 3000 }, 'les produits du pack (Référentiel)'],
    [{ ...OUVERT, depuis: 'essentiel' }, 'le prix de vente'],
  ]) {
    const refus = await ctx.appel(c.admin, 'POST', F, corps);
    assert.ok(refus.statut === 409 && refus.json.message === `Pour ouvrir AHI Ouvert test à la commande, il manque : ${manque}.`, `${JSON.stringify(corps)} : ${JSON.stringify(refus)}`);
  }
  assert.strictEqual(await col('formules').countDocuments({ slug: 'ahi-ouvert' }), 0, 'refus : pack non créé');
  assert.strictEqual(await col('products').countDocuments({ 'quantites.ouvert': { $exists: true } }), 0, 'refus : copie annulée');
  const ouvert = await ctx.appel(c.admin, 'POST', F, { ...OUVERT, prix: 3000, depuis: 'essentiel' });
  assert.ok(ouvert.statut === 201 && ouvert.json.copies === 3 && ouvert.json.pack.bientotDisponible === false, JSON.stringify(ouvert));

  const vide = await ctx.appel(c.admin, 'POST', F, { type: 'vide', nom: 'AHI Vide test', cible: 'test', depuis: null });
  assert.ok(vide.statut === 201 && vide.json.copies === 0, JSON.stringify(vide));
  assert.strictEqual(await col('products').countDocuments({ 'quantites.vide': { $exists: true } }), 0, 'sans « depuis » : pack vide');
  assert.deepStrictEqual((await ctx.appel(c.admin, 'GET', `${F}/vide/preparation`)).json.nbProduits, 0);
});

test('produit variable dans un pack : référentiel (collage et écran), composition, coût, prévision, nutrition, commande et sortie de stock', async () => {
  // Import par collage : une quantité sur une ligne V est acceptée, comme sur une ligne P
  const imp = await ctx.appel(c.admin, 'POST', '/api/admin/products/referentiel/import', { texte: 'reference;produit;quantite_etudiant\nV01;Poisson test;2.5', appliquer: true });
  assert.strictEqual(imp.statut, 201, JSON.stringify(imp));
  assert.strictEqual((await produit('poisson')).quantites.etudiant, 2.5);
  // Écran : la cellule d'un V se modifie ; les quantités non envoyées sont gardées (« = »)
  const ecran = await enregistrer(c.comptable, [{ reference: 'V01', produit: 'Poisson test', quantites: { etudiant: 2 } }], true);
  assert.strictEqual(ecran.statut, 201, JSON.stringify(ecran));
  const prixSeul = await enregistrer(c.comptable, [{ reference: 'V01', produit: 'Poisson test', prix: 300 }], true);
  assert.strictEqual(prixSeul.json.message, 'Aucun changement : le catalogue suit déjà le tableau.', JSON.stringify(prixSeul));
  const poisson = await produit('poisson');
  assert.deepStrictEqual([poisson.type, poisson.quantites.etudiant, poisson.quantites.essentiel ?? null], ['extra', 2, null]);

  // Composition et coût : 5 × 200 + 0,5 × 2 500 + 1 × 50 + 2 × 300 = 2 900
  const compo = await composition('etudiant');
  const ligne = compo.items.find((i) => i.reference === 'V01');
  assert.deepStrictEqual([compo.itemCount, compo.prixCalcule, ligne?.type, ligne?.quantity, ligne?.totalPrice], [4, 2900, 'extra', 2, 600], JSON.stringify(compo.items));
  assert.strictEqual((await ctx.appel(c.admin, 'GET', `${F}/etudiant/preparation`)).json.nbProduits, 4);
  const [s] = syntheseCouts([
    { type: 'extra', prix: 300, quantites: { a: 2 } }, { type: 'base fixe', prix: 100, quantites: { a: 1 } },
    { type: 'fourniture', prix: 50, quantites: { a: 1 } }, { type: 'matière première', prix: 50, quantites: { a: 1 } },
  ], [{ type: 'a', nom: 'A', prixVente: 1000 }], { coefficient: 1, margeCiblePct: 0 });
  assert.deepStrictEqual([s.coutMatieres, s.coutReel, s.margeReellePct], [700, 700, 30], 'V compté, MP et EMB jamais');
  const prevision = await ctx.appel(c.gestionnaire, 'GET', '/api/admin/stock/prevision-achats?etudiant=3');
  assert.strictEqual(prevision.json.lignes?.find((l) => l.produit === 'Poisson test')?.besoin, 6, JSON.stringify(prevision));
  const simulation = await ctx.appel(c.nutritionniste, 'POST', '/api/admin/nutrition/simulation', { foyer: { '18-59': 1 }, packs: [{ type: 'etudiant', nombre: 1 }], version: 'publie' });
  assert.ok(simulation.statut === 200 && simulation.json.produitsNonComptes.includes('Poisson test'), `simulation : ligne du V (sans fiche) : ${JSON.stringify(simulation.json)}`);

  // Commande d'un client : lignes figées à la confirmation (V compris, dans le prix du pack), sortie de stock à la livraison
  for (const cle of ['riz', 'sel', 'poisson']) assert.strictEqual((await entree(cle, 10, 100)).statut, 201);
  const o = await Order.create({ userId: ctx.comptes.user._id, reference: 'CMD-T3', formule: 'AHI Étudiant test', formuleSlug: 'ahi-etudiant', total: 5000, modePaiement: 'Espèces', statut: 'En attente' });
  const confirmee = await ctx.appel(c.admin, 'PATCH', `/api/admin/orders/${o._id}/status`, { statut: 'Confirmée' });
  assert.strictEqual(confirmee.statut, 200, JSON.stringify(confirmee));
  const lignes = await Snap.find({ orderId: o._id }).lean();
  assert.deepStrictEqual(lignes.map((l) => [l.name, l.quantity, l.isExtra]).sort(), [
    ['Coquillettes test', 5, false], ['Poisson test', 2, false], ['Riz test', 0.5, false], ['Sel test', 1, false],
  ]);
  await Order.updateOne({ _id: o._id }, { $set: { statut: 'En livraison' } }); // Planification : hors sujet ici
  const livree = await ctx.appel(c.admin, 'PATCH', `/api/admin/orders/${o._id}/status`, { statut: 'Livrée', notePaiement: 'Espèces reçues' });
  assert.strictEqual(livree.statut, 200, JSON.stringify(livree));
  const reste = async (cle) => (await LotStockFifo.find({ product: P[cle]._id, deletedAt: null }).lean()).reduce((t, l) => t + l.quantiteRestante, 0);
  assert.deepStrictEqual([await reste('poisson'), await reste('coq'), await reste('riz')], [8, 10, 9.5]);
});

test('Compléments : 409 si l’unité d’un V change vraiment et qu’il a un historique ; autres champs libres pour les gestionnaires', async () => {
  const MESSAGE = "Ce produit a déjà du stock ou des commandes : changez son unité depuis l'écran Référentiel, qui convertit le stock et les quantités.";
  const route = `/api/admin/complements/${P.poisson._id}`;
  const fiche = { name: 'Poisson test', priceUnit: 300, unit: 'kg', description: '', photo: '', cetteSemaine: false, disponible: true };
  for (const [methode, corps] of [['PUT', { ...fiche, unit: 'sachet' }], ['PATCH', { unit: 'sachet' }]]) {
    const r = await ctx.appel(c.gestionnaire, methode, route, corps);
    assert.ok(r.statut === 409 && r.json.message === MESSAGE, `${methode} : ${JSON.stringify(r)}`);
  }
  assert.strictEqual((await produit('poisson')).unit, 'kg');
  const ecriture = await ctx.appel(c.gestionnaire, 'PUT', route, { ...fiche, unit: 'KG', description: 'Poisson fumé fictif' });
  assert.ok(ecriture.statut === 200 && ecriture.json.unit === 'KG', `simple écriture et autres champs : ${JSON.stringify(ecriture)}`);
  assert.strictEqual((await ctx.appel(c.gestionnaire, 'PATCH', route, { cetteSemaine: true })).statut, 200);
  const cree = await ctx.appel(c.gestionnaire, 'POST', '/api/admin/complements', { name: 'Gari test', priceUnit: 400, unit: 'kg' });
  assert.strictEqual(cree.statut, 201, JSON.stringify(cree));
  const libre = await ctx.appel(c.gestionnaire, 'PATCH', `/api/admin/complements/${cree.json._id}`, { unit: 'sachet' });
  assert.ok(libre.statut === 200 && libre.json.unit === 'sachet', `sans historique : libre ${JSON.stringify(libre)}`);
});

test('MP et EMB jamais dans un pack ; les 3 packs existants sont inchangés', async () => {
  // Écran Produits : une quantité saisie sur une matière première est ignorée
  const mp = await ctx.appel(c.admin, 'POST', '/api/admin/products', { name: 'Farine test', unit: 'kg', type: 'matière première', priceUnit: 10, quantites: { essentiel: 3, etudiant: 1 } });
  assert.ok(mp.statut === 201 && mp.json.quantites.essentiel === null && mp.json.quantites.etudiant === null, JSON.stringify(mp));
  // Référentiel : une ligne MP ou EMB est refusée
  const ref = await enregistrer(c.admin, [{ reference: 'MP01', produit: 'Maïs test', quantites: { etudiant: 1 } }, { reference: 'EMB01', produit: 'Carton test', quantites: { etudiant: 1 } }]);
  assert.deepStrictEqual(ref.json.lignes.map((l) => [l.statut, l.messages[0]]), [['erreur', 'Référence « MP01 » invalide (P01, V19…)'], ['erreur', 'Référence « EMB01 » invalide (P01, V19…)']]);
  // Composition : la quantité forcée en base sur MP et EMB n'y entre pas ; jamais copiée
  const essentiel = await composition('essentiel');
  assert.ok(!essentiel.items.some((i) => ['Maïs test', 'Carton test'].includes(i.name)), JSON.stringify(essentiel.items));
  assert.strictEqual(await col('products').countDocuments({ type: { $in: ['matière première', 'fourniture'] }, 'quantites.etudiant': { $gt: 0 } }), 0);

  const apres3 = await Promise.all(['essentiel', 'equilibre', 'confort'].map(async (t) => resumeComposition(await composition(t))));
  assert.deepStrictEqual(apres3, avant3);
  assert.ok(apres3.every((items) => !items.some(([nom]) => nom === 'Poisson test')), 'le V n’entre que dans le pack où il a une quantité');
});
