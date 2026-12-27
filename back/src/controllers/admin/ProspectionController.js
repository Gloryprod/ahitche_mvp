const mongoose = require('mongoose');
const {
  SourceProspection, Prospect, OppositionProspection, OffreProspection,
  STATUTS_PROSPECT, TYPES_MESSAGE, MODES_OFFRE, TYPES_AVANTAGE
} = require('../../models/prospection');
const { ReponseEnquete } = require('../../models/reponseEnquete');
const { journaliser } = require('../../services/journalService');
const { desinscrire } = require('../../services/desabonnementService');
const { jourCotonou } = require('../../services/contenuSiteService');
const {
  VARIABLES, VARIABLES_OFFRE, MOTIFS_EXCLUSION, datesAction, sourceEnquete, besoinsEnquete, comptesParNumero, etatNumeros,
  commandesDepuisContact, variablesInconnues, jourDe, offreActive, formaterAvantage, formaterJour, construireMessage,
  lienWhatsApp, prochainMessage
} = require('../../services/prospectionService');
const { echapperRegex, normaliserTelephone } = require('../../utils/texte');
const { lireDate } = require('../../utils/dates');

// Prospection des participants aux enquêtes (section « prospection » : lecture et écriture admin et coordinateur).
// Réservé à l'admin, contrôlé ici : régler l'offre, créer ou modifier une source, importer une liste, supprimer un
// participant. Contrat : docs-internes/prospection/CONTRAT.md. Ni numéro ni prénom dans le journal : des nombres et
// des identifiants seulement.

const PAR_PAGE = 50;
const STATUTS_MODIFIABLES = ['interesse', 'client', 'a_contacter']; // « contacte » : POST …/contacte ; « refus » : STOP
const JOUR = /^\d{4}-\d{2}-\d{2}$/;
const CLE_OFFRE = { cle: 'courante' };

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

const versSource = (s) => ({ _id: s._id, nom: s.nom, type: s.type, texteAccord: s.texteAccord, collecteLe: s.collecteLe ? jourDe(s.collecteLe) : null });
const champsOffre = (o) => ({
  titre: o.titre, avantage: { type: o.avantage.type, valeur: o.avantage.valeur }, dateFin: jourDe(o.dateFin),
  conditions: o.conditions, mode: o.mode, messageOffre: o.messageOffre, messageMerci: o.messageMerci
});
const versOffre = (o) => (o ? { ...champsOffre(o), active: offreActive(o), modifieeLe: o.updatedAt } : null);
const versSuivi = (p) => ({
  _id: p._id, statut: p.statut, contacteLe: p.contacteLe, interesseLe: p.interesseLe, clientLe: p.clientLe,
  messagesEnvoyes: p.messagesEnvoyes.map(m => ({ type: m.type, le: m.le }))
});
// dejaClient et commandesDepuisContact recalculés à chaque lecture (comptes et commandes du moment)
const versProspect = (p, etat, commandes) => ({
  ...versSuivi(p),
  prenom: p.prenom, telephone: p.telephone, besoins: p.besoins,
  source: p.source ? { _id: p.source._id, nom: p.source.nom, type: p.source.type } : null,
  dejaClient: etat(p.telephone).dejaClient, commandesDepuisContact: commandes.get(String(p._id)) ?? 0,
  derniereActionLe: p.derniereActionLe, createdAt: p.createdAt
});

async function trouverProspect(id, lean = false) {
  if (!idValide(id)) return null;
  const requete = Prospect.findById(id);
  return lean ? requete.lean() : requete;
}

// GET /api/admin/prospection/resume
// -> { parStatut: { a_contacter, contacte, interesse, client, refus }, dejaClients, commandesDepuisContact, offre: { active, dateFin } }
// « refus » compte aussi les numéros STOP (participant supprimé, numéro gardé dans l'opposition).
async function resume(req, res) {
  try {
    // shortcut: tous les participants en mémoire (quelques centaines, effacés après un an) ; passer à une agrégation au-delà de quelques milliers
    const [prospects, oppositions, offre] = await Promise.all([
      Prospect.find().select('telephone statut contacteLe').lean(),
      OppositionProspection.countDocuments(),
      OffreProspection.findOne(CLE_OFFRE).lean()
    ]);
    const etat = await etatNumeros(prospects.map(p => p.telephone));
    const commandes = await commandesDepuisContact(prospects, etat);
    const parStatut = Object.fromEntries(STATUTS_PROSPECT.map(s => [s, 0]));
    for (const p of prospects) parStatut[p.statut]++;
    parStatut.refus += oppositions;
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({
      parStatut,
      dejaClients: prospects.filter(p => etat(p.telephone).dejaClient).length,
      commandesDepuisContact: [...commandes.values()].reduce((s, n) => s + n, 0),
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
      Prospect.find(filtre).sort({ createdAt: 1, _id: 1 }).skip((page - 1) * PAR_PAGE).limit(PAR_PAGE).populate('source', 'nom type').lean()
    ]);
    const etat = await etatNumeros(prospects.map(x => x.telephone));
    const commandes = await commandesDepuisContact(prospects, etat);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ prospects: prospects.map(x => versProspect(x, etat, commandes)), total, page, parPage: PAR_PAGE });
  } catch (error) {
    console.error('Erreur listerProspects (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors du chargement des participants.' });
  }
}

// POST /api/admin/prospection/synchroniser -> { crees, deja, exclus } (par numéro) : participants de l'enquête du site
// qui ont coché l'accord et laissé leur numéro ; un par numéro (la réponse la plus récente), exclusions appliquées
async function synchroniser(req, res) {
  try {
    const [source, reponses] = await Promise.all([
      sourceEnquete(),
      ReponseEnquete.find({ 'contact.accordRecontact': true, 'contact.telephone': { $gt: '' } })
        .sort({ createdAt: -1, _id: -1 }).populate('produitsPlus detail.produit', 'name').lean()
    ]);
    const parNumero = new Map();
    for (const r of reponses) {
      const numero = normaliserTelephone(r.contact.telephone);
      if (numero && !parNumero.has(numero)) parNumero.set(numero, r);
    }
    const numeros = [...parNumero.keys()];
    const [existants, etat] = await Promise.all([
      Prospect.find({ telephone: { $in: numeros } }).select('telephone').lean(),
      etatNumeros(numeros)
    ]);
    const deja = new Set(existants.map(x => x.telephone));
    const maintenant = new Date();
    const nouveaux = [];
    let exclus = 0;
    for (const [numero, r] of parNumero) {
      if (deja.has(numero)) continue;
      const e = etat(numero);
      if (e.exclusion) { exclus++; continue; }
      nouveaux.push({
        prenom: r.contact.prenom || '', telephone: numero, source: source._id, reponseEnquete: r._id,
        besoins: besoinsEnquete(r), dejaClient: e.dejaClient, ...datesAction(maintenant)
      });
    }
    if (nouveaux.length) {
      await Prospect.insertMany(nouveaux, { ordered: false });
      await journaliser(req, {
        action: 'Import', entite: 'Prospection', entiteId: source._id,
        resume: `Mise à jour depuis l'enquête : ${nb(nouveaux.length, 'participant créé', 'participants créés')}, ${nb(deja.size, 'déjà présent', 'déjà présents')}, ${nb(exclus, 'exclu')}`
      });
    }
    return res.status(200).json({ crees: nouveaux.length, deja: deja.size, exclus });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: "Des participants viennent d'être ajoutés par une autre requête : recommencez." });
    console.error('Erreur synchroniser (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de la mise à jour depuis l'enquête." });
  }
}

// GET /api/admin/prospection/prospects/:id/message -> { type: 'merci' | 'offre', texte, lien }
// 409 si le participant est exclu (passé « refus »), si l'offre manque ou est terminée, si le OUI est attendu, ou si
// l'offre est déjà partie. Exclusions et « déjà client » recalculés avant chaque message.
async function message(req, res) {
  try {
    const p = await trouverProspect(req.params.id, true);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const [etat, offre] = await Promise.all([etatNumeros([p.telephone]), OffreProspection.findOne(CLE_OFFRE).lean()]);
    const e = etat(p.telephone);
    if (e.exclusion) {
      // Compté « refus » ; sa date d'effacement ne bouge pas (ce n'est pas une action de l'équipe)
      if (p.statut !== 'refus' || p.dejaClient !== e.dejaClient) await Prospect.updateOne({ _id: p._id }, { $set: { statut: 'refus', dejaClient: e.dejaClient } });
      return res.status(409).json({ message: MOTIFS_EXCLUSION[e.exclusion] });
    }
    if (p.dejaClient !== e.dejaClient) await Prospect.updateOne({ _id: p._id }, { $set: { dejaClient: e.dejaClient } });
    const suite = prochainMessage(p, offre);
    if (suite.refus) return res.status(409).json({ message: suite.refus });
    const texteMessage = construireMessage(suite.type === 'merci' ? offre.messageMerci : offre.messageOffre, p, offre);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ type: suite.type, texte: texteMessage, lien: lienWhatsApp(p.telephone, texteMessage) });
  } catch (error) {
    console.error('Erreur message (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors de la préparation du message.' });
  }
}

// POST /api/admin/prospection/prospects/:id/contacte { type } : message ouvert dans WhatsApp par l'équipe ;
// « à contacter » devient « contacté » (sans journal, comme la file WhatsApp des messages groupés)
async function marquerContacte(req, res) {
  try {
    const type = req.body?.type;
    if (!TYPES_MESSAGE.includes(type)) return res.status(400).json({ message: 'Indiquez le message envoyé : merci ou offre.' });
    const p = await trouverProspect(req.params.id);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const maintenant = new Date();
    p.messagesEnvoyes.push({ type, le: maintenant, par: req.user.id });
    p.contacteLe ??= maintenant;
    if (p.statut === 'a_contacter') p.statut = 'contacte';
    Object.assign(p, datesAction(maintenant));
    await p.save();
    return res.status(200).json(versSuivi(p));
  } catch (error) {
    console.error('Erreur marquerContacte (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du message envoyé." });
  }
}

// PATCH /api/admin/prospection/prospects/:id/statut { statut: 'interesse' | 'client' | 'a_contacter' }
// « intéressé » : date du OUI (preuve en mode merci_puis_oui) ; « client » : date de la commande ;
// « à contacter » : tout reprend du début (dates effacées, messages gardés)
async function changerStatut(req, res) {
  try {
    const statut = req.body?.statut;
    if (!STATUTS_MODIFIABLES.includes(statut)) return res.status(400).json({ message: 'Statut invalide : intéressé, client ou à contacter.' });
    const p = await trouverProspect(req.params.id);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const maintenant = new Date();
    if (statut === 'interesse') Object.assign(p, { interesseLe: p.interesseLe ?? maintenant, clientLe: null });
    if (statut === 'client') p.clientLe ??= maintenant;
    if (statut === 'a_contacter') Object.assign(p, { contacteLe: null, interesseLe: null, clientLe: null });
    Object.assign(p, { statut }, datesAction(maintenant));
    await p.save();
    return res.status(200).json(versSuivi(p));
  } catch (error) {
    console.error('Erreur changerStatut (prospection):', error);
    return res.status(500).json({ message: 'Erreur lors du changement de statut.' });
  }
}

// POST /api/admin/prospection/prospects/:id/refus : réponse STOP. Le numéro entre dans l'opposition (avant la
// suppression : un échec entre les deux laisse le participant exclu), le participant est supprimé. « Nos messages » :
// les comptes clients au même numéro sont aussi désinscrits des messages groupés.
async function enregistrerRefus(req, res) {
  try {
    const p = await trouverProspect(req.params.id, true);
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    await OppositionProspection.updateOne({ telephone: p.telephone }, { $setOnInsert: { le: new Date() } }, { upsert: true });
    await Prospect.deleteOne({ _id: p._id });
    for (const compte of (await comptesParNumero([p.telephone])).get(p.telephone) ?? []) {
      if (await desinscrire(compte._id)) {
        await journaliser(req, {
          action: 'Modification', entite: 'Client', entiteId: compte._id,
          resume: 'Désinscription des messages groupés enregistrée (réponse STOP à la prospection)'
        });
      }
    }
    await journaliser(req, {
      action: 'Suppression', entite: 'Participant (prospection)', entiteId: p._id,
      resume: "Réponse STOP : numéro ajouté à l'opposition, participant supprimé"
    });
    return res.status(200).json({ ok: true });
  } catch (error) {
    console.error('Erreur enregistrerRefus (prospection):', error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du STOP." });
  }
}

// DELETE /api/admin/prospection/prospects/:id (admin) -> 204 : droit à l'effacement, sans opposition. Le contact est
// aussi retiré des réponses à l'enquête (elles restent, anonymes) : la mise à jour suivante ne le recrée pas.
async function supprimerProspect(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin supprime un participant." });
    const p = idValide(req.params.id) ? await Prospect.findByIdAndDelete(req.params.id).lean() : null;
    if (!p) return res.status(404).json({ message: 'Participant introuvable.' });
    const { modifiedCount } = await ReponseEnquete.updateMany({ 'contact.telephone': p.telephone }, { $unset: { contact: 1 } });
    await journaliser(req, {
      action: 'Suppression', entite: 'Participant (prospection)', entiteId: p._id,
      resume: `Participant supprimé (droit à l'effacement)${modifiedCount ? `, contact retiré de ${nb(modifiedCount, "réponse à l'enquête", "réponses à l'enquête")}` : ''}`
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
  if (!MODES_OFFRE.includes(corps.mode)) refuser("Choisissez le mode d'envoi : offre directe, ou merci puis offre après un OUI.");
  const messageOffre = texte(corps.messageOffre, 700, "Message de l'offre", 1);
  const messageMerci = texte(corps.messageMerci, 700, 'Message de remerciement', corps.mode === 'merci_puis_oui' ? 1 : 0);
  for (const [libelle, m] of [["Message de l'offre", messageOffre], ['Message de remerciement', messageMerci]]) {
    const [inconnue] = variablesInconnues(m);
    if (inconnue !== undefined) refuser(`${libelle} : variable inconnue {${inconnue}}. Variables permises : ${VARIABLES.map(v => `{${v}}`).join(', ')}.`);
  }
  const reservee = VARIABLES_OFFRE.find(v => messageMerci.includes(`{${v}}`));
  if (reservee) refuser(`Message de remerciement : {${reservee}} est réservé à l'offre, qui part seulement après un OUI.`);
  return { titre, avantage: { type: a.type, valeur: a.valeur }, dateFin, conditions, mode: corps.mode, messageOffre, messageMerci };
}

// PUT /api/admin/prospection/offre (admin) -> { offre } ; journalisée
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

// GET /api/admin/prospection/sources -> { sources: [{ _id, nom, type, texteAccord, collecteLe }] } (enquête d'abord)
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

function lireCorpsSource(corps) {
  if (!objet(corps)) refuser('Source invalide.');
  return {
    nom: texte(corps.nom, 80, 'Nom de la source', 1),
    texteAccord: texte(corps.texteAccord, 500, "Texte de l'accord", 1),
    collecteLe: [undefined, null, ''].includes(corps.collecteLe) ? null : jour(corps.collecteLe, 'Date de collecte')
  };
}

const sansId = ({ _id, ...reste }) => reste;

// POST /api/admin/prospection/sources (admin) { nom, texteAccord, collecteLe? } -> 201 { source } (type « import »)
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

// PUT /api/admin/prospection/sources/:id (admin) { nom, texteAccord, collecteLe? } -> { source } ; l'enquête du site est intouchable
async function modifierSource(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin gère les sources." });
    const avant = idValide(req.params.id) ? await SourceProspection.findById(req.params.id).lean() : null;
    if (!avant) return res.status(404).json({ message: 'Source introuvable.' });
    if (avant.type === 'enquete_site') return res.status(403).json({ message: 'La source « Enquête du site » ne se modifie pas.' });
    const valeurs = lireCorpsSource(req.body);
    const source = versSource(await SourceProspection.findByIdAndUpdate(avant._id, { $set: valeurs }, { returnDocument: 'after', runValidators: true, lean: true }));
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
// (ligne = rang dans « lignes », à partir de 1) ; doublons (dans le collage ou déjà présents) et exclus (STOP, compte
// qui a refusé les offres) en sont des sous-totaux. appliquer: false : simulation, rien n'est écrit.
// Exclusions et doublons lus en quatre requêtes, quel que soit le nombre de lignes.
async function importer(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin importe une liste." });
    const { source, lignes, appliquer } = req.body ?? {};
    if (typeof appliquer !== 'boolean') return res.status(400).json({ message: 'Indiquez appliquer : false pour la simulation, true pour importer.' });
    if (!Array.isArray(lignes) || !lignes.length || lignes.length > LIGNES_MAX) return res.status(400).json({ message: `Collez de 1 à ${LIGNES_MAX} lignes.` });
    const src = idValide(source) ? await SourceProspection.findById(source).lean() : null;
    if (!src) return res.status(400).json({ message: "Choisissez la source de la liste, avec le texte de l'accord donné par les participants." });
    if (src.type !== 'import') return res.status(400).json({ message: "L'enquête du site se met à jour par son bouton, pas par un import." });

    const lues = lignes.map(lireLigne);
    const numeros = [...new Set(lues.filter(l => l.telephone).map(l => l.telephone))];
    const [existants, etat] = await Promise.all([
      Prospect.find({ telephone: { $in: numeros } }).select('telephone').lean(),
      etatNumeros(numeros)
    ]);
    const deja = new Set(existants.map(p => p.telephone));
    const vus = new Set();
    const maintenant = new Date();
    const nouveaux = [];
    const invalides = [];
    let doublons = 0;
    let exclus = 0;
    lues.forEach((l, i) => {
      let motif = l.motif;
      if (!motif) {
        const e = etat(l.telephone);
        if (vus.has(l.telephone)) { motif = MOTIFS_IMPORT.doublon; doublons++; }
        else if (deja.has(l.telephone)) { motif = MOTIFS_IMPORT.deja; doublons++; }
        else if (e.exclusion) { motif = MOTIFS_IMPORT[e.exclusion]; exclus++; }
        else nouveaux.push({ ...l, source: src._id, dejaClient: e.dejaClient, ...datesAction(maintenant) });
        vus.add(l.telephone);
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
