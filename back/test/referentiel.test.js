// Écran Référentiel (section « referentiel ») : droits, forme de GET, enregistrement par l'import en mode écran
// (simulation, application, produit inconnu refusé, corps invalides), prix de vente d'un pack (admin seulement),
// historique, export CSV et calcul de la synthèse coût et marge. Données et prix fictifs.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');
const { syntheseCouts } = require(path.join(BACK, 'src/services/compositionService'));

const R = '/api/admin/referentiel';
let ctx, admin, comptable, coordinateur, Product, riz;
const col = (nom) => mongoose.connection.collection(nom);
const enregistrer = (cookie, lignes, appliquer = false) => ctx.appel(cookie, 'POST', `${R}/enregistrer`, { lignes, appliquer });
const etat = async () => JSON.stringify(await Promise.all(['products', 'auditlogs'].map((n) => col(n).find({}).sort({ _id: 1 }).toArray())));

before(async () => {
  ctx = await demarrer();
  Product = require(path.join(BACK, 'src/models/product'));
  [riz] = await Product.create([
    { reference: 'P01', name: 'Riz test', type: 'base fixe', unit: 'kg', priceUnit: 100, quantites: { essentiel: 2, equilibre: 3 } },
    { reference: 'P02', name: 'Huile test', type: 'base fixe', unit: 'L', priceUnit: null, quantites: { essentiel: 1 } },
    { reference: 'P03', name: 'Sel test', type: 'base fixe', unit: 'kg', priceUnit: null, quantites: { confort: 1 } },
    { reference: 'V05', name: 'Poisson test', type: 'extra', unit: 'kg', priceUnit: 300, prixVip: 250 },
    { reference: 'MP01', name: 'Maïs test', type: 'matière première', unit: 'kg', priceUnit: 80 },
    { reference: 'P04', name: 'Ancien test', type: 'base fixe', unit: 'kg', priceUnit: 90, quantites: { essentiel: 1 }, deletedAt: new Date() },
  ]);
  // Coefficient 1,2 (parts de 10 + 5 + 5 + 0 %) et marge cible de 20 %
  await require(path.join(BACK, 'src/models/parametres')).create({ cle: 'general', parts: { emballage: 10, transformation: 5, logistique: 5, pertes: 0 }, margeCiblePct: 20 });
  await col('formules').updateOne({ slug: 'ahi-essentiel' }, { $set: { prixActuel: 400 } });
  [admin, comptable, coordinateur] = await Promise.all(['admin', 'comptable', 'coordinateur'].map((r) => ctx.connexion(r)));
});

after(async () => { await ctx?.arreter(); });

test('droits : lecture admin, comptable, coordinateur ; enregistrement admin et comptable ; prix de vente admin', async () => {
  for (const cookie of [admin, comptable, coordinateur]) {
    for (const chemin of [R, `${R}/historique`, `${R}/export`]) assert.strictEqual((await ctx.appel(cookie, 'GET', chemin)).statut, 200, chemin);
  }
  for (const role of ['gestionnaire', 'user']) {
    const cookie = await ctx.connexion(role);
    for (const chemin of [R, `${R}/historique`, `${R}/export`]) assert.strictEqual((await ctx.appel(cookie, 'GET', chemin)).statut, 403, `${role} ${chemin}`);
    assert.strictEqual((await enregistrer(cookie, [{ reference: 'P01', produit: 'Riz test' }])).statut, 403, role);
  }
  assert.strictEqual((await ctx.appel(null, 'GET', R)).statut, 401);
  assert.strictEqual((await enregistrer(null, [{ reference: 'P01', produit: 'Riz test' }])).statut, 401);
  assert.strictEqual((await enregistrer(coordinateur, [{ reference: 'P01', produit: 'Riz test' }])).statut, 403, 'coordinateur : lecture seule');
  for (const cookie of [admin, comptable]) assert.strictEqual((await enregistrer(cookie, [{ reference: 'P01', produit: 'Riz test' }])).statut, 200);

  const prix = (cookie, corps, type = 'equilibre') => ctx.appel(cookie, 'PATCH', `${R}/packs/${type}/prix`, corps);
  const refus = await prix(comptable, { prix: 900 });
  assert.ok(refus.statut === 403 && /Seul l'admin/.test(refus.json.message), JSON.stringify(refus));
  assert.strictEqual((await prix(coordinateur, { prix: 900 })).statut, 403);
});

test('GET : forme de la réponse, produits vendus seulement, sans prix VIP', async () => {
  const { statut, json } = await ctx.appel(comptable, 'GET', R);
  assert.strictEqual(statut, 200);
  assert.deepStrictEqual(Object.keys(json), ['packs', 'produits', 'parametres']);
  assert.deepStrictEqual(json.packs.map((p) => [p.type, p.prixVente]), [['essentiel', 400], ['equilibre', null], ['confort', null], ['reserve', null], ['fraicheur', null]]);
  assert.deepStrictEqual(json.packs[0], { type: 'essentiel', slug: 'ahi-essentiel', nom: 'AHI essentiel', statut: 'actif', bientotDisponible: false, ordre: null, prixVente: 400 });
  assert.deepStrictEqual(json.produits.map((p) => p.reference), ['P01', 'P02', 'P03', 'V05'], 'ni matière première ni produit supprimé');
  assert.deepStrictEqual(json.produits[0], {
    id: String(riz._id), reference: 'P01', nom: 'Riz test', type: 'base fixe', unite: 'kg', prix: 100,
    quantites: { essentiel: 2, equilibre: 3, confort: null, reserve: null, fraicheur: null }, statut: 'disponible', categorie: null,
  });
  assert.strictEqual(json.produits[3].type, 'extra');
  assert.ok(!JSON.stringify(json).includes('prixVip'));
  assert.deepStrictEqual(json.parametres, { coefficient: 1.2, margeCiblePct: 20 });
});

test('prix de vente d’un pack : contrôles, enregistrement et journal ; l’écran Formules suit la même logique', async () => {
  for (const [type, corps, statut] of [['equilibre', { prix: -5 }, 400], ['equilibre', { prix: '900' }, 400], ['equilibre', {}, 400], ['Étudiant', { prix: 1 }, 400], ['inconnu', { prix: 1 }, 404]]) {
    const r = await ctx.appel(admin, 'PATCH', `${R}/packs/${encodeURIComponent(type)}/prix`, corps);
    assert.strictEqual(r.statut, statut, `${type} ${JSON.stringify(corps)} : ${JSON.stringify(r)}`);
  }
  const r = await ctx.appel(admin, 'PATCH', `${R}/packs/equilibre/prix`, { prix: 900 });
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.strictEqual((await col('formules').findOne({ slug: 'ahi-equilibre' })).prixCommercial, 900);
  assert.ok(await col('auditlogs').findOne({ entite: 'Prix formule', resume: 'Prix de AHI equilibre : à définir -> 900 FCFA' }));
  // Ancienne route de l'écran Formules, factorisée avec la nouvelle
  assert.strictEqual((await ctx.appel(admin, 'PATCH', '/api/admin/formulas/confort/price', { prixFixe: 700 })).statut, 200);
  assert.strictEqual((await col('formules').findOne({ slug: 'ahi-confort' })).prixCommercial, 700);
});

test('corps invalides : 400, rien n’est lu ni écrit', async () => {
  const avant = await etat();
  const L = { reference: 'P01', produit: 'Riz test' };
  for (const [corps, motif] of [
    [{}, /1 à 200 lignes/], [{ lignes: [], appliquer: false }, /1 à 200 lignes/], [{ lignes: Array(201).fill(L), appliquer: false }, /1 à 200 lignes/],
    [{ lignes: { 0: L }, appliquer: false }, /1 à 200 lignes/], [{ lignes: [L], appliquer: 'true' }, /appliquer/],
    [{ lignes: ['P01'], appliquer: false }, /Ligne 1 : objet attendu/], [{ lignes: [null], appliquer: false }, /objet attendu/],
    [{ lignes: [{ ...L, reference: { $gt: '' } }], appliquer: false }, /référence attendue/], [{ lignes: [{ ...L, reference: 'P'.repeat(21) }], appliquer: false }, /référence attendue/],
    [{ lignes: [{ ...L, produit: '' }], appliquer: false }, /nom du produit/], [{ lignes: [{ ...L, produit: 'x'.repeat(121) }], appliquer: false }, /nom du produit/],
    [{ lignes: [L, { ...L, prix: -1 }], appliquer: false }, /Ligne 2 : prix invalide/], [{ lignes: [{ ...L, prix: '12' }], appliquer: false }, /prix invalide/],
    [{ lignes: [{ ...L, quantites: [1] }], appliquer: false }, /quantités invalides/], [{ lignes: [{ ...L, quantites: { inconnu: 1 } }], appliquer: false }, /pack inconnu « inconnu »/],
    [{ lignes: [{ ...L, quantites: { essentiel: '=' } }], appliquer: false }, /quantité invalide/], [{ lignes: [{ ...L, quantites: { essentiel: { $gt: 0 } } }], appliquer: false }, /quantité invalide/],
  ]) {
    const r = await ctx.appel(admin, 'POST', `${R}/enregistrer`, corps);
    assert.ok(r.statut === 400 && motif.test(r.json?.message) && !r.json.lignes, `${JSON.stringify(corps).slice(0, 80)} : ${JSON.stringify(r).slice(0, 200)}`);
  }
  assert.strictEqual(await etat(), avant);
});

test('produit inconnu ou référence différente : refusé en mode écran, jamais créé', async () => {
  const avant = await etat();
  const lignes = [{ reference: 'P09', produit: 'Inconnu test', prix: 10 }, { reference: 'P03', produit: 'Riz test', prix: 10 }];
  const sim = await enregistrer(admin, lignes);
  assert.strictEqual(sim.statut, 200, JSON.stringify(sim));
  assert.deepStrictEqual(sim.json.lignes.map((l) => [l.statut, l.messages]), [
    ['erreur', ['Produit inconnu : créez-le dans Produits']],
    ['erreur', ["En base : référence P01, type base fixe ; seuls le prix et les quantités se modifient ici (rechargez l'écran ou corrigez dans Produits)"]],
  ]);
  const r = await enregistrer(admin, lignes, true);
  assert.strictEqual(r.statut, 400, JSON.stringify(r));
  assert.strictEqual(r.json.message, "2 lignes à corriger : rien n'a été enregistré.");
  assert.strictEqual(await etat(), avant);
});

const LIGNES = [
  { reference: 'P01', produit: 'Riz test', prix: 120, quantites: { essentiel: 2.5 } }, // equilibre absent : gardé
  { reference: 'P02', produit: 'Huile test', prix: 50, quantites: { essentiel: null } }, // null : retiré du pack
  { reference: 'V05', produit: 'Poisson test' }, // Rien de changé
];

test('enregistrement : simulation sans écriture, puis application par le comptable, journal de l’écran', async () => {
  const avant = await etat();
  const sim = await enregistrer(admin, LIGNES);
  assert.strictEqual(sim.statut, 200, JSON.stringify(sim));
  assert.strictEqual(sim.json.message, 'Prêt : 2 modifications.');
  assert.deepStrictEqual(sim.json.resume, { lignes: 3, creations: 0, modifications: 2, inchanges: 1, erreurs: 0 });
  assert.deepStrictEqual(sim.json.lignes[0].changements, ['prix 100 → 120', 'quantités Ess 2 · Équ 3 · Conf — · Rés — · Fra — → Ess 2.5 · Équ 3 · Conf — · Rés — · Fra —']);
  assert.strictEqual(await etat(), avant);

  const journalAvant = await col('auditlogs').countDocuments();
  const r = await enregistrer(comptable, LIGNES, true);
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.strictEqual(r.json.message, 'Référentiel enregistré : 2 modifications.');
  const [p1, p2, v5] = await Promise.all(['P01', 'P02', 'V05'].map((reference) => Product.findOne({ reference }).lean()));
  assert.deepStrictEqual([p1.priceUnit, p1.quantites.essentiel, p1.quantites.equilibre, p1.unit, p1.type], [120, 2.5, 3, 'kg', 'base fixe']);
  assert.deepStrictEqual([p2.priceUnit, p2.quantites.essentiel], [50, null]);
  assert.deepStrictEqual([v5.priceUnit, v5.prixVip], [300, 250]);
  const journal = await col('auditlogs').find({}).sort({ _id: 1 }).skip(journalAvant).toArray();
  assert.deepStrictEqual(journal.map((j) => [j.action, j.entite, j.role]), [['Modification', 'Produit', 'comptable'], ['Modification', 'Produit', 'comptable'], ['Modification', 'Produit', 'comptable']]);
  assert.match(journal[0].resume, /^Produit P01 · Riz test \(écran Référentiel\) : prix 100 → 120 ;/);
  assert.strictEqual(journal[2].resume, 'Écran Référentiel : 2 modifications');

  const relance = await enregistrer(admin, LIGNES, true);
  assert.strictEqual(relance.statut, 200);
  assert.strictEqual(await col('auditlogs').countDocuments(), journalAvant + 3, 'relance : rien de plus au journal');
});

test('historique : produit, prix et formules, du plus récent au plus ancien, prix VIP masqués hors section vip', async () => {
  const AuditLog = require(path.join(BACK, 'src/models/auditLog'));
  await AuditLog.create({ utilisateur: ctx.comptes.admin._id, role: 'admin', action: 'Création', entite: 'Dépense', resume: 'Dépense test' });
  await AuditLog.create({
    utilisateur: ctx.comptes.admin._id, role: 'admin', action: 'Modification', entite: 'Produit', entiteId: String(riz._id), resume: 'Produit P01 · Riz test : prix VIP : 525 → 600',
  });
  const filtre = await ctx.appel(comptable, 'GET', `${R}/historique?produit=${riz._id}`);
  assert.strictEqual(filtre.statut, 200, JSON.stringify(filtre));
  const { entrees } = filtre.json;
  assert.deepStrictEqual(Object.keys(entrees[0]), ['id', 'date', 'auteur', 'action', 'entite', 'resume']);
  assert.ok(entrees.length >= 2 && entrees.every((e) => e.entite === 'Produit' && e.resume.includes('Riz test')), JSON.stringify(entrees));
  assert.deepStrictEqual([entrees[0].resume, entrees[0].auteur, entrees[0].action], ['Produit P01 · Riz test : prix VIP modifié', 'Test admin', 'Modification']);
  assert.ok(entrees.some((e) => e.auteur === 'Test comptable' && /\(écran Référentiel\)/.test(e.resume)));
  assert.ok(entrees.every((e, i) => i === 0 || new Date(entrees[i - 1].date) >= new Date(e.date)), 'du plus récent au plus ancien');
  const coord = await ctx.appel(coordinateur, 'GET', `${R}/historique?produit=${riz._id}&limite=1`);
  assert.deepStrictEqual(coord.json.entrees.map((e) => e.resume), ['Produit P01 · Riz test : prix VIP : 525 → 600'], 'section vip : prix VIP visible');

  const tout = await ctx.appel(admin, 'GET', `${R}/historique?limite=1000`);
  assert.strictEqual(tout.statut, 200);
  assert.deepStrictEqual([...new Set(tout.json.entrees.map((e) => e.entite))].sort(), ['Prix formule', 'Produit'], 'pas la dépense');
  assert.ok(tout.json.entrees.some((e) => e.resume === 'Écran Référentiel : 2 modifications'));
  for (const requete of ['produit=xyz', `produit=${riz._id}&produit=${riz._id}`, 'limite=0', 'limite=abc', 'limite=2.5', 'limite=1&limite=2']) {
    assert.strictEqual((await ctx.appel(admin, 'GET', `${R}/historique?${requete}`)).statut, 400, requete);
  }
});

test('export CSV : en-têtes, une ligne par produit, puis la synthèse par pack', async () => {
  const r = await fetch(`${ctx.api}${R}/export`, { headers: { Cookie: admin } });
  assert.strictEqual(r.status, 200);
  assert.match(r.headers.get('content-type'), /^text\/csv/);
  assert.match(r.headers.get('content-disposition'), /^attachment; filename="referentiel-\d{4}-\d{2}-\d{2}\.csv"$/);
  const octets = Buffer.from(await r.arrayBuffer());
  assert.deepStrictEqual([...octets.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'BOM pour Excel');
  assert.deepStrictEqual(octets.toString('utf8').slice(1).split('\r\n'), [
    'Référence;Produit;Type;Unité;Prix unitaire (FCFA);AHI essentiel;AHI equilibre;AHI confort;AHI reserve;AHI fraicheur',
    'P01;Riz test;Fixe;kg;120;2,5;3;;;',
    'P02;Huile test;Fixe;L;50;;;;;',
    'P03;Sel test;Fixe;kg;;;;1;;',
    'V05;Poisson test;Variable;kg;300;;;;;',
    '',
    'Pack;Coût des matières (FCFA);Prix manquants;Coût réel (FCFA);Prix calculé à la marge cible (FCFA);Prix de vente (FCFA);Marge réelle (%)',
    'AHI essentiel;300;0;360;450;400;10', // 2,5 × 120 ; × 1,2 ; ÷ 0,8 ; 1 − 360 ÷ 400
    'AHI equilibre;360;0;432;540;900;52',
    'AHI confort;0;1;;;700;', // Prix manquant : coût incomplet, rien de calculé
    'AHI reserve;0;0;;;;',
    'AHI fraicheur;0;0;;;;',
  ]);
});

test('synthèse coût et marge : règle de la composition, coût incomplet, paramètres manquants', () => {
  const produits = [
    { type: 'base fixe', prix: 100, quantites: { a: 2, b: 0 } },
    { type: 'base fixe', prix: 10, quantites: { a: 0.5 } },
    { type: 'base fixe', prix: null, quantites: { b: 1 } },
    { type: 'extra', prix: 500, quantites: { b: 0 } }, // Variable sans quantité : hors pack (avec une quantité : voir unitesPacks.test.js)
    { type: 'matière première', prix: 500, quantites: { a: 1 } }, // Jamais dans un pack
    { type: 'base fixe', prix: 1000, quantites: { a: 1 }, deletedAt: new Date() }, // Supprimé
  ];
  const packs = [{ type: 'a', nom: 'A', prixVente: 400 }, { type: 'b', nom: 'B', prixVente: 300 }, { type: 'c', nom: 'C', prixVente: null }];
  const vide = { prixManquants: 0, coutMatieres: 0, coutReel: null, prixCalcule: null, margeReellePct: null };
  assert.deepStrictEqual(syntheseCouts(produits, packs, { coefficient: 1.23, margeCiblePct: 20 }), [
    // 205 × 1,23 = 252,15 ; ÷ 0,8 = 315,19 ; 1 − 252,15 ÷ 400 = 37 %
    { type: 'a', nom: 'A', prixManquants: 0, coutMatieres: 205, coutReel: 252, prixCalcule: 315, prixVente: 400, margeReellePct: 37 },
    { type: 'b', nom: 'B', ...vide, prixManquants: 1, prixVente: 300 },
    { type: 'c', nom: 'C', ...vide, prixVente: null },
  ]);
  const [sansMarge] = syntheseCouts(produits, packs, { coefficient: 1.23, margeCiblePct: null });
  assert.deepStrictEqual([sansMarge.coutReel, sansMarge.prixCalcule, sansMarge.margeReellePct], [252, null, 37]);
  const [sansCoefficient] = syntheseCouts(produits, packs, { coefficient: null, margeCiblePct: 20 });
  assert.deepStrictEqual([sansCoefficient.coutMatieres, sansCoefficient.coutReel, sansCoefficient.prixCalcule, sansCoefficient.margeReellePct], [205, null, null, null]);
  assert.strictEqual(syntheseCouts(produits, [{ type: 'a', nom: 'A', prixVente: 0 }], { coefficient: 1, margeCiblePct: 0 })[0].margeReellePct, null, 'prix de vente nul');
});
