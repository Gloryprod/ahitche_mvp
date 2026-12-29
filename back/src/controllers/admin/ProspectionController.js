const mongoose = require('mongoose');
const {
  SourceProspection, Prospect, OppositionProspection, OffreProspection,
  STATUTS_PROSPECT, TYPES_MESSAGE, MODES_OFFRE, TYPES_AVANTAGE
} = require('../../models/prospection');
const { ReponseEnquete } = require('../../models/reponseEnquete');
const Order = require('../../models/order');
const { journaliser } = require('../../services/journalService');
const { jourCotonou } = require('../../services/contenuSiteService');
const {
  VARIABLES, INTERDITES, MOTIFS_EXCLUSION, REFUS, echeance, sourceEnquete, besoinsEnquete, formesNumero, etatNumeros, variablesInconnues, jourDe,
  offreActive, formaterAvantage, formaterJour, construireMessage, lienWhatsApp, refusEnregistrement, prochainMessage
} = require('../../services/prospectionService');
const { echapperRegex, normaliserTelephone } = require('../../utils/texte');
const { lireDate } = require('../../utils/dates');

// Prospection des participants aux enquêtes (section « prospection » : lecture et écriture admin et coordinateur).
// Réservé à l'admin, contrôlé ici : régler l'offre, créer ou modifier une source, importer une liste, supprimer un
// participant. Contrat : docs-internes/prospection/CONTRAT.md, corrigé par l'avis de conformité du 27/12/2026
// (aucun lien avec les comptes clients, offre après un OUI ou, en mode direct, d'emblée pour qui a accepté les offres,
// durées comptées depuis l'enquête ou la personne).
// Ni numéro ni prénom dans le journal : des nombres et des identifiants seulement.

const PAR_PAGE = 50;
const STATUTS_MODIFIABLES = ['interesse', 'client', 'a_contacter']; // « contacte » : POST …/contacte ; STOP : POST …/refus
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const CLE_OFFRE = { cle: 'courante' };
// Résultat mesuré sans rapprochement : commandes dont la remise validée porte le motif « Offre enquête »
const MOTIF_OFFRE = /^\s*offre enqu[êe]te/i;

class ErreurSaisie extends Error {}
const refuser = (message) => { throw new ErreurSaisie(message); };
const idValide = (valeur) => typeof valeur === 'string' && mongoose.isObjectIdOrHexString(valeur);
const objet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const nb = (n, mot, pluriel = `${mot}s`) => `${n} ${n > 1 ? pluriel : mot}`;

// Texte saisi : espaces retirés aux extrémités, longueur contrôlée (absent = vide)
function texte(v, max, libelle, min = 0) {
  if (v === undefined || v === null) return min ? refuser(`${libelle} : de ${min} à ${max} caractères.`) : '';
  if (typeof v !== 'string') refuser(`${libelle} : texte attendu.`);
  const t = v.trim();
  if (t.length < min || t.length > max) refuser(min ? `${libelle} : de ${min} à ${max} caractères.` : `${libelle} : ${max} caractères au plus.`);
  return t;
}

// Jour « AAAA-MM-JJ » existant au calendrier -> Date à 0 h UTC
function jour(v, libelle) {
  const date = typeof v === 'string' && JOUR.test(v) ? lireDate(v) : null;
  return date || refuser(`${libelle} : date au format AAAA-MM-JJ attendue.`);
}

const versSource = (s) => ({
  _id: s._id, nom: s.nom, type: s.type, texteAccord: s.texteAccord, accordOffres: s.accordOffres === true,
  collecteLe: s.collecteLe ? jourDe(s.collecteLe) : null
});
const champsOffre = (o) => ({
  titre: o.titre, avantage: { type: o.avantage.type, valeur: o.avantage.valeur }, dateFin: jourDe(o.dateFin),
  conditions: o.conditions, mode: o.mode, messageOffre: o.messageOffre, messageMerci: o.messageMerci
});
const versOffre = (o) => (o ? { ...champsOffre(o), active: offreActive(o), modifieeLe: o.updatedAt } : null);
const versSuivi = (p) => ({
  _id: p._id, statut: p.statut, contacteLe: p.contacteLe, interesseLe: p.interesseLe, clientLe: p.clientLe,
  derniereActionLe: p.derniereActionLe, supprimerLe: p.supprimerLe, besoins: p.besoins, accordOffresLe: p.accordOffresLe ?? null,
  messagesEnvoyes: p.messagesEnvoyes.map(m => ({ type: m.type, le: m.le }))
});
const versProspect = (p) => ({
  ...versSuivi(p), prenom: p.prenom, telephone: p.telephone, enqueteLe: p.enqueteLe, createdAt: p.createdAt,
  source: p.source ? { _id: p.source._id, nom: p.source.nom, type: p.source.type, accordOffres: p.source.accordOffres === true } : null
});

const trouverProspect = (id) => (idValide(id) ? Prospect.findById(id).populate('source', 'nom type accordOffres').lean() : null);
const opposer = (telephone) => OppositionProspection.updateOne({ telephone }, { $setOnInsert: { le: new Date() } }, { upsert: true });
// Réponses à l'enquête liées ou au même numéro (sous ses deux formes) : contact retiré (téléphone, prénom et accord aux
// offres), la réponse reste (anonyme)
async function anonymiserEnquete(p) {
  const { modifiedCount } = await ReponseEnquete.updateMany(
    { $or: [{ _id: p.reponseEnquete }, { 'contact.telephone': { $in: formesNumero(p.telephone) } }], contact: { $exists: true } },
    { $unset: { contact: 1 } }
  );
  return modifiedCount;
}

// GET /api/admin/prospection/resume
// -> { parStatut: { a_contacter, contacte, interesse, client, refus }, commandesOffreEnquete, offre: { active, dateFin } }
// « refus » : numéros de la liste d'opposition (STOP, NON, « ce n'est pas moi », effacement d'un import), dont le
// participant est supprimé. commandesOffreEnquete : commandes non annulées dont la remise validée a le motif « Offre enquête ».
async function resume(req, res) {
  try {
    const [groupes, oppositions, offre, commandesOffreEnquete] = await Promise.all([
      Prospect.aggregate([{ $group: { _id: '$statut', n: { $sum: 1 } } }]),
      OppositionProspection.countDocuments(),
      OffreProspection.findOne(CLE_OFFRE).lean(),
      Order.countDocuments({ 'remise.statut': 'Validée', 'remise.motif': MOTIF_OFFRE, statut: { $ne: 'Annulée' }, deletedAt: null })
    ]);
    const parStatut = Object.fromEntries(STATUTS_PROSPECT.map(s => [s, 0]));
    for (const g of groupes) parStatut[g._id] = g.n;
    parStatut.refus += oppositions;
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      parStatut, commandesOffreEnquete,
      offre: { active: offreActive(offre), dateFin: offre ? jourDe(offre.dateFin) : null }
    });
  } catch (error) {
    console.error('Erreur resume (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors du chargement du résumé de la prospection.' });
  }
}

// GET /api/admin/prospection/prospects?statut=&source=&q=&page= -> { prospects, total, page, parPage } (50 par page,
// plus anciens d'abord : la file se traite dans l'ordre d'arrivée)
async function listerProspects(req, res) {
  try {
    const { statut, source, q, page: p } = req.query;
    if ([statut, source, q, p].some(v => v !== undefined && typeof v !== 'string')) return res.status(400).json({ message: 'Filtre invalide.' });
    const filtre = {};
    if (statut) {
      if (!STATUTS_PROSPECT.includes(statut)) return res.status(400).json({ message: 'Statut inconnu.' });
      filtre.statut = statut;
    }
    if (source) {
      if (!idValide(source)) return res.status(400).json({ message: 'Source inconnue.' });
      filtre.source = source;
    }
    const recherche = (q || '').trim().slice(0, 60);
    if (recherche) {
      const numero = recherche.replace(/[\s.+()-]/g, '');
      filtre.$or = [
        { prenom: { $regex: echapperRegex(recherche), $options: 'i' } },
        ...(numero ? [{ telephone: { $regex: echapperRegex(numero) } }] : [])
      ];
    }
    const page = Math.min(10000, Math.max(1, parseInt(p, 10) || 1));
    const [total, prospects] = await Promise.all([
      Prospect.countDocuments(filtre),
      Prospect.find(filtre).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * PAR_PAGE).limit(PAR_PAGE)
        .populate('source', 'nom type accordOffres').lean()
    ]);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ prospects: prospects.map(versProspect), total, page, parPage: PAR_PAGE });
  } catch (error) {
    console.error('Erreur listerProspects (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors du chargement des participants.' });
  }
}

// POST /api/admin/prospection/synchroniser -> { crees, deja, exclus } (par numéro) : participants de l'enquête du site
// qui ont coché l'accord et laissé leur numéro ; un par numéro (la réponse la plus récente), exclusions appliquées.
// Effacement prévu un an après la réponse. L'accord aux offres (seconde case) donné dans l'une des réponses du numéro est
// recopié, aussi sur un participant déjà présent ; il ne prolonge rien.
async function synchroniser(req, res) {
  try {
    const [source, reponses] = await Promise.all([
      sourceEnquete(),
      ReponseEnquete.find({ 'contact.accordRecontact': true, 'contact.telephone': { $gt: '' } })
        .sort({ createdAt: -1, _id: -1 }).populate('produitsPlus detail.produit', 'name').lean()
    ]);
    const parNumero = new Map(); // Réponse la plus récente de chaque numéro (sous la première de ses deux formes lue)
    const accordDe = new Map(); // Accord aux offres le plus récent du numéro, quelle que soit la réponse qui le porte
    for (const r of reponses) {
      const lu = normaliserTelephone(r.contact.telephone);
      if (!lu) continue;
      const numero = formesNumero(lu).find(f => parNumero.has(f)) ?? lu;
      if (!parNumero.has(numero)) parNumero.set(numero, r);
      if (r.contact.accordOffresLe && !accordDe.has(numero)) accordDe.set(numero, r.contact.accordOffresLe);
    }
    const numeros = [...parNumero.keys()];
    const [existants, exclusion] = await Promise.all([
      Prospect.find({ telephone: { $in: numeros.flatMap(formesNumero) } }).select('telephone statut accordOffresLe').lean(),
      etatNumeros(numeros)
    ]);
    const deja = new Set(existants.flatMap(x => formesNumero(x.telephone)));
    const nouveaux = [];
    let exclus = 0;
    for (const [numero, r] of parNumero) {
      if (deja.has(numero)) continue;
      if (exclusion(numero)) { exclus++; continue; }
      nouveaux.push({
        prenom: r.contact.prenom || '', telephone: numero, source: source._id, reponseEnquete: r._id,
        besoins: besoinsEnquete(r), enqueteLe: r.createdAt, supprimerLe: echeance(r.createdAt), accordOffresLe: accordDe.get(numero) ?? null
      });
    }
    // Participant déjà présent : l'accord est recopié s'il ne l'a pas, jamais pour un numéro exclu (STOP, compte qui
    // refuse) ni un refus. Seuls le STOP et l'effacement le retirent, avec le participant.
    const accords = existants.flatMap((x) => {
      const numero = formesNumero(x.telephone).find(f => accordDe.has(f));
      return numero && !x.accordOffresLe && x.statut !== 'refus' && !exclusion(numero)
        ? [{ updateOne: { filter: { _id: x._id, accordOffresLe: null, statut: { $ne: 'refus' } }, update: { $set: { accordOffresLe: accordDe.get(numero) } } } }]
        : [];
    });
    if (nouveaux.length) await Prospect.insertMany(nouveaux, { ordered: false });
    const recopies = nouveaux.filter(n => n.accordOffresLe).length + (accords.length ? (await Prospect.bulkWrite(accords)).modifiedCount : 0);
    if (nouveaux.length || recopies) {
      await journaliser(req, {
        action: 'Import', entite: 'Prospection', entiteId: source._id,
        resume: `Mise à jour depuis l'enquête : ${nb(nouveaux.length, 'participant créé', 'participants créés')}, ${nb(existants.length, 'déjà présent', 'déjà présents')}, ${nb(exclus, 'exclu')}${recopies ? `, accord aux offres recopié pour ${nb(recopies, 'participant')}` : ''}`
      });
    }
    return res.status(200).json({ crees: nouveaux.length, deja: existants.length, exclus });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "Des participants viennent d'être ajoutés par une autre requête : recommencez." });
    console.error('Erreur synchroniser (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de la mise à jour depuis l'enquête." });
  }
}

// GET /api/admin/prospection/prospects/:id/message -> { type: 'merci' | 'offre', texte, lien }
// 409 si le numéro est exclu (STOP, compte qui refuse : relu à chaque fois, rien n'est gardé), si le participant a déjà
// commandé, si l'offre manque ou est terminée, si le merci est déjà parti sans OUI noté, ou si l'offre est déjà partie.
async function message(req, res) {
  try {
    const p = await trouverProspect(req.params.id);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const [exclusion, offre] = await Promise.all([etatNumeros([p.telephone]), OffreProspection.findOne(CLE_OFFRE).lean()]);
    const motif = exclusion(p.telephone);
    if (motif) return res.status(409).json({ message: MOTIFS_EXCLUSION[motif] });
    const suite = prochainMessage(p, offre, p.source);
    if (suite.refus) return res.status(409).json({ message: suite.refus });
    const texteMessage = construireMessage(suite.type === 'merci' ? offre.messageMerci : offre.messageOffre, p, offre);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ type: suite.type, texte: texteMessage, lien: lienWhatsApp(p.telephone, texteMessage) });
  } catch (error) {
    console.error('Erreur message (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors de la préparation du message.' });
  }
}

// POST /api/admin/prospection/prospects/:id/contacte { type } : message ouvert dans WhatsApp par l'équipe.
// Un seul merci et une seule offre par participant (409 au second), l'offre après le OUI. « À contacter » devient
// « contacté ». Un envoi de l'équipe ne prolonge jamais le dossier. Sans journal, comme la file des messages groupés.
async function marquerContacte(req, res) {
  try {
    const type = req.body?.type;
    if (!TYPES_MESSAGE.includes(type)) return res.status(400).json({ message: 'Indiquez le message envoyé : merci ou offre.' });
    const p = await trouverProspect(req.params.id);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const offre = type === 'offre' ? await OffreProspection.findOne(CLE_OFFRE).lean() : null;
    const refus = refusEnregistrement(p, type, offre, p.source);
    if (refus) return res.status(409).json({ message: refus });
    const maintenant = new Date();
    // Filtre sur le type : deux enregistrements simultanés du même message n'en gardent qu'un
    const maj = await Prospect.findOneAndUpdate(
      { _id: p._id, 'messagesEnvoyes.type': { $ne: type } },
      {
        $push: { messagesEnvoyes: { type, le: maintenant, par: req.user.id } },
        $set: { contacteLe: p.contacteLe ?? maintenant, ...(p.statut === 'a_contacter' && { statut: 'contacte' }) }
      },
      { returnDocument: 'after', lean: true }
    );
    if (!maj) return res.status(409).json({ message: type === 'merci' ? REFUS.merciDeja : REFUS.offreDeja });
    return res.status(200).json(versSuivi(maj));
  } catch (error) {
    console.error('Erreur marquerContacte (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du message envoyé." });
  }
}

// PATCH /api/admin/prospection/prospects/:id/statut { statut: 'interesse' | 'client' | 'a_contacter' }
// « intéressé » (A répondu OUI, seulement après le merci) et « client » (a commandé) : actions de la personne, le
// dossier est effacé un an après, et les besoins sont vidés. « À contacter » corrige une erreur : OUI et commande
// effacés, effacement de nouveau un an après l'enquête (messages envoyés gardés).
async function changerStatut(req, res) {
  try {
    const statut = req.body?.statut;
    if (!STATUTS_MODIFIABLES.includes(statut)) return res.status(400).json({ message: 'Statut invalide : intéressé, client ou à contacter.' });
    const p = idValide(req.params.id) ? await Prospect.findById(req.params.id) : null;
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const maintenant = new Date();
    if (statut === 'interesse') {
      if (!p.messagesEnvoyes.some(m => m.type === 'merci')) return res.status(409).json({ message: "Le OUI se note seulement après l'envoi du merci." });
      Object.assign(p, { interesseLe: p.interesseLe ?? maintenant, interessePar: p.interessePar ?? req.user.id, clientLe: null });
    }
    if (statut === 'client') p.clientLe ??= maintenant;
    if (statut === 'a_contacter') {
      Object.assign(p, { interesseLe: null, interessePar: null, clientLe: null, derniereActionLe: null, supprimerLe: echeance(p.enqueteLe) });
    } else {
      const le = statut === 'interesse' ? p.interesseLe : p.clientLe; // Un second clic ne prolonge pas le dossier
      Object.assign(p, { besoins: '', derniereActionLe: le, supprimerLe: echeance(le) });
    }
    p.statut = statut;
    await p.save();
    return res.status(200).json(versSuivi(p));
  } catch (error) {
    console.error('Erreur changerStatut (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors du changement de statut.' });
  }
}

// POST /api/admin/prospection/prospects/:id/refus : STOP, NON ou « ce n'est pas moi », traités pareil. Le numéro et la
// date entrent dans l'opposition (avant la suppression : un échec entre les deux laisse le numéro exclu), le
// participant est supprimé, et la réponse à l'enquête liée perd son téléphone et son prénom.
async function enregistrerRefus(req, res) {
  try {
    const p = await trouverProspect(req.params.id);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    await opposer(p.telephone);
    await Prospect.deleteOne({ _id: p._id });
    const anonymisees = await anonymiserEnquete(p);
    await journaliser(req, {
      action: 'Suppression', entite: 'Participant (prospection)', entiteId: p._id,
      resume: `Refus (STOP, NON ou mauvais numéro) : numéro ajouté à l'opposition, participant supprimé${anonymisees ? `, contact retiré de ${nb(anonymisees, "réponse à l'enquête", "réponses à l'enquête")}` : ''}`
    });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Erreur enregistrerRefus (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du refus." });
  }
}

// DELETE /api/admin/prospection/prospects/:id (admin) -> 204 : effacement à la demande. La réponse à l'enquête liée
// perd son téléphone et son prénom (la mise à jour suivante ne recrée pas le participant) ; un numéro importé entre
// dans l'opposition, pour qu'un nouvel import ne le recrée pas.
async function supprimerProspect(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin supprime un participant." });
    const p = await trouverProspect(req.params.id);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const importe = p.source?.type === 'import';
    if (importe) await opposer(p.telephone);
    await Prospect.deleteOne({ _id: p._id });
    const anonymisees = await anonymiserEnquete(p);
    await journaliser(req, {
      action: 'Suppression', entite: 'Participant (prospection)', entiteId: p._id,
      resume: `Participant supprimé (effacement demandé)${importe ? ", numéro ajouté à l'opposition" : ''}${anonymisees ? `, contact retiré de ${nb(anonymisees, "réponse à l'enquête", "réponses à l'enquête")}` : ''}`
    });
    return res.status(204).end();
  } catch (error) {
    console.error('Erreur supprimerProspect (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors de la suppression du participant.' });
  }
}

// GET /api/admin/prospection/offre -> { offre: { titre, avantage, dateFin, conditions, mode, messageOffre, messageMerci, active, modifieeLe } | null }
async function lireOffre(req, res) {
  try {
    return res.status(200).json({ offre: versOffre(await OffreProspection.findOne(CLE_OFFRE).lean()) });
  } catch (error) {
    console.error('Erreur lireOffre (prospection):', error);
    return res.status(500).json({ message: "Erreur lors du chargement de l'offre." });
  }
}

// Modèle de message : 1 à 700 caractères, variables permises, nomme Ahitché, sans repère entre crochets à remplir.
// Le merci ne contient pas l'offre ; l'offre ne rappelle pas les réponses ({besoins}).
function lireMessage(v, libelle, type) {
  const t = texte(v, 700, libelle, 1);
  const [inconnue] = variablesInconnues(t);
  if (inconnue !== undefined) refuser(`${libelle} : variable inconnue {${inconnue}}. Variables permises : ${VARIABLES.map(n => `{${n}}`).join(', ')}.`);
  const interdite = INTERDITES[type].find(n => t.includes(`{${n}}`));
  if (interdite) {
    refuser(type === 'merci'
      ? `${libelle} : {${interdite}} est réservé à l'offre, qui part seulement après un OUI.`
      : `${libelle} : {${interdite}} n'y a pas sa place, l'offre est la même pour tous.`);
  }
  if (!/ahitché/i.test(t)) refuser(`${libelle} : nommez Ahitché dans le message.`);
  const repere = t.match(/\[[^\]]*\]/);
  if (repere) refuser(`${libelle} : remplacez le repère ${repere[0]} par le vrai texte.`);
  return t;
}

function lireCorpsOffre(corps) {
  if (!objet(corps)) refuser('Offre invalide.');
  const titre = texte(corps.titre, 80, 'Titre', 1);
  const a = corps.avantage;
  if (!objet(a) || !TYPES_AVANTAGE.includes(a.type)) refuser("Choisissez l'avantage : pourcentage ou montant.");
  const [min, max] = a.type === 'pourcentage' ? [1, 90] : [100, 100000];
  if (!Number.isInteger(a.valeur) || a.valeur < min || a.valeur > max) {
    refuser(a.type === 'pourcentage' ? 'La remise va de 1 à 90 %.' : 'La remise va de 100 à 100 000 F.');
  }
  const dateFin = jour(corps.dateFin, 'Date de fin');
  if (jourDe(dateFin) < jourCotonou()) refuser("La date de fin est passée : choisissez aujourd'hui ou plus tard.");
  const conditions = texte(corps.conditions, 300, 'Conditions');
  const mode = corps.mode ?? 'merci_puis_oui';
  if (!MODES_OFFRE.includes(mode)) refuser("Choisissez le mode d'envoi : merci puis offre après un OUI, ou offre directe.");
  return {
    titre, avantage: { type: a.type, valeur: a.valeur }, dateFin, conditions, mode,
    messageOffre: lireMessage(corps.messageOffre, "Message de l'offre", 'offre'),
    messageMerci: lireMessage(corps.messageMerci, 'Message de remerciement', 'merci')
  };
}

// PUT /api/admin/prospection/offre (admin) -> { offre } ; journalisée (le texte du merci se retrouve à une date donnée)
async function enregistrerOffre(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin règle l'offre." });
    const valeurs = lireCorpsOffre(req.body);
    const avant = await OffreProspection.findOne(CLE_OFFRE).lean();
    const apres = await OffreProspection.findOneAndUpdate(CLE_OFFRE, { $set: valeurs }, { upsert: true, returnDocument: 'after', runValidators: true, lean: true });
    await journaliser(req, {
      action: avant ? 'Modification' : 'Création', entite: 'Offre de prospection', entiteId: apres._id,
      resume: `Offre de prospection « ${apres.titre} » : ${formaterAvantage(apres.avantage)} jusqu'au ${formaterJour(apres.dateFin)}, mode ${apres.mode === 'direct' ? 'direct' : 'merci puis offre après un OUI'}`,
      avant: avant && champsOffre(avant), apres: champsOffre(apres)
    });
    return res.status(200).json({ offre: versOffre(apres) });
  } catch (error) {
    if (error instanceof ErreurSaisie) return res.status(400).json({ message: error.message });
    console.error('Erreur enregistrerOffre (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement de l'offre." });
  }
}

// GET /api/admin/prospection/sources -> { sources: [{ _id, nom, type, texteAccord, accordOffres, collecteLe }] } (enquête d'abord)
async function listerSources(req, res) {
  try {
    await sourceEnquete();
    const sources = await SourceProspection.find().sort({ type: 1, nom: 1 }).lean();
    return res.status(200).json({ sources: sources.map(versSource) });
  } catch (error) {
    console.error('Erreur listerSources (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors du chargement des sources.' });
  }
}

// Source d'import : nom, texte exact de l'accord, accord aux offres déclaré, date de collecte (aujourd'hui au plus tard)
function lireCorpsSource(corps) {
  if (!objet(corps)) refuser('Source invalide.');
  const valeurs = { nom: texte(corps.nom, 80, 'Nom de la source', 1), texteAccord: texte(corps.texteAccord, 500, "Texte de l'accord", 1) };
  if (typeof corps.accordOffres !== 'boolean') refuser("Indiquez si l'accord couvre aussi les offres (accordOffres : true ou false).");
  const collecteLe = jour(corps.collecteLe, 'Date de collecte');
  if (jourDe(collecteLe) > jourCotonou()) refuser("Date de collecte : aujourd'hui au plus tard.");
  return { ...valeurs, accordOffres: corps.accordOffres, collecteLe };
}

const sansId = ({ _id, ...reste }) => reste;

// POST /api/admin/prospection/sources (admin) { nom, texteAccord, accordOffres, collecteLe } -> 201 { source } (type « import »)
async function creerSource(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin gère les sources." });
    const valeurs = lireCorpsSource(req.body);
    await sourceEnquete(); // Son nom reste réservé (index unique sur le nom)
    const source = versSource(await SourceProspection.create({ ...valeurs, type: 'import' }));
    await journaliser(req, { action: 'Création', entite: 'Source de prospection', entiteId: source._id, resume: `Source de prospection « ${source.nom} » créée`, apres: sansId(source) });
    return res.status(201).json({ source });
  } catch (error) {
    if (error instanceof ErreurSaisie) return res.status(400).json({ message: error.message });
    if (error.code === 11000) return res.status(409).json({ message: 'Une source porte déjà ce nom.' });
    console.error('Erreur creerSource (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors de la création de la source.' });
  }
}

// PUT /api/admin/prospection/sources/:id (admin) { nom, texteAccord, accordOffres, collecteLe } -> { source } ;
// l'enquête du site est intouchable. Une nouvelle date de collecte déplace l'effacement des participants sans réponse.
async function modifierSource(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin gère les sources." });
    const avant = idValide(req.params.id) ? await SourceProspection.findById(req.params.id).lean() : null;
    if (!avant) return res.status(404).json({ message: 'Source introuvable.' });
    if (avant.type === 'enquete_site') return res.status(403).json({ message: 'La source « Enquête du site » ne se modifie pas.' });
    const valeurs = lireCorpsSource(req.body);
    const source = versSource(await SourceProspection.findByIdAndUpdate(avant._id, { $set: valeurs }, { returnDocument: 'after', runValidators: true, lean: true }));
    if (source.collecteLe !== (avant.collecteLe ? jourDe(avant.collecteLe) : null)) {
      await Prospect.updateMany({ source: avant._id, derniereActionLe: null }, { $set: { enqueteLe: valeurs.collecteLe, supprimerLe: echeance(valeurs.collecteLe) } });
    }
    await journaliser(req, {
      action: 'Modification', entite: 'Source de prospection', entiteId: source._id,
      resume: `Source de prospection « ${source.nom} » modifiée`, avant: sansId(versSource(avant)), apres: sansId(source)
    });
    return res.status(200).json({ source });
  } catch (error) {
    if (error instanceof ErreurSaisie) return res.status(400).json({ message: error.message });
    if (error.code === 11000) return res.status(409).json({ message: 'Une source porte déjà ce nom.' });
    console.error('Erreur modifierSource (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors de la modification de la source.' });
  }
}

const LIGNES_MAX = 500;
const MOTIFS_IMPORT = {
  invalide: 'Numéro invalide', doublon: 'Doublon dans le collage', deja: 'Déjà présent',
  opposition: 'Opposé (STOP)', refus: 'Compte qui a refusé les offres'
};

// Ligne collée -> { prenom, telephone, besoins } ou { motif }
function lireLigne(l) {
  if (!objet(l) || [l.prenom, l.telephone, l.besoins].some(v => v !== undefined && v !== null && typeof v !== 'string')) return { motif: 'Ligne illisible' };
  const telephone = normaliserTelephone(l.telephone);
  if (!telephone) return { motif: MOTIFS_IMPORT.invalide };
  const prenom = (l.prenom ?? '').trim();
  const besoins = (l.besoins ?? '').trim();
  if (prenom.length > 50) return { motif: 'Prénom : 50 caractères au plus' };
  if (besoins.length > 300) return { motif: 'Besoins : 300 caractères au plus' };
  return { prenom, telephone, besoins };
}

// POST /api/admin/prospection/import (admin) { source, lignes: [{ prenom, telephone, besoins }], appliquer }
// -> { nouveaux, doublons, exclus, invalides: [{ ligne, motif }] }. « invalides » : toutes les lignes refusées
// (ligne = rang dans « lignes », à partir de 1) ; doublons (dans le collage ou déjà présents) et exclus (opposition,
// compte qui a refusé les offres) en sont des sous-totaux. appliquer: false : simulation, rien n'est écrit.
// Exclusions et doublons lus en trois requêtes, quel que soit le nombre de lignes. Effacement un an après la collecte.
async function importer(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin importe une liste." });
    const { source, lignes, appliquer } = req.body ?? {};
    if (typeof appliquer !== 'boolean') return res.status(400).json({ message: 'Indiquez appliquer : false pour la simulation, true pour importer.' });
    if (!Array.isArray(lignes) || !lignes.length || lignes.length > LIGNES_MAX) return res.status(400).json({ message: `Collez de 1 à ${LIGNES_MAX} lignes.` });
    const src = idValide(source) ? await SourceProspection.findById(source).lean() : null;
    if (!src) return res.status(400).json({ message: "Choisissez la source de la liste, avec le texte de l'accord donné par les participants." });
    if (src.type !== 'import') return res.status(400).json({ message: "L'enquête du site se met à jour par son bouton, pas par un import." });
    if (!src.collecteLe) return res.status(400).json({ message: "Indiquez la date de collecte de la source avant d'importer." });
    if (echeance(src.collecteLe) <= new Date()) return res.status(400).json({ message: "Cette liste a été collectée il y a plus d'un an : elle ne s'importe plus." });

    const lues = lignes.map(lireLigne);
    const numeros = [...new Set(lues.filter(l => l.telephone).map(l => l.telephone))];
    const [existants, exclusion] = await Promise.all([
      Prospect.find({ telephone: { $in: numeros.flatMap(formesNumero) } }).select('telephone').lean(),
      etatNumeros(numeros)
    ]);
    const deja = new Set(existants.flatMap(p => formesNumero(p.telephone)));
    const vus = new Set(); // Numéros déjà lus dans le collage, sous leurs deux formes
    const nouveaux = [];
    const invalides = [];
    let doublons = 0;
    let exclus = 0;
    lues.forEach((l, i) => {
      let motif = l.motif;
      if (!motif) {
        const exclu = exclusion(l.telephone);
        if (vus.has(l.telephone)) { motif = MOTIFS_IMPORT.doublon; doublons++; }
        else if (deja.has(l.telephone)) { motif = MOTIFS_IMPORT.deja; doublons++; }
        else if (exclu) { motif = MOTIFS_IMPORT[exclu]; exclus++; }
        else nouveaux.push({ ...l, source: src._id, enqueteLe: src.collecteLe, supprimerLe: echeance(src.collecteLe) });
        formesNumero(l.telephone).forEach(f => vus.add(f));
      }
      if (motif) invalides.push({ ligne: i + 1, motif });
    });

    if (appliquer) {
      if (nouveaux.length) await Prospect.insertMany(nouveaux, { ordered: false });
      await journaliser(req, {
        action: 'Import', entite: 'Prospection', entiteId: src._id,
        resume: `Import de participants : ${nb(nouveaux.length, 'créé')}, ${nb(doublons, 'doublon')}, ${nb(exclus, 'exclu')}, ${nb(invalides.length - doublons - exclus, 'ligne invalide', 'lignes invalides')}`
      });
    }
    return res.status(200).json({ nouveaux: nouveaux.length, doublons, exclus, invalides });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "Des numéros viennent d'être ajoutés par une autre requête : relancez la simulation." });
    console.error('Erreur importer (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de l'import de la liste." });
  }
}

module.exports = {
  resume, listerProspects, synchroniser, message, marquerContacte, changerStatut, enregistrerRefus, supprimerProspect,
  lireOffre, enregistrerOffre, listerSources, creerSource, modifierSource, importer
};
