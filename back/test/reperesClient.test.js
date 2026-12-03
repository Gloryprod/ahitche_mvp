// Repères alimentaires, lot 2 : ouverture aux clients (admin), consentement v2 et analyse des livraisons d'un client
// (90 derniers jours, historique de 6 mois à l'heure de Cotonou), désactivation, effacement après 12 mois sans commande
// livrée, corps forgés et journal. Valeurs fictives seulement : aucune valeur nutritionnelle copiée d'une table.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);
const A = '/api/auth/nutrition';
const N = '/api/admin/nutrition';
const JOUR = 86400 * 1000;
const HEURE = 3600 * 1000;
const VERSION = '2026-12-v2';
const ACTIVATION = { consentement: true, version: VERSION, accordWhatsApp: true, famillesAilleurs: ['poissons'] };

let ctx, c, User, Product, FicheNutrition, Order, OrderProductSnapshot, AuditLog, ProfilNutrition, SuiviNutrition;
const P = {};
const U = {};

// Commande fictive et ses lignes ; jours = livrée il y a N jours (dateLivraison), sinon date donnée ou aucune
let numero = 0;
async function commande(userId, { jours = null, date = null, statut = 'Livrée', slug = 'ahi-essentiel', libre = false, lignes = [], extra = {} }) {
  const o = await Order.create({
    userId, reference: `CMD-T${++numero}`, formule: libre ? 'Achat libre VIP' : `AHI ${slug}`, formuleSlug: libre ? 'achat-libre' : slug,
    typeCommande: libre ? 'achat-libre' : 'pack', total: 1000, statut,
    dateLivraison: date ?? (jours === null ? null : new Date(Date.now() - jours * JOUR)), ...extra,
  });
  const snapshots = await OrderProductSnapshot.insertMany(lignes.map(([cle, quantity, unit, isExtra = false]) => ({
    orderId: o._id, productId: P[cle]._id, name: P[cle].name, quantity, unit: unit ?? P[cle].unit, isExtra,
  })));
  await Order.updateOne({ _id: o._id }, { $set: { productsSnapshot: snapshots.map(s => s._id) } });
  return o;
}

before(async () => {
  ctx = await demarrer();
  [User, Product, FicheNutrition, Order, OrderProductSnapshot, AuditLog] = ['user', 'product', 'ficheNutrition', 'order', 'orderProductSnapshot', 'auditLog'].map(modele);
  ({ ProfilNutrition, SuiviNutrition } = modele('nutrition'));
  await mongoose.connection.collection('formules').updateOne({ slug: 'ahi-fraicheur' }, { $set: { cycleJours: 7 } });

  for (const [cle, name, reference, type, fiche] of [
    ['riz', 'Riz fictif', 'P01', 'base fixe', ['cereales', 100, 1]],
    ['oignon', 'Oignon fictif', 'P02', 'base fixe', ['legumes', 50, 0]],
    ['sucre', 'Sucre fictif', 'P03', 'base fixe', null],
    ['gari', 'Gari fictif', 'V01', 'extra', ['racines', 300, 0]],
  ]) {
    P[cle] = await Product.create({ name, reference, unit: 'kg', type, priceUnit: 500 });
    if (fiche) {
      await FicheNutrition.create({
        produitId: P[cle]._id, famille: fiche[0], poidsUniteG: 1000, partComestiblePct: 100,
        pour100g: { energieKcal: fiche[1], proteinesG: 1, lipidesG: fiche[2], glucidesG: 1 },
        source: { base: 'Autre', note: 'Valeur fictive des tests' }, etat: 'Validée',
      });
    }
  }
  // Deux clients de plus, avec le mot de passe des comptes de demarrer()
  const hash = await bcrypt.hash('Essai-Local-2026', 4);
  for (const nom of ['client2', 'client3']) U[nom] = await User.create({ username: `Test ${nom}`, email: `${nom}@essai.local`, password: hash, role: 'user' });
  U.user = ctx.comptes.user;
  c = {};
  for (const role of ['admin', 'nutritionniste', 'gestionnaire', 'coordinateur', 'user', 'client2', 'client3']) c[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

const valeursPubliees = () => ({
  coefficients: { '6-12': 0.5, '13-17': 0.8, '18-59': 1, '60+': 0.9 },
  energieReferenceKcal: 2000, sourceEnergie: 'Source fictive des tests',
  fruitsLegumesMinG: 100, sourceFruitsLegumes: 'Source fictive', lipidesMaxPct: 40, sourceLipides: 'Source fictive',
  regles: [
    { id: 'fl', indicateur: 'fruitsLegumes', seuil: null, texte: '{valeur} g/{repere} g', famillesSuggerees: ['legumes'] },
    { id: 'poisson', indicateur: 'familleAbsente', famille: 'poissons', seuil: null, texte: 'Pas de poisson.', famillesSuggerees: ['poissons'] },
  ],
  objectifs: [],
});

test('A. Ouverture aux clients : admin seulement, corps forgés, refusée sans repère publié, état dans GET /reperes', async () => {
  const chemin = `${N}/reperes/ouverture`;
  verif((await ctx.appel(c.admin, 'GET', `${N}/reperes`)).json.ouvertClients === false, 'fermée au départ');
  verif((await ctx.appel(null, 'PATCH', chemin, { ouvert: true })).statut === 401, 'visiteur : 401');
  for (const role of ['nutritionniste', 'gestionnaire', 'coordinateur', 'user']) {
    const r = await ctx.appel(c[role], 'PATCH', chemin, { ouvert: true });
    verif(r.statut === 403, `${role} : 403`, r);
  }
  for (const [libelle, corps] of [['texte', { ouvert: 'true' }], ['injection', { ouvert: { $ne: false } }], ['absent', {}], ['tableau', [true]]]) {
    const r = await ctx.appel(c.admin, 'PATCH', chemin, corps);
    verif(r.statut === 400 && r.json.message === 'Ouverture aux clients : oui ou non.', `${libelle} : 400`, r);
  }
  const sansRepere = await ctx.appel(c.admin, 'PATCH', chemin, { ouvert: true });
  verif(sansRepere.statut === 400 && /Publiez d'abord les repères/.test(sansRepere.json.message), 'sans repère publié : 400', sansRepere);
  const fermer = await ctx.appel(c.admin, 'PATCH', chemin, { ouvert: false });
  verif(fermer.statut === 200 && /Aucun changement/.test(fermer.json.message) && fermer.json.ouvertClients === false, 'déjà fermée', fermer);

  verif((await ctx.appel(c.nutritionniste, 'PUT', `${N}/reperes`, { valeurs: valeursPubliees() })).statut === 200, 'brouillon');
  verif((await ctx.appel(c.admin, 'POST', `${N}/reperes/publier`)).statut === 200, 'publication');
  const ouvrir = await ctx.appel(c.admin, 'PATCH', chemin, { ouvert: true });
  verif(ouvrir.statut === 200 && ouvrir.json.message === 'Analyse ouverte aux clients.' && ouvrir.json.ouvertClients === true && ouvrir.json.publie, 'ouverte, état complet renvoyé', ouvrir);
  verif(/Aucun changement/.test((await ctx.appel(c.admin, 'PATCH', chemin, { ouvert: true })).json.message), 'déjà ouverte');
  verif((await ctx.appel(c.nutritionniste, 'GET', `${N}/reperes`)).json.ouvertClients === true, 'la nutritionniste voit l’état');
  const refermer = await ctx.appel(c.admin, 'PATCH', chemin, { ouvert: false });
  verif(refermer.statut === 200 && refermer.json.ouvertClients === false, 'refermée', refermer);

  const journal = await AuditLog.find({ entite: 'Repères nutrition', resume: /aux clients/ }).sort({ createdAt: 1, _id: 1 }).lean();
  verif(JSON.stringify(journal.map(j => `${j.action}|${j.role}|${j.resume}|${JSON.stringify(j.apres)}`)) === JSON.stringify([
    'Modification|admin|Analyse des livraisons ouverte aux clients|{"ouvertClients":true}',
    'Modification|admin|Analyse des livraisons fermée aux clients|{"ouvertClients":false}',
  ]), 'journal : une ligne par changement réel', journal.map(j => j.resume));
});

test('B. Activation : 403 équipe, 409 avant l’ouverture, 400 sans questionnaire, consentement ou bonne version, corps forgés', async () => {
  const routes = [['POST', `${A}/analyse`, ACTIVATION], ['PATCH', `${A}/analyse`, { accordWhatsApp: false }], ['DELETE', `${A}/analyse`],
    ['GET', `${A}/reperes`], ['GET', `${A}/historique`]];
  for (const [methode, chemin, corps] of routes) {
    verif((await ctx.appel(null, methode, chemin, corps)).statut === 401, `visiteur ${methode} ${chemin} : 401`);
    for (const role of ['admin', 'nutritionniste', 'gestionnaire']) {
      const r = await ctx.appel(c[role], methode, chemin, corps);
      verif(r.statut === 403, `${role} ${methode} ${chemin} : 403`, r);
    }
  }

  const fermee = await ctx.appel(c.user, 'POST', `${A}/analyse`, ACTIVATION);
  verif(fermee.statut === 409 && fermee.json.message === "L'analyse des livraisons n'est pas encore ouverte.", 'avant l’ouverture : 409', fermee);
  const g0 = await ctx.appel(c.user, 'GET', A);
  verif(g0.statut === 200 && g0.json.ouvertClients === false && g0.json.versionAnalyse === VERSION && g0.json.profil === null, 'GET : fermée, version', g0.json);
  verif(JSON.stringify([g0.json.analyse, g0.json.accordWhatsApp, g0.json.famillesAilleurs]) === JSON.stringify([{ active: false, date: null, version: '' }, { actif: false, date: null }, []]), 'valeurs par défaut sans profil', g0.json);
  verif((await ctx.appel(c.admin, 'PATCH', `${N}/reperes/ouverture`, { ouvert: true })).statut === 200, 'ouverture');

  const sansQuestionnaire = await ctx.appel(c.user, 'POST', `${A}/analyse`, ACTIVATION);
  verif(sansQuestionnaire.statut === 400 && /questionnaire/.test(sansQuestionnaire.json.message), 'sans questionnaire : 400', sansQuestionnaire);
  verif(await ProfilNutrition.countDocuments() === 0, 'aucun profil créé par l’activation');

  // Questionnaire : familles achetées ailleurs contrôlées, doublons retirés
  const questionnaire = { foyer: { '0-5': 1, '18-59': 2 }, consentement: true };
  for (const [libelle, famillesAilleurs] of [['code inconnu', ['sel']], ['injection', { $ne: null }], ['texte', 'poissons'], ['objet dans le tableau', [{ $ne: null }]]]) {
    const r = await ctx.appel(c.user, 'PUT', A, { ...questionnaire, famillesAilleurs });
    verif(r.statut === 400 && r.json.message === "Famille d'aliments inconnue.", `questionnaire, ${libelle} : 400`, r);
  }
  const q = await ctx.appel(c.user, 'PUT', A, { ...questionnaire, famillesAilleurs: ['poissons', 'poissons'] });
  verif(q.statut === 201 && JSON.stringify(q.json.profil.famillesAilleurs) === '["poissons"]' && q.json.profil.analyse.active === false, 'questionnaire enregistré, jamais activé d’office', q.json.profil);

  for (const [libelle, corps] of [
    ['sans consentement', { ...ACTIVATION, consentement: undefined }], ['consentement false', { ...ACTIVATION, consentement: false }],
    ['consentement texte', { ...ACTIVATION, consentement: 'true' }], ['consentement injecté', { ...ACTIVATION, consentement: { $ne: false } }],
    ['consentement tableau', { ...ACTIVATION, consentement: [true] }],
    ['sans version', { ...ACTIVATION, version: undefined }], ['ancienne version', { ...ACTIVATION, version: '2026-10-v1' }],
    ['version injectée', { ...ACTIVATION, version: { $ne: null } }],
    ['sans accord WhatsApp', { ...ACTIVATION, accordWhatsApp: undefined }], ['accord WhatsApp texte', { ...ACTIVATION, accordWhatsApp: 'oui' }],
    ['famille inconnue', { ...ACTIVATION, famillesAilleurs: ['bonbons'] }], ['famille injectée', { ...ACTIVATION, famillesAilleurs: [{ $ne: null }] }],
    ['familles en texte', { ...ACTIVATION, famillesAilleurs: 'poissons' }], ['corps tableau', [ACTIVATION]],
  ]) {
    const r = await ctx.appel(c.user, 'POST', `${A}/analyse`, corps);
    verif(r.statut === 400 && typeof r.json?.message === 'string', `${libelle} : 400`, r);
  }
  verif((await ProfilNutrition.findOne({ userId: U.user._id }).lean()).analyse.active === false, 'rien activé par les refus');

  for (const chemin of [`${A}/reperes`, `${A}/historique`]) {
    const r = await ctx.appel(c.user, 'GET', chemin);
    verif(r.statut === 409 && r.json.message === "Activez d'abord l'analyse de vos livraisons.", `${chemin} inactive : 409`, r);
  }
  verif((await ctx.appel(c.user, 'PATCH', `${A}/analyse`, { famillesAilleurs: ['fruits'] })).statut === 409, 'modifier une analyse inactive : 409');
  const retrait = await ctx.appel(c.user, 'PATCH', `${A}/analyse`, { accordWhatsApp: false });
  verif(retrait.statut === 200 && retrait.json.accordWhatsApp.actif === false, 'retirer l’accord WhatsApp : toujours possible', retrait);
  for (const [libelle, corps] of [['vide', {}], ['accord texte', { accordWhatsApp: 'non' }], ['familles injectées', { famillesAilleurs: { $ne: null } }]]) {
    verif((await ctx.appel(c.user, 'PATCH', `${A}/analyse`, corps)).statut === 400, `PATCH ${libelle} : 400`);
  }

  const avant = Date.now();
  const r = await ctx.appel(c.user, 'POST', `${A}/analyse`, ACTIVATION);
  verif(r.statut === 200 && r.json.message === 'Analyse de vos livraisons activée.', 'activée', r);
  verif(JSON.stringify(Object.keys(r.json)) === '["message","analyse","accordWhatsApp","famillesAilleurs"]', 'forme de la réponse', r.json);
  verif(r.json.analyse.active === true && r.json.analyse.version === VERSION && new Date(r.json.analyse.date) >= avant - 1000, 'analyse', r.json.analyse);
  verif(r.json.accordWhatsApp.actif === true && r.json.accordWhatsApp.date && JSON.stringify(r.json.famillesAilleurs) === '["poissons"]', 'accord et familles', r.json);
  const g1 = await ctx.appel(c.user, 'GET', A);
  verif(g1.json.ouvertClients === true && g1.json.analyse.active === true && g1.json.accordWhatsApp.actif === true, 'GET : analyse active', g1.json);

  const m1 = await ctx.appel(c.user, 'PATCH', `${A}/analyse`, { famillesAilleurs: ['poissons', 'fruits', 'fruits'] });
  verif(m1.statut === 200 && JSON.stringify(m1.json.famillesAilleurs) === '["poissons","fruits"]' && m1.json.accordWhatsApp.date === r.json.accordWhatsApp.date, 'familles modifiées, accord inchangé', m1.json);
  const m2 = await ctx.appel(c.user, 'PATCH', `${A}/analyse`, { famillesAilleurs: ['poissons'], accordWhatsApp: false });
  verif(m2.statut === 200 && m2.json.accordWhatsApp.actif === false && m2.json.accordWhatsApp.date === null && m2.json.analyse.active === true, 'accord retiré, analyse active', m2.json);

  // Deux autres clients pour la suite (analyse active, sans accord WhatsApp)
  for (const nom of ['client2', 'client3']) {
    verif((await ctx.appel(c[nom], 'PUT', A, { foyer: { '18-59': 1 }, consentement: true })).statut === 201, `questionnaire ${nom}`);
    const a = await ctx.appel(c[nom], 'POST', `${A}/analyse`, { consentement: true, version: VERSION, accordWhatsApp: false });
    verif(a.statut === 200 && a.json.accordWhatsApp.actif === false && JSON.stringify(a.json.famillesAilleurs) === '[]', `activation ${nom}`, a);
  }
});

test('C. Repères : 90 derniers jours, commandes livrées seulement, plafond de 90 jours, achats libres sans jours, chacun ses commandes', async () => {
  const vide = await ctx.appel(c.client2, 'GET', `${A}/reperes`);
  verif(vide.statut === 200 && vide.json.vide === true && vide.json.periode.livraisons === 0 && JSON.stringify(Object.keys(vide.json)) === '["periode","vide"]', 'aucune livraison : { periode, vide }', vide.json);

  // Comptées : 4 packs (30 + 30 + 30 + 7 = 97 jours → 90) et 1 achat libre (0 jour)
  await commande(U.user._id, { jours: 10, slug: 'ahi-essentiel', lignes: [['riz', 3], ['oignon', 1], ['sucre', 1], ['gari', 1, undefined, true]] });
  await commande(U.user._id, { jours: 40, slug: 'ahi-equilibre', lignes: [['riz', 3], ['oignon', 1, 'sac']] }); // Ancienne unité : non comptée
  await commande(U.user._id, { jours: 70, slug: 'ahi-confort', lignes: [['riz', 3]] });
  await commande(U.user._id, { jours: 80, slug: 'ahi-fraicheur', lignes: [['riz', 3]] });
  await commande(U.user._id, { jours: 5, libre: true, lignes: [['gari', 2]] });
  // Exclues : livrée il y a 100 jours, en livraison, annulée, livrée sans date, supprimée
  await commande(U.user._id, { jours: 100, lignes: [['riz', 50]] });
  await commande(U.user._id, { statut: 'En livraison', lignes: [['riz', 50]] });
  await commande(U.user._id, { jours: 20, statut: 'Annulée', lignes: [['riz', 50]] });
  await commande(U.user._id, { statut: 'Livrée', lignes: [['riz', 50]] });
  await commande(U.user._id, { jours: 15, lignes: [['riz', 50]], extra: { deletedAt: new Date() } });
  // Commande d'un autre client
  await commande(U.client2._id, { jours: 3, lignes: [['riz', 7]] });

  const r = await ctx.appel(c.user, 'GET', `${A}/reperes`);
  verif(r.statut === 200 && !r.json.vide, '200', r);
  const s = r.json;
  verif(s.periode.livraisons === 5 && new Date(s.periode.au) - new Date(s.periode.du) === 90 * JOUR && Date.now() - new Date(s.periode.au) < 60000, 'période : 90 jours, 5 livraisons', s.periode);
  verif(s.joursCouverts === 90 && s.equivalentsAdultes === 2, '97 jours plafonnés à 90 ; 2 adultes, 0-5 ans non comptés', s);
  const famille = (code) => s.familles.find(f => f.code === code);
  // Riz 4 × 3 kg (jamais les 50 kg des commandes exclues ni les 7 kg de l'autre client) ; gari 1 (extra) + 2 (achat libre)
  verif(famille('cereales').grammes === 12000 && JSON.stringify(famille('cereales').produits) === '[{"nom":"Riz fictif","grammes":12000}]', 'céréales', famille('cereales'));
  verif(famille('racines').grammes === 3000 && famille('legumes').grammes === 1000, 'compléments et achats libres comptés ; oignon en « sac » non compté', s.familles);
  verif(JSON.stringify([...s.produitsNonComptes].sort()) === '["Oignon fictif","Sucre fictif"]', 'produits non comptés', s.produitsNonComptes);
  // 12 000 + 500 + 9 000 = 21 500 kcal ÷ (2 000 × 2) = 5,4 → 5 ; 1 000 g ÷ 2 ÷ 90 = 5,6 → 6
  verif(s.energieTotaleKcal === 21500 && s.joursRepas === 5 && s.fruitsLegumesGParPersonneJour === 6 && s.famillesPresentes === 3, 'chiffres', s);
  verif(famille('poissons').ailleurs === true && JSON.stringify(s.reperes.map(x => [x.id, x.texte])) === '[["fl","6 g/100 g"]]', 'repères publiés, poissons achetés ailleurs', s.reperes);

  // L'autre client ne voit que sa commande, même avec un identifiant dans l'adresse
  const r2 = await ctx.appel(c.client2, 'GET', `${A}/reperes?userId=${U.user._id}`);
  verif(r2.statut === 200 && r2.json.periode.livraisons === 1 && r2.json.familles.find(f => f.code === 'cereales').grammes === 7000 && r2.json.joursCouverts === 30, 'client2 : sa seule commande', r2.json);
  const h2 = await ctx.appel(c.client2, 'GET', `${A}/historique?userId=${U.user._id}`);
  verif(h2.statut === 200 && h2.json.mois.reduce((t, m) => t + m.livraisons, 0) === 1, 'historique de client2 : sa seule commande', h2.json);

  // Analyse refermée par l'admin : 409, puis rouverte
  verif((await ctx.appel(c.admin, 'PATCH', `${N}/reperes/ouverture`, { ouvert: false })).statut === 200, 'fermeture');
  const ferme = await ctx.appel(c.user, 'GET', `${A}/reperes`);
  verif(ferme.statut === 409 && ferme.json.message === "L'analyse des livraisons n'est pas encore ouverte.", 'fermée : 409', ferme);
  verif((await ctx.appel(c.user, 'GET', `${A}/historique`)).statut === 409, 'historique fermé : 409');
  verif((await ctx.appel(c.admin, 'PATCH', `${N}/reperes/ouverture`, { ouvert: true })).statut === 200, 'réouverture');
});

test('D. Historique : 6 mois civils à l’heure de Cotonou, du plus récent au plus ancien, jours plafonnés au mois', async () => {
  const local = new Date(Date.now() + HEURE);
  const debut = (i) => Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i, 1) - HEURE; // 1er du mois, 0 h à Cotonou
  const joursDuMois = (i) => new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i + 1, 0)).getUTCDate();
  const libelle = (i) => new Date(debut(i) + HEURE).toISOString().slice(0, 7);
  const u = U.client3._id;
  // Mois en cours : 1er du mois à 0 h 30 à Cotonou (encore le mois précédent en UTC), deux packs (60 jours → plafond du mois)
  const m0 = new Date(Math.min(Date.now() - 1000, debut(0) + 30 * 60 * 1000));
  await commande(u, { date: m0, slug: 'ahi-essentiel', lignes: [['riz', 3], ['oignon', 2]] });
  await commande(u, { date: m0, slug: 'ahi-confort', lignes: [['riz', 3], ['oignon', 2]] });
  // Mois précédent : dernier jour à 23 h 30 à Cotonou
  await commande(u, { date: new Date(debut(0) - 30 * 60 * 1000), lignes: [['riz', 3], ['oignon', 1]] });
  await commande(u, { date: new Date(debut(3) + 10 * JOUR), libre: true, lignes: [['gari', 2]] }); // Achat libre seul : 0 jour
  await commande(u, { date: new Date(debut(5) + HEURE), lignes: [['riz', 3]] });
  await commande(u, { date: new Date(debut(5) - HEURE), lignes: [['riz', 3]] }); // 7e mois : hors historique
  await commande(u, { date: new Date(debut(1) + JOUR), statut: 'Annulée', lignes: [['riz', 3]] });

  const r = await ctx.appel(c.client3, 'GET', `${A}/historique`);
  verif(r.statut === 200 && JSON.stringify(Object.keys(r.json)) === '["mois"]', '200, { mois }', r);
  const attendu = [
    { mois: libelle(0), livraisons: 2, famillesPresentes: 2, fruitsLegumesGParPersonneJour: Math.round(4000 / joursDuMois(0)), joursRepas: 4 },
    { mois: libelle(1), livraisons: 1, famillesPresentes: 2, fruitsLegumesGParPersonneJour: Math.round(1000 / Math.min(30, joursDuMois(1))), joursRepas: 2 },
    { mois: libelle(2), livraisons: 0, famillesPresentes: null, fruitsLegumesGParPersonneJour: null, joursRepas: null },
    { mois: libelle(3), livraisons: 1, famillesPresentes: 1, fruitsLegumesGParPersonneJour: null, joursRepas: 3 },
    { mois: libelle(4), livraisons: 0, famillesPresentes: null, fruitsLegumesGParPersonneJour: null, joursRepas: null },
    { mois: libelle(5), livraisons: 1, famillesPresentes: 1, fruitsLegumesGParPersonneJour: 0, joursRepas: 2 },
  ];
  verif(JSON.stringify(r.json.mois) === JSON.stringify(attendu), 'six mois attendus', { recu: r.json.mois, attendu });
});

test('E. Désactivation : calcul arrêté, accords et familles achetées ailleurs effacés, questionnaire gardé', async () => {
  const r = await ctx.appel(c.user, 'DELETE', `${A}/analyse`);
  verif(r.statut === 200 && JSON.stringify(Object.keys(r.json)) === '["message"]' && /désactivée/.test(r.json.message), 'désactivée', r);
  const profil = await ProfilNutrition.findOne({ userId: U.user._id }).lean();
  verif(JSON.stringify([profil.analyse, profil.accordWhatsApp, profil.famillesAilleurs]) === JSON.stringify([{ active: false, date: null, version: '' }, { actif: false, date: null }, []]), 'accords effacés', profil);
  verif(profil.foyer['18-59'] === 2 && profil.consentement.version === '2026-10-v1', 'questionnaire gardé', profil);
  for (const chemin of [`${A}/reperes`, `${A}/historique`]) verif((await ctx.appel(c.user, 'GET', chemin)).statut === 409, `${chemin} : 409`);
  const g = await ctx.appel(c.user, 'GET', A);
  verif(g.json.analyse.active === false && JSON.stringify(g.json.famillesAilleurs) === '[]' && g.json.profil.foyer['18-59'] === 2, 'GET après désactivation', g.json);
  verif((await ctx.appel(c.user, 'DELETE', `${A}/analyse`)).statut === 200, 'désactiver deux fois : 200');
});

test('F. Effacement après 12 mois sans commande livrée : au chargement de la liste admin et du suivi client, journal sans nom', async () => {
  const ilYa = (mois) => { const d = new Date(); d.setMonth(d.getMonth() - mois); return d; };
  const anciens = {};
  for (const [cle, creeIlYa] of [['A', 13], ['B', 13], ['C', 13], ['D', 2], ['E', 13], ['F', 13], ['G', 13]]) {
    const u = await User.create({ username: `Ancien ${cle}`, email: `ancien-${cle.toLowerCase()}@essai.local`, password: 'x', role: 'user' });
    const p = await ProfilNutrition.create({ userId: u._id, foyer: { '18-59': 1 }, consentement: { date: new Date(), version: '2026-10-v1' } });
    await ProfilNutrition.collection.updateOne({ _id: p._id }, { $set: { createdAt: ilYa(creeIlYa) } });
    anciens[cle] = u;
  }
  await SuiviNutrition.create([1, 2].map(n => ({ userId: anciens.A._id, auteur: ctx.comptes.nutritionniste._id, type: 'Recommandation', contenu: `Conseil fictif ${n}` })));
  await commande(anciens.B._id, { date: ilYa(11), lignes: [['riz', 1]] }); // Livrée il y a 11 mois : gardé
  await commande(anciens.C._id, { date: ilYa(13), lignes: [['riz', 1]] }); // Livrée il y a 13 mois : effacé
  const e = await commande(anciens.E._id, { lignes: [['riz', 1]] }); // Livrée sans date, créée il y a 2 mois : gardé (prudence)
  await Order.collection.updateOne({ _id: e._id }, { $set: { createdAt: ilYa(2) } });
  await commande(anciens.F._id, { statut: 'En livraison', lignes: [['riz', 1]] }); // Jamais livrée : effacé
  await commande(anciens.G._id, { jours: 20, lignes: [['riz', 1]], extra: { deletedAt: new Date() } }); // Supprimée : effacé

  const r = await ctx.appel(c.nutritionniste, 'GET', `${N}/clients`);
  verif(r.statut === 200, '200', r);
  const noms = r.json.map(x => x.nom).sort();
  verif(JSON.stringify(noms) === JSON.stringify(['Ancien B', 'Ancien D', 'Ancien E', 'Test client2', 'Test client3', 'Test user']), 'A, C, F et G effacés', noms);
  verif(await ProfilNutrition.countDocuments({ userId: { $in: ['A', 'C', 'F', 'G'].map(k => anciens[k]._id) } }) === 0, 'profils effacés en base');
  verif(await SuiviNutrition.countDocuments({ userId: anciens.A._id }) === 0, 'journal de suivi effacé');
  const parNom = Object.fromEntries(r.json.map(x => [x.nom, x.analyseActive]));
  verif(parNom['Test client2'] === true && parNom['Test client3'] === true && parNom['Test user'] === false && parNom['Ancien B'] === false, 'analyseActive', parNom);
  verif((await ctx.appel(c.nutritionniste, 'GET', `${N}/clients`)).statut === 200, 'deuxième chargement');

  // Au chargement du suivi par un client
  const h = await User.create({ username: 'Ancien H', email: 'ancien-h@essai.local', password: 'x', role: 'user' });
  const ph = await ProfilNutrition.create({ userId: h._id, foyer: { '18-59': 1 }, consentement: { date: new Date(), version: '2026-10-v1' } });
  await ProfilNutrition.collection.updateOne({ _id: ph._id }, { $set: { createdAt: ilYa(14) } });
  verif((await ctx.appel(c.client3, 'GET', A)).statut === 200 && await ProfilNutrition.countDocuments({ userId: h._id }) === 0, 'effacé au chargement du suivi client');
  verif(await ProfilNutrition.countDocuments({ userId: anciens.D._id }) === 1, 'profil de moins de 12 mois jamais effacé');

  const journal = await AuditLog.find({ entite: 'Suivi alimentaire' }).sort({ createdAt: 1, _id: 1 }).lean();
  verif(JSON.stringify(journal.map(j => [j.action, j.resume, j.apres, j.avant])) === JSON.stringify([
    ['Suppression', 'Effacement automatique : 4 suivis alimentaires sans commande livrée depuis 12 mois (questionnaire et journal de suivi)', { nombre: 4 }, null],
    ['Suppression', 'Effacement automatique : 1 suivi alimentaire sans commande livrée depuis 12 mois (questionnaire et journal de suivi)', { nombre: 1 }, null],
  ]), 'nombre seulement, une ligne par effacement réel', journal);
});

test('G. Journal : aucun nom de client, aucune donnée de l’analyse', async () => {
  // Lignes du lot 2 : ouverture aux clients et effacements (les publications des repères contiennent les règles)
  const lignes = await AuditLog.find({ $or: [{ entite: 'Suivi alimentaire' }, { entite: 'Repères nutrition', resume: /aux clients/ }] }).lean();
  verif(lignes.length === 7, '5 ouvertures ou fermetures (A, B, C), 2 effacements', lignes.map(l => l.resume));
  const texte = JSON.stringify(lignes.map(l => [l.resume, l.avant, l.apres, l.entiteId]));
  for (const nom of ['Test user', 'Test client2', 'Test client3', 'Ancien', 'poissons', 'Riz fictif']) {
    verif(!texte.includes(nom), `« ${nom} » absent du journal`);
  }
});
