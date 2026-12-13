// Suppression d'un compte client depuis l'admin (section « clients » : aperçu en lecture, suppression par l'admin) :
// client avec commandes anonymisé (commandes gardées, notes vidées), client sans commande supprimé ; suivi alimentaire,
// avis et bonus effacés ; une seule transaction ; compte supprimé absent des listes. Données fictives.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);

let ctx, User, Order, AuditLog, Avis, Bonus, ProfilNutrition, SuiviNutrition;
let clientA, clientB, clientC;
const C = {}; // Cookies par rôle
const INCONNU = '0123456789abcdef01234567';

const apercu = (id, cookie = C.admin) => ctx.appel(cookie, 'GET', `/api/admin/users/${id}/suppression`);
const supprimer = (id, corps, cookie = C.admin) => ctx.appel(cookie, 'POST', `/api/admin/users/${id}/suppression`, corps);
const commande = (reference, userId, extra = {}) => Order.create({
  userId, reference, formule: 'AHI ESSENTIEL', formuleSlug: 'ahi-essentiel', total: 15000, modePaiement: 'Mobile Money', ...extra
});
const profil = (userId) => ProfilNutrition.create({ userId, foyer: { '18-59': 2 }, consentement: { date: new Date(), version: '2026-10-v1' } });
const avis = (userId) => Avis.create({ userId, prenom: 'Prénom', note: 5, texte: 'Avis fictif', consentement: { date: new Date(), version: '2026-10-v1' } });
const bonus = (userId) => Bonus.create({ userId, type: 'Autre', libelle: 'Bonus fictif' });
const traces = async (userId) => ({
  profil: await ProfilNutrition.countDocuments({ userId }), suivi: await SuiviNutrition.countDocuments({ userId }),
  avis: await Avis.countDocuments({ userId }), bonus: await Bonus.countDocuments({ userId })
});
const ids = (liste, cle = '_id') => liste.map(c => String(c[cle]));

before(async () => {
  ctx = await demarrer();
  User = modele('user'); Order = modele('order'); AuditLog = modele('auditLog');
  ({ Avis } = modele('avis')); ({ Bonus } = modele('bonus')); ({ ProfilNutrition, SuiviNutrition } = modele('nutrition'));

  // A : client avec des commandes terminées (livrée, annulée), VIP, suivi, avis, 2 bonus
  clientA = ctx.comptes.user;
  await User.updateOne({ _id: clientA._id }, {
    telephone: '96000000', quartier: 'Fidjrossè', adresse: 'Maison bleue', formuleHabituelle: 'ahi-essentiel', zone: 'COT-01',
    lienLocalisation: 'https://maps.example/a', resetPasswordToken: 'jeton', resetPasswordExpires: new Date(),
    vip: { actif: true, depuis: new Date() }
  });
  await commande('CMD-101', clientA._id, { statut: 'Livrée', notes: 'Sonner deux fois', paiement: { statut: 'Payé', note: 'Espèces remises' } });
  await commande('CMD-102', clientA._id, { statut: 'Annulée', notes: 'Ancienne note', deletedAt: new Date() });
  await profil(clientA._id);
  await SuiviNutrition.create({ userId: clientA._id, auteur: ctx.comptes.nutritionniste._id, type: 'Note interne', contenu: 'Note fictive' });
  await avis(clientA._id);
  await bonus(clientA._id); await bonus(clientA._id);

  // B : client avec des commandes en cours (En attente, Échec) et une livrée
  clientB = await User.create({ username: 'Client en cours', email: 'b@essai.local', password: 'x', role: 'user', telephone: '97000001' });
  await commande('CMD-201', clientB._id, { notes: 'Note de B' });
  await commande('CMD-202', clientB._id, { statut: 'Échec' });
  await commande('CMD-203', clientB._id, { statut: 'Livrée' });
  await avis(clientB._id); await bonus(clientB._id);

  // C : client sans commande, avec un suivi
  clientC = await User.create({ username: 'Client sans commande', email: 'c@essai.local', password: 'x', role: 'user', telephone: '97000002' });
  await profil(clientC._id);

  for (const role of ['admin', 'gestionnaire', 'coordinateur', 'nutritionniste', 'user']) C[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

test('A. Aperçu : contenu, droits de lecture, introuvables', async () => {
  let r = await apercu(clientA._id);
  verif(r.statut === 200, 'admin : 200', r);
  assert.deepStrictEqual(r.json, { nom: 'Test user', complete: false, commandes: 2, commandesEnCours: [], suivi: true, avis: true, bonus: 2, vip: true });
  r = await apercu(clientB._id);
  assert.deepStrictEqual(r.json, { nom: 'Client en cours', complete: false, commandes: 3, commandesEnCours: ['CMD-201', 'CMD-202'], suivi: false, avis: true, bonus: 1, vip: false });
  r = await apercu(clientC._id);
  assert.deepStrictEqual(r.json, { nom: 'Client sans commande', complete: true, commandes: 0, commandesEnCours: [], suivi: true, avis: false, bonus: 0, vip: false });

  for (const role of ['gestionnaire', 'coordinateur', 'nutritionniste']) verif((await apercu(clientA._id, C[role])).statut === 200, `${role} : 200`);
  verif((await apercu(clientA._id, C.user)).statut === 403, 'client : 403');
  verif((await ctx.appel(null, 'GET', `/api/admin/users/${clientA._id}/suppression`)).statut === 401, 'visiteur : 401');

  for (const [id, libelle] of [['abc', 'identifiant invalide'], [INCONNU, 'compte absent'], [ctx.comptes.admin._id, "compte de l'équipe"]]) {
    r = await apercu(id);
    verif(r.statut === 404 && r.json.message === 'Client introuvable.', `${libelle} : 404`, r);
  }

  // Gestionnaire livreur : les clients hors de ses livraisons sont introuvables
  await User.updateOne({ _id: ctx.comptes.gestionnaire._id }, { livreurId: new mongoose.Types.ObjectId() });
  verif((await apercu(clientB._id, C.gestionnaire)).statut === 404, 'gestionnaire livreur hors périmètre : 404');
  await User.updateOne({ _id: ctx.comptes.gestionnaire._id }, { livreurId: null });
});

test('B. Refus : droits, motif, introuvables, commande en cours ; rien écrit', async () => {
  const motif = 'Demande du client';
  verif((await ctx.appel(null, 'POST', `/api/admin/users/${clientC._id}/suppression`, { motif })).statut === 401, 'visiteur : 401');
  for (const role of ['gestionnaire', 'coordinateur', 'nutritionniste', 'user']) {
    verif((await supprimer(clientC._id, { motif }, C[role])).statut === 403, `${role} : 403`);
  }
  for (const corps of [{}, { motif: '  ab  ' }, { motif: 'x'.repeat(201) }, { motif: { $ne: null } }, { motif: 12345 }]) {
    const r = await supprimer(clientC._id, corps);
    verif(r.statut === 400 && r.json.message === 'Indiquez le motif de la suppression (3 à 200 caractères).', `motif ${JSON.stringify(corps)} : 400`, r);
  }
  for (const id of ['abc', INCONNU, ctx.comptes.admin._id]) {
    const r = await supprimer(id, { motif });
    verif(r.statut === 404 && r.json.message === 'Client introuvable.', `${id} : 404`, r);
  }
  const r = await supprimer(clientB._id, { motif });
  verif(r.statut === 409 && r.json.message === "Commandes en cours : CMD-201, CMD-202. Livrez-les ou annulez-les d'abord.", 'commande en cours : 409', r);

  const b = await User.findById(clientB._id).lean();
  verif(b.username === 'Client en cours' && b.telephone === '97000001' && b.supprimeLe === null && b.actif !== false, 'B inchangé', b);
  assert.deepStrictEqual(await traces(clientB._id), { profil: 0, suivi: 0, avis: 1, bonus: 1 });
  verif((await Order.findOne({ reference: 'CMD-201' })).notes === 'Note de B', 'notes de B gardées');
  verif(await User.exists({ _id: clientC._id }), 'C toujours là');
  verif((await AuditLog.countDocuments({ entite: 'Client' })) === 0, 'aucune entrée au journal');
});

test("C. Transaction : une erreur en cours de route n'écrit rien", async () => {
  // Nom anonyme déjà pris : l'anonymisation échoue après l'effacement du suivi, de l'avis, des bonus et des notes
  const bloquant = await User.create({ username: `Client supprimé · ${String(clientA._id).slice(-6)}`, email: 'bloquant@essai.local', password: 'x', role: 'user' });
  const r = await supprimer(clientA._id, { motif: 'Demande du client' });
  verif(r.statut === 409 && r.json.message === "Le compte vient d'être modifié : réessayez.", 'conflit : 409', r);
  await User.deleteOne({ _id: bloquant._id });

  assert.deepStrictEqual(await traces(clientA._id), { profil: 1, suivi: 1, avis: 1, bonus: 2 });
  verif((await Order.findOne({ reference: 'CMD-101' })).notes === 'Sonner deux fois', 'notes gardées');
  const a = await User.findById(clientA._id).lean();
  verif(a.username === 'Test user' && a.email === 'user@essai.local' && a.supprimeLe === null, 'compte inchangé', a);
  verif((await AuditLog.countDocuments({ entite: 'Client' })) === 0, 'aucune entrée au journal');
});

test('D. Listes avant suppression : A est présent partout', async () => {
  const users = await ctx.appel(C.admin, 'GET', '/api/admin/users?limit=100');
  verif(ids(users.json.users).includes(String(clientA._id)), 'liste des clients');
  const bonusClients = await ctx.appel(C.admin, 'GET', '/api/admin/bonus/clients?q=Test');
  verif(ids(bonusClients.json.clients, 'id').includes(String(clientA._id)), 'recherche des bonus');
  const comptes = await ctx.appel(C.admin, 'GET', '/api/admin/vip/comptes');
  verif(ids(comptes.json.comptes).includes(String(clientA._id)), 'comptes VIP');
  const achat = await ctx.appel(C.admin, 'GET', '/api/admin/commandes/achat-libre/clients');
  verif(ids(achat.json.clients).includes(String(clientA._id)), 'clients des achats libres');
  const suivis = await ctx.appel(C.admin, 'GET', '/api/admin/nutrition/clients');
  verif(ids(suivis.json, 'userId').includes(String(clientA._id)) && ids(suivis.json, 'userId').includes(String(clientC._id)), 'nutrition');
});

test('E. Anonymisation du client avec commandes', async () => {
  verif((await ctx.appel(C.user, 'GET', '/api/auth/me')).statut === 200, 'session du client ouverte avant');
  const avant = await User.findById(clientA._id).lean();

  let r = await supprimer(clientA._id, { motif: '  Demande du client du 08/12  ' });
  verif(r.statut === 200, '200', r);
  assert.deepStrictEqual(r.json, { message: 'Compte supprimé.', complete: false, commandesGardees: 2 });

  const id = String(clientA._id);
  const a = await User.findById(clientA._id).lean();
  verif(a.username === `Client supprimé · ${id.slice(-6)}` && a.email === `supprime-${id}@ahitche.invalid`, 'nom et e-mail anonymes', a);
  verif(a.password !== avant.password && !(await bcrypt.compare('Essai-Local-2026', a.password)), 'mot de passe remplacé');
  verif(a.telephone === null && a.quartier === null && a.adresse === null && a.formuleHabituelle === null && a.zone === null && a.lienLocalisation === '', 'coordonnées vidées', a);
  verif(a.vip.actif === false && a.vip.depuis === null && a.resetPasswordToken === null && a.resetPasswordExpires === null, 'VIP et jeton remis à zéro', a);
  verif(a.actif === false && a.versionSession === avant.versionSession + 1 && a.supprimeLe instanceof Date && a.role === 'user', 'désactivé, sessions coupées, date', a);

  verif((await ctx.appel(C.user, 'GET', '/api/auth/me')).statut === 401, 'ancienne session refusée : 401');
  const connexion = await ctx.appel(null, 'POST', '/api/auth/login', { email: 'user@essai.local', password: 'Essai-Local-2026' });
  verif(connexion.statut === 400, 'connexion refusée', connexion);

  const commandes = await Order.find({ userId: clientA._id }).sort({ reference: 1 }).lean();
  verif(commandes.length === 2 && commandes.every(c => c.notes === '' && c.total === 15000), 'commandes gardées, notes vidées, total inchangé', commandes);
  verif(commandes[0].statut === 'Livrée' && commandes[0].paiement.note === 'Espèces remises' && commandes[1].deletedAt, 'statut, paiement et suppression inchangés', commandes);
  assert.deepStrictEqual(await traces(clientA._id), { profil: 0, suivi: 0, avis: 0, bonus: 0 });

  const journal = await AuditLog.find({ entite: 'Client' }).lean();
  verif(journal.length === 1 && journal[0].action === 'Suppression' && journal[0].entiteId === id && String(journal[0].utilisateur) === String(ctx.comptes.admin._id), 'une entrée au journal', journal);
  assert.strictEqual(journal[0].resume, 'Compte client supprimé (données personnelles effacées, 2 commande(s) gardée(s) sans nom). Motif : Demande du client du 08/12');
  verif(!/Test user|user@essai|96000000/.test(JSON.stringify(journal[0])), 'ni nom, ni e-mail, ni téléphone au journal', journal[0]);

  // Liste des commandes : le nom anonyme s'affiche
  const liste = await ctx.appel(C.admin, 'GET', '/api/admin/commandes?limit=50');
  verif(liste.json.orders.find(o => o.reference === 'CMD-101')?.clientName === `Client supprimé · ${id.slice(-6)}`, 'nom anonyme dans les commandes', liste.json);

  // E-mail, téléphone et nom libres pour une nouvelle inscription (index uniques)
  verif(!(await User.exists({ username: 'Test user' })) && !(await User.exists({ email: 'user@essai.local' })), 'nom et e-mail libres');
  const nouveau = await User.create({ username: 'Test user', email: 'user@essai.local', telephone: '96000000', password: 'x', role: 'user' });
  await User.deleteOne({ _id: nouveau._id });

  verif((await apercu(clientA._id)).statut === 404, 'aperçu après suppression : 404');
  verif((await supprimer(clientA._id, { motif: 'Seconde fois' })).statut === 404, 'déjà supprimé : 404');
});

test('F. Suppression complète du client sans commande', async () => {
  const motif = 'm'.repeat(200);
  const r = await supprimer(clientC._id, { motif: ` ${motif} ` });
  verif(r.statut === 200, '200 (motif de 200 caractères)', r);
  assert.deepStrictEqual(r.json, { message: 'Compte supprimé.', complete: true, commandesGardees: 0 });
  verif(!(await User.exists({ _id: clientC._id })), 'compte supprimé');
  assert.deepStrictEqual(await traces(clientC._id), { profil: 0, suivi: 0, avis: 0, bonus: 0 });
  const entree = await AuditLog.findOne({ entite: 'Client', entiteId: String(clientC._id) }).lean();
  assert.strictEqual(entree?.resume, `Compte client supprimé entièrement (aucune commande). Motif : ${motif}`);
});

test('G. Listes après suppression : comptes supprimés absents', async () => {
  const absents = [String(clientA._id), String(clientC._id)];
  const aucun = (liste) => !liste.some(i => absents.includes(i));
  const users = await ctx.appel(C.admin, 'GET', '/api/admin/users?limit=100');
  verif(aucun(ids(users.json.users)) && users.json.total === users.json.users.length, 'liste des clients', users.json);
  verif((await ctx.appel(C.admin, 'GET', '/api/admin/users?search=supprim')).json.users.length === 0, 'recherche des clients');
  for (const q of ['Client supprim', 'supprime-']) {
    const r = await ctx.appel(C.admin, 'GET', `/api/admin/bonus/clients?q=${encodeURIComponent(q)}`);
    verif(r.json.clients.length === 0, `recherche des bonus « ${q} »`, r.json);
  }
  verif(aucun(ids((await ctx.appel(C.admin, 'GET', '/api/admin/vip/comptes')).json.comptes)), 'comptes VIP');
  verif(aucun(ids((await ctx.appel(C.admin, 'GET', '/api/admin/commandes/achat-libre/clients')).json.clients)), 'clients des achats libres');
  verif(aucun(ids((await ctx.appel(C.admin, 'GET', '/api/admin/nutrition/clients')).json, 'userId')), 'nutrition');
});

test('H. Commande saisie par l’équipe : refusée pour un compte supprimé ou de l’équipe', async () => {
  const corps = (client) => ({ client, formuleSlug: 'ahi-essentiel', modePaiement: 'Espèces', productsSnapshot: [{ productId: INCONNU, quantity: 1, isExtra: false }] });
  const avant = await Order.countDocuments();
  for (const [id, libelle] of [[clientA._id, 'compte anonymisé'], [clientC._id, 'compte supprimé'], [ctx.comptes.admin._id, 'compte de l’équipe']]) {
    const r = await ctx.appel(C.admin, 'POST', '/api/admin/orders', corps(String(id)));
    verif(r.statut === 404 && r.json.message === 'Client introuvable.', libelle, r);
  }
  verif(await Order.countDocuments() === avant, 'aucune commande créée');
});
