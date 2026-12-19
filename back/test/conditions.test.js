// Conditions générales et confidentialité (lot 2) : case obligatoire à l'inscription (version et date enregistrées),
// bandeau « J'ai lu » des clients déjà inscrits (conditionsAJour dans la session), éditeur et responsables dans les
// infos du site, case « Ne pas relancer » de l'admin, effacements automatiques (avis refusés, messages groupés),
// accord WhatsApp lu par l'écran de suivi alimentaire, plan du site. Données fictives.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { demarrer, BACK } = require('./aide');
const { VERSION_CONDITIONS } = require('../src/config/conditions');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);

let ctx, User, Order, AuditLog, ContenuSite;
const C = {}; // Cookies par rôle
let ip = 0;

// Chaque inscription vient d'une adresse IP différente (limite de 10 inscriptions par heure et par IP)
async function inscrire(corps) {
  const r = await fetch(`${ctx.api}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.3.0.${++ip}` }, body: JSON.stringify(corps),
  });
  return { statut: r.status, json: await r.json().catch(() => null), cookie: r.headers.get('set-cookie')?.split(';')[0] ?? null };
}
const session = async (cookie) => (await ctx.appel(cookie, 'GET', '/api/auth/session')).json.user;

// Infos pratiques valides, sans les champs de l'éditeur et des responsables
const INFOS = {
  whatsappNumero: '+229 01 00 00 00 00',
  messages: { commande: 'Bonjour', premiereCommande: 'Bonjour', complements: 'Bonjour', fondateur: 'Bonjour' },
  facebook: '', tiktok: '',
  horaires: { jours: ['lundi', 'mardi'], ouverture: '09:00', fermeture: '18:00' },
  joursLivraison: '', paiement: 'Mobile Money ou espèces',
};

before(async () => {
  ctx = await demarrer();
  User = modele('user'); Order = modele('order'); AuditLog = modele('auditLog'); ContenuSite = modele('contenuSite');
  for (const role of ['admin', 'gestionnaire', 'coordinateur', 'nutritionniste', 'user']) C[role] = await ctx.connexion(role);
});

after(async () => { await ctx?.arreter(); });

test('A. Inscription : case des conditions obligatoire, version et date enregistrées', async () => {
  const base = { username: 'Client Conditions', email: 'conditions@client.local', password: 'secret1' };
  let r = await inscrire(base);
  verif(r.statut === 400 && r.json?.message === 'Cochez la case pour accepter les conditions générales.', 'sans case : 400 et message exact', r);
  r = await inscrire({ ...base, accepteConditions: 'oui' });
  verif(r.statut === 400 && r.json?.message === 'Cochez la case pour accepter les conditions générales.', 'case non booléenne : 400', r);
  r = await inscrire({ ...base, accepteConditions: false });
  verif(r.statut === 400, 'case décochée : 400', r);
  verif(!(await User.exists({ email: base.email })), 'aucun compte créé sans la case');
  verif(r.cookie === null, 'inscription refusée : aucune session ouverte', r.cookie);

  const avant = Date.now();
  r = await inscrire({ ...base, accepteConditions: true });
  verif(r.statut === 201, 'avec la case : 201', r);
  const u = await User.findOne({ email: base.email }).lean();
  verif(u.conditionsAccepteesVersion === VERSION_CONDITIONS && u.conditionsAccepteesLe instanceof Date && u.conditionsAccepteesLe.getTime() >= avant,
    'version et date de l’acceptation enregistrées', [u.conditionsAccepteesVersion, u.conditionsAccepteesLe]);
  verif(u.accepteOffresLe === null && u.conditionsLuesVersion === null && u.nePasRelancer === false, 'autres champs à leur valeur par défaut', u);

  // Connexion d'office : le cookie de l'inscription ouvre la session du nouveau client
  const d = await session(r.cookie);
  verif(d?.email === base.email && d.role === 'user' && d.conditionsAJour === true, 'inscription : session ouverte sans connexion', d);

  // Session du nouveau client : conditions à jour
  const login = await fetch(`${ctx.api}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: base.email, password: base.password }),
  });
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const s = await session(cookie);
  verif(s.conditionsAJour === true && s.conditionsAccepteesVersion === VERSION_CONDITIONS, 'session : conditionsAJour vrai après l’inscription', s);
  verif(!('password' in s) && !('versionSession' in s), 'session sans mot de passe ni version de session', Object.keys(s));
});

test('B. Bandeau « J’ai lu » : client déjà inscrit, bonne et mauvaise version, équipe refusée', async () => {
  let s = await session(C.user);
  verif(s.conditionsAJour === false, 'client inscrit avant les conditions : conditionsAJour faux', s);
  verif((await ctx.appel(C.user, 'GET', '/api/auth/me')).json.user.conditionsAJour === false, '/me : conditionsAJour faux');

  for (const version of ['0', Number(VERSION_CONDITIONS), null, undefined]) {
    const r = await ctx.appel(C.user, 'POST', '/api/auth/conditions/lu', { version });
    verif(r.statut === 400, `version ${JSON.stringify(version)} : 400`, r);
  }
  verif((await session(C.user)).conditionsAJour === false, 'rien d’enregistré après un refus');

  for (const role of ['gestionnaire', 'admin']) {
    const r = await ctx.appel(C[role], 'POST', '/api/auth/conditions/lu', { version: VERSION_CONDITIONS });
    verif(r.statut === 403, `compte ${role} : 403`, r);
  }
  verif((await ctx.appel(null, 'POST', '/api/auth/conditions/lu', { version: VERSION_CONDITIONS })).statut === 401, 'sans session : 401');

  const r = await ctx.appel(C.user, 'POST', '/api/auth/conditions/lu', { version: VERSION_CONDITIONS });
  verif(r.statut === 200 && r.json.conditionsAJour === true && r.json.conditionsLuesVersion === VERSION_CONDITIONS, 'bonne version : 200', r);
  const u = await User.findById(ctx.comptes.user._id).lean();
  verif(u.conditionsLuesVersion === VERSION_CONDITIONS && u.conditionsLuesLe instanceof Date && u.conditionsAccepteesVersion === null,
    'version et date de lecture enregistrées', u);
  s = await session(C.user);
  verif(s.conditionsAJour === true && s.conditionsLuesVersion === VERSION_CONDITIONS, 'session : conditionsAJour vrai après la lecture', s);
});

test('C. Infos du site : éditeur et responsables facultatifs, servis vides par défaut', async () => {
  // Infos publiées avant ces champs (document écrit tel quel) : servies avec ''
  await ContenuSite.collection.insertOne({ cle: 'infos', valeurs: { ...INFOS, whatsappNumero: '2290100000000' }, versions: [] });
  let infos = (await ctx.appel(null, 'GET', '/api/public/site')).json.infos;
  verif(infos && infos.editeur === '' && infos.responsablePublication === '' && infos.responsableDonnees === '', 'ancien contenu : champs servis vides', infos);

  let r = await ctx.appel(C.admin, 'PUT', '/api/admin/site/infos', { valeurs: { ...INFOS, joursLivraison: 'samedi' } });
  verif(r.statut === 200, 'publication sans les trois champs : 200', r);
  const dernierJournal = () => AuditLog.findOne({ entite: 'Site public', entiteId: 'infos' }).sort({ createdAt: -1 }).lean();
  let journal = await dernierJournal();
  verif(/jours de livraison/.test(journal.resume) && !/éditeur|responsable/.test(journal.resume), 'journal : champs vides non annoncés comme modifiés', journal.resume);

  const remplis = { editeur: '  Société   fictive  ', responsablePublication: 'Personne Fictive', responsableDonnees: 'x'.repeat(120) };
  r = await ctx.appel(C.admin, 'PUT', '/api/admin/site/infos', { valeurs: { ...INFOS, ...remplis } });
  verif(r.statut === 200, 'publication avec les trois champs : 200', r);
  infos = (await ctx.appel(null, 'GET', '/api/public/site')).json.infos;
  verif(infos.editeur === 'Société fictive' && infos.responsablePublication === 'Personne Fictive' && infos.responsableDonnees.length === 120,
    'servis par /api/public/site, espaces rognés', infos);
  journal = await dernierJournal();
  verif(/éditeur du site/.test(journal.resume) && /responsable de la publication/.test(journal.resume), 'journal : éditeur et responsables annoncés', journal.resume);

  for (const [champ, valeur] of [['editeur', 'x'.repeat(121)], ['responsablePublication', 12], ['responsableDonnees', 'a<b']]) {
    r = await ctx.appel(C.admin, 'PUT', '/api/admin/site/infos', { valeurs: { ...INFOS, [champ]: valeur } });
    verif(r.statut === 400, `${champ} invalide : 400`, r);
  }
  verif((await ctx.appel(C.coordinateur, 'PUT', '/api/admin/site/infos', { valeurs: INFOS })).statut === 403, 'coordinateur : 403');
});

test('D. Ne pas relancer : admin seul, comptes clients seulement, journalisé, lu par les commandes et la liste', async () => {
  const client = ctx.comptes.user;
  const relances = (cookie, id, corps) => ctx.appel(cookie, 'PATCH', `/api/admin/clients/${id}/relances`, corps);
  await Order.create({ userId: client._id, reference: 'CMD-301', formule: 'AHI ESSENTIEL', formuleSlug: 'ahi-essentiel', total: 1, modePaiement: 'Mobile Money' });

  let r = await ctx.appel(C.admin, 'GET', '/api/admin/commandes');
  verif(r.json.orders.find(o => o.reference === 'CMD-301')?.nePasRelancer === false, 'commandes : nePasRelancer faux par défaut', r.json.orders);

  for (const role of ['gestionnaire', 'coordinateur', 'nutritionniste']) {
    verif((await relances(C[role], client._id, { nePasRelancer: true })).statut === 403, `${role} : 403`);
  }
  verif((await relances(C.admin, ctx.comptes.gestionnaire._id, { nePasRelancer: true })).statut === 404, 'compte de l’équipe : 404');
  verif((await relances(C.admin, 'pas-un-id', { nePasRelancer: true })).statut === 404, 'identifiant invalide : 404');
  verif((await relances(C.admin, '0123456789abcdef01234567', { nePasRelancer: true })).statut === 404, 'client inconnu : 404');
  for (const corps of [{}, { nePasRelancer: 'oui' }, { nePasRelancer: 1 }]) {
    verif((await relances(C.admin, client._id, corps)).statut === 400, `corps ${JSON.stringify(corps)} : 400`);
  }
  verif(!(await User.findById(client._id).lean()).nePasRelancer, 'rien d’enregistré après les refus');

  r = await relances(C.admin, client._id, { nePasRelancer: true });
  verif(r.statut === 200 && r.json.nePasRelancer === true && r.json.nePasRelancerLe, 'arrêt des relances : 200', r);
  const filtreJournal = { entite: 'Client', entiteId: String(client._id), action: 'Modification' };
  let entrees = await AuditLog.find(filtreJournal).lean();
  verif(entrees.length === 1 && entrees[0].resume === 'Relances : arrêtées', 'journal : « Relances : arrêtées »', entrees);
  verif(!/Test user|user@essai\.local/.test(JSON.stringify(entrees[0])), 'journal sans nom ni e-mail', entrees[0]);

  r = await relances(C.admin, client._id, { nePasRelancer: true });
  verif(r.statut === 200 && (await AuditLog.countDocuments(filtreJournal)) === 1, 'même valeur : 200, rien de journalisé');

  r = await ctx.appel(C.admin, 'GET', '/api/admin/commandes');
  verif(r.json.orders.find(o => o.reference === 'CMD-301')?.nePasRelancer === true, 'commandes : nePasRelancer vrai', r.json.orders);
  r = await ctx.appel(C.admin, 'GET', '/api/admin/users');
  const fiche = r.json.users.find(u => String(u._id) === String(client._id));
  verif(fiche?.nePasRelancer === true && fiche.nePasRelancerLe, 'liste des clients : nePasRelancer et sa date', fiche);

  r = await relances(C.admin, client._id, { nePasRelancer: false });
  verif(r.statut === 200 && r.json.nePasRelancer === false && r.json.nePasRelancerLe === null, 'reprise des relances : 200', r);
  entrees = await AuditLog.find(filtreJournal).sort({ createdAt: 1 }).lean();
  verif(entrees.length === 2 && entrees[1].resume === 'Relances : reprises', 'journal : « Relances : reprises »', entrees);
});

test('E. Effacements automatiques : avis refusés après un an, messages groupés après deux ans', async () => {
  const { Avis } = modele('avis');
  const { EnvoiGroupe } = modele('envoiGroupe');
  const avis = (await Avis.collection.indexes()).find(i => i.name === 'effacement_refus_apres_un_an');
  verif(avis && avis.key.decideLe === 1 && avis.expireAfterSeconds === 365 * 24 * 3600 && avis.partialFilterExpression?.statut === 'Refusé',
    'avis : index TTL de 365 jours sur decideLe, refusés seulement', avis);
  const envois = (await EnvoiGroupe.collection.indexes()).find(i => i.name === 'effacement_apres_deux_ans');
  verif(envois && envois.key.createdAt === 1 && envois.expireAfterSeconds === 730 * 24 * 3600, 'messages groupés : index TTL de 730 jours sur createdAt', envois);
});

test('F. Suivi alimentaire : accord WhatsApp renvoyé dans la fiche du client', async () => {
  const { ProfilNutrition } = modele('nutrition');
  const client = ctx.comptes.user;
  await ProfilNutrition.create({ userId: client._id, foyer: { '18-59': 2 }, consentement: { date: new Date(), version: '2026-10-v1' }, accordWhatsApp: { actif: true, date: new Date() } });
  const r = await ctx.appel(C.nutritionniste, 'GET', `/api/admin/nutrition/clients/${client._id}`);
  verif(r.statut === 200 && r.json.profil.accordWhatsApp.actif === true, 'fiche : profil.accordWhatsApp.actif', r.json?.profil);
});

test('G. Plan du site : conditions générales et confidentialité', async () => {
  const xml = await (await fetch(`${ctx.api}/api/public/sitemap.xml`)).text();
  for (const chemin of ['/mentions-legales', '/conditions-generales', '/confidentialite']) {
    verif(xml.includes(`${chemin}</loc>`), `plan du site : ${chemin}`, xml);
  }
});
