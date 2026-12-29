// Carte automatique d'un pack ouvert à la commande (actif, commandable, prix de vente positif, hors des 3 cartes du code)
// sans entrée dans la publication « formules » : servie par GET /api/public/site et llms.txt, sans valeur estimée,
// proposée à l'admin (GET /api/admin/site, cartesAuto) et décrite par la préparation du pack. Une entrée publiée
// l'emporte, même masquée. Données fictives.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { demarrer } = require('./aide');

let ctx, admin, coord, gestionnaire;
const col = (nom) => mongoose.connection.collection(nom);

const TEXTES = { cible: '1 étudiant · par mois', phraseAccroche: 'Le mois de l’étudiant, déjà organisé.', estimationRepas: { min: 20, max: 20 }, heuresEconomisees: { min: 2, max: 2 } };
// [type, nom, champs] ; ordre fixé pour un ordre des packs stable
const PACKS = [
  ['etudiant', 'AHI Étudiant test', { prixActuel: 5800, emoji: '🎓' }],
  ['duo', 'AHI Duo test', { prixCommercial: 9000, emoji: 'abcdefghi', cible: 'Couples · par mois', estimationRepas: { min: 20, max: 30 }, heuresEconomisees: { min: 2, max: 4 } }],
  ['masque', 'AHI Masqué test', { prixActuel: 7000 }],
  ['bientot', 'AHI Bientôt test', { prixActuel: 7000, bientotDisponible: true }],
  ['inactif', 'AHI Inactif test', { prixActuel: 7000, statut: 'inactif' }],
  ['sansprix', 'AHI Sans prix test', { prixActuel: null }],
  ['gratuit', 'AHI Gratuit test', { prixActuel: 5000, prixCommercial: 0 }], // Prix de vente fixé à 0 par l'admin
  ['incomplet', 'AHI Incomplet test', { prixActuel: 7000, cible: 'x'.repeat(61), phraseAccroche: '', estimationRepas: { min: 20, max: null } }],
];

const carteAttendue = (reglages) => ({
  afficher: true, ordre: 99, emoji: '🎓', couleur: 'savane', niveau: 1, cible: '1 étudiant · par mois',
  accroche: 'Le mois de l’étudiant, déjà organisé.', repas: '20', heures: '2h', foyer: '', recommandee: false, valeurEstimee: false, ...reglages,
});
const ETUDIANT = carteAttendue();
const DUO = carteAttendue({ emoji: '🌾', cible: 'Couples · par mois', repas: '20–30', heures: '2–4h' });
const MASQUE = carteAttendue({ emoji: '🌾' });

const entree = (reglages = {}) => ({
  afficher: true, ordre: 0, emoji: '🌿', couleur: 'foret', niveau: 2, cible: '1 étudiant · par mois',
  accroche: 'Une accroche relue pour les tests.', repas: '10–15', heures: '1–2h', foyer: '', recommandee: false, ...reglages,
});
const site = async () => (await ctx.appel(null, 'GET', '/api/public/site')).json;
const llms = async () => (await fetch(`${ctx.api}/api/public/llms.txt`)).text();
const valeurs = async () => (await ctx.appel(null, 'GET', '/api/public/formules/valeurs')).json;
const preparation = async (type) => (await ctx.appel(admin, 'GET', `/api/admin/formulas/${type}/preparation`)).json;
const publier = (valeursPubliees) => ctx.appel(admin, 'PUT', '/api/admin/site/formules', { valeurs: valeursPubliees });

before(async () => {
  ctx = await demarrer();
  [admin, coord, gestionnaire] = await Promise.all(['admin', 'coordinateur', 'gestionnaire'].map((r) => ctx.connexion(r)));
  await col('formules').insertMany(PACKS.map(([type, nom, champs], i) => ({
    slug: `ahi-${type}`, nom, statut: 'actif', bientotDisponible: false, cycleJours: 30, lienWhatsApp: 'https://wa.me/', ordre: 10 + i,
    emoji: '🌾', ...TEXTES, ...champs,
  })));
  // Essentiel : prix et textes complets en base, il garde pourtant sa carte du code (jamais de carte automatique)
  await col('formules').updateOne({ slug: 'ahi-essentiel' }, { $set: { prixActuel: 10800, ...TEXTES } });
  // Coefficient 1,5 (parts fictives) et un produit dans tous les packs : valeur estimée 150 quand elle est permise
  await col('parametres').updateOne({ cle: 'general' }, { $set: { parts: { emballage: 10, transformation: 10, logistique: 15, pertes: 15 } } }, { upsert: true });
  const quantites = Object.fromEntries(['essentiel', ...PACKS.map(([type]) => type)].map((type) => [type, 1]));
  await col('products').insertOne({ reference: 'P01', name: 'Riz test', type: 'base fixe', unit: 'kg', priceUnit: 100, quantites, deletedAt: null });
});

after(async () => { await ctx?.arreter(); });

test('rien de publié : cartes automatiques des packs ouverts complets, après les 3 cartes du code', async () => {
  const r = await site();
  assert.deepStrictEqual(r.formules, { 'ahi-etudiant': ETUDIANT, 'ahi-duo': DUO, 'ahi-masque': MASQUE });
  assert.deepStrictEqual(Object.entries(r.noms), [
    ['ahi-essentiel', 'AHI essentiel'], ['ahi-equilibre', 'AHI equilibre'], ['ahi-confort', 'AHI confort'],
    ['ahi-etudiant', 'AHI Étudiant test'], ['ahi-duo', 'AHI Duo test'], ['ahi-masque', 'AHI Masqué test'],
  ]);
  assert.deepStrictEqual(r.prix, {
    'ahi-essentiel': 10800, 'ahi-equilibre': null, 'ahi-confort': null, 'ahi-etudiant': 5800, 'ahi-duo': 9000, 'ahi-masque': 7000,
  });
});

test('llms.txt : les cartes automatiques, avec leur cible et leur prix ; ni pack fermé, ni pack incomplet', async () => {
  const texte = await llms();
  assert.match(texte, /- AHI Confort : familles établies, 50 300 FCFA par mois\.\n- AHI Étudiant test : 1 étudiant, 5 800 FCFA par mois\.\n- AHI Duo test : couples, 9 000 FCFA par mois\.\n- AHI Masqué test : 1 étudiant, 7 000 FCFA par mois\./);
  assert.doesNotMatch(texte, /Bientôt test|Inactif test|Sans prix test|Gratuit test|Incomplet test/);
});

test('valeur estimée : jamais pour une carte automatique ; les cartes du code la gardent', async () => {
  const v = await valeurs();
  assert.strictEqual(v['ahi-essentiel'], 150);
  for (const slug of ['ahi-etudiant', 'ahi-duo', 'ahi-masque']) assert.strictEqual(v[slug], null, slug);
});

test('GET /api/admin/site : cartesAuto des packs ouverts sans entrée, incomplets avec leurs champs manquants ; droits', async () => {
  const r = await ctx.appel(admin, 'GET', '/api/admin/site');
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  // brouillon : la carte, ou pour un pack incomplet ses textes valides ('' pour les autres) et les réglages par défaut
  assert.deepStrictEqual(r.json.cartesAuto, {
    'ahi-etudiant': { carte: ETUDIANT, manquants: [], brouillon: ETUDIANT },
    'ahi-duo': { carte: DUO, manquants: [], brouillon: DUO },
    'ahi-masque': { carte: MASQUE, manquants: [], brouillon: MASQUE },
    'ahi-incomplet': { carte: null, manquants: ['cible', 'accroche', 'repas'], brouillon: carteAttendue({ emoji: '🌾', cible: '', accroche: '', repas: '' }) },
  });
  assert.strictEqual((await ctx.appel(coord, 'GET', '/api/admin/site')).statut, 200);
  assert.strictEqual((await ctx.appel(gestionnaire, 'GET', '/api/admin/site')).statut, 403);
  assert.strictEqual((await ctx.appel(null, 'GET', '/api/admin/site')).statut, 401);
});

test('préparation du pack : carteSite et champsManquants', async () => {
  const attendu = {
    etudiant: ['automatique', [], true], essentiel: ['publiee', [], true], bientot: ['fermee', [], false],
    sansprix: ['fermee', [], false], gratuit: ['fermee', [], false], incomplet: ['incomplete', ['cible', 'accroche', 'repas'], false],
  };
  for (const [type, [carteSite, champsManquants, carteSiteVisible]] of Object.entries(attendu)) {
    const p = await preparation(type);
    assert.deepStrictEqual([p.carteSite, p.champsManquants, p.carteSiteVisible], [carteSite, champsManquants, carteSiteVisible], type);
  }
  assert.strictEqual((await ctx.appel(admin, 'GET', '/api/admin/formulas/inactif/preparation')).statut, 404);
  assert.strictEqual((await ctx.appel(admin, 'GET', '/api/admin/formulas/Etu!/preparation')).statut, 400);
});

test('une entrée publiée l’emporte : masquée, la carte disparaît ; réglée, ses textes et sa valeur estimée reviennent', async () => {
  const r = await publier({ 'ahi-masque': entree({ afficher: false }), 'ahi-etudiant': entree() });
  assert.strictEqual(r.statut, 200, JSON.stringify(r));

  const s = await site();
  assert.deepStrictEqual(Object.keys(s.formules).sort(), ['ahi-duo', 'ahi-etudiant', 'ahi-masque']);
  assert.deepStrictEqual(s.formules['ahi-etudiant'], entree(), 'entrée publiée, pas la carte automatique');
  assert.strictEqual(s.formules['ahi-masque'].afficher, false);
  assert.deepStrictEqual(s.formules['ahi-duo'], DUO, 'pack sans entrée : toujours automatique');
  // Étudiant (ordre 0) à égalité avec l'Essentiel (rang 0) : la carte du code passe devant ; Duo (99) en dernier
  assert.deepStrictEqual(Object.keys(s.noms), ['ahi-essentiel', 'ahi-etudiant', 'ahi-equilibre', 'ahi-confort', 'ahi-duo']);
  assert.doesNotMatch(await llms(), /Masqué test/);

  const v = await valeurs();
  assert.deepStrictEqual([v['ahi-etudiant'], v['ahi-duo']], [150, null]);

  const auto = (await ctx.appel(admin, 'GET', '/api/admin/site')).json.cartesAuto;
  assert.deepStrictEqual(Object.keys(auto).sort(), ['ahi-duo', 'ahi-incomplet']);
  const [masque, etudiant, duo] = [await preparation('masque'), await preparation('etudiant'), await preparation('duo')];
  assert.deepStrictEqual([masque.carteSite, etudiant.carteSite, duo.carteSite], ['masquee', 'publiee', 'automatique']);
  assert.deepStrictEqual([masque.carteSiteVisible, etudiant.carteSiteVisible, duo.carteSiteVisible], [false, true, true]);
  const publie = await col('contenusites').findOne({ cle: 'formules' });
  assert.deepStrictEqual(Object.keys(publie.valeurs).sort(), ['ahi-etudiant', 'ahi-masque'], 'carte automatique jamais écrite en base');
});

test('pack complété en base : sa carte automatique apparaît à la lecture suivante', async () => {
  await col('formules').updateOne({ slug: 'ahi-incomplet' }, { $set: { cible: 'Colocations · par mois', phraseAccroche: 'Le mois partagé.', estimationRepas: { min: 40, max: 40 } } });
  const s = await site();
  assert.deepStrictEqual(s.formules['ahi-incomplet'], carteAttendue({ emoji: '🌾', cible: 'Colocations · par mois', accroche: 'Le mois partagé.', repas: '40' }));
  assert.strictEqual(s.prix['ahi-incomplet'], 7000);
  assert.deepStrictEqual([(await preparation('incomplet')).carteSite, (await preparation('incomplet')).champsManquants], ['automatique', []]);
});
