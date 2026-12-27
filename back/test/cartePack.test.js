// Textes de la carte du site saisis sur un pack créé : à la création (POST /api/admin/formulas : emoji, accroche, repas,
// heures, facultatifs) et par PATCH /api/admin/formulas/:type/carte (admin, journalisé, refusé pour les 3 cartes du
// code), aux règles de la carte ; brouillon de GET /api/admin/site pour une carte incomplète. Données fictives.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const mongoose = require('mongoose');
const { demarrer } = require('./aide');

let ctx;
const c = {};
const col = (nom) => mongoose.connection.collection(nom);
const F = '/api/admin/formulas';

const PACK = { nom: 'AHI Étudiant test', cible: '1 étudiant · par mois', prix: 5800, bientotDisponible: false, depuis: 'essentiel' };
const creer = (type, champs = {}) => ctx.appel(c.admin, 'POST', F, { ...PACK, type, ...champs });
const carte = (type, corps, role = 'admin') => ctx.appel(c[role], 'PATCH', `${F}/${type}/carte`, corps);
const preparation = async (type) => (await ctx.appel(c.admin, 'GET', `${F}/${type}/preparation`)).json;
const site = async () => (await ctx.appel(null, 'GET', '/api/public/site')).json;
const cartesAuto = async () => (await ctx.appel(c.admin, 'GET', '/api/admin/site')).json.cartesAuto;
const formule = (type) => col('formules').findOne({ slug: `ahi-${type}` });
const journal = (resume) => col('auditlogs').find({ entite: 'Formule', resume }).toArray();
const textesFormule = (f) => [f.emoji, f.cible, f.phraseAccroche, f.estimationRepas, f.heuresEconomisees];

// Carte automatique d'un pack sans réglage : textes du pack, réglages par défaut
const CARTE = {
  afficher: true, ordre: 99, emoji: '🌾', couleur: 'savane', niveau: 1, cible: '1 étudiant · par mois',
  accroche: '', repas: '', heures: '', foyer: '', recommandee: false, valeurEstimee: false,
};
const VIDE = { min: null, max: null };

before(async () => {
  ctx = await demarrer();
  for (const role of ['admin', 'gestionnaire', 'coordinateur']) c[role] = await ctx.connexion(role);
  // Un produit dans l'Essentiel : un pack créé déjà ouvert en copie les quantités
  await col('products').insertOne({ reference: 'P01', name: 'Riz test', type: 'base fixe', unit: 'kg', priceUnit: 100, quantites: { essentiel: 1 }, deletedAt: null });
});

after(async () => { await ctx?.arreter(); });

test('création avec les textes de la carte : nettoyés, journal, carte sur le site dès la création d’un pack ouvert', async () => {
  const r = await creer('etudiant', { emoji: ' 🎓 ', accroche: '  Le mois de l’étudiant,   déjà organisé. ', repas: { min: 20, max: 20 }, heures: { min: 2, max: 2 } });
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.deepStrictEqual(textesFormule(await formule('etudiant')), ['🎓', '1 étudiant · par mois', 'Le mois de l’étudiant, déjà organisé.', { min: 20, max: 20 }, { min: 2, max: 2 }]);
  assert.strictEqual((await journal('Pack AHI Étudiant test (ahi-etudiant) créé : prix 5800, cycle 30 jours, ouvert, textes de la carte renseignés ; quantités copiées depuis AHI essentiel : 1 produit')).length, 1);

  const s = await site();
  assert.deepStrictEqual(s.formules['ahi-etudiant'], { ...CARTE, emoji: '🎓', accroche: 'Le mois de l’étudiant, déjà organisé.', repas: '20', heures: '2h' });
  assert.deepStrictEqual([s.noms['ahi-etudiant'], s.prix['ahi-etudiant']], ['AHI Étudiant test', 5800]);
  const p = await preparation('etudiant');
  assert.deepStrictEqual([p.carteSite, p.champsManquants, p.carteSiteVisible], ['automatique', [], true]);
});

test('création sans textes ou avec des champs laissés vides : pack créé, carte à compléter, brouillon pour l’écran', async () => {
  const r = await creer('sanstexte', { nom: 'AHI Sans texte test', emoji: '', accroche: '   ', repas: { min: null, max: '' }, heures: null });
  assert.strictEqual(r.statut, 201, JSON.stringify(r));
  assert.deepStrictEqual(textesFormule(await formule('sanstexte')), ['🌾', '1 étudiant · par mois', '', VIDE, VIDE]);
  assert.strictEqual((await journal('Pack AHI Sans texte test (ahi-sanstexte) créé : prix 5800, cycle 30 jours, ouvert, textes de la carte à compléter (accroche, repas, heures) ; quantités copiées depuis AHI essentiel : 1 produit')).length, 1);

  const p = await preparation('sanstexte');
  assert.deepStrictEqual([p.carteSite, p.champsManquants, p.carteSiteVisible], ['incomplete', ['accroche', 'repas', 'heures'], false]);
  assert.deepStrictEqual((await cartesAuto())['ahi-sanstexte'], { carte: null, manquants: ['accroche', 'repas', 'heures'], brouillon: CARTE });
  assert.strictEqual((await site()).formules['ahi-sanstexte'], undefined);
});

test('création refusée : textes de la carte invalides, message clair, rien de créé', async () => {
  const REPAS = /^AHI Invalide test : repas par mois, deux nombres entiers de 1 à 999, le minimum au plus égal au maximum \(ex\. 20 et 30\)\.$/;
  const HEURES = /^AHI Invalide test : heures gagnées par mois, deux nombres entiers de 1 à 99, le minimum au plus égal au maximum \(ex\. 2 et 4\)\.$/;
  for (const [champs, motif] of [
    [{ emoji: 'abcdefghi' }, /^AHI Invalide test : emoji : 8 caractères au plus\.$/],
    [{ emoji: '<b>' }, /^AHI Invalide test : emoji : les caractères < et > ne sont pas acceptés\.$/],
    [{ emoji: 5 }, /^AHI Invalide test : emoji : texte attendu\.$/],
    [{ accroche: 'x'.repeat(121) }, /^AHI Invalide test : accroche : 120 caractères au plus\.$/],
    [{ accroche: 'Deux\nlignes' }, /^AHI Invalide test : accroche : les retours à la ligne ne sont pas acceptés\.$/],
    [{ cible: 'x'.repeat(61) }, /^Cible du pack : 1 à 60 caractères/], // Même limite que sur la carte du site
    ...[{ min: 30, max: 20 }, { min: 0, max: 10 }, { min: 20.5, max: 30 }, { min: 20 }, { min: '20', max: '30' }, { min: 1, max: 1000 }, '20–30', [20, 30]]
      .map((repas) => [{ repas }, REPAS]),
    ...[{ min: 1, max: 100 }, { min: 4, max: 2 }, { max: 4 }].map((heures) => [{ heures }, HEURES]),
  ]) {
    const r = await creer('invalide', { nom: 'AHI Invalide test', ...champs });
    assert.ok(r.statut === 400 && motif.test(r.json?.message), `${JSON.stringify(champs)} -> ${JSON.stringify(r)}`);
  }
  assert.strictEqual(await col('formules').countDocuments({ slug: 'ahi-invalide' }), 0, 'refus : pack non créé');
});

test('PATCH …/carte : admin seulement, cartes du code refusées, entrées invalides refusées sans rien écrire', async () => {
  for (const role of ['gestionnaire', 'coordinateur']) assert.strictEqual((await carte('sanstexte', { accroche: 'Une accroche.' }, role)).statut, 403, role);
  assert.strictEqual((await ctx.appel(null, 'PATCH', `${F}/sanstexte/carte`, { accroche: 'Une accroche.' })).statut, 401);
  for (const type of ['essentiel', 'equilibre', 'confort']) {
    const r = await carte(type, { accroche: 'Une accroche.' });
    assert.ok(r.statut === 400 && r.json.message === "Les cartes de l'Essentiel, de l'Équilibré et du Confort se règlent dans Site public.", `${type} : ${JSON.stringify(r)}`);
  }
  assert.strictEqual((await carte('Etu!', { accroche: 'Une accroche.' })).statut, 400);
  assert.strictEqual((await carte('inconnu', { accroche: 'Une accroche.' })).statut, 404);

  const AUCUN = /^Indiquez au moins un texte de la carte : emoji, cible, accroche, repas ou heures\.$/;
  for (const [corps, motif] of [
    [{}, AUCUN], [{ autre: 'x', accroche: null }, AUCUN],
    [{ cible: 'x'.repeat(61) }, /^AHI Sans texte test : cible : 60 caractères au plus\.$/],
    [{ accroche: '' }, /^AHI Sans texte test : accroche : obligatoire\.$/], // Un texte de la carte ne se vide pas
    [{ emoji: '   ' }, /^AHI Sans texte test : emoji : obligatoire\.$/],
    [{ repas: { min: null, max: null } }, /^AHI Sans texte test : repas par mois, deux nombres entiers de 1 à 999/],
    [{ accroche: 'Valide.', heures: { min: 5, max: 2 } }, /^AHI Sans texte test : heures gagnées par mois/], // Une erreur : rien d'écrit
  ]) {
    const r = await carte('sanstexte', corps);
    assert.ok(r.statut === 400 && motif.test(r.json?.message), `${JSON.stringify(corps)} -> ${JSON.stringify(r)}`);
  }
  assert.deepStrictEqual(textesFormule(await formule('sanstexte')), ['🌾', '1 étudiant · par mois', '', VIDE, VIDE], 'refus : rien d’écrit');
  assert.strictEqual((await journal(/^Textes de la carte/)).length, 0);
});

test('PATCH …/carte : de « incomplete » à « automatique », journal avec avant et après ; mêmes valeurs : inchangé', async () => {
  let r = await carte('sanstexte', { accroche: ' Accroche relue. ', repas: { min: 20, max: 30 } });
  assert.strictEqual(r.statut, 200, JSON.stringify(r));
  assert.deepStrictEqual(r.json, { message: 'Textes de la carte de AHI Sans texte test enregistrés.', carteSite: 'incomplete', champsManquants: ['heures'] });
  const [entree] = await journal(/^Textes de la carte de AHI Sans texte test/);
  assert.strictEqual(entree?.resume, 'Textes de la carte de AHI Sans texte test modifiés : accroche, repas');
  assert.deepStrictEqual([entree.avant, entree.apres], [
    { phraseAccroche: '', estimationRepas: VIDE }, { phraseAccroche: 'Accroche relue.', estimationRepas: { min: 20, max: 30 } },
  ]);
  // Brouillon : les textes déjà valides, la carte reste absente tant qu'il en manque un
  assert.deepStrictEqual((await cartesAuto())['ahi-sanstexte'], { carte: null, manquants: ['heures'], brouillon: { ...CARTE, accroche: 'Accroche relue.', repas: '20–30' } });

  r = await carte('sanstexte', { emoji: '📚', cible: 'Étudiants · par mois', accroche: 'Accroche relue.', heures: { min: 2, max: 4 } });
  assert.deepStrictEqual(r.json, { message: 'Textes de la carte de AHI Sans texte test enregistrés.', carteSite: 'automatique', champsManquants: [] });
  assert.strictEqual((await journal('Textes de la carte de AHI Sans texte test modifiés : emoji, cible, heures')).length, 1, 'accroche inchangée : hors du journal');
  const attendue = { ...CARTE, emoji: '📚', cible: 'Étudiants · par mois', accroche: 'Accroche relue.', repas: '20–30', heures: '2–4h' };
  const s = await site();
  assert.deepStrictEqual([s.formules['ahi-sanstexte'], s.prix['ahi-sanstexte']], [attendue, 5800]);
  assert.deepStrictEqual((await cartesAuto())['ahi-sanstexte'], { carte: attendue, manquants: [], brouillon: attendue });

  const lignes = await col('auditlogs').countDocuments({ entite: 'Formule' });
  r = await carte('sanstexte', { emoji: '📚', heures: { min: 2, max: 4 } });
  assert.deepStrictEqual(r.json, { message: 'Textes de la carte de AHI Sans texte test inchangés.', carteSite: 'automatique', champsManquants: [] });
  assert.strictEqual(await col('auditlogs').countDocuments({ entite: 'Formule' }), lignes, 'inchangé : pas de journal');
});

test('PATCH …/carte : carte réglée dans Site public (prévenu, la carte publiée reste) ; pack fermé', async () => {
  const entree = {
    afficher: false, ordre: 0, emoji: '🌿', couleur: 'foret', niveau: 2, cible: '1 étudiant · par mois',
    accroche: 'Accroche publiée.', repas: '10–15', heures: '1–2h', foyer: '', recommandee: false,
  };
  const publie = await ctx.appel(c.admin, 'PUT', '/api/admin/site/formules', { valeurs: { 'ahi-etudiant': entree } });
  assert.strictEqual(publie.statut, 200, JSON.stringify(publie));
  const r = await carte('etudiant', { accroche: 'Nouvelle accroche.' });
  assert.deepStrictEqual(r.json, {
    message: 'Textes de la carte de AHI Étudiant test enregistrés. La carte de ce pack est réglée dans Site public : ces textes ne la changent pas.',
    carteSite: 'masquee', champsManquants: [],
  });
  assert.strictEqual((await formule('etudiant')).phraseAccroche, 'Nouvelle accroche.');
  assert.deepStrictEqual((await site()).formules['ahi-etudiant'], entree);

  // Pack « bientôt disponible » : textes enregistrés, carte fermée jusqu'à l'ouverture
  assert.strictEqual((await creer('bientot', { nom: 'AHI Bientôt test', bientotDisponible: true })).statut, 201);
  const b = await carte('bientot', { accroche: 'Bientôt chez vous.', repas: { min: 10, max: 15 }, heures: { min: 1, max: 2 } });
  assert.deepStrictEqual(b.json, { message: 'Textes de la carte de AHI Bientôt test enregistrés.', carteSite: 'fermee', champsManquants: [] });
});
