// Repères alimentaires, lot 3 : objectif du mois choisi par le client (liste fermée des objectifs publiés), repères des
// clients dans la liste de la nutritionniste (tri par repères à compléter) et dans la fiche d'un client, cloisonnement
// (analyse active et ouverture faite), nombre de lectures de la liste. Valeurs fictives seulement.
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
const OBJECTIFS = ['Ajouter des légumes à 3 repas par semaine', 'Une famille d’aliments de plus ce mois-ci'];
const REFUS_FICHE = "Ce client n'a pas activé l'analyse de ses livraisons.";

let ctx, c, User, Product, FicheNutrition, Order, OrderProductSnapshot, AuditLog, ProfilNutrition;
const P = {};
const U = {};

// Mois à l'heure de Cotonou : 0 = en cours, 1 = précédent
const moisCotonou = (i) => {
  const local = new Date(Date.now() + HEURE);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - i, 1)).toISOString().slice(0, 7);
};

let numero = 0;
async function commande(userId, { jours, slug = 'ahi-essentiel', lignes = [] }) {
  const o = await Order.create({
    userId, reference: `CMD-S${++numero}`, formule: `AHI ${slug}`, formuleSlug: slug, typeCommande: 'pack', total: 1000,
    statut: 'Livrée', dateLivraison: new Date(Date.now() - jours * JOUR),
  });
  const snapshots = await OrderProductSnapshot.insertMany(lignes.map(([cle, quantity]) => ({
    orderId: o._id, productId: P[cle]._id, name: P[cle].name, quantity, unit: P[cle].unit, isExtra: false,
  })));
  await Order.updateOne({ _id: o._id }, { $set: { productsSnapshot: snapshots.map(s => s._id) } });
}

const valeurs = (objectifs) => ({
  coefficients: { '6-12': 0.5, '13-17': 0.8, '18-59': 1, '60+': 0.9 },
  energieReferenceKcal: 2000, sourceEnergie: 'Source fictive des tests',
  fruitsLegumesMinG: 100, sourceFruitsLegumes: 'Source fictive', lipidesMaxPct: 40, sourceLipides: 'Source fictive',
  regles: [
    { id: 'fl', indicateur: 'fruitsLegumes', seuil: null, texte: '{valeur} g/{repere} g', famillesSuggerees: ['legumes'] },
    { id: 'poisson', indicateur: 'familleAbsente', famille: 'poissons', seuil: null, texte: 'Pas de poisson.', famillesSuggerees: [] },
    { id: 'viande', indicateur: 'familleAbsente', famille: 'viandes', seuil: null, texte: 'Pas de viande.', famillesSuggerees: [] },
  ],
  objectifs,
});

async function publier(objectifs) {
  verif((await ctx.appel(c.nutritionniste, 'PUT', `${N}/reperes`, { valeurs: valeurs(objectifs) })).statut === 200, 'brouillon');
  verif((await ctx.appel(c.admin, 'POST', `${N}/reperes/publier`)).statut === 200, 'publication');
}
const ouverture = async (ouvert) => verif((await ctx.appel(c.admin, 'PATCH', `${N}/reperes/ouverture`, { ouvert })).statut === 200, `ouverture ${ouvert}`);

before(async () => {
  ctx = await demarrer();
  [User, Product, FicheNutrition, Order, OrderProductSnapshot, AuditLog] = ['user', 'product', 'ficheNutrition', 'order', 'orderProductSnapshot', 'auditLog'].map(modele);
  ({ ProfilNutrition } = modele('nutrition'));
  for (const [cle, name, reference, famille, kcal] of [
    ['riz', 'Riz fictif', 'P01', 'cereales', 100], ['oignon', 'Oignon fictif', 'P02', 'legumes', 50],
    ['gari', 'Gari fictif', 'P03', 'racines', 300], ['poisson', 'Poisson fictif', 'P04', 'poissons', 100],
  ]) {
    P[cle] = await Product.create({ name, reference, unit: 'kg', type: 'base fixe', priceUnit: 500 });
    await FicheNutrition.create({
      produitId: P[cle]._id, famille, poidsUniteG: 1000, partComestiblePct: 100,
      pour100g: { energieKcal: kcal, proteinesG: 1, lipidesG: 1, glucidesG: 1 },
      source: { base: 'Autre', note: 'Valeur fictive des tests' }, etat: 'Validée',
    });
  }
  const hash = await bcrypt.hash('Essai-Local-2026', 4);
  for (const nom of ['client2', 'client3', 'client4']) U[nom] = await User.create({ username: `Test ${nom}`, email: `${nom}@essai.local`, password: hash, role: 'user' });
  U.user = ctx.comptes.user;
  c = {};
  for (const role of ['admin', 'nutritionniste', 'gestionnaire', 'coordinateur', 'user', 'client2', 'client3', 'client4']) c[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

test('A. Objectif du mois : 403 équipe, 409, liste vide, hors liste et corps forgés refusés, mois précédent, retrait, désactivation', async () => {
  const routes = [['PUT', { objectif: OBJECTIFS[0] }], ['DELETE', undefined]];
  for (const [methode, corps] of routes) {
    verif((await ctx.appel(null, methode, `${A}/objectif`, corps)).statut === 401, `visiteur ${methode} : 401`);
    for (const role of ['admin', 'nutritionniste', 'gestionnaire', 'coordinateur']) {
      const r = await ctx.appel(c[role], methode, `${A}/objectif`, corps);
      verif(r.statut === 403, `${role} ${methode} : 403`, r);
    }
  }
  const fermee = await ctx.appel(c.user, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[0] });
  verif(fermee.statut === 409 && fermee.json.message === "L'analyse des livraisons n'est pas encore ouverte.", 'avant l’ouverture : 409', fermee);

  // Repères publiés sans objectif : liste vide, tout objectif refusé
  await publier([]);
  await ouverture(true);
  for (const [nom, foyer, famillesAilleurs] of [['user', { '0-5': 1, '18-59': 2 }, []], ['client2', { '18-59': 1 }, ['viandes']], ['client3', { '18-59': 1 }, []], ['client4', { '18-59': 1 }, []]]) {
    verif((await ctx.appel(c[nom], 'PUT', A, { foyer, consentement: true, famillesAilleurs })).statut === 201, `questionnaire ${nom}`);
    if (nom === 'client3') continue; // Questionnaire seul, analyse jamais activée
    const a = await ctx.appel(c[nom], 'POST', `${A}/analyse`, { consentement: true, version: VERSION, accordWhatsApp: false });
    verif(a.statut === 200, `activation ${nom}`, a);
  }
  const g0 = await ctx.appel(c.user, 'GET', A);
  verif(g0.statut === 200 && JSON.stringify(g0.json.objectifsDuMois) === '[]' && g0.json.objectifDuMois === null, 'GET : liste vide, aucun objectif', g0.json);
  verif(g0.json.objectifsPossibles.length === 5 && g0.json.objectifsPossibles.includes('Varier les repas'), 'objectifs du questionnaire inchangés', g0.json.objectifsPossibles);
  const vide = await ctx.appel(c.user, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[0] });
  verif(vide.statut === 400 && vide.json.message === 'Choisissez un objectif dans la liste proposée.', 'liste vide : 400', vide);

  await publier(OBJECTIFS);
  const journalAvant = await AuditLog.countDocuments();
  const g1 = await ctx.appel(c.user, 'GET', A);
  verif(JSON.stringify(g1.json.objectifsDuMois) === JSON.stringify(OBJECTIFS), 'GET : objectifs publiés', g1.json.objectifsDuMois);
  for (const [libelle, corps] of [
    ['hors liste', { objectif: 'Manger plus de légumes' }], ['objectif du questionnaire', { objectif: 'Varier les repas' }],
    ['espaces autour', { objectif: ` ${OBJECTIFS[0]} ` }], ['casse différente', { objectif: OBJECTIFS[0].toUpperCase() }],
    ['injection', { objectif: { $ne: null } }], ['injection $in', { objectif: { $in: OBJECTIFS } }], ['tableau', { objectif: [OBJECTIFS[0]] }],
    ['nombre', { objectif: 0 }], ['absent', {}], ['null', { objectif: null }], ['corps tableau', [{ objectif: OBJECTIFS[0] }]],
    ['texte trop long', { objectif: 'x'.repeat(5000) }],
  ]) {
    const r = await ctx.appel(c.user, 'PUT', `${A}/objectif`, corps);
    verif(r.statut === 400 && r.json.message === 'Choisissez un objectif dans la liste proposée.', `${libelle} : 400`, r);
  }
  verif((await ProfilNutrition.findOne({ userId: U.user._id }).lean()).objectifDuMois === null, 'rien enregistré par les refus');
  const inactive = await ctx.appel(c.client3, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[0] });
  verif(inactive.statut === 409 && inactive.json.message === "Activez d'abord l'analyse de vos livraisons.", 'analyse inactive : 409', inactive);
  verif((await ctx.appel(c.client3, 'DELETE', `${A}/objectif`)).statut === 409, 'retrait, analyse inactive : 409');

  const avant = Date.now();
  const r = await ctx.appel(c.user, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[1] });
  verif(r.statut === 200 && r.json.message === 'Objectif du mois enregistré.' && JSON.stringify(Object.keys(r.json)) === '["message","objectifDuMois"]', 'enregistré', r);
  verif(r.json.objectifDuMois.texte === OBJECTIFS[1] && r.json.objectifDuMois.mois === moisCotonou(0) && new Date(r.json.objectifDuMois.date) >= avant - 1000, 'mois en cours', r.json.objectifDuMois);
  const g2 = await ctx.appel(c.user, 'GET', A);
  assert.deepStrictEqual(g2.json.objectifDuMois, r.json.objectifDuMois, 'GET : objectif du mois');
  const change = await ctx.appel(c.user, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[0] });
  verif(change.statut === 200 && change.json.objectifDuMois.texte === OBJECTIFS[0], 'objectif changé', change);

  // Un objectif ne vaut que pour son mois
  await ProfilNutrition.collection.updateOne({ userId: U.user._id }, { $set: { 'objectifDuMois.mois': moisCotonou(1) } });
  verif((await ctx.appel(c.user, 'GET', A)).json.objectifDuMois === null, 'mois précédent : null');

  verif((await ctx.appel(c.client2, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[0] })).statut === 200, 'objectif de client2');
  const retrait = await ctx.appel(c.client2, 'DELETE', `${A}/objectif`);
  verif(retrait.statut === 200 && retrait.json.message === 'Objectif du mois retiré.' && JSON.stringify(Object.keys(retrait.json)) === '["message"]', 'retiré', retrait);
  verif((await ctx.appel(c.client2, 'GET', A)).json.objectifDuMois === null && (await ProfilNutrition.findOne({ userId: U.client2._id }).lean()).objectifDuMois === null, 'retrait en base');

  // Désactivation : objectif effacé ; puis réactivation sans objectif
  verif((await ctx.appel(c.client4, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[1] })).statut === 200, 'objectif de client4');
  const d = await ctx.appel(c.client4, 'DELETE', `${A}/analyse`);
  verif(d.statut === 200 && /objectif du mois/.test(d.json.message), 'désactivée', d);
  verif((await ProfilNutrition.findOne({ userId: U.client4._id }).lean()).objectifDuMois === null, 'objectif effacé à la désactivation');
  verif((await ctx.appel(c.client4, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[1] })).statut === 409, 'après désactivation : 409');
  verif((await ctx.appel(c.client4, 'POST', `${A}/analyse`, { consentement: true, version: VERSION, accordWhatsApp: false })).statut === 200, 'réactivation');
  verif((await ctx.appel(c.client4, 'GET', A)).json.objectifDuMois === null, 'réactivée sans objectif');

  verif(await AuditLog.countDocuments() === journalAvant, 'choix et retrait jamais journalisés');
  // Objectif remis pour la suite (mois en cours)
  verif((await ctx.appel(c.user, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[0] })).statut === 200, 'objectif de user');
});

test('B. Liste des clients suivis : repères seulement si l’analyse tourne, mêmes chiffres que le client, tri par repères à compléter', async () => {
  // user (2 adultes) : 17 g de fruits et légumes, sans poisson ni viande → 3 à compléter ; commande de 100 jours exclue
  await commande(U.user._id, { jours: 10, lignes: [['riz', 3], ['oignon', 1]] });
  await commande(U.user._id, { jours: 100, lignes: [['poisson', 5], ['oignon', 50]] });
  // client2 (viandes achetées ailleurs) : 133 g de fruits et légumes, sans poisson → 1 à compléter
  await commande(U.client2._id, { jours: 5, lignes: [['riz', 3], ['oignon', 4]] });
  // client3 (analyse inactive) : une commande et un objectif forcé en base, jamais montrés
  await commande(U.client3._id, { jours: 5, lignes: [['riz', 3]] });
  await ProfilNutrition.collection.updateOne({ userId: U.client3._id }, { $set: { objectifDuMois: { texte: OBJECTIFS[0], mois: moisCotonou(0), date: new Date() } } });
  // Prochains points : client3 demain, client2 dans 10 jours, user dans 20 jours, client4 aucun
  for (const [cle, jours] of [['client3', 1], ['client2', 10], ['user', 20], ['client4', null]]) {
    await ProfilNutrition.updateOne({ userId: U[cle]._id }, { $set: { prochainPoint: jours === null ? null : new Date(Date.now() + jours * JOUR) } });
  }

  for (const role of ['gestionnaire', 'coordinateur', 'user']) verif((await ctx.appel(c[role], 'GET', `${N}/clients`)).statut === 403, `${role} : 403`);
  const journalAvant = await AuditLog.countDocuments();
  const r = await ctx.appel(c.nutritionniste, 'GET', `${N}/clients`);
  verif(r.statut === 200, '200', r);
  const parNom = Object.fromEntries(r.json.map(x => [x.nom, x]));
  verif(JSON.stringify(r.json.map(x => x.nom)) === '["Test client4","Test client3","Test client2","Test user"]', 'ordre actuel sans paramètre (prochain point)', r.json.map(x => x.nom));

  // Cloisonnement : rien pour le client sans analyse active
  verif(parNom['Test client3'].reperes === null && parNom['Test client3'].objectifDuMois === null && parNom['Test client3'].analyseActive === false, 'client3 : questionnaire seul', parNom['Test client3']);
  assert.deepStrictEqual(parNom['Test client4'].reperes, { famillesPresentes: null, aCompleter: 0, fruitsLegumesGParPersonneJour: null, livraisons: 0 }, 'client4 : aucune livraison');
  verif(parNom['Test user'].objectifDuMois?.texte === OBJECTIFS[0] && parNom['Test client2'].objectifDuMois === null, 'objectifs du mois', r.json);

  // Mêmes chiffres que ceux du client
  for (const nom of ['user', 'client2']) {
    const s = (await ctx.appel(c[nom], 'GET', `${A}/reperes`)).json;
    assert.deepStrictEqual(parNom[`Test ${nom}`].reperes, {
      famillesPresentes: s.famillesPresentes, aCompleter: s.reperes.length, fruitsLegumesGParPersonneJour: s.fruitsLegumesGParPersonneJour, livraisons: s.periode.livraisons,
    }, `${nom} : chiffres du client`);
  }
  assert.deepStrictEqual(parNom['Test user'].reperes, { famillesPresentes: 2, aCompleter: 3, fruitsLegumesGParPersonneJour: 17, livraisons: 1 }, 'user');
  assert.deepStrictEqual(parNom['Test client2'].reperes, { famillesPresentes: 2, aCompleter: 1, fruitsLegumesGParPersonneJour: 133, livraisons: 1 }, 'client2');

  // Tri : le plus de repères à compléter d'abord, puis le prochain point (sans point en dernier)
  const t = await ctx.appel(c.admin, 'GET', `${N}/clients?tri=alertes`);
  verif(t.statut === 200 && JSON.stringify(t.json.map(x => x.nom)) === '["Test user","Test client2","Test client3","Test client4"]', 'tri par alertes', t.json.map(x => x.nom));
  const injection = await ctx.appel(c.admin, 'GET', `${N}/clients?tri[$ne]=x&search=client`);
  verif(injection.statut === 200 && JSON.stringify(injection.json.map(x => x.nom)) === '["Test client4","Test client3","Test client2"]', 'tri forgé ignoré, recherche gardée', injection.json.map(x => x.nom));

  // Objectif d'un mois précédent : null
  await ProfilNutrition.collection.updateOne({ userId: U.user._id }, { $set: { 'objectifDuMois.mois': moisCotonou(1) } });
  verif((await ctx.appel(c.admin, 'GET', `${N}/clients`)).json.find(x => x.nom === 'Test user').objectifDuMois === null, 'mois précédent : null');
  verif((await ctx.appel(c.user, 'PUT', `${A}/objectif`, { objectif: OBJECTIFS[0] })).statut === 200, 'objectif remis');

  // Ouverture refermée : aucun repère, aucun objectif
  await ouverture(false);
  const fermee = await ctx.appel(c.nutritionniste, 'GET', `${N}/clients?tri=alertes`);
  verif(fermee.statut === 200 && fermee.json.every(x => x.reperes === null && x.objectifDuMois === null), 'fermée : rien', fermee.json);
  const suiviFerme = (await ctx.appel(c.user, 'GET', '/api/auth/nutrition')).json;
  verif(suiviFerme.objectifDuMois === null && Array.isArray(suiviFerme.objectifsDuMois) && suiviFerme.objectifsDuMois.length === 0, 'fermée : ni objectif ni liste côté client', suiviFerme);
  await ouverture(true);
  verif(await AuditLog.countDocuments() === journalAvant + 2, 'consultations jamais journalisées (seules les 2 ouvertures)');
});

test('C. Fiche d’un client : 403, 404, 409 sans analyse active, mêmes données que le client', async () => {
  const chemin = (u) => `${N}/clients/${u}/reperes`;
  verif((await ctx.appel(null, 'GET', chemin(U.user._id))).statut === 401, 'visiteur : 401');
  for (const role of ['gestionnaire', 'coordinateur', 'user']) verif((await ctx.appel(c[role], 'GET', chemin(U.user._id))).statut === 403, `${role} : 403`);
  verif((await ctx.appel(c.admin, 'GET', chemin('pas-un-id'))).statut === 404, 'identifiant invalide : 404');
  for (const [libelle, id] of [['questionnaire seul', U.client3._id], ['inconnu', new mongoose.Types.ObjectId()], ['membre de l’équipe', ctx.comptes.gestionnaire._id]]) {
    const r = await ctx.appel(c.nutritionniste, 'GET', chemin(id));
    verif(r.statut === 409 && r.json.message === REFUS_FICHE, `${libelle} : 409`, r);
  }
  // La fiche existante ne donne jamais l'objectif (client3 : forcé en base, analyse inactive)
  const fiche3 = await ctx.appel(c.nutritionniste, 'GET', `${N}/clients/${U.client3._id}`);
  verif(fiche3.statut === 200 && !('objectifDuMois' in fiche3.json.profil), 'fiche : objectif absent du profil', fiche3.json.profil);

  const journalAvant = await AuditLog.countDocuments();
  const sansDates = (x) => ({ ...x, periode: { livraisons: x.periode.livraisons } });
  for (const [nom, role] of [['user', 'nutritionniste'], ['client2', 'admin'], ['client4', 'admin']]) {
    const f = await ctx.appel(c[role], 'GET', chemin(U[nom]._id));
    verif(f.statut === 200 && JSON.stringify(Object.keys(f.json)) === '["reperes","historique","objectifDuMois"]', `${nom} : 200`, f);
    const [reperes, historique, suivi] = await Promise.all([`${A}/reperes`, `${A}/historique`, A].map(p => ctx.appel(c[nom], 'GET', p)));
    assert.deepStrictEqual(sansDates(f.json.reperes), sansDates(reperes.json), `${nom} : repères du client`);
    verif(new Date(f.json.reperes.periode.au) - new Date(f.json.reperes.periode.du) === 90 * JOUR, `${nom} : 90 jours`);
    assert.deepStrictEqual(f.json.historique, historique.json, `${nom} : historique du client`);
    assert.deepStrictEqual(f.json.objectifDuMois, suivi.json.objectifDuMois, `${nom} : objectif du client`);
  }
  verif((await ctx.appel(c.admin, 'GET', chemin(U.client4._id))).json.reperes.vide === true, 'client4 : { periode, vide }');
  verif((await ctx.appel(c.admin, 'GET', chemin(U.user._id))).json.objectifDuMois?.texte === OBJECTIFS[0], 'objectif du mois de user');
  verif(await AuditLog.countDocuments() === journalAvant, 'consultation jamais journalisée');

  await ouverture(false);
  const fermee = await ctx.appel(c.admin, 'GET', chemin(U.user._id));
  verif(fermee.statut === 409 && fermee.json.message === REFUS_FICHE, 'ouverture refermée : 409', fermee);
  await ouverture(true);
});

test('D. Liste : 30 clients à l’analyse active en une seule série de lectures, en moins de 2 s', async () => {
  const clients = await User.insertMany(Array.from({ length: 30 }, (_, i) => ({ username: `Volume ${i}`, email: `volume-${i}@essai.local`, password: 'x', role: 'user' })));
  await ProfilNutrition.insertMany(clients.map(u => ({
    userId: u._id, foyer: { '18-59': 2 }, consentement: { date: new Date(), version: '2026-10-v1' },
    analyse: { active: true, date: new Date(), version: VERSION },
  })));
  for (const [i, u] of clients.entries()) {
    await commande(u._id, { jours: 5, lignes: [['riz', 3], ['oignon', 1 + (i % 4)]] });
    await commande(u._id, { jours: 40, slug: 'ahi-confort', lignes: [['gari', 2], ['poisson', i % 2]] });
  }
  const db = mongoose.connection.db;
  await db.command({ profile: 2 });
  const debut = Date.now();
  const r = await ctx.appel(c.nutritionniste, 'GET', `${N}/clients?tri=alertes`);
  const duree = Date.now() - debut;
  await db.command({ profile: 0 });
  verif(r.statut === 200 && r.json.filter(x => x.reperes?.livraisons === 2).length === 30, '30 clients avec leurs repères', r.json.length);
  verif(duree < 2000, `moins de 2 s (${duree} ms)`);
  // Lectures par collection pendant l'appel : une par collection, jamais une par client
  const noms = [Order, OrderProductSnapshot, FicheNutrition, Product].map(m => `${db.databaseName}.${m.collection.collectionName}`);
  const lectures = await db.collection('system.profile').aggregate([
    { $match: { ns: { $in: noms }, op: 'query' } }, { $group: { _id: '$ns', n: { $sum: 1 } } },
  ]).toArray();
  verif(lectures.length === 4 && lectures.every(l => l.n === 1), 'une lecture par collection', lectures);
});
