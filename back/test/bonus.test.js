// Bonus des clients (section « bonus » : lecture admin et coordinateur, écriture admin) et onglet Bonus de l'espace
// client (GET /api/auth/bonus) ; remise validée et référence de paiement dans la liste des commandes du client.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { demarrer, BACK } = require('./aide');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);

let ctx, User, Order, AuditLog, Bonus;
let client, autre, inactif;
const C = {}; // Cookies par rôle
const CLES_ADMIN = ['client', 'commandeReference', 'creeLe', 'creePar', 'id', 'libelle', 'montant', 'motifAnnulation', 'remisLe', 'statut', 'type'];
const CLES_CLIENT = ['commandeReference', 'date', 'id', 'libelle', 'montant', 'remisLe', 'statut', 'type'];

const creer = (corps, cookie = C.admin) => ctx.appel(cookie, 'POST', '/api/admin/bonus', corps);
const statut = (id, corps, cookie = C.admin) => ctx.appel(cookie, 'PATCH', `/api/admin/bonus/${id}/statut`, corps);
const commande = (reference, userId, extra = {}) => Order.create({
  userId, reference, formule: 'AHI ESSENTIEL', formuleSlug: 'ahi-essentiel', total: 1000, modePaiement: 'Mobile Money', ...extra
});

before(async () => {
  ctx = await demarrer();
  User = modele('user'); Order = modele('order'); AuditLog = modele('auditLog'); ({ Bonus } = modele('bonus'));
  client = ctx.comptes.user;
  await User.updateOne({ _id: client._id }, { telephone: '96000000' });
  autre = await User.create({ username: 'Autre client', email: 'autre@essai.local', password: 'x', role: 'user', telephone: '97000001' });
  inactif = await User.create({ username: 'Client inactif', email: 'inactif@essai.local', password: 'x', role: 'user', actif: false });
  await commande('CMD-001', client._id);
  await commande('CMD-002', autre._id);
  await commande('CMD-003', client._id, { deletedAt: new Date() });
  for (const role of ['admin', 'coordinateur', 'gestionnaire', 'comptable', 'user']) C[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

let b1; // Bonus « Produit offert » du client, relié à CMD-001

test('A. Droits : admin écrit, coordinateur lit, les autres sont refusés', async () => {
  for (const chemin of ['/api/admin/bonus', '/api/auth/bonus']) {
    const r = await ctx.appel(null, 'GET', chemin);
    verif(r.statut === 401, `visiteur ${chemin} : 401`, r);
  }
  for (const role of ['gestionnaire', 'comptable', 'user']) {
    for (const [methode, chemin] of [['GET', '/api/admin/bonus'], ['GET', '/api/admin/bonus/clients?q=Test'], ['POST', '/api/admin/bonus']]) {
      const r = await ctx.appel(C[role], methode, chemin, methode === 'POST' ? { userId: String(client._id), type: 'Autre', libelle: 'Essai refusé' } : undefined);
      verif(r.statut === 403, `${role} ${methode} ${chemin} : 403`, r);
    }
  }

  const r = await creer({ userId: String(client._id), type: 'Produit offert', libelle: '  Un sachet   de gari offert ', commandeReference: 'cmd-001' });
  verif(r.statut === 201 && r.json.message === 'Bonus ajouté.', 'admin : 201', r);
  b1 = r.json.bonus;
  verif(JSON.stringify(Object.keys(b1).sort()) === JSON.stringify(CLES_ADMIN), 'forme du bonus (admin)', Object.keys(b1));
  verif(b1.client.id === String(client._id) && b1.client.nom === 'Test user' && b1.client.telephone === '96000000', 'client : id, nom, téléphone', b1.client);
  verif(b1.type === 'Produit offert' && b1.libelle === 'Un sachet de gari offert' && b1.montant === null && b1.statut === 'À remettre', 'type, libellé nettoyé, montant, statut', b1);
  verif(b1.commandeReference === 'CMD-001' && b1.motifAnnulation === '' && b1.creePar === 'Test admin' && b1.remisLe === null && b1.creeLe, 'commande, motif, créateur, dates', b1);

  const coord = await ctx.appel(C.coordinateur, 'GET', '/api/admin/bonus');
  verif(coord.statut === 200 && coord.json.bonus.length === 1, 'coordinateur lit : 200', coord);
  verif((await ctx.appel(C.coordinateur, 'GET', '/api/admin/bonus/clients?q=Test')).statut === 200, 'coordinateur cherche un client : 200');
  verif((await creer({ userId: String(client._id), type: 'Autre', libelle: 'Essai refusé' }, C.coordinateur)).statut === 403, 'coordinateur POST : 403');
  verif((await statut(b1.id, { statut: 'Remis' }, C.coordinateur)).statut === 403, 'coordinateur PATCH : 403');
  verif((await Bonus.countDocuments()) === 1, 'un seul bonus enregistré');
});

test('B. Validation de la création', async () => {
  const id = String(client._id);
  const refus = [
    [{ userId: id, type: 'Cadeau', libelle: 'Texte valide' }, 400, 'type inconnu'],
    [{ userId: id, type: { $ne: null }, libelle: 'Texte valide' }, 400, 'type objet'],
    [{ userId: id, type: 'Autre', libelle: ' a  ' }, 400, 'libellé trop court'],
    [{ userId: id, type: 'Autre', libelle: 'x'.repeat(161) }, 400, 'libellé trop long'],
    [{ userId: id, type: 'Autre', libelle: { $ne: '' } }, 400, 'libellé objet'],
    [{ userId: id, type: 'Réduction', libelle: 'Réduction fidélité' }, 400, 'réduction sans montant'],
    [{ userId: id, type: 'Réduction', libelle: 'Réduction fidélité', montant: '' }, 400, 'réduction au montant vide'],
    [{ userId: id, type: 'Réduction', libelle: 'Réduction fidélité', montant: 0 }, 400, 'réduction de 0 FCFA'],
    [{ userId: id, type: 'Réduction', libelle: 'Réduction fidélité', montant: -5 }, 400, 'montant négatif'],
    [{ userId: id, type: 'Réduction', libelle: 'Réduction fidélité', montant: 2.5 }, 400, 'montant décimal'],
    [{ userId: id, type: 'Réduction', libelle: 'Réduction fidélité', montant: 1000001 }, 400, 'montant trop grand'],
    [{ userId: id, type: 'Réduction', libelle: 'Réduction fidélité', montant: { $gt: 0 } }, 400, 'montant objet'],
    [{ userId: { $ne: null }, type: 'Autre', libelle: 'Texte valide' }, 400, 'userId $ne'],
    [{ userId: 'abc', type: 'Autre', libelle: 'Texte valide' }, 400, 'userId mal formé'],
    [{ userId: '0123456789abcdef01234567', type: 'Autre', libelle: 'Texte valide' }, 404, 'client inconnu'],
    [{ userId: String(ctx.comptes.admin._id), type: 'Autre', libelle: 'Texte valide' }, 404, "compte de l'équipe"],
    [{ userId: String(inactif._id), type: 'Autre', libelle: 'Texte valide' }, 400, 'compte désactivé'],
    [{ userId: id, type: 'Autre', libelle: 'Texte valide', commandeReference: 'CMD-002' }, 400, "commande d'un autre client"],
    [{ userId: id, type: 'Autre', libelle: 'Texte valide', commandeReference: 'CMD-003' }, 400, 'commande supprimée'],
    [{ userId: id, type: 'Autre', libelle: 'Texte valide', commandeReference: 'CMD-999' }, 400, 'commande inconnue'],
    [{ userId: id, type: 'Autre', libelle: 'Texte valide', commandeReference: { $ne: null } }, 400, 'référence objet'],
  ];
  for (const [corps, attendu, libelle] of refus) {
    const r = await creer(corps);
    verif(r.statut === attendu && typeof r.json?.message === 'string', `${libelle} : ${attendu}`, r);
  }
  const autreCmd = await creer({ userId: id, type: 'Autre', libelle: 'Texte valide', commandeReference: 'CMD-002' });
  verif(autreCmd.json.message === 'Commande introuvable pour ce client.', 'message de la commande refusée', autreCmd.json);
  verif((await Bonus.countDocuments()) === 1, 'aucun bonus enregistré par les refus');

  let r = await creer({ userId: id, type: 'Réduction', libelle: 'Réduction de fidélité', montant: '1 500' });
  verif(r.statut === 201 && r.json.bonus.montant === 1500 && r.json.bonus.commandeReference === null, 'réduction avec montant en texte : 201', r);
  r = await creer({ userId: id, type: 'Remplacement', libelle: 'x'.repeat(160), montant: 0 });
  verif(r.statut === 201 && r.json.bonus.montant === 0, 'libellé de 160 caractères et montant 0 : 201', r);
});

let b4; // Bonus annulé
test('C. Passages de statut', async () => {
  verif((await statut('abc', { statut: 'Remis' })).statut === 400, 'identifiant invalide : 400');
  verif((await statut('0123456789abcdef01234567', { statut: 'Remis' })).statut === 404, 'bonus inconnu : 404');
  verif((await statut(b1.id, { statut: 'Livré' })).statut === 400, 'statut inconnu : 400');
  verif((await statut(b1.id, { statut: { $ne: null } })).statut === 400, 'statut objet : 400');

  let r = await statut(b1.id, { statut: 'Remis' });
  verif(r.statut === 200 && r.json.bonus.statut === 'Remis' && r.json.bonus.remisLe && r.json.message, 'À remettre → Remis : 200, remisLe', r);
  verif(JSON.stringify(Object.keys(r.json.bonus).sort()) === JSON.stringify(CLES_ADMIN), 'même forme que GET', Object.keys(r.json.bonus));
  r = await statut(b1.id, { statut: 'Remis' });
  verif(r.statut === 409 && /déjà/.test(r.json.message), 'Remis → Remis : 409', r);
  r = await statut(b1.id, { statut: 'Annulé', motif: 'Erreur de saisie' });
  verif(r.statut === 409, 'Remis → Annulé : 409', r);
  r = await statut(b1.id, { statut: 'À remettre' });
  verif(r.statut === 200 && r.json.bonus.statut === 'À remettre' && r.json.bonus.remisLe === null, 'Remis → À remettre : 200, remisLe vide', r);
  r = await statut(b1.id, { statut: 'Remis' });
  verif(r.statut === 200, 'de nouveau remis', r);

  b4 = (await creer({ userId: String(client._id), type: 'Autre', libelle: 'Bonus à annuler' })).json.bonus;
  for (const [motif, libelle] of [[undefined, 'sans motif'], ['ab', 'motif trop court'], ['x'.repeat(301), 'motif trop long'], [{ $ne: '' }, 'motif objet']]) {
    verif((await statut(b4.id, { statut: 'Annulé', motif })).statut === 400, `annulation ${libelle} : 400`);
  }
  r = await statut(b4.id, { statut: 'Annulé', motif: '  Erreur   de saisie ' });
  verif(r.statut === 200 && r.json.bonus.statut === 'Annulé' && r.json.bonus.motifAnnulation === 'Erreur de saisie', 'À remettre → Annulé : 200, motif', r);
  for (const cible of ['À remettre', 'Remis', 'Annulé']) {
    verif((await statut(b4.id, { statut: cible, motif: 'Nouvelle tentative' })).statut === 409, `Annulé → ${cible} : 409`);
  }
});

test('D. Liste admin : filtres et tri', async () => {
  await creer({ userId: String(autre._id), type: 'Produit offert', libelle: 'Bonus de l’autre client', commandeReference: 'CMD-002' });
  let r = await ctx.appel(C.admin, 'GET', '/api/admin/bonus');
  verif(r.statut === 200 && r.json.bonus.length === 5, '5 bonus', r.json?.bonus?.length);
  const dates = r.json.bonus.map((b) => Date.parse(b.creeLe));
  verif(dates.every((d, i) => i === 0 || dates[i - 1] >= d), 'du plus récent au plus ancien', dates);
  r = await ctx.appel(C.admin, 'GET', `/api/admin/bonus?statut=${encodeURIComponent('Remis')}`);
  verif(r.statut === 200 && r.json.bonus.length === 1 && r.json.bonus[0].id === b1.id, 'filtre Remis', r.json);
  r = await ctx.appel(C.admin, 'GET', `/api/admin/bonus?userId=${autre._id}`);
  verif(r.statut === 200 && r.json.bonus.length === 1 && r.json.bonus[0].client.nom === 'Autre client', 'filtre client', r.json);
  for (const requete of ['statut=Inconnu', 'statut=Remis&statut=Annul%C3%A9', 'userId=abc', 'userId=0123456789ab']) {
    verif((await ctx.appel(C.admin, 'GET', `/api/admin/bonus?${requete}`)).statut === 400, `filtre ${requete} : 400`);
  }
});

test('E. Recherche des clients', async () => {
  for (const q of ['', 'a', '%20%20']) verif((await ctx.appel(C.admin, 'GET', `/api/admin/bonus/clients?q=${q}`)).statut === 400, `q « ${q} » : 400`);
  verif((await ctx.appel(C.admin, 'GET', '/api/admin/bonus/clients')).statut === 400, 'sans q : 400');
  let r = await ctx.appel(C.admin, 'GET', '/api/admin/bonus/clients?q=Test');
  verif(r.statut === 200 && r.json.clients.length === 1 && r.json.clients[0].nom === 'Test user', "comptes de l'équipe exclus", r.json);
  verif(JSON.stringify(Object.keys(r.json.clients[0]).sort()) === JSON.stringify(['email', 'id', 'nom', 'telephone']) && r.json.clients[0].email === 'user@essai.local', 'forme', r.json.clients[0]);
  r = await ctx.appel(C.admin, 'GET', `/api/admin/bonus/clients?q=${encodeURIComponent('.*')}`);
  verif(r.statut === 200 && r.json.clients.length === 0, '« .* » ne renvoie rien', r.json);
  r = await ctx.appel(C.admin, 'GET', '/api/admin/bonus/clients?q=9600');
  verif(r.json.clients.length === 1 && r.json.clients[0].telephone === '96000000', 'par téléphone', r.json);
  r = await ctx.appel(C.admin, 'GET', '/api/admin/bonus/clients?q=AUTRE%40essai');
  verif(r.json.clients.length === 1 && r.json.clients[0].nom === 'Autre client', 'par e-mail, sans tenir compte de la casse', r.json);
  r = await ctx.appel(C.admin, 'GET', '/api/admin/bonus/clients?q=inactif');
  verif(r.json.clients.length === 0, 'compte désactivé exclu', r.json);
});

test('F. Espace client : ses bonus seulement, sans les annulés ni les données internes', async () => {
  const r = await ctx.appel(C.user, 'GET', '/api/auth/bonus');
  verif(r.statut === 200 && Array.isArray(r.json.bonus), '200', r);
  const attendus = (await Bonus.find({ userId: client._id, statut: { $ne: 'Annulé' } }).lean()).map((b) => String(b._id)).sort();
  verif(JSON.stringify(r.json.bonus.map((b) => b.id).sort()) === JSON.stringify(attendus) && attendus.length === 3, 'ses 3 bonus non annulés', r.json);
  verif(r.json.bonus.every((b) => JSON.stringify(Object.keys(b).sort()) === JSON.stringify(CLES_CLIENT)), 'forme client', r.json.bonus.map(Object.keys));
  const texte = JSON.stringify(r.json);
  verif(!/Erreur de saisie|motifAnnulation|creePar|userId|Test admin|autre client/i.test(texte), 'ni motif, ni créateur, ni autre client', texte);
  const premier = r.json.bonus.find((b) => b.id === b1.id);
  verif(premier.statut === 'Remis' && premier.remisLe && premier.commandeReference === 'CMD-001' && premier.date, 'bonus remis avec sa commande', premier);
  const dates = r.json.bonus.map((b) => Date.parse(b.date));
  verif(dates.every((d, i) => i === 0 || dates[i - 1] >= d), 'du plus récent au plus ancien', dates);
  for (const role of ['admin', 'coordinateur', 'gestionnaire']) {
    const equipe = await ctx.appel(C[role], 'GET', '/api/auth/bonus');
    verif(equipe.statut === 403, `${role} : 403`, equipe);
  }
});

test('G. Commandes du client : remise validée et référence Mobile Money une fois payé', async () => {
  const datePaiement = new Date('2026-11-20T10:00:00Z');
  await commande('CMD-010', client._id, { remise: { montant: 2000, statut: 'À valider', motif: 'Motif interne A' }, paiement: { statut: 'En attente', reference: 'MM-NON-PAYE' } });
  await commande('CMD-011', client._id, { remise: { montant: 1500, statut: 'Validée', motif: 'Motif interne B', demandeePar: ctx.comptes.gestionnaire._id }, paiement: { statut: 'Payé', reference: 'MM-123', date: datePaiement } });
  await commande('CMD-012', client._id, { modePaiement: 'Espèces', remise: { montant: 500, statut: 'Refusée', motif: 'Motif interne C' }, paiement: { statut: 'Payé', reference: 'ESP-REF', note: 'Espèces reçues', date: datePaiement } });

  const r = await ctx.appel(C.user, 'GET', '/api/auth/my-orders');
  verif(r.statut === 200 && Array.isArray(r.json), '200', r);
  const par = new Map(r.json.map((o) => [o.reference, o]));
  verif(!par.has('CMD-002') && !par.has('CMD-003'), "ni la commande d'un autre client, ni une commande supprimée");
  verif(par.get('CMD-001').remise === 0 && JSON.stringify(par.get('CMD-001').paiement) === JSON.stringify({ statut: 'En attente', date: null, reference: '' }), 'sans remise : 0', par.get('CMD-001'));
  verif(par.get('CMD-010').remise === 0 && par.get('CMD-010').paiement.reference === '', 'remise à valider : 0 ; non payé : pas de référence', par.get('CMD-010'));
  const payee = par.get('CMD-011');
  verif(payee.remise === 1500 && payee.paiement.statut === 'Payé' && payee.paiement.reference === 'MM-123' && payee.paiement.date === datePaiement.toISOString(), 'remise validée et référence Mobile Money', payee);
  verif(par.get('CMD-012').remise === 0 && par.get('CMD-012').paiement.reference === '' && par.get('CMD-012').paiement.date === datePaiement.toISOString(), 'espèces : pas de référence', par.get('CMD-012'));
  verif(!/Motif interne|ESP-REF|MM-NON-PAYE|demandeePar|Espèces reçues/.test(JSON.stringify(r.json)), 'ni motif, ni demandeur, ni note, ni référence non due', r.json);

  // La réponse à la création passe aussi par versClient
  const Formule = modele('formules');
  await Formule.updateOne({ slug: 'ahi-essentiel' }, { prixActuel: 12345 });
  const cree = await ctx.appel(C.user, 'POST', '/api/auth/save/orders', { formule: 'ahi-essentiel' });
  verif(cree.statut === 201 && cree.json.commande.total === 12345 && cree.json.commande.remise === 0
    && JSON.stringify(cree.json.commande.paiement) === JSON.stringify({ statut: 'En attente', date: null, reference: '' }), 'création : 201, remise 0, paiement', cree);
});

test('H. Journal', async () => {
  const journal = await AuditLog.find({ entite: 'Bonus' }).sort({ _id: 1 }).lean();
  const creations = journal.filter((j) => j.action === 'Création');
  verif(creations.length === (await Bonus.countDocuments()), 'une création journalisée par bonus, aucune pour les refus', creations.length);
  verif(creations[0].resume === 'Bonus Produit offert pour Test user : Un sachet de gari offert' && String(creations[0].utilisateur) === String(ctx.comptes.admin._id) && creations[0].entiteId === b1.id, 'résumé de la création', creations[0]);
  const passages = journal.filter((j) => j.action === 'Modification').map((j) => j.resume);
  verif(passages.includes('Bonus Produit offert pour Test user : À remettre → Remis') && passages.includes('Bonus Produit offert pour Test user : Remis → À remettre'), 'passages journalisés', passages);
  verif(passages.includes('Bonus Autre pour Test user : À remettre → Annulé (Erreur de saisie)'), 'annulation avec son motif', passages);
  verif(passages.length === 4, '4 passages réussis, aucun pour les refus', passages);
});

test('I. Infos de livraison : téléphone déjà pris par un autre compte -> 409 en français, pas 500', async () => {
  const infos = (telephone) => ctx.appel(C.user, 'POST', '/api/auth/user/delivery-info', { telephone, quartier: 'Quartier libre', adresse: 'Rue test' });
  const pris = await infos('97000001'); // Numéro du compte « Autre client »
  verif(pris.statut === 409 && /déjà utilisé/.test(pris.json.message), 'numéro déjà utilisé : 409', pris);
  const libre = await infos('96000000');
  verif(libre.statut === 200, 'son propre numéro : 200', libre);
});
