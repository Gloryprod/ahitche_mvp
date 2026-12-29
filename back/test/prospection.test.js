// Prospection des participants aux enquêtes (docs-internes/prospection/CONTRAT.md, corrigé par l'avis de conformité
// du 27/12/2026) : droits, mise à jour depuis l'enquête du site, offre, messages construits par le serveur (merci,
// OUI, garde-fou de l'offre), durées de conservation, STOP, effacement, import d'une liste collée, liste d'opposition
// respectée par les messages groupés, journal sans numéro ni prénom, accord aux offres donné sur l'enquête (seconde
// case). Aucun rapprochement avec les comptes clients.
const { test, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const mongoose = require('mongoose');
const { demarrer, BACK } = require('./aide');

const modele = (nom) => require(path.join(BACK, 'src/models', nom));
const verif = (condition, libelle, detail) => assert.ok(condition, detail === undefined ? libelle : `${libelle} : ${JSON.stringify(detail)}`);

const API = '/api/admin/prospection';
const STOP = '\n\nRépondez STOP pour ne plus recevoir nos messages.';
const UN_JOUR = 24 * 3600 * 1000;
const UN_AN = 365 * UN_JOUR;
const jourCotonou = (decalage = 0) => new Date(Date.now() + 3600 * 1000 + decalage * UN_JOUR).toISOString().slice(0, 10);
const ilYa = (jours) => new Date(Date.now() - jours * UN_JOUR);

let ctx, cAdmin, cCoord, User, Order, AuditLog, ReponseEnquete, Prospect, OppositionProspection, OffreProspection, EnvoiGroupe;
const C = {}; // Comptes clients
const P = {}; // Produits
const S = {}; // Sources d'import

const MERCI = 'Bonjour {prenom}, ici Ahitché. Vous avez répondu à notre enquête : merci ! Vous nous aviez signalé : {besoins}. Voulez-vous recevoir nos offres ? Répondez OUI.';
const OFFRE = {
  titre: 'Remise sur un pack', avantage: { type: 'pourcentage', valeur: 10 }, dateFin: '2099-01-31',
  conditions: 'une seule fois par numéro', messageMerci: MERCI,
  messageOffre: "Bonjour {prenom}, voici l'offre d'Ahitché : {avantage} sur le prix affiché d'un pack, jusqu'au {date_fin} inclus. Conditions : {conditions}."
};

const prospect = (telephone) => Prospect.findOne({ telephone }).lean();
const idDe = async (telephone) => String((await prospect(telephone))._id);
const chemin = async (telephone, suite) => `${API}/prospects/${await idDe(telephone)}${suite}`;
const message = async (cookie, telephone) => ctx.appel(cookie, 'GET', await chemin(telephone, '/message'));
const contacte = async (cookie, telephone, type) => ctx.appel(cookie, 'POST', await chemin(telephone, '/contacte'), { type });
const statut = async (cookie, telephone, s) => ctx.appel(cookie, 'PATCH', await chemin(telephone, '/statut'), { statut: s });
const importer = (lignes, source, appliquer = true) => ctx.appel(cAdmin, 'POST', `${API}/import`, { source, lignes, appliquer });

before(async () => {
  ctx = await demarrer();
  User = modele('user');
  Order = modele('order');
  AuditLog = modele('auditLog');
  ({ ReponseEnquete } = modele('reponseEnquete'));
  ({ Prospect, OppositionProspection, OffreProspection } = modele('prospection'));
  ({ EnvoiGroupe } = modele('envoiGroupe'));
  const Product = modele('product');
  for (const [cle, name, reference] of [['riz', 'Riz local', 'P01'], ['sucre', 'Sucre', 'P03'], ['sel', 'Sel', 'P09']]) {
    P[cle] = await Product.create({ name, reference, unit: 'kg', priceUnit: 500 });
  }
  // Numéros des comptes enregistrés tels que saisis : l'exclusion compare les numéros normalisés
  for (const [cle, telephone, extra] of [
    ['refus', '+229 97 00 00 10', { refusOffresLe: ilYa(20) }],
    ['desinscrit', '97000011', { desinscritMessagesLe: ilYa(20) }],
    ['livre', '01 97 00 00 12', {}],
    ['koffi', '22997000013', {}],
    ['mg', '97 00 00 30', {}],
    ['mg2', '97000031', {}],
  ]) C[cle] = await User.create({ username: `Client ${cle}`, email: `${cle}@client.local`, password: 'x', role: 'user', telephone, ...extra });
  await Order.collection.insertOne({ userId: C.livre._id, reference: 'CMD-001', formule: 'AHI essentiel', formuleSlug: 'ahi-essentiel', total: 1, statut: 'Livrée', deletedAt: null, createdAt: ilYa(30) });
  await OppositionProspection.create({ telephone: '22997000015', le: ilYa(15) });

  const reponse = (jours, contact, extra = {}) => ({ noteGlobale: 4, produitsPlus: [], produitsMoins: [], detail: [], contact, createdAt: ilYa(jours), ...extra });
  await ReponseEnquete.collection.insertMany([
    // Même numéro qu'Awa, écrit sur 10 chiffres (« 01 » devant) : la même personne
    reponse(25, { prenom: 'Ancienne', telephone: '2290197000001', accordRecontact: true }, { formule: 'ahi-equilibre' }),
    reponse(10, { prenom: 'Awa', telephone: '22997000001', accordRecontact: true }, {
      formule: 'ahi-confort', produitsPlus: [P.riz._id, P.sucre._id], produitSouhaite: 'Lait en poudre', suggestion: 'Texte libre à ne pas copier',
      detail: [{ produit: P.sel._id, avis: 'plus' }, { produit: P.riz._id, avis: 'plus' }, { produit: P.sucre._id, avis: 'moins' }],
    }),
    reponse(20, { prenom: 'Sena', telephone: '22997000002', accordRecontact: false }),
    reponse(20, { prenom: 'Anonyme' }),
    reponse(18, { telephone: '22997000010', accordRecontact: true }),
    reponse(18, { telephone: '22997000011', accordRecontact: true }),
    reponse(18, { telephone: '22997000015', accordRecontact: true }),
    reponse(16, { prenom: 'Déjà cliente', telephone: '2290197000012', accordRecontact: true }, { formule: 'ne-sait-pas' }),
    reponse(16, { telephone: '22997000013', accordRecontact: true }, { produitSouhaite: 'Gari' }),
    reponse(16, { prenom: 'Yao', telephone: '22997000014', accordRecontact: true }),
    reponse(30, { prenom: 'Yao', telephone: '2290197000014', accordRecontact: true }),
  ]);
  cAdmin = await ctx.connexion('admin');
  cCoord = await ctx.connexion('coordinateur');
});

after(async () => { await ctx?.arreter(); });

test('A. Droits : admin et coordinateur ; offre, sources, import et suppression réservés à l’admin', async () => {
  for (const cookie of [cAdmin, cCoord]) {
    const r = await ctx.appel(cookie, 'GET', `${API}/resume`);
    verif(r.statut === 200, 'résumé : 200', r);
  }
  const inconnu = new mongoose.Types.ObjectId().toString();
  for (const role of ['gestionnaire', 'comptable', 'nutritionniste', 'user']) {
    const cookie = await ctx.connexion(role);
    for (const [methode, route, corps] of [
      ['GET', `${API}/resume`], ['GET', `${API}/prospects`], ['GET', `${API}/offre`], ['GET', `${API}/sources`],
      ['POST', `${API}/synchroniser`], ['GET', `${API}/prospects/${inconnu}/message`],
      ['POST', `${API}/prospects/${inconnu}/contacte`, { type: 'merci' }], ['PATCH', `${API}/prospects/${inconnu}/statut`, { statut: 'client' }],
      ['POST', `${API}/prospects/${inconnu}/refus`], ['DELETE', `${API}/prospects/${inconnu}`],
      ['PUT', `${API}/offre`, OFFRE], ['POST', `${API}/import`, { source: inconnu, lignes: [], appliquer: false }],
    ]) {
      const r = await ctx.appel(cookie, methode, route, corps);
      verif(r.statut === 403, `${role} ${methode} ${route} : 403`, r.statut);
    }
  }
  for (const [methode, route, corps, attendu] of [
    ['PUT', `${API}/offre`, OFFRE, "Seul l'admin règle l'offre."],
    ['POST', `${API}/sources`, { nom: 'Salon', texteAccord: 'Accord' }, "Seul l'admin gère les sources."],
    ['PUT', `${API}/sources/${inconnu}`, { nom: 'Salon', texteAccord: 'Accord' }, "Seul l'admin gère les sources."],
    ['POST', `${API}/import`, { source: inconnu, lignes: [{ telephone: '97000099' }], appliquer: false }, "Seul l'admin importe une liste."],
    ['DELETE', `${API}/prospects/${inconnu}`, undefined, "Seul l'admin supprime un participant."],
  ]) {
    const r = await ctx.appel(cCoord, methode, route, corps);
    verif(r.statut === 403 && r.json.message === attendu, `coordinateur ${methode} ${route}`, r);
  }
  verif((await ctx.appel(null, 'GET', `${API}/resume`)).statut === 401, 'sans session : 401');
  verif(await OffreProspection.countDocuments() === 0 && await Prospect.countDocuments() === 0, 'rien créé');
});

test('B. Mise à jour depuis l’enquête : accord, un par numéro, exclusions, besoins, effacement un an après la réponse', async () => {
  let r = await ctx.appel(cCoord, 'POST', `${API}/synchroniser`);
  verif(r.statut === 200 && JSON.stringify(r.json) === JSON.stringify({ crees: 4, deja: 0, exclus: 3 }), '4 créés, 3 exclus (refus, désinscrit, STOP)', r);
  const tous = await Prospect.find().populate('source').lean();
  verif(tous.map(p => p.telephone).sort().join() === '2290197000012,22997000001,22997000013,22997000014', 'numéros créés', tous.map(p => p.telephone));
  verif(tous.every(p => !('dejaClient' in p)), 'aucun « déjà client » (pas de rapprochement avec les comptes)', tous[0]);
  verif(tous.every(p => p.accordOffresLe === null), 'aucun accord aux offres sans la seconde case', tous.map(p => p.accordOffresLe));

  const awa = await prospect('22997000001');
  const reponseAwa = await ReponseEnquete.findOne({ 'contact.prenom': 'Awa' }).lean();
  verif(awa.prenom === 'Awa' && awa.besoins === 'Formule : Confort ; En plus : Riz local, Sucre, Sel ; Souhaité : Lait en poudre', 'réponse la plus récente, besoins sans la suggestion', awa);
  verif(String(awa.reponseEnquete) === String(reponseAwa._id), 'réponse reliée');
  verif(awa.enqueteLe.getTime() === reponseAwa.createdAt.getTime() && awa.supprimerLe.getTime() === reponseAwa.createdAt.getTime() + UN_AN
    && awa.derniereActionLe === null, 'effacement un an après la réponse, aucune action de la personne', awa);
  const source = tous[0].source;
  verif(tous.every(p => String(p.source._id) === String(source._id)) && source.type === 'enquete_site' && source.nom === 'Enquête du site'
    && source.texteAccord === "J'accepte qu'Ahitché me recontacte au sujet de mes réponses" && source.accordOffres === false, 'source « Enquête du site » créée d’office, sans accord aux offres', source);
  verif((await prospect('2290197000012')).besoins === '', '« Je ne sais pas » non copié');
  const koffi = await prospect('22997000013');
  verif(koffi.prenom === '' && koffi.besoins === 'Souhaité : Gari', 'sans prénom', koffi);

  r = await ctx.appel(cAdmin, 'POST', `${API}/synchroniser`);
  verif(r.statut === 200 && JSON.stringify(r.json) === JSON.stringify({ crees: 0, deja: 4, exclus: 3 }), 'deuxième mise à jour : aucun doublon', r);
  verif(await Prospect.countDocuments() === 4, 'toujours 4 participants');

  const index = await Prospect.collection.indexes();
  verif(index.some(i => i.key.supprimerLe === 1 && i.expireAfterSeconds === 0), 'index TTL sur supprimerLe', index);
  verif(index.some(i => i.key.telephone === 1 && i.unique), 'numéro unique (participants)', index);
  verif((await OppositionProspection.collection.indexes()).some(i => i.key.telephone === 1 && i.unique), 'numéro unique (opposition)');
});

test('C. Offre : contrôles (variables, Ahitché, repères), merci puis OUI par défaut, journal', async () => {
  let r = await ctx.appel(cCoord, 'GET', `${API}/offre`);
  verif(r.statut === 200 && r.json.offre === null, 'aucune offre', r);
  r = await message(cCoord, '22997000001');
  verif(r.statut === 409 && r.json.message === "Aucune offre n'est réglée : l'admin la règle dans l'onglet Offre.", 'message sans offre : 409', r);

  const o = OFFRE;
  const permises = 'Variables permises : {prenom}, {besoins}, {avantage}, {date_fin}, {conditions}.';
  for (const [libelle, corps, attendu] of [
    ['titre vide', { ...o, titre: '  ' }, 'Titre : de 1 à 80 caractères.'],
    ['titre trop long', { ...o, titre: 'a'.repeat(81) }, 'Titre : de 1 à 80 caractères.'],
    ['avantage inconnu', { ...o, avantage: { type: 'cadeau', valeur: 1 } }, "Choisissez l'avantage : pourcentage ou montant."],
    ['91 %', { ...o, avantage: { type: 'pourcentage', valeur: 91 } }, 'La remise va de 1 à 90 %.'],
    ['10,5 %', { ...o, avantage: { type: 'pourcentage', valeur: 10.5 } }, 'La remise va de 1 à 90 %.'],
    ['99 F', { ...o, avantage: { type: 'montant', valeur: 99 } }, 'La remise va de 100 à 100 000 F.'],
    ['montant en texte', { ...o, avantage: { type: 'montant', valeur: '2000' } }, 'La remise va de 100 à 100 000 F.'],
    ['date passée', { ...o, dateFin: jourCotonou(-1) }, "La date de fin est passée : choisissez aujourd'hui ou plus tard."],
    ['date inexistante', { ...o, dateFin: '2099-02-30' }, 'Date de fin : date au format AAAA-MM-JJ attendue.'],
    ['date avec heure', { ...o, dateFin: '2099-01-31T10:00:00Z' }, 'Date de fin : date au format AAAA-MM-JJ attendue.'],
    ['conditions trop longues', { ...o, conditions: 'a'.repeat(301) }, 'Conditions : 300 caractères au plus.'],
    ['mode inconnu', { ...o, mode: 'sms' }, "Choisissez le mode d'envoi : merci puis offre après un OUI, ou offre directe."],
    ['offre vide', { ...o, messageOffre: '' }, "Message de l'offre : de 1 à 700 caractères."],
    ['offre trop longue', { ...o, messageOffre: 'Ahitché '.repeat(100) }, "Message de l'offre : de 1 à 700 caractères."],
    ['offre objet', { ...o, messageOffre: { $ne: '' } }, "Message de l'offre : texte attendu."],
    ['variable inconnue', { ...o, messageOffre: 'Ahitché : {prix} !' }, `Message de l'offre : variable inconnue {prix}. ${permises}`],
    ['offre avec les besoins', { ...o, messageOffre: 'Ahitché : {avantage} pour {besoins}' }, "Message de l'offre : {besoins} n'y a pas sa place, l'offre est la même pour tous."],
    ['offre sans Ahitché', { ...o, messageOffre: 'Bonjour, {avantage} sur un pack.' }, "Message de l'offre : nommez Ahitché dans le message."],
    ['offre avec un repère', { ...o, messageOffre: 'Ahitché : {avantage} [PACKS CONCERNÉS]' }, "Message de l'offre : remplacez le repère [PACKS CONCERNÉS] par le vrai texte."],
    ['merci manquant', { ...o, messageMerci: undefined }, 'Message de remerciement : de 1 à 700 caractères.'],
    ['merci vide en mode direct', { ...o, mode: 'direct', messageMerci: ' ' }, 'Message de remerciement : de 1 à 700 caractères.'],
    ['merci : variable inconnue', { ...o, messageMerci: 'Merci {Prenom}, Ahitché' }, `Message de remerciement : variable inconnue {Prenom}. ${permises}`],
    ...['avantage', 'date_fin', 'conditions'].map(v => [`merci avec {${v}}`, { ...o, messageMerci: `Merci, ici Ahitché : {${v}}` },
      `Message de remerciement : {${v}} est réservé à l'offre, qui part seulement après un OUI.`]),
    ['merci sans Ahitché', { ...o, messageMerci: 'Merci {prenom} !' }, 'Message de remerciement : nommez Ahitché dans le message.'],
    ['merci avec un repère', { ...o, messageMerci: 'Ici Ahitché. Vos réponses nous ont aidés à [CE QUI A CHANGÉ].' }, 'Message de remerciement : remplacez le repère [CE QUI A CHANGÉ] par le vrai texte.'],
    ['corps vide', [], 'Offre invalide.'],
  ]) {
    r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, corps);
    verif(r.statut === 400 && r.json.message === attendu, libelle, r);
  }
  verif(await OffreProspection.countDocuments() === 0, 'rien enregistré');

  r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, { ...o, dateFin: jourCotonou(), messageMerci: 'Merci, ici AHITCHÉ.' });
  verif(r.statut === 200 && r.json.offre.active === true && r.json.offre.dateFin === jourCotonou() && r.json.offre.mode === 'merci_puis_oui',
    "aujourd'hui (heure de Cotonou) accepté, mode merci puis OUI par défaut", r);
  r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, { ...o, titre: '  Remise sur un pack  ' });
  verif(r.statut === 200, 'offre enregistrée', r);
  r = await ctx.appel(cCoord, 'GET', `${API}/offre`);
  const { modifieeLe, ...offre } = r.json.offre;
  const { messageOffre, messageMerci, ...debut } = o;
  verif(r.statut === 200 && JSON.stringify(offre) === JSON.stringify({ ...debut, mode: 'merci_puis_oui', messageOffre, messageMerci, active: true }) && modifieeLe, 'lue par le coordinateur', r.json);
  verif(await OffreProspection.countDocuments() === 1, 'un seul document');
  const journal = await AuditLog.find({ entite: 'Offre de prospection' }).sort({ createdAt: 1 }).lean();
  verif(journal.length === 2 && journal[0].action === 'Création' && journal[1].action === 'Modification'
    && journal[1].resume === "Offre de prospection « Remise sur un pack » : -10 % jusqu'au 31/01/2099, mode merci puis offre après un OUI"
    && journal[1].avant.messageMerci === 'Merci, ici AHITCHÉ.' && journal[1].apres.messageMerci === MERCI, 'journal avant / après (texte du merci retrouvable)', journal);
});

test('D. Merci, puis OUI, puis offre : un seul de chaque ; durées comptées depuis la personne', async () => {
  let r = await message(cCoord, '22997000001');
  const merci = 'Bonjour Awa, ici Ahitché. Vous avez répondu à notre enquête : merci ! Vous nous aviez signalé : Formule : Confort ; En plus : Riz local, Sucre, Sel ; Souhaité : Lait en poudre. Voulez-vous recevoir nos offres ? Répondez OUI.' + STOP;
  verif(r.statut === 200 && r.json.type === 'merci' && r.json.texte === merci, 'd’abord le merci, besoins remplis, ligne STOP', r.json);
  // Numéro saisi sur 8 chiffres : le lien part vers sa forme à 10 chiffres (« 01 » devant, plan de novembre 2024)
  verif(r.json.lien === `https://wa.me/2290197000001?text=${encodeURIComponent(merci)}`, 'lien wa.me', r.json.lien);
  r = await message(cAdmin, '22997000013');
  verif(r.statut === 200 && r.json.texte.startsWith('Bonjour, ici Ahitché.') && r.json.texte.endsWith(STOP), 'prénom vide : « Bonjour, »', r.json);
  r = await message(cAdmin, '22997000014');
  verif(r.statut === 200 && r.json.texte === 'Bonjour Yao, ici Ahitché. Vous avez répondu à notre enquête : merci ! Voulez-vous recevoir nos offres ? Répondez OUI.' + STOP,
    'besoins vides : la phrase qui les cite est retirée', r.json);

  for (const corps of [{}, { type: 'sms' }, { type: ['merci'] }]) {
    r = await ctx.appel(cCoord, 'POST', await chemin('22997000001', '/contacte'), corps);
    verif(r.statut === 400 && r.json.message === 'Indiquez le message envoyé : merci ou offre.', `type invalide ${JSON.stringify(corps)}`, r);
  }
  verif((await ctx.appel(cCoord, 'POST', `${API}/prospects/abc/contacte`, { type: 'merci' })).statut === 404, 'identifiant invalide : 404');
  r = await contacte(cCoord, '22997000001', 'offre');
  verif(r.statut === 409 && r.json.message === "L'offre part seulement après un OUI noté (« A répondu OUI »).", 'offre avant le OUI : 409', r);
  r = await statut(cCoord, '22997000001', 'interesse');
  verif(r.statut === 409 && r.json.message === "Le OUI se note seulement après l'envoi du merci.", 'OUI avant le merci : 409', r);

  const avant = await prospect('22997000001');
  r = await contacte(cCoord, '22997000001', 'merci');
  verif(r.statut === 200 && r.json.statut === 'contacte' && r.json.contacteLe && r.json.messagesEnvoyes.length === 1 && r.json.messagesEnvoyes[0].type === 'merci', 'merci envoyé', r);
  let awa = await prospect('22997000001');
  verif(String(awa.messagesEnvoyes[0].par) === String(ctx.comptes.coordinateur._id), 'membre de l’équipe gardé');
  verif(awa.supprimerLe.getTime() === avant.supprimerLe.getTime() && awa.derniereActionLe === null, 'un envoi de l’équipe ne prolonge rien', awa);
  const merciDeja = "Le merci est déjà parti : un seul par participant. L'offre attend un OUI noté ; sans réponse, on ne relance pas.";
  r = await contacte(cCoord, '22997000001', 'merci');
  verif(r.statut === 409 && r.json.message === merciDeja, 'second merci : 409', r);
  r = await message(cCoord, '22997000001');
  verif(r.statut === 409 && r.json.message === merciDeja, 'pas de relance sans OUI', r);

  for (const s of ['contacte', 'refus', 'perdu', undefined]) {
    r = await statut(cCoord, '22997000001', s);
    verif(r.statut === 400 && r.json.message === 'Statut invalide : intéressé, client ou à contacter.', `statut ${s}`, r);
  }
  r = await statut(cCoord, '22997000001', 'interesse');
  awa = await prospect('22997000001');
  verif(r.statut === 200 && r.json.statut === 'interesse' && awa.interesseLe && awa.besoins === ''
    && awa.derniereActionLe.getTime() === awa.interesseLe.getTime() && awa.supprimerLe.getTime() === awa.interesseLe.getTime() + UN_AN, 'OUI : besoins vidés, effacement un an après le OUI', awa);
  verif(String(awa.interessePar) === String(ctx.comptes.coordinateur._id), 'OUI : membre de l’équipe qui l’a noté gardé (preuve)', awa);
  await new Promise((ok) => setTimeout(ok, 20));
  await statut(cCoord, '22997000001', 'interesse');
  verif((await prospect('22997000001')).supprimerLe.getTime() === awa.supprimerLe.getTime(), 'un second clic ne prolonge pas');

  r = await message(cCoord, '22997000001');
  const offre = "Bonjour Awa, voici l'offre d'Ahitché : -10 % sur le prix affiché d'un pack, jusqu'au 31/01/2099 inclus. Conditions : une seule fois par numéro." + STOP;
  verif(r.statut === 200 && r.json.type === 'offre' && r.json.texte === offre, 'offre après le OUI', r.json);
  r = await contacte(cCoord, '22997000001', 'offre');
  verif(r.statut === 200 && r.json.messagesEnvoyes.length === 2, 'offre envoyée', r);
  const offreDeja = "L'offre a déjà été envoyée à ce participant : une seule fois par numéro.";
  for (const r2 of [await message(cCoord, '22997000001'), await contacte(cCoord, '22997000001', 'offre')]) {
    verif(r2.statut === 409 && r2.json.message === offreDeja, 'une seule offre', r2);
  }

  r = await statut(cCoord, '22997000001', 'client');
  awa = await prospect('22997000001');
  verif(r.statut === 200 && awa.statut === 'client' && awa.clientLe && awa.derniereActionLe.getTime() === awa.clientLe.getTime()
    && awa.supprimerLe.getTime() === awa.clientLe.getTime() + UN_AN, 'A commandé : effacement un an après la commande', awa);
  r = await message(cCoord, '22997000001');
  verif(r.statut === 409 && r.json.message === 'Ce participant a déjà commandé : il ne reçoit plus de message de prospection.', 'client : plus de message', r);
  r = await statut(cCoord, '22997000001', 'a_contacter');
  awa = await prospect('22997000001');
  verif(r.statut === 200 && awa.statut === 'a_contacter' && !awa.interesseLe && !awa.interessePar && !awa.clientLe && awa.derniereActionLe === null
    && awa.supprimerLe.getTime() === awa.enqueteLe.getTime() + UN_AN && awa.messagesEnvoyes.length === 2, 'correction : de nouveau un an après l’enquête, messages gardés', awa);
  r = await message(cCoord, '22997000001');
  verif(r.statut === 409 && r.json.message === offreDeja, 'remis à contacter après l’offre : plus aucun message', r);
});

test('E. Sources et import : accord aux offres, date de collecte, simulation sans écriture, motifs, puis écriture', async () => {
  let r = await ctx.appel(cCoord, 'GET', `${API}/sources`);
  const enquete = r.json.sources.find(s => s.type === 'enquete_site');
  verif(r.statut === 200 && r.json.sources.length === 1 && enquete.collecteLe === null && enquete.accordOffres === false, 'sources : l’enquête', r.json);
  const accord = "J'accepte de recevoir les offres d'Ahitché sur WhatsApp";
  const base = { nom: 'Salon', texteAccord: accord, accordOffres: true, collecteLe: jourCotonou(-10) };
  for (const [libelle, corps, attendu] of [
    ['sans accord', { ...base, texteAccord: undefined }, "Texte de l'accord : de 1 à 500 caractères."],
    ['accord vide', { ...base, texteAccord: '  ' }, "Texte de l'accord : de 1 à 500 caractères."],
    ['accord trop long', { ...base, texteAccord: 'a'.repeat(501) }, "Texte de l'accord : de 1 à 500 caractères."],
    ['sans nom', { ...base, nom: undefined }, 'Nom de la source : de 1 à 80 caractères.'],
    ['nom trop long', { ...base, nom: 'a'.repeat(81) }, 'Nom de la source : de 1 à 80 caractères.'],
    ['accord aux offres manquant', { ...base, accordOffres: undefined }, "Indiquez si l'accord couvre aussi les offres (accordOffres : true ou false)."],
    ['accord aux offres en texte', { ...base, accordOffres: 'oui' }, "Indiquez si l'accord couvre aussi les offres (accordOffres : true ou false)."],
    ['sans date de collecte', { ...base, collecteLe: undefined }, 'Date de collecte : date au format AAAA-MM-JJ attendue.'],
    ['date inexistante', { ...base, collecteLe: '2026-13-01' }, 'Date de collecte : date au format AAAA-MM-JJ attendue.'],
    ['date future', { ...base, collecteLe: jourCotonou(1) }, "Date de collecte : aujourd'hui au plus tard."],
  ]) {
    r = await ctx.appel(cAdmin, 'POST', `${API}/sources`, corps);
    verif(r.statut === 400 && r.json.message === attendu, libelle, r);
  }
  r = await ctx.appel(cAdmin, 'POST', `${API}/sources`, { ...base, nom: ' Salon ', type: 'enquete_site' });
  verif(r.statut === 201 && JSON.stringify({ ...r.json.source, _id: 0 }) === JSON.stringify({ _id: 0, nom: 'Salon', type: 'import', texteAccord: accord, accordOffres: true, collecteLe: jourCotonou(-10) }), 'source créée (type import imposé)', r);
  S.salon = r.json.source._id;
  r = await ctx.appel(cAdmin, 'POST', `${API}/sources`, { ...base, nom: 'Liste de quartier', texteAccord: "J'accepte qu'Ahitché me recontacte", accordOffres: false, collecteLe: jourCotonou(-30) });
  verif(r.statut === 201 && r.json.source.accordOffres === false, 'source sans accord aux offres', r);
  S.quartier = r.json.source._id;
  r = await ctx.appel(cAdmin, 'POST', `${API}/sources`, { ...base, nom: 'Vieille liste', collecteLe: jourCotonou(-400) });
  S.vieille = r.json.source._id;
  for (const nom of ['Salon', 'Enquête du site']) {
    r = await ctx.appel(cAdmin, 'POST', `${API}/sources`, { ...base, nom });
    verif(r.statut === 409 && r.json.message === 'Une source porte déjà ce nom.', `nom pris : ${nom}`, r);
  }
  r = await ctx.appel(cAdmin, 'PUT', `${API}/sources/${enquete._id}`, { ...base, nom: 'Autre' });
  verif(r.statut === 403 && r.json.message === 'La source « Enquête du site » ne se modifie pas.', 'enquête intouchable', r);
  verif((await ctx.appel(cAdmin, 'PUT', `${API}/sources/abc`, base)).statut === 404, 'source inconnue : 404');

  const ligne = { prenom: 'Mariam', telephone: '97 00 00 20', besoins: 'Riz, huile' };
  for (const [libelle, corps, attendu] of [
    ['appliquer manquant', { source: S.salon, lignes: [ligne] }, 'Indiquez appliquer : false pour la simulation, true pour importer.'],
    ['appliquer en texte', { source: S.salon, lignes: [ligne], appliquer: 'true' }, 'Indiquez appliquer : false pour la simulation, true pour importer.'],
    ['aucune ligne', { source: S.salon, lignes: [], appliquer: false }, 'Collez de 1 à 500 lignes.'],
    ['501 lignes', { source: S.salon, lignes: Array(501).fill(ligne), appliquer: false }, 'Collez de 1 à 500 lignes.'],
    ['lignes en texte', { source: S.salon, lignes: 'Mariam;97000020', appliquer: false }, 'Collez de 1 à 500 lignes.'],
    ['sans source', { lignes: [ligne], appliquer: false }, "Choisissez la source de la liste, avec le texte de l'accord donné par les participants."],
    ['source inconnue', { source: new mongoose.Types.ObjectId().toString(), lignes: [ligne], appliquer: false }, "Choisissez la source de la liste, avec le texte de l'accord donné par les participants."],
    ['source objet', { source: { $ne: null }, lignes: [ligne], appliquer: false }, "Choisissez la source de la liste, avec le texte de l'accord donné par les participants."],
    ['source enquête', { source: enquete._id, lignes: [ligne], appliquer: false }, "L'enquête du site se met à jour par son bouton, pas par un import."],
    ['liste de plus d’un an', { source: S.vieille, lignes: [ligne], appliquer: false }, "Cette liste a été collectée il y a plus d'un an : elle ne s'importe plus."],
  ]) {
    r = await ctx.appel(cAdmin, 'POST', `${API}/import`, corps);
    verif(r.statut === 400 && r.json.message === attendu, libelle, r);
  }

  const lignes = [
    ligne,
    { prenom: 'Mariam bis', telephone: '+22997000020' },
    { prenom: 'Awa', telephone: '22997000001' },
    { telephone: '97000015' },
    { telephone: '+229 97 00 00 10' },
    { prenom: 'Erreur', telephone: '12345' },
    { prenom: 'a'.repeat(51), telephone: '97000021' },
    { prenom: { $ne: 1 }, telephone: '97000022' },
    { prenom: ' ', telephone: '0197000023', besoins: '' },
    { besoins: 'b'.repeat(301), telephone: '97000024' },
    // Mêmes numéros écrits sur 10 chiffres (« 01 » devant) : Mariam (ligne 1), le participant sans prénom de l'enquête
    // (« 22997000013 »), le compte désinscrit (« 97000011 »)
    { telephone: '01 97 00 00 20' },
    { telephone: '01 97 00 00 13' },
    { telephone: '01 97 00 00 11' },
  ];
  const attendu = {
    nouveaux: 2, doublons: 4, exclus: 3,
    invalides: [
      { ligne: 2, motif: 'Doublon dans le collage' }, { ligne: 3, motif: 'Déjà présent' }, { ligne: 4, motif: 'Opposé (STOP)' },
      { ligne: 5, motif: 'Compte qui a refusé les offres' }, { ligne: 6, motif: 'Numéro invalide' },
      { ligne: 7, motif: 'Prénom : 50 caractères au plus' }, { ligne: 8, motif: 'Ligne illisible' },
      { ligne: 10, motif: 'Besoins : 300 caractères au plus' }, { ligne: 11, motif: 'Doublon dans le collage' },
      { ligne: 12, motif: 'Déjà présent' }, { ligne: 13, motif: 'Compte qui a refusé les offres' },
    ],
  };
  const avant = { prospects: await Prospect.countDocuments(), journal: await AuditLog.countDocuments() };
  r = await importer(lignes, S.salon, false);
  verif(r.statut === 200 && JSON.stringify(r.json) === JSON.stringify(attendu), 'simulation', r.json);
  verif(await Prospect.countDocuments() === avant.prospects && await AuditLog.countDocuments() === avant.journal, 'simulation : rien écrit, rien journalisé');

  r = await importer(lignes, S.salon);
  verif(r.statut === 200 && JSON.stringify(r.json) === JSON.stringify(attendu), 'import : même réponse', r.json);
  verif(await Prospect.countDocuments() === avant.prospects + 2, '2 participants créés');
  const mariam = await prospect('22997000020');
  verif(mariam.prenom === 'Mariam' && mariam.besoins === 'Riz, huile' && String(mariam.source) === S.salon && mariam.statut === 'a_contacter'
    && mariam.enqueteLe.toISOString().slice(0, 10) === jourCotonou(-10) && mariam.supprimerLe.getTime() === mariam.enqueteLe.getTime() + UN_AN
    && mariam.derniereActionLe === null, 'Mariam : effacement un an après la collecte', mariam);
  verif((await prospect('2290197000023')).prenom === '', 'prénom vide');
  const journal = await AuditLog.findOne({ action: 'Import', entiteId: S.salon }).lean();
  verif(journal?.resume === 'Import de participants : 2 créés, 4 doublons, 3 exclus, 4 lignes invalides', 'journal : les nombres', journal);
  r = await importer([ligne], S.salon);
  verif(r.statut === 200 && r.json.nouveaux === 0 && r.json.doublons === 1 && r.json.invalides[0].motif === 'Déjà présent', 'réimport : déjà présent', r.json);

  r = await importer([{ prenom: 'Fanta', telephone: '97000025', besoins: 'Poisson' }], S.quartier);
  verif(r.statut === 200 && r.json.nouveaux === 1, 'Fanta importée (liste de quartier)', r.json);
  r = await ctx.appel(cAdmin, 'PUT', `${API}/sources/${S.quartier}`, { nom: 'Liste de quartier', texteAccord: "J'accepte qu'Ahitché me recontacte", accordOffres: false, collecteLe: jourCotonou(-40) });
  const fanta = await prospect('22997000025');
  verif(r.statut === 200 && r.json.source.collecteLe === jourCotonou(-40) && fanta.enqueteLe.toISOString().slice(0, 10) === jourCotonou(-40)
    && fanta.supprimerLe.getTime() === fanta.enqueteLe.getTime() + UN_AN, 'nouvelle date de collecte : effacement déplacé', fanta);
  verif(await AuditLog.exists({ entite: 'Source de prospection', action: 'Modification', entiteId: S.quartier }), 'modification journalisée');
});

test('F. Garde-fou de l’offre : mode direct seulement pour une source dont l’accord couvre les offres', async () => {
  let r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, { ...OFFRE, mode: 'direct', avantage: { type: 'montant', valeur: 2000 } });
  verif(r.statut === 200 && r.json.offre.mode === 'direct', 'mode direct', r);
  r = await message(cCoord, '22997000020');
  verif(r.statut === 200 && r.json.type === 'offre' && r.json.texte === "Bonjour Mariam, voici l'offre d'Ahitché : -2 000 F sur le prix affiché d'un pack, jusqu'au 31/01/2099 inclus. Conditions : une seule fois par numéro." + STOP,
    'source avec accord aux offres : l’offre directe, « -2 000 F »', r.json);
  for (const telephone of ['22997000025', '22997000014']) {
    r = await message(cCoord, telephone);
    verif(r.statut === 200 && r.json.type === 'merci', `source sans accord aux offres (${telephone === '22997000014' ? 'enquête' : 'quartier'}) : le merci`, r.json);
  }
  r = await contacte(cCoord, '22997000025', 'offre');
  verif(r.statut === 409 && r.json.message === "L'offre part seulement après un OUI noté (« A répondu OUI »).", 'offre refusée sans OUI', r);
  r = await contacte(cCoord, '22997000020', 'offre');
  verif(r.statut === 200 && r.json.statut === 'contacte', 'offre directe envoyée', r);
  r = await statut(cCoord, '22997000020', 'interesse');
  verif(r.statut === 409, 'pas de OUI sans merci, même en direct', r);
  r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, OFFRE);
  verif(r.statut === 200 && r.json.offre.mode === 'merci_puis_oui', 'retour au mode par défaut', r);
  const offreDeja = "L'offre a déjà été envoyée à ce participant : une seule fois par numéro.";
  for (const r2 of [await message(cCoord, '22997000020'), await contacte(cCoord, '22997000020', 'merci')]) {
    verif(r2.statut === 409 && r2.json.message === offreDeja, 'retour au mode par défaut : pas de merci après l’offre', r2);
  }
});

test('G. Offre terminée après sa date de fin (heure de Cotonou)', async () => {
  await OffreProspection.updateOne({ cle: 'courante' }, { $set: { dateFin: new Date(`${jourCotonou(-1)}T00:00:00Z`) } });
  for (const telephone of ['22997000014', '2290197000012']) {
    const r = await message(cCoord, telephone);
    verif(r.statut === 409 && r.json.message === "L'offre est terminée : changez la date de fin.", 'offre terminée : 409', r);
  }
  let r = await ctx.appel(cCoord, 'GET', `${API}/resume`);
  verif(r.json.offre.active === false && r.json.offre.dateFin === jourCotonou(-1), 'résumé : offre inactive', r.json.offre);
  r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, OFFRE);
  verif(r.statut === 200 && r.json.offre.active === true, 'nouvelle date de fin', r);
});

test('H. Exclusion relue avant chaque message (compte désinscrit au même numéro), rien n’en est gardé', async () => {
  await User.create({ username: 'Cliente désinscrite', email: 'desinscrite2@client.local', password: 'x', role: 'user', telephone: '97 00 00 25', desinscritMessagesLe: new Date() });
  const avant = await prospect('22997000025');
  const r = await message(cCoord, '22997000025');
  verif(r.statut === 409 && r.json.message === "Ce numéro est celui d'un compte client qui a refusé les offres ou s'est désinscrit des messages : on ne lui écrit pas.", 'exclu : 409', r);
  verif(JSON.stringify(await prospect('22997000025')) === JSON.stringify(avant), 'participant inchangé');
});

test('I. STOP, NON ou « ce n’est pas moi » : opposition, participant supprimé, enquête anonymisée ; jamais recréé', async () => {
  const id = await idDe('22997000014');
  let r = await ctx.appel(cCoord, 'POST', `${API}/prospects/${id}/refus`);
  verif(r.statut === 200 && r.json.ok === true, 'refus enregistré', r);
  verif(!(await prospect('22997000014')), 'participant supprimé');
  const opposition = await OppositionProspection.findOne({ telephone: '22997000014' }).lean();
  verif(opposition && Date.now() - opposition.le.getTime() < 60000, 'numéro et date dans l’opposition', opposition);
  const reponse = await ReponseEnquete.findOne({ noteGlobale: 4, createdAt: { $lt: ilYa(15.9), $gt: ilYa(16.1) }, contact: { $exists: false } }).lean();
  // Ses deux réponses (numéro sur 8 et sur 10 chiffres) perdent leur contact
  verif(reponse && await ReponseEnquete.countDocuments({ 'contact.prenom': 'Yao' }) === 0 && await ReponseEnquete.countDocuments() === 11, 'réponses gardées, sans téléphone ni prénom', reponse);
  verif(await AuditLog.exists({ entiteId: id, resume: "Refus (STOP, NON ou mauvais numéro) : numéro ajouté à l'opposition, participant supprimé, contact retiré de 2 réponses à l'enquête" }), 'journalisé');
  r = await ctx.appel(cCoord, 'POST', `${API}/prospects/${id}/refus`);
  verif(r.statut === 404, 'deuxième refus : 404', r);

  // Il répond de nouveau à l'enquête (numéro sur 10 chiffres), puis son numéro arrive dans des listes importées
  await ReponseEnquete.collection.insertOne({ noteGlobale: 5, produitsPlus: [], produitsMoins: [], detail: [], contact: { prenom: 'Yao', telephone: '2290197000014', accordRecontact: true }, createdAt: ilYa(1) });
  r = await ctx.appel(cCoord, 'POST', `${API}/synchroniser`);
  verif(r.statut === 200 && r.json.crees === 0 && r.json.exclus === 4, 'mise à jour : exclu', r);
  for (const telephone of ['97 00 00 14', '01 97 00 00 14']) {
    r = await importer([{ prenom: 'Yao', telephone }], S.salon);
    verif(r.statut === 200 && r.json.nouveaux === 0 && r.json.exclus === 1 && r.json.invalides[0].motif === 'Opposé (STOP)', `import (${telephone}) : exclu`, r.json);
  }
  verif(!(await prospect('22997000014')) && !(await prospect('2290197000014')), 'jamais recréé');
});

test('J. Effacement à la demande (admin) : enquête anonymisée ; un numéro importé entre dans l’opposition', async () => {
  const koffi = await idDe('22997000013');
  let r = await ctx.appel(cAdmin, 'DELETE', `${API}/prospects/${koffi}`);
  verif(r.statut === 204, 'supprimé : 204', r);
  verif(!(await prospect('22997000013')) && !(await OppositionProspection.exists({ telephone: '22997000013' })), 'enquête : sans opposition');
  verif(await ReponseEnquete.countDocuments({ 'contact.telephone': '22997000013' }) === 0 && await ReponseEnquete.countDocuments({ produitSouhaite: 'Gari' }) === 1, 'réponse gardée, sans contact');
  verif(await AuditLog.exists({ entiteId: koffi, resume: "Participant supprimé (effacement demandé), contact retiré de 1 réponse à l'enquête" }), 'journalisé');
  r = await ctx.appel(cAdmin, 'POST', `${API}/synchroniser`);
  verif(r.statut === 200 && r.json.crees === 0 && !(await prospect('22997000013')), 'pas recréé par la mise à jour', r);
  verif((await ctx.appel(cAdmin, 'DELETE', `${API}/prospects/${koffi}`)).statut === 404, 'deuxième suppression : 404');

  const mariam = await idDe('22997000020');
  r = await ctx.appel(cAdmin, 'DELETE', `${API}/prospects/${mariam}`);
  verif(r.statut === 204 && await OppositionProspection.exists({ telephone: '22997000020' }), 'import : numéro dans l’opposition', r);
  verif(await AuditLog.exists({ entiteId: mariam, resume: "Participant supprimé (effacement demandé), numéro ajouté à l'opposition" }), 'journalisé');
  r = await importer([{ prenom: 'Mariam', telephone: '+229 97 00 00 20' }], S.salon);
  verif(r.statut === 200 && r.json.nouveaux === 0 && r.json.invalides[0].motif === 'Opposé (STOP)', 'nouvel import : pas recréé', r.json);
});

test('K. Messages groupés : un numéro de la liste d’opposition sort de la file WhatsApp', async () => {
  await OppositionProspection.create({ telephone: '22997000030' }); // Compte « mg » : numéro saisi « 97 00 00 30 »
  let r = await ctx.appel(cCoord, 'POST', '/api/admin/messages', { type: 'information', canaux: ['whatsapp'], texte: 'Bonjour {prenom}', destinataires: [String(C.mg._id), String(C.mg2._id)] });
  const etat = (json) => Object.fromEntries(json.destinataires.map(d => [d.username, d.whatsapp]));
  verif(r.statut === 201 && JSON.stringify(etat(r.json)) === JSON.stringify({ 'Client mg': null, 'Client mg2': 'a_faire' }), 'à l’envoi : pas de lien vers un numéro opposé', r.json);
  verif((await EnvoiGroupe.findById(r.json._id).lean()).destinataires[0].whatsapp === null, 'enregistré hors de la file');
  await OppositionProspection.create({ telephone: '2290197000031' }); // STOP reçu après l'envoi, numéro noté sur 10 chiffres (compte : « 97000031 »)
  r = await ctx.appel(cCoord, 'GET', `/api/admin/messages/${r.json._id}`);
  verif(r.statut === 200 && JSON.stringify(etat(r.json)) === JSON.stringify({ 'Client mg': null, 'Client mg2': null }), 'après un STOP : le lien disparaît de la file', r.json);
});

test('L. Liste filtrée et résumé, sans « déjà client » ni commandes par participant', async () => {
  let r = await ctx.appel(cCoord, 'GET', `${API}/prospects`);
  verif(r.statut === 200 && r.json.total === 4 && r.json.page === 1 && r.json.parPage === 50, '4 participants', r.json);
  const champs = Object.keys(r.json.prospects[0]).sort().join();
  verif(champs === '_id,accordOffresLe,besoins,clientLe,contacteLe,createdAt,derniereActionLe,enqueteLe,interesseLe,messagesEnvoyes,prenom,source,statut,supprimerLe,telephone', 'champs', champs);
  verif(r.json.prospects.map(p => p.telephone).sort().join() === '2290197000012,2290197000023,22997000001,22997000025', 'numéros', r.json.prospects.map(p => p.telephone));
  const fanta = r.json.prospects.find(p => p.telephone === '22997000025');
  verif(JSON.stringify(fanta.source) === JSON.stringify({ _id: S.quartier, nom: 'Liste de quartier', type: 'import', accordOffres: false }), 'source avec son accord aux offres', fanta.source);
  for (const [requete, attendu] of [
    ['statut=a_contacter', ['2290197000012', '2290197000023', '22997000001', '22997000025']],
    [`source=${S.salon}`, ['2290197000023']],
    ['q=fan', ['22997000025']],
    ['q=97%2000%2000%2025', ['22997000025']],
    ['q=%2B229%2097000025', ['22997000025']],
    ['q=.*', []],
    ['statut=contacte', []],
  ]) {
    r = await ctx.appel(cCoord, 'GET', `${API}/prospects?${requete}`);
    verif(r.statut === 200 && r.json.prospects.map(p => p.telephone).sort().join() === attendu.join() && r.json.total === attendu.length, requete, r.json);
  }
  for (const [requete, attendu] of [['statut=perdu', 'Statut inconnu.'], ['source=abc', 'Source inconnue.'], ['statut=a&statut=b', 'Filtre invalide.']]) {
    r = await ctx.appel(cCoord, 'GET', `${API}/prospects?${requete}`);
    verif(r.statut === 400 && r.json.message === attendu, requete, r);
  }

  const commande = (n, statutCommande, remise, extra = {}) => ({
    userId: C.koffi._id, reference: `CMD-2${n}`, formule: 'AHI confort', formuleSlug: 'ahi-confort', total: 1, statut: statutCommande, deletedAt: null, remise, ...extra
  });
  await Order.collection.insertMany([
    commande(1, 'Confirmée', { montant: 1000, motif: 'Offre enquête', statut: 'Validée' }),
    commande(2, 'Livrée', { montant: 1000, motif: ' offre enquete (salon)', statut: 'Validée' }),
    commande(3, 'Annulée', { montant: 1000, motif: 'Offre enquête', statut: 'Validée' }),
    commande(4, 'Confirmée', { montant: 1000, motif: 'Offre enquête', statut: 'À valider' }),
    commande(5, 'Confirmée', { montant: 1000, motif: 'Geste commercial', statut: 'Validée' }),
    commande(6, 'Confirmée', { montant: 1000, motif: 'Offre enquête', statut: 'Validée' }, { deletedAt: new Date() }),
  ]);
  r = await ctx.appel(cCoord, 'GET', `${API}/resume`);
  verif(r.statut === 200 && JSON.stringify(r.json) === JSON.stringify({
    parStatut: { a_contacter: 4, contacte: 0, interesse: 0, client: 0, refus: 5 }, // refus : 5 numéros dans l'opposition
    commandesOffreEnquete: 2, offre: { active: true, dateFin: '2099-01-31' },
  }), 'résumé', r.json);
});

test('M. Journal : des nombres et des identifiants, jamais de numéro ni de prénom', async () => {
  const journal = await AuditLog.find().lean();
  const texte = JSON.stringify(journal);
  for (const entite of ['Prospection', 'Offre de prospection', 'Source de prospection', 'Participant (prospection)']) {
    verif(journal.some(e => e.entite === entite), `entrée « ${entite} »`);
  }
  for (const interdit of ['97000001', '97000010', '97000011', '97000012', '97000013', '97000014', '97000015', '97000020', '97000023', '97000025', 'Awa', 'Yao', 'Mariam', 'Fanta', 'Ancienne']) {
    verif(!texte.includes(interdit), `journal sans « ${interdit} »`);
  }
});

test('N. Accord aux offres de l’enquête : recopié, offre d’emblée en mode direct seulement ; un STOP l’efface pour de bon', async () => {
  // Réponses envoyées par la page /enquete : la date de l'accord est fixée par le serveur
  const repondre = async (contact) => {
    const r = await fetch(`${ctx.api}/api/public/enquete`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': '10.7.0.1' }, body: JSON.stringify({ noteGlobale: 5, contact }),
    });
    verif(r.status === 201, `réponse de ${contact.prenom}`, r.status);
  };
  const avecOffres = (prenom, telephone) => ({ prenom, telephone, accordRecontact: true, accordOffres: true });
  const OUI_ATTENDU = "L'offre part seulement après un OUI noté (« A répondu OUI »).";
  await repondre(avecOffres('Rose', '97 00 00 40'));
  await repondre({ prenom: 'Bintou', telephone: '97000041', accordRecontact: true });
  await repondre(avecOffres('Nadia', '01 97 00 00 42'));
  // Participante déjà présente, sans accord (2290197000012) : elle répond de nouveau, numéro sur 8 chiffres, avec la case
  await repondre(avecOffres('Déjà cliente', '97000012'));

  let r = await ctx.appel(cCoord, 'POST', `${API}/synchroniser`);
  verif(r.statut === 200 && r.json.crees === 3, '3 participants créés (Rose, Bintou, Nadia)', r);
  const reponseRose = await ReponseEnquete.findOne({ 'contact.prenom': 'Rose' }).lean();
  const rose = await prospect('22997000040');
  verif(rose.accordOffresLe?.getTime() === reponseRose.contact.accordOffresLe.getTime(), 'accord recopié avec sa date', { rose, reponseRose });
  verif(rose.supprimerLe.getTime() === rose.enqueteLe.getTime() + UN_AN && rose.derniereActionLe === null, 'l’accord ne prolonge rien', rose);
  verif((await prospect('22997000041')).accordOffresLe === null, 'sans la seconde case : pas d’accord');
  verif((await prospect('2290197000012')).accordOffresLe instanceof Date, 'participante déjà présente : accord recopié (même numéro sur 8 chiffres)');
  verif(await AuditLog.exists({ entite: 'Prospection', action: 'Import', resume: /, accord aux offres recopié pour 3 participants$/ }), 'journal : le nombre d’accords recopiés');
  r = await ctx.appel(cCoord, 'GET', `${API}/prospects?q=rose`);
  verif(r.statut === 200 && r.json.prospects.length === 1 && r.json.prospects[0].accordOffresLe === rose.accordOffresLe.toISOString(), 'liste : date de l’accord (badge)', r.json);

  // Mode direct : l'offre d'emblée pour qui a accepté les offres (source « Enquête du site », sans accord aux offres)
  r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, { ...OFFRE, mode: 'direct' });
  verif(r.statut === 200 && r.json.offre.mode === 'direct', 'mode direct', r);
  r = await message(cCoord, '22997000040');
  verif(r.statut === 200 && r.json.type === 'offre' && r.json.texte.startsWith("Bonjour Rose, voici l'offre d'Ahitché : -10 %"), 'offres acceptées : l’offre dès le premier message', r.json);
  r = await message(cCoord, '22997000041');
  verif(r.statut === 200 && r.json.type === 'merci', 'sans l’accord : d’abord le merci', r.json);
  r = await contacte(cCoord, '22997000041', 'offre');
  verif(r.statut === 409 && r.json.message === OUI_ATTENDU, 'sans l’accord : offre refusée avant le OUI', r);
  r = await contacte(cCoord, '22997000040', 'offre');
  verif(r.statut === 200 && r.json.statut === 'contacte' && r.json.accordOffresLe, 'offre directe enregistrée', r);
  r = await message(cCoord, '22997000040');
  verif(r.statut === 409 && r.json.message === "L'offre a déjà été envoyée à ce participant : une seule fois par numéro.", 'après l’offre : plus rien', r);

  // Mode par défaut : le merci d'abord, même avec l'accord
  r = await ctx.appel(cAdmin, 'PUT', `${API}/offre`, OFFRE);
  verif(r.statut === 200 && r.json.offre.mode === 'merci_puis_oui', 'retour au mode par défaut', r);
  r = await message(cCoord, '2290197000012');
  verif(r.statut === 200 && r.json.type === 'merci', 'merci puis OUI : le merci, même avec l’accord', r.json);
  r = await contacte(cCoord, '2290197000012', 'offre');
  verif(r.statut === 409 && r.json.message === OUI_ATTENDU, 'merci puis OUI : offre refusée avant le OUI, même avec l’accord', r);

  // STOP : le participant part avec son accord, sa réponse perd son contact ; une nouvelle réponse ne le recrée pas
  verif((await prospect('2290197000042')).accordOffresLe instanceof Date, 'Nadia : accord recopié');
  r = await ctx.appel(cCoord, 'POST', `${API}/prospects/${await idDe('2290197000042')}/refus`);
  verif(r.statut === 200, 'STOP enregistré', r);
  verif(!(await prospect('2290197000042')) && !(await ReponseEnquete.exists({ 'contact.prenom': 'Nadia' }))
    && await ReponseEnquete.countDocuments({ 'contact.telephone': { $in: ['2290197000042', '22997000042'] } }) === 0, 'STOP : participant supprimé, accord retiré de la réponse');
  await repondre(avecOffres('Nadia', '97000042'));
  r = await ctx.appel(cCoord, 'POST', `${API}/synchroniser`);
  verif(r.statut === 200 && r.json.crees === 0 && !(await prospect('2290197000042')) && !(await prospect('22997000042')), 'nouvelle réponse avec la case : accord jamais rendu après un STOP', r);

  // Statut « refus » (jamais donné par l'écran : un refus supprime le participant) : la mise à jour ne lui donne pas l'accord
  await Prospect.updateOne({ telephone: '22997000041' }, { $set: { statut: 'refus' } });
  await repondre(avecOffres('Bintou', '97000041'));
  r = await ctx.appel(cCoord, 'POST', `${API}/synchroniser`);
  verif(r.statut === 200 && (await prospect('22997000041')).accordOffresLe === null, 'statut refus : accord jamais recopié', r);

  const texte = JSON.stringify(await AuditLog.find().lean());
  for (const interdit of ['97000040', '97000041', '97000042', 'Rose', 'Bintou', 'Nadia']) verif(!texte.includes(interdit), `journal sans « ${interdit} »`);
});
