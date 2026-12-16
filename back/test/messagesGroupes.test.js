// Messages groupés (docs-internes/admin/CONTRAT-messages-groupes.md) : clients filtrés, envoi par e-mail (Resend remplacé
// par test/envoiGroupeFactice.js, jamais appelé) et file WhatsApp, désinscription par l'équipe et par le lien public.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const crypto = require('node:crypto');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);

let ctx, cAdmin, cCoord, cGest, User, AuditLog, EnvoiGroupe;
const C = {};
const id = (cle) => String(C[cle]._id);
const jeton = (userId) => crypto.createHmac('sha256', 'secret-des-tests').update(`desabonnement:${userId}`).digest('base64url');
const appels = () => mongoose.connection.collection('essaisEnvoisGroupes').find().sort({ le: 1 }).toArray();
let ip = 0;
async function desabonner(corps, adresse = `10.1.0.${++ip}`) {
  const r = await fetch(`${ctx.api}/api/public/desabonnement`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': adresse }, body: JSON.stringify(corps),
  });
  return { statut: r.status, json: await r.json().catch(() => null) };
}
const noms = (r) => r.json.clients.map(c => c.username);

before(async () => {
  ctx = await demarrer({ prechargement: [path.join(__dirname, 'envoiGroupeFactice.js')] });
  User = modele('user');
  AuditLog = modele('auditLog');
  ({ EnvoiGroupe } = modele('envoiGroupe'));
  const Order = modele('order');
  // Du plus ancien au plus récent (les clients sortent les plus récents d'abord)
  for (const [cle, username, extra] of [
    ['awa', 'Awa Dossou', { telephone: '22997000001', zone: 'cotonou-1', vip: { actif: true } }],
    ['koffi', 'Koffi', { telephone: '22997000002', zone: 'cotonou-2' }],
    ['sena', 'Sena', { zone: 'cotonou-1' }],
    ['ancien', 'Ancien client', { telephone: '22997000004', desinscritMessagesLe: new Date('2026-11-01T10:00:00Z') }],
    ['inactif', 'Compte désactivé', { telephone: '22997000005', actif: false }],
    ['efface', 'Commande supprimée', { telephone: '22997000006' }],
  ]) {
    C[cle] = await User.create({ username, email: `${cle}@client.local`, password: 'x', role: 'user', ...extra });
    await new Promise((r) => setTimeout(r, 5));
  }
  // Awa inscrite le 11/03/2026 à 0 h 30, heure de Cotonou (10/03 à 23 h 30 UTC)
  await User.collection.updateOne({ _id: C.awa._id }, { $set: { createdAt: new Date('2026-03-10T23:30:00Z') } });
  await Order.collection.insertMany([
    { userId: C.awa._id, reference: 'CMD-001', formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', total: 1, statut: 'Livrée', deletedAt: null },
    { userId: C.koffi._id, reference: 'CMD-002', formule: 'AHI confort', formuleSlug: 'ahi-confort', total: 1, statut: 'Annulée', deletedAt: new Date() },
    { userId: C.efface._id, reference: 'CMD-003', formule: 'AHI confort', formuleSlug: 'ahi-confort', total: 1, statut: 'Confirmée', deletedAt: new Date() },
  ]);
  cAdmin = await ctx.connexion('admin');
  cCoord = await ctx.connexion('coordinateur');
  cGest = await ctx.connexion('gestionnaire');
});

after(async () => { await ctx?.arreter(); });

test('A. Droits : admin et coordinateur seulement', async () => {
  for (const role of ['admin', 'coordinateur']) {
    const r = await ctx.appel(await ctx.connexion(role), 'GET', '/api/admin/messages/clients');
    verif(r.statut === 200, `${role} : 200`, r.statut);
  }
  for (const role of ['gestionnaire', 'comptable', 'nutritionniste', 'user']) {
    const cookie = await ctx.connexion(role);
    for (const [methode, chemin, corps] of [
      ['GET', '/api/admin/messages/clients'], ['GET', '/api/admin/messages'],
      ['POST', '/api/admin/messages', { type: 'information', canaux: ['whatsapp'], texte: 'Bonjour', destinataires: [id('awa')] }],
      ['POST', `/api/admin/messages/desinscription/${id('awa')}`],
    ]) {
      const r = await ctx.appel(cookie, methode, chemin, corps);
      verif(r.statut === 403, `${role} ${methode} ${chemin} : 403`, r.statut);
    }
  }
  verif((await ctx.appel(null, 'GET', '/api/admin/messages/clients')).statut === 401, 'sans session : 401');
  verif(await EnvoiGroupe.countDocuments() === 0, 'aucun envoi créé');
});

test('B. Clients : filtres, plus récents d’abord, sans adresse e-mail', async () => {
  let r = await ctx.appel(cAdmin, 'GET', '/api/admin/messages/clients');
  verif(r.statut === 200 && r.json.total === 6 && r.json.tronque === false, '6 clients actifs (désactivé et équipe exclus)', r.json);
  verif(JSON.stringify(noms(r)) === JSON.stringify(['Commande supprimée', 'Ancien client', 'Sena', 'Koffi', 'Test user', 'Awa Dossou']), 'plus récents d’abord', noms(r));
  const awa = r.json.clients.find(c => c.username === 'Awa Dossou');
  verif(Object.keys(awa).sort().join() === '_id,desinscritLe,inscritLe,offres,telephone,username,vip,zone', 'champs renvoyés', awa);
  verif(awa.vip === true && awa.zone === 'cotonou-1' && awa.telephone === '22997000001' && awa.desinscritLe === null && awa.offres === true, 'Awa (livrée : offres possibles)', awa);
  verif(r.json.clients.find(c => c.username === 'Ancien client').desinscritLe === '2026-11-01T10:00:00.000Z', 'désinscrit renvoyé avec sa date');
  verif(r.json.clients.find(c => c.username === 'Sena').telephone === '', 'sans téléphone : vide');

  for (const [requete, attendu] of [
    ['zone=cotonou-1', ['Sena', 'Awa Dossou']],
    ['commandes=avec', ['Awa Dossou']], // annulée ou supprimée : ne compte pas
    ['commandes=sans', ['Commande supprimée', 'Ancien client', 'Sena', 'Koffi', 'Test user']],
    ['formule=ahi-essentiel', ['Awa Dossou']],
    ['commandes=avec&formule=ahi-confort', []],
    ['vip=1', ['Awa Dossou']],
    ['du=2026-03-11&au=2026-03-11', ['Awa Dossou']], // jour de Cotonou
    ['du=2026-03-10&au=2026-03-10', []],
    ['recherche=AWA', ['Awa Dossou']],
    ['recherche=97%2000%2000%2002', ['Koffi']], // téléphone saisi avec des espaces
    ['recherche=.*', []], // recherche protégée
    ['zone=cotonou-1&vip=1&commandes=avec', ['Awa Dossou']],
  ]) {
    r = await ctx.appel(cCoord, 'GET', `/api/admin/messages/clients?${requete}`);
    verif(r.statut === 200 && JSON.stringify(noms(r)) === JSON.stringify(attendu) && r.json.total === attendu.length, requete, r.json && noms(r));
  }

  for (const [requete, message] of [
    ['zone=Cotonou%201', 'Zone invalide.'],
    ['zone=a&zone=b', 'Filtre invalide.'],
    ['commandes=peut-etre', 'Filtre des commandes invalide.'],
    ['commandes=sans&formule=ahi-confort', 'Une formule se choisit avec « Avec commande ».'],
    ['formule=%24ne', 'Formule invalide.'],
    ['vip=oui', 'Filtre VIP invalide.'],
    ['du=2026-02-30', 'Date invalide (format AAAA-MM-JJ).'],
  ]) {
    r = await ctx.appel(cAdmin, 'GET', `/api/admin/messages/clients?${requete}`);
    verif(r.statut === 400 && r.json.message === message, requete, r);
  }
});

test('C. Envoi refusé (400, rien envoyé)', async () => {
  const equipe = String(ctx.comptes.gestionnaire._id);
  const inconnu = new mongoose.Types.ObjectId().toString();
  const cent1 = Array.from({ length: 101 }, () => new mongoose.Types.ObjectId().toString());
  const base = { type: 'information', canaux: ['email', 'whatsapp'], objet: 'Nouveautés', texte: 'Bonjour', destinataires: [id('awa')] };
  for (const [libelle, corps, message] of [
    ['type manquant', { ...base, type: undefined }, 'Choisissez le type du message : information ou offre.'],
    ['type inconnu', { ...base, type: 'promotion' }, 'Choisissez le type du message : information ou offre.'],
    ['aucun canal', { ...base, canaux: [] }, "Choisissez l'e-mail, WhatsApp ou les deux."],
    ['canal inconnu', { ...base, canaux: ['sms'] }, "Choisissez l'e-mail, WhatsApp ou les deux."],
    ['canal en double', { ...base, canaux: ['email', 'email'] }, "Choisissez l'e-mail, WhatsApp ou les deux."],
    ['canaux en texte', { ...base, canaux: 'email' }, "Choisissez l'e-mail, WhatsApp ou les deux."],
    ['texte vide', { ...base, texte: '   ' }, 'Le texte doit faire de 1 à 2000 caractères.'],
    ['texte trop long', { ...base, texte: 'a'.repeat(2001) }, 'Le texte doit faire de 1 à 2000 caractères.'],
    ['texte objet', { ...base, texte: { $ne: '' } }, 'Le texte doit faire de 1 à 2000 caractères.'],
    ['objet manquant (e-mail)', { ...base, objet: ' ' }, "L'objet de l'e-mail doit faire de 1 à 120 caractères."],
    ['objet trop long', { ...base, objet: 'a'.repeat(121) }, "L'objet de l'e-mail doit faire de 1 à 120 caractères."],
    ['objet non texte', { ...base, objet: ['a'] }, 'Objet invalide.'],
    ['aucun destinataire', { ...base, destinataires: [] }, 'Choisissez de 1 à 500 destinataires.'],
    ['501 destinataires', { ...base, canaux: ['whatsapp'], destinataires: Array(501).fill(id('awa')) }, 'Choisissez de 1 à 500 destinataires.'],
    ['identifiant invalide', { ...base, destinataires: [{ $ne: null }] }, 'Destinataire invalide.'],
    ['client en double', { ...base, destinataires: [id('awa'), id('awa')] }, 'Un client est coché deux fois.'],
    ['101 e-mails', { ...base, destinataires: cent1 }, "100 destinataires au plus par envoi d'e-mails."],
    ['désinscrit', { ...base, destinataires: [id('awa'), id('ancien')] }, '1 destinataire ne peut plus recevoir de message.'],
    ['équipe, désactivé, inconnu', { ...base, destinataires: [id('awa'), equipe, id('inactif'), inconnu] }, '3 destinataires ne peuvent plus recevoir de message.'],
  ]) {
    const r = await ctx.appel(cAdmin, 'POST', '/api/admin/messages', corps);
    verif(r.statut === 400 && r.json?.message === message, libelle, r);
  }
  verif(await EnvoiGroupe.countDocuments() === 0 && (await appels()).length === 0, 'rien enregistré ni envoyé');
});

let envoiMixte;
test('D. Envoi e-mail et WhatsApp : personnalisé, échappé, lien de désinscription, journal sans adresse', async () => {
  const texte = '  Bonjour {prenom},\nLe pack <b>Confort</b> arrive. {prenom} !  ';
  const r = await ctx.appel(cCoord, 'POST', '/api/admin/messages', {
    type: 'information', canaux: ['email', 'whatsapp'], objet: ' Nouveautés <décembre> pour {prenom} ', texte, destinataires: [id('awa'), id('sena')],
  });
  verif(r.statut === 201, '201', r);
  envoiMixte = r.json._id;
  verif(r.json.auteur === 'Test coordinateur' && r.json.objet === 'Nouveautés <décembre> pour {prenom}' && r.json.texte === texte.trim(), 'en-tête', r.json);
  const [awa, sena] = r.json.destinataires;
  verif(awa.user === id('awa') && awa.username === 'Awa Dossou' && awa.email === 'envoye' && awa.whatsapp === 'a_faire', 'Awa : envoyé, à faire', awa);
  verif(awa.texteWhatsApp === 'Bonjour Awa,\nLe pack <b>Confort</b> arrive. Awa !\n\nPour ne plus recevoir ces messages, répondez STOP.', 'texte WhatsApp', awa.texteWhatsApp);
  verif(sena.email === 'envoye' && sena.whatsapp === null && sena.telephone === '', 'Sena sans téléphone : hors de la file', sena);
  verif(r.json.destinataires.every(d => !('idResend' in d) && !JSON.stringify(d).includes('@')), 'ni identifiant Resend ni adresse dans le détail');

  const [appel] = await appels();
  verif(appel.messages.length === 2, 'un seul appel groupé de 2 messages', appel.messages.length);
  const m = appel.messages[0];
  const lien = `http://localhost:4173/desabonnement?c=${id('awa')}&j=${jeton(id('awa'))}`;
  verif(m.from === "L'équipe Ahitche <contact@ahitchebj.com>" && m.to[0] === 'awa@client.local' && m.subject === 'Nouveautés <décembre> pour Awa', 'expéditeur, destinataire, objet personnalisé', m);
  verif(m.html.includes('Bonjour Awa,<br>Le pack &lt;b&gt;Confort&lt;/b&gt; arrive. Awa !') && m.html.includes('Nouveautés &lt;décembre&gt; pour Awa'), 'HTML échappé, retours à la ligne', m.html);
  const pied = 'Ahitché, livraison alimentaire à domicile à Cotonou et Abomey-Calavi. Vous recevez cet e-mail parce que vous avez un compte sur ahitchebj.com.';
  verif(m.html.includes(pied) && m.html.includes(`href="${lien.replace('&', '&amp;')}"`) && m.html.includes('>Ne plus recevoir ces messages</a>'), 'pied de page', m.html);
  verif(m.text.startsWith('Bonjour Awa,\nLe pack <b>Confort</b> arrive. Awa !') && m.text.includes(pied) && m.text.includes(`Ne plus recevoir ces messages : ${lien}`), 'version texte', m.text);
  verif(!m.html.includes('awa@client.local') && !m.text.includes('awa@client.local'), 'adresse jamais affichée dans le message');
  verif(m.headers['List-Unsubscribe'] === `<${lien}>`, 'List-Unsubscribe', m.headers);
  verif(appel.messages[1].to[0] === 'sena@client.local' && appel.messages[1].subject === 'Nouveautés <décembre> pour Sena' && appel.messages[1].text.startsWith('Bonjour Sena,'), 'Sena');

  const doc = await EnvoiGroupe.findById(envoiMixte).lean();
  verif(doc.destinataires[0].idResend === 'factice-0' && doc.destinataires[1].idResend === 'factice-1', 'identifiants Resend enregistrés', doc.destinataires);
  verif(!JSON.stringify(doc).includes('@') && !JSON.stringify(doc).includes('22997'), 'ni adresse ni téléphone dans l’envoi enregistré');
  const journal = await AuditLog.findOne({ entite: 'Message groupé', entiteId: envoiMixte }).lean();
  verif(journal?.action === 'Création' && journal.resume === 'Message groupé (information) « Nouveautés <décembre> pour {prenom} » : 2 destinataires (e-mail : 2 envoyés, 0 échec ; WhatsApp : 1 à envoyer)', 'journal', journal);

  // Double envoi : même auteur, même objet, même texte dans les 2 minutes, refusé avant tout appel à Resend
  const nombre = await EnvoiGroupe.countDocuments();
  const r2 = await ctx.appel(cCoord, 'POST', '/api/admin/messages', { type: 'information', canaux: ['email'], objet: 'Nouveautés <décembre> pour {prenom}', texte: texte.trim(), destinataires: [id('sena'), id('awa')] });
  verif(r2.statut === 409 && r2.json.message === "Ce message vient d'être envoyé.", 'même message aux mêmes clients (autre ordre) : 409', r2);
  verif((await appels()).length === 1 && await EnvoiGroupe.countDocuments() === nombre, 'ni appel à Resend ni envoi enregistré');
});

test('E. Erreur de Resend : tous en échec avec la cause', async () => {
  const r = await ctx.appel(cAdmin, 'POST', '/api/admin/messages', { type: 'information', canaux: ['email'], objet: '[échec] Essai', texte: 'Bonjour', destinataires: [id('koffi'), id('awa')] });
  verif(r.statut === 201 && r.json.destinataires.every(d => d.email === 'echec' && d.erreur === 'Clé API refusée (factice).' && d.whatsapp === null), 'échec pour tous', r.json);
  const journal = await AuditLog.findOne({ entite: 'Message groupé', entiteId: r.json._id }).lean();
  verif(journal.resume === 'Message groupé (information) « [échec] Essai » : 2 destinataires (e-mail : 0 envoyé, 2 échecs)', 'journal', journal.resume);
});

let envoiWhatsapp;
test('F. File WhatsApp : sans objet, suivi fait / à faire, historique', async () => {
  let r = await ctx.appel(cCoord, 'POST', '/api/admin/messages', { type: 'information', canaux: ['whatsapp'], texte: 'Salut {prenom}', destinataires: [id('koffi'), id('sena'), id('awa')] });
  verif(r.statut === 201 && r.json.objet === '' && r.json.destinataires.map(d => d.whatsapp).join() === 'a_faire,,a_faire' && r.json.destinataires.every(d => d.email === null), 'file de 2', r.json);
  envoiWhatsapp = r.json._id;
  verif((await appels()).length === 2, 'Resend non appelé pour WhatsApp seul');
  const journal = await AuditLog.findOne({ entite: 'Message groupé', entiteId: envoiWhatsapp }).lean();
  verif(journal.resume === 'Message groupé (information) : 3 destinataires (WhatsApp : 2 à envoyer)', 'journal', journal.resume);

  const chemin = (userId) => `/api/admin/messages/${envoiWhatsapp}/whatsapp/${userId}`;
  r = await ctx.appel(cCoord, 'PATCH', chemin(id('koffi')), { fait: true });
  verif(r.statut === 200 && r.json.whatsapp === 'fait', 'fait', r);
  r = await ctx.appel(cAdmin, 'PATCH', chemin(id('awa')), { fait: true });
  r = await ctx.appel(cAdmin, 'PATCH', chemin(id('awa')), { fait: false });
  verif(r.statut === 200 && r.json.whatsapp === 'a_faire', 'remis à faire', r);
  verif((await ctx.appel(cAdmin, 'PATCH', chemin(id('sena')), { fait: true })).statut === 409, 'sans téléphone : 409');
  verif((await ctx.appel(cAdmin, 'PATCH', chemin(id('ancien')), { fait: true })).statut === 404, 'pas destinataire : 404');
  verif((await ctx.appel(cAdmin, 'PATCH', `/api/admin/messages/x/whatsapp/${id('awa')}`, { fait: true })).statut === 404, 'envoi invalide : 404');
  verif((await ctx.appel(cAdmin, 'PATCH', chemin(id('awa')), { fait: 'oui' })).statut === 400, 'fait non booléen : 400');
  verif((await ctx.appel(cGest, 'PATCH', chemin(id('awa')), { fait: true })).statut === 403, 'gestionnaire : 403');
  verif(await AuditLog.countDocuments({ entiteId: envoiWhatsapp }) === 1, 'suivi de la file non journalisé');

  r = await ctx.appel(cCoord, 'GET', '/api/admin/messages');
  verif(r.statut === 200 && r.json.length === 3, '3 envois', r.json);
  verif(r.json[0]._id === envoiWhatsapp && r.json[2]._id === envoiMixte && r.json[0].type === 'information', 'plus récents d’abord, type');
  verif(JSON.stringify(r.json[0].compteurs) === JSON.stringify({ destinataires: 3, emailEnvoyes: 0, emailEchecs: 0, whatsappFait: 1, whatsappAFaire: 1 }), 'compteurs', r.json[0].compteurs);
  verif(r.json[2].auteur === 'Test coordinateur' && r.json[2].extrait === 'Bonjour {prenom},\nLe pack <b>Confort</b> arrive. {prenom} !' && r.json[2].compteurs.emailEnvoyes === 2, 'auteur, extrait', r.json[2]);
  r = await ctx.appel(cAdmin, 'POST', '/api/admin/messages', { type: 'information', canaux: ['whatsapp'], texte: 'x'.repeat(200), destinataires: [id('awa')] });
  verif((await ctx.appel(cAdmin, 'GET', '/api/admin/messages')).json[0].extrait.length === 80, 'extrait de 80 caractères');

  verif((await ctx.appel(cAdmin, 'GET', `/api/admin/messages/${new mongoose.Types.ObjectId()}`)).statut === 404, 'envoi inconnu : 404');
  verif((await ctx.appel(cAdmin, 'GET', '/api/admin/messages/abc')).statut === 404, 'identifiant invalide : 404');
});

test('G. Désinscription par l’équipe (réponse STOP) : sort des files, journal sans nom', async () => {
  const avant = await AuditLog.countDocuments();
  let r = await ctx.appel(cCoord, 'POST', `/api/admin/messages/desinscription/${id('awa')}`);
  verif(r.statut === 200 && r.json.desinscrit === true, '200', r);
  verif((await User.findById(C.awa._id).lean()).desinscritMessagesLe instanceof Date, 'désinscrite');
  const file = (await ctx.appel(cAdmin, 'GET', `/api/admin/messages/${envoiWhatsapp}`)).json.destinataires;
  verif(file.map(d => d.whatsapp).join() === 'fait,,', 'retirée de la file encore à envoyer (Koffi déjà fait)', file);
  const journal = await AuditLog.findOne({ entite: 'Client', entiteId: id('awa') }).lean();
  verif(journal?.action === 'Modification' && !/Awa|Dossou|@|22997/.test(journal.resume), 'journal sans nom', journal);
  r = await ctx.appel(cAdmin, 'POST', `/api/admin/messages/desinscription/${id('awa')}`);
  verif(r.statut === 200 && await AuditLog.countDocuments() === avant + 1, 'déjà désinscrite : sans effet, pas de second journal');
  verif((await ctx.appel(cAdmin, 'POST', `/api/admin/messages/desinscription/${ctx.comptes.gestionnaire._id}`)).statut === 404, 'compte de l’équipe : 404');
  verif((await ctx.appel(cAdmin, 'POST', '/api/admin/messages/desinscription/abc')).statut === 404, 'identifiant invalide : 404');
  r = await ctx.appel(cAdmin, 'POST', '/api/admin/messages', { type: 'information', canaux: ['whatsapp'], texte: 'Bonjour', destinataires: [id('awa')] });
  verif(r.statut === 400 && r.json.message === '1 destinataire ne peut plus recevoir de message.', 'plus cochable', r);
  r = await ctx.appel(cAdmin, 'GET', '/api/admin/messages/clients?recherche=awa');
  verif(r.json.clients[0].desinscritLe !== null, 'désinscrite dans la liste');
});

test('H. Lien public : jeton valide, invalide, réinscription, limite', async () => {
  let r = await desabonner({ c: id('koffi'), j: jeton(id('koffi')) });
  verif(r.statut === 200 && JSON.stringify(r.json) === '{"ok":true,"desinscrit":true}', 'désinscrit, réponse sans nom', r);
  verif((await User.findById(C.koffi._id).lean()).desinscritMessagesLe instanceof Date, 'Koffi désinscrit');
  r = await desabonner({ c: id('koffi'), j: jeton(id('koffi')), reinscrire: true });
  verif(r.statut === 200 && r.json.desinscrit === false && (await User.findById(C.koffi._id).lean()).desinscritMessagesLe === null, 'réinscrit', r);
  for (const [libelle, corps] of [
    ['jeton d’un autre compte', { c: id('koffi'), j: jeton(id('sena')) }],
    ['jeton modifié', { c: id('koffi'), j: jeton(id('koffi')).slice(0, -1) + 'A' }],
    ['jeton absent', { c: id('koffi') }],
    ['jeton objet', { c: id('koffi'), j: { $ne: '' } }],
    ['identifiant invalide', { c: 'abc', j: jeton('abc') }],
    ['compte de l’équipe', { c: String(ctx.comptes.admin._id), j: jeton(String(ctx.comptes.admin._id)) }],
    ['compte inconnu', { c: String(new mongoose.Types.ObjectId()), j: 'x' }],
  ]) {
    r = await desabonner(corps);
    verif(r.statut === 400 && r.json.message === 'Lien invalide.', libelle, r);
  }
  verif((await User.findById(C.koffi._id).lean()).desinscritMessagesLe === null, 'rien changé');
  for (let i = 0; i < 30; i++) await desabonner({}, '10.9.9.9');
  r = await desabonner({ c: id('koffi'), j: jeton(id('koffi')) }, '10.9.9.9');
  verif(r.statut === 429, '31e demande de la même adresse : 429', r);
});

test('I. Aucune adresse e-mail ni téléphone de client dans le journal des modifications ni dans les journaux du serveur', async () => {
  const journal = JSON.stringify(await AuditLog.find().lean());
  verif(!journal.includes('@') && !journal.includes('22997'), 'journal des modifications', journal);
  verif(!/@client\.local|22997/.test(ctx.journal()), 'journaux du serveur', ctx.journal());
});

test('J. envoyerMessagesGroupes (Resend sans réseau) : identifiants, erreur sans adresse, 100 au plus', async () => {
  process.env.RESEND_API_KEY ??= 're_tests';
  const emailService = require(path.join(BACK, 'src/services/emailServices'));
  const fetchReel = globalThis.fetch;
  const erreurReelle = console.error;
  const requetes = [];
  let reponse;
  const sorties = [];
  globalThis.fetch = async (url, options) => { requetes.push({ url, corps: JSON.parse(options.body) }); return reponse(); };
  console.error = (...args) => { sorties.push(args.map(a => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')); };
  try {
    const messages = [1, 2].map(i => emailService.messageGroupe({ to: `c${i}@client.local`, objet: 'Objet', texte: 'Texte', lien: 'https://ahitchebj.com/desabonnement?c=1&j=2' }));
    reponse = () => new Response(JSON.stringify({ data: [{ id: 'id-1' }, { id: 'id-2' }] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    let r = await emailService.envoyerMessagesGroupes(messages);
    verif(JSON.stringify(r) === '{"ids":["id-1","id-2"]}', 'identifiants dans l’ordre', r);
    verif(requetes.length === 1 && requetes[0].url.endsWith('/emails/batch') && requetes[0].corps.length === 2 && requetes[0].corps[0].headers['List-Unsubscribe'], 'un seul appel groupé', requetes);

    reponse = () => new Response(JSON.stringify({ name: 'validation_error', message: 'Invalid `to` field: c1@client.local.', statusCode: 422 }), { status: 422, headers: { 'Content-Type': 'application/json' } });
    r = await emailService.envoyerMessagesGroupes(messages);
    verif(r.erreur === 'Invalid `to` field: [adresse]' || r.erreur === 'Invalid `to` field: [adresse].', 'erreur sans adresse', r);
    verif(!sorties.filter(s => !s.startsWith('[Resend API Error]')).some(s => s.includes('@')), 'notre journal sans adresse', sorties);

    reponse = () => { throw new Error('réseau coupé'); };
    r = await emailService.envoyerMessagesGroupes(messages);
    verif(typeof r.erreur === 'string' && !r.ids, 'réseau coupé : erreur', r);

    const avant = requetes.length;
    r = await emailService.envoyerMessagesGroupes(Array(101).fill(messages[0]));
    verif(r.erreur && requetes.length === avant, '101 messages : refusé sans appel', r);
  } finally {
    globalThis.fetch = fetchReel;
    console.error = erreurReelle;
  }
});

test('K. Double envoi : deux requêtes simultanées, mêmes clients dans un autre ordre, autre lot, autre auteur, après 2 minutes', async () => {
  const corps = { type: 'information', canaux: ['whatsapp'], texte: 'Rappel : livraison samedi', destinataires: [id('koffi'), id('sena')] };
  const statuts = (await Promise.all([1, 2].map(() => ctx.appel(cAdmin, 'POST', '/api/admin/messages', corps)))).map(r => r.statut).sort();
  verif(JSON.stringify(statuts) === '[201,409]', 'deux clics simultanés : un seul envoi', statuts);
  verif((await ctx.appel(cAdmin, 'POST', '/api/admin/messages', { ...corps, destinataires: [id('sena'), id('koffi')] })).statut === 409, 'même texte, mêmes clients dans un autre ordre : 409');
  verif((await ctx.appel(cAdmin, 'POST', '/api/admin/messages', { ...corps, destinataires: [id('sena')] })).statut === 201, 'même texte, autre lot de clients : 201');
  verif((await ctx.appel(cAdmin, 'POST', '/api/admin/messages', { ...corps, texte: 'Rappel : livraison dimanche' })).statut === 201, 'autre texte : 201');
  verif((await ctx.appel(cCoord, 'POST', '/api/admin/messages', corps)).statut === 201, 'autre auteur : 201');
  await EnvoiGroupe.collection.updateMany({ texte: corps.texte }, { $set: { createdAt: new Date(Date.now() - 2 * 60 * 1000 - 1000) } });
  verif((await ctx.appel(cAdmin, 'POST', '/api/admin/messages', corps)).statut === 201, 'après 2 minutes : 201');
});

test('L. Offres : accord ou commande livrée, contrôlé par le serveur ; accord à l’inscription et dans l’onglet Compte', async () => {
  const Order = modele('order');
  const inscrire = async (corps) => {
    const r = await fetch(`${ctx.api}/api/auth/register`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': `10.2.0.${++ip}` }, body: JSON.stringify(corps),
    });
    return { statut: r.status, json: await r.json().catch(() => null) };
  };
  verif((await inscrire({ username: 'Mariam Accord', email: 'mariam@client.local', password: 'secret1', accepteOffres: true, accepteConditions: true })).statut === 201, 'inscription avec accord');
  verif((await inscrire({ username: 'Paul Sans Accord', email: 'paul@client.local', password: 'secret1', accepteConditions: true })).statut === 201, 'inscription sans accord');
  const refus = await inscrire({ username: 'Refus', email: 'refus@client.local', password: 'secret1', accepteOffres: 'oui', accepteConditions: true });
  verif(refus.statut === 400 && !(await User.exists({ email: 'refus@client.local' })), 'accord non booléen : 400, pas de compte', refus);
  C.mariam = await User.findOne({ email: 'mariam@client.local' }).lean();
  C.paul = await User.findOne({ email: 'paul@client.local' }).lean();
  verif(C.mariam.accepteOffresLe instanceof Date && C.paul.accepteOffresLe === null, 'date de l’accord enregistrée à l’inscription', [C.mariam.accepteOffresLe, C.paul.accepteOffresLe]);

  // Livré sans accord ; commande seulement « En attente »
  C.livre = await User.create({ username: 'Client livré', email: 'livre@client.local', password: 'x', role: 'user', telephone: '22997000007' });
  C.attente = await User.create({ username: 'Client en attente', email: 'attente@client.local', password: 'x', role: 'user', telephone: '22997000008' });
  await Order.collection.insertMany([
    { userId: C.livre._id, reference: 'CMD-004', formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', total: 1, statut: 'Livrée', deletedAt: null },
    { userId: C.attente._id, reference: 'CMD-005', formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', total: 1, statut: 'En attente', deletedAt: null },
  ]);

  let r = await ctx.appel(cAdmin, 'GET', '/api/admin/messages/clients');
  const offres = Object.fromEntries(r.json.clients.map(c => [c.username, c.offres]));
  verif(offres['Mariam Accord'] === true && offres['Client livré'] === true, 'accord ou livraison : offres possibles', offres);
  verif(offres['Paul Sans Accord'] === false && offres['Client en attente'] === false && offres.Koffi === false && offres['Awa Dossou'] === false, 'sans accord ni livraison, ou désinscrite : non', offres);

  for (const [libelle, cles, message] of [
    ['inscrit sans accord ni commande livrée', ['paul'], "1 destinataire ne peut pas recevoir d'offre."],
    ['commande « En attente » seulement', ['attente'], "1 destinataire ne peut pas recevoir d'offre."],
    ['commande annulée seulement', ['koffi'], "1 destinataire ne peut pas recevoir d'offre."],
    ['deux refusés parmi trois', ['livre', 'paul', 'attente'], "2 destinataires ne peuvent pas recevoir d'offre."],
  ]) {
    r = await ctx.appel(cCoord, 'POST', '/api/admin/messages', { type: 'offre', canaux: ['whatsapp'], texte: `Promo : ${libelle}`, destinataires: cles.map(id) });
    verif(r.statut === 400 && r.json.message === message, libelle, r);
  }

  r = await ctx.appel(cCoord, 'POST', '/api/admin/messages', { type: 'offre', canaux: ['email', 'whatsapp'], objet: 'Promo de Noël', texte: 'Promo de Noël, {prenom}', destinataires: [id('mariam'), id('livre')] });
  verif(r.statut === 201 && r.json.type === 'offre' && r.json.destinataires.map(d => d.whatsapp).join() === ',a_faire', 'offre acceptée : accord et commande livrée', r);
  const journal = await AuditLog.findOne({ entite: 'Message groupé', entiteId: r.json._id }).lean();
  verif(journal.resume === 'Message groupé (offre) « Promo de Noël » : 2 destinataires (e-mail : 2 envoyés, 0 échec ; WhatsApp : 1 à envoyer)', 'type dans le journal', journal.resume);
  verif((await ctx.appel(cAdmin, 'GET', '/api/admin/messages')).json[0].type === 'offre', 'type dans l’historique');

  r = await ctx.appel(cCoord, 'POST', '/api/admin/messages', { type: 'information', canaux: ['whatsapp'], texte: 'Information : fermeture le 25', destinataires: ['paul', 'attente', 'koffi', 'sena'].map(id) });
  verif(r.statut === 201 && r.json.type === 'information', 'information : part à tous les clients éligibles', r);

  // Onglet Compte : cocher efface la désinscription, décocher retire l'accord
  await User.updateOne({ email: 'user@essai.local' }, { $set: { desinscritMessagesLe: new Date() } });
  const cUser = await ctx.connexion('user');
  r = await ctx.appel(cUser, 'PATCH', '/api/auth/offres', { accepte: true });
  verif(r.statut === 200 && typeof r.json.accepteOffresLe === 'string' && r.json.desinscritMessagesLe === null, 'coché : accord daté, désinscription effacée', r);
  let compte = await User.findOne({ email: 'user@essai.local' }).lean();
  verif(compte.accepteOffresLe instanceof Date && compte.desinscritMessagesLe === null, 'en base', compte);
  r = await ctx.appel(cUser, 'GET', '/api/auth/session');
  verif(r.json.user.accepteOffresLe === compte.accepteOffresLe.toISOString() && r.json.user.desinscritMessagesLe === null, 'état lu par /api/auth/session', r.json.user);
  r = await ctx.appel(cUser, 'PATCH', '/api/auth/offres', { accepte: false });
  verif(r.statut === 200 && r.json.accepteOffresLe === null && r.json.desinscritMessagesLe === null, 'décoché : accord retiré', r);
  compte = await User.findOne({ email: 'user@essai.local' }).lean();
  verif(compte.accepteOffresLe === null, 'en base', compte.accepteOffresLe);
  verif((await ctx.appel(cUser, 'PATCH', '/api/auth/offres', { accepte: 'oui' })).statut === 400, 'valeur non booléenne : 400');
  for (const role of ['admin', 'coordinateur', 'gestionnaire']) {
    verif((await ctx.appel(await ctx.connexion(role), 'PATCH', '/api/auth/offres', { accepte: true })).statut === 403, `compte de l’équipe (${role}) : 403`);
  }
  verif((await ctx.appel(null, 'PATCH', '/api/auth/offres', { accepte: true })).statut === 401, 'sans session : 401');
  verif((await User.findById(ctx.comptes.admin._id).lean()).accepteOffresLe == null, 'compte de l’équipe inchangé');
});

test('M. Refus des offres : un client livré qui décoche n’en reçoit plus, re-cocher le rend éligible ; GET /api/auth/offres', async () => {
  const Order = modele('order');
  const client = ctx.comptes.user;
  await User.updateOne({ _id: client._id }, { $set: { accepteOffresLe: null, refusOffresLe: null, desinscritMessagesLe: null } });
  await Order.collection.insertOne({ userId: client._id, reference: 'CMD-006', formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', total: 1, statut: 'Livrée', deletedAt: null });
  const cUser = await ctx.connexion('user');
  const offresDansLaListe = async () => (await ctx.appel(cAdmin, 'GET', '/api/admin/messages/clients')).json.clients.find(c => String(c._id) === String(client._id))?.offres;
  const envoi = (type, texte) => ctx.appel(cCoord, 'POST', '/api/admin/messages', { type, canaux: ['whatsapp'], texte, destinataires: [String(client._id)] });

  let r = await ctx.appel(cUser, 'GET', '/api/auth/offres');
  verif(r.statut === 200 && JSON.stringify(r.json) === JSON.stringify({ accepteOffresLe: null, refusOffresLe: null, desinscritMessagesLe: null, livre: true, recoitOffres: true }),
    'livré sans accord : recoitOffres vrai', r);
  verif(await offresDansLaListe() === true, 'liste : offres possibles');

  r = await ctx.appel(cUser, 'PATCH', '/api/auth/offres', { accepte: false });
  verif(r.statut === 200 && r.json.accepteOffresLe === null && typeof r.json.refusOffresLe === 'string' && r.json.livre === true && r.json.recoitOffres === false,
    'décoché : refus daté, plus d’offre', r);
  verif((await User.findById(client._id).lean()).refusOffresLe instanceof Date, 'refus en base');
  verif((await ctx.appel(cUser, 'GET', '/api/auth/offres')).json.recoitOffres === false, 'GET : recoitOffres faux après le refus');
  verif(await offresDansLaListe() === false, 'liste : plus d’offre malgré la livraison');
  r = await envoi('offre', 'Promo : client qui a refusé');
  verif(r.statut === 400 && r.json.message === "1 destinataire ne peut pas recevoir d'offre.", 'envoi d’une offre refusé', r);
  r = await envoi('information', 'Information : client qui a refusé les offres');
  verif(r.statut === 201, 'information : toujours envoyée', r);

  r = await ctx.appel(cUser, 'PATCH', '/api/auth/offres', { accepte: true });
  verif(r.statut === 200 && typeof r.json.accepteOffresLe === 'string' && r.json.refusOffresLe === null && r.json.recoitOffres === true, 're-coché : refus effacé', r);
  verif(await offresDansLaListe() === true, 'liste : de nouveau éligible');
  verif((await envoi('offre', 'Promo : client qui a re-coché')).statut === 201, 'envoi d’une offre accepté');

  for (const role of ['admin', 'coordinateur', 'gestionnaire']) {
    verif((await ctx.appel(await ctx.connexion(role), 'GET', '/api/auth/offres')).statut === 403, `GET, compte de l’équipe (${role}) : 403`);
  }
  verif((await ctx.appel(null, 'GET', '/api/auth/offres')).statut === 401, 'GET sans session : 401');
});
