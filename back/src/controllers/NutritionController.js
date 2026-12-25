const mongoose = require('mongoose');
const User = require('../models/user');
const Formule = require('../models/formules');
const Order = require('../models/order');
const OrderProductSnapshot = require('../models/orderProductSnapshot');
const Product = require('../models/product');
const FicheNutrition = require('../models/ficheNutrition');
const ReperesNutrition = require('../models/reperesNutrition');
const Parametres = require('../models/parametres');
const { ProfilNutrition, SuiviNutrition, MenuType, EntretienNutrition, TRANCHES_AGE, OBJECTIFS, JOURS, VERSION_CONSENTEMENT, VERSION_ANALYSE, VERSION_ENTRETIENS, MENTION_SANTE } = require('../models/nutrition');
const { CODES_FAMILLES, GROUPES_SCA } = require('../config/nutrition');
const { calculerReperes } = require('../services/reperesLivraisonsService');
const { facteurUnite } = require('../services/referentielService');
const { journaliser } = require('../services/journalService');
const { listerPacks } = require('../services/packService');
const { echapperRegex, lireNombre } = require('../utils/texte');

// ------------------------------------------------------------------
// Analyse des livraisons (repères alimentaires, lot 2 ; concept : docs-internes/nutrition/CONCEPT-suivi-nutritionnel.md).
// Le client vient toujours de la session (req.user.id), jamais d'un paramètre. Rien du calcul n'est enregistré.
// ------------------------------------------------------------------

const JOUR_MS = 86400 * 1000;
const HEURE_COTONOU_MS = 3600 * 1000; // UTC+1 toute l'année (pas d'heure d'été au Bénin)
const FENETRE_JOURS = 90;
const MOIS_HISTORIQUE = 6;
const objet = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Analyse active = activée par le client avec le texte de consentement en vigueur (un nouveau texte demande un nouvel accord)
const analyseActive = (profil) => profil?.analyse?.active === true && profil.analyse.version === VERSION_ANALYSE;

// Partie « analyse » d'un profil, valeurs par défaut pour un profil ancien ou absent
const etatAnalyse = (profil) => ({
  analyse: { active: profil?.analyse?.active === true, date: profil?.analyse?.date ?? null, version: profil?.analyse?.version ?? '' },
  accordWhatsApp: { actif: profil?.accordWhatsApp?.actif === true, date: profil?.accordWhatsApp?.date ?? null },
  famillesAilleurs: profil?.famillesAilleurs ?? []
});

// Familles achetées ailleurs : absent = undefined (inchangé) ; sinon tableau de codes connus, doublons retirés ; null = refus
function lireFamillesAilleurs(valeur) {
  if (valeur === undefined) return undefined;
  if (!Array.isArray(valeur) || valeur.some(c => !CODES_FAMILLES.includes(c))) return null;
  return [...new Set(valeur)];
}

// Accord WhatsApp : la date du premier accord est gardée tant qu'il n'est pas retiré ; un retrait l'efface
const accordWhatsApp = (actif, avant, maintenant) => (actif
  ? { actif: true, date: avant?.actif ? avant.date : maintenant }
  : { actif: false, date: null });

const ouvertAuxClients = async () => (await ReperesNutrition.findOne({ cle: 'general' }).select('ouvertClients').lean())?.ouvertClients === true;

/**
 * Commandes livrées des clients entre du (inclus) et au (exclu) d'après dateLivraison (sans date : jamais comptée), non
 * supprimées. Lignes : packs, compléments et achats libres (les demandes libres n'ont pas de produit) ; jours : cycle de
 * la formule pour un pack, 0 pour un achat libre. Fiches nutritionnelles des produits livrés (Map par identifiant).
 * Une seule série de lectures, quel que soit le nombre de clients (liste de la nutritionniste).
 */
async function livraisonsDesClients(userIds, du, au) {
  const commandes = await Order.find({ userId: { $in: userIds }, statut: 'Livrée', deletedAt: null, dateLivraison: { $gte: du, $lt: au } })
    .select('userId formuleSlug typeCommande dateLivraison').lean();
  if (!commandes.length) return { commandes: [], fiches: new Map() };
  const [lignes, formules] = await Promise.all([
    OrderProductSnapshot.find({ orderId: { $in: commandes.map(c => c._id) } }).select('orderId productId name quantity unit').lean(),
    Formule.find({ slug: { $in: [...new Set(commandes.map(c => c.formuleSlug))] } }).select('slug cycleJours').lean()
  ]);
  const ids = [...new Set(lignes.map(l => String(l.productId)))];
  const [produits, fiches] = await Promise.all([
    Product.find({ _id: { $in: ids } }).select('unit historiqueUnites').lean(),
    FicheNutrition.find({ produitId: { $in: ids } }).lean()
  ]);
  const produitsParId = new Map(produits.map(p => [String(p._id), p]));
  const cycles = new Map(formules.map(f => [f.slug, f.cycleJours]));
  const parCommande = new Map(commandes.map(c => [String(c._id), {
    userId: String(c.userId),
    date: c.dateLivraison,
    jours: c.typeCommande === 'achat-libre' ? 0 : (cycles.get(c.formuleSlug) ?? 0),
    lignes: []
  }]));
  for (const l of lignes) {
    const id = String(l.productId);
    // Unité du produit changée depuis la commande (référentiel) : quantité convertie en suivant l'historique des unités
    // du produit ; sans chemin, la fiche ne s'applique pas et la ligne n'est pas comptée
    const p = produitsParId.get(id);
    const facteur = p ? facteurUnite(p.historiqueUnites, l.unit, p.unit) : 1;
    parCommande.get(String(l.orderId)).lignes.push(facteur === null
      ? { produitId: `${id}:${l.unit}`, nom: l.name, quantite: l.quantity }
      : { produitId: id, nom: l.name, quantite: l.quantity * facteur });
  }
  return { commandes: [...parCommande.values()], fiches: new Map(fiches.map(f => [String(f.produitId), f])) };
}
const livraisonsDuClient = (userId, du, au) => livraisonsDesClients([userId], du, au);

// Repères d'un groupe de commandes : une ligne par produit, jours couverts = Σ cycles plafonnée
function reperesDe(commandes, fiches, profil, valeurs, plafondJours) {
  const lignes = new Map();
  for (const l of commandes.flatMap(c => c.lignes)) {
    const ligne = lignes.get(l.produitId) ?? { ...l, quantite: 0 };
    ligne.quantite += l.quantite;
    lignes.set(l.produitId, ligne);
  }
  return calculerReperes({
    lignes: [...lignes.values()], fiches, foyer: profil.foyer, famillesAilleurs: profil.famillesAilleurs ?? [],
    joursCouverts: Math.min(plafondJours, commandes.reduce((s, c) => s + c.jours, 0)), valeurs
  });
}

// Profil et repères publiés si l'analyse de ce client peut tourner (ouverture faite, analyse active) ; sinon { refus }
async function contexteAnalyseDe(userId) {
  const [doc, profil] = await Promise.all([
    ReperesNutrition.findOne({ cle: 'general' }).select('publie ouvertClients').lean(),
    ProfilNutrition.findOne({ userId }).select('foyer famillesAilleurs analyse objectifDuMois').lean()
  ]);
  if (doc?.ouvertClients !== true || !doc.publie) return { refus: "L'analyse des livraisons n'est pas encore ouverte." };
  if (!analyseActive(profil)) return { refus: "Activez d'abord l'analyse de vos livraisons." };
  return { profil, valeurs: doc.publie };
}

// Contexte du client connecté ; sinon envoie le 409 et renvoie null
async function contexteAnalyse(req, res) {
  const contexte = await contexteAnalyseDe(req.user.id);
  if (!contexte.refus) return contexte;
  res.status(409).json({ message: contexte.refus });
  return null;
}

// Objectif du mois s'il date du mois en cours (heure de Cotonou), sinon null : un objectif ne vaut que pour son mois
const objectifEnCours = (profil) => (profil?.objectifDuMois?.mois === moisCotonou(1)[0].mois ? profil.objectifDuMois : null);

// Les 90 derniers jours (repères du client, de sa fiche et de la liste : mêmes bornes, mêmes chiffres)
function fenetreReperes() {
  const au = new Date();
  return { du: new Date(au.getTime() - FENETRE_JOURS * JOUR_MS), au };
}

/**
 * Effacement après 12 mois sans commande livrée : profil nutrition et journal de suivi des clients dont le profil a
 * été créé il y a plus de 12 mois et qui n'ont aucune commande livrée depuis (un profil plus récent n'est jamais
 * effacé). Trois requêtes au plus pour tous les clients. Commande livrée sans dateLivraison (anciennes commandes) :
 * sa date de création sert de borne basse, par prudence. Journal : nombre seulement, aucun nom.
 * N'interrompt jamais la page qui l'appelle : une erreur est seulement loguée. Renvoie le nombre de profils effacés.
 */
async function effacerSuivisInactifs(req) {
  try {
    const limite = new Date();
    limite.setFullYear(limite.getFullYear() - 1);
    const anciens = await ProfilNutrition.find({ createdAt: { $lt: limite } }).select('userId').lean();
    if (!anciens.length) return 0;
    const actifs = new Set((await Order.distinct('userId', {
      userId: { $in: anciens.map(p => p.userId) }, statut: 'Livrée', deletedAt: null,
      $or: [{ dateLivraison: { $gte: limite } }, { dateLivraison: null, createdAt: { $gte: limite } }]
    })).map(String));
    const inactifs = anciens.map(p => p.userId).filter(id => !actifs.has(String(id)));
    if (!inactifs.length) return 0;
    // createdAt revérifié : un profil recréé entre-temps n'est pas touché
    const { deletedCount } = await ProfilNutrition.deleteMany({ userId: { $in: inactifs }, createdAt: { $lt: limite } });
    await SuiviNutrition.deleteMany({ userId: { $in: inactifs } });
    if (deletedCount) {
      await journaliser(req, {
        action: 'Suppression', entite: 'Suivi alimentaire',
        resume: `Effacement automatique : ${deletedCount} suivi${deletedCount > 1 ? 's' : ''} alimentaire${deletedCount > 1 ? 's' : ''} sans commande livrée depuis 12 mois (questionnaire et journal de suivi)`,
        apres: { nombre: deletedCount }
      });
    }
    return deletedCount;
  } catch (error) {
    console.error("Erreur effacerSuivisInactifs:", error);
    return 0;
  }
}

// ------------------------------------------------------------------
// Espace client : questionnaire, recommandations, menus
// ------------------------------------------------------------------

// GET /api/auth/nutrition -> { profil, recommandations, menus, mentionSante, objectifsPossibles, tranches,
//   ouvertClients, analyse, accordWhatsApp, famillesAilleurs, versionAnalyse, objectifDuMois, objectifsDuMois }
// objectifsPossibles : objectifs du questionnaire (OBJECTIFS) ; objectifsDuMois : objectifs publiés (lot 3, nom distinct pour ne pas casser le questionnaire)
async function monSuivi(req, res) {
  try {
    await effacerSuivisInactifs(req);
    const [profil, recommandations, client, reperes] = await Promise.all([
      ProfilNutrition.findOne({ userId: req.user.id }).lean(),
      SuiviNutrition.find({ userId: req.user.id, visibleClient: true }).sort({ createdAt: -1 }).limit(20).lean(),
      User.findById(req.user.id).select('formuleHabituelle').lean(),
      ReperesNutrition.findOne({ cle: 'general' }).select('ouvertClients publie.objectifs').lean()
    ]);

    // Menus de la formule habituelle du client (sinon de toutes les formules ouvertes)
    const formule = client?.formuleHabituelle ? await Formule.findOne({ nom: client.formuleHabituelle }).select('slug').lean() : null;
    // Idées de repas publiées (validées par le porteur) seulement
    const menus = await MenuType.find({ statut: 'Publié', ...(formule ? { formuleSlug: formule.slug } : {}) })
      .select('formuleSlug titre jours conseil').sort({ valideLe: -1 }).limit(4).lean();

    return res.status(200).json({
      profil, recommandations: recommandations.map(r => ({ type: r.type, contenu: r.contenu, date: r.createdAt })), menus,
      mentionSante: MENTION_SANTE, objectifsPossibles: OBJECTIFS, tranches: TRANCHES_AGE,
      ouvertClients: reperes?.ouvertClients === true, ...etatAnalyse(profil), versionAnalyse: VERSION_ANALYSE,
      // Analyse fermée aux clients : ni objectif en cours ni liste publiée
      ...(reperes?.ouvertClients === true
        ? { objectifDuMois: analyseActive(profil) ? objectifEnCours(profil) : null, objectifsDuMois: reperes?.publie?.objectifs ?? [] }
        : { objectifDuMois: null, objectifsDuMois: [] })
    });
  } catch (error) {
    console.error("Erreur monSuivi:", error);
    return res.status(500).json({ message: "Erreur lors du chargement de votre suivi alimentaire." });
  }
}

// PUT /api/auth/nutrition  { foyer, objectifs, platsAimes, alimentsNonAimes, consentement: true, famillesAilleurs? }
async function enregistrerProfil(req, res) {
  try {
    const { foyer = {}, objectifs = [], platsAimes = '', alimentsNonAimes = '', consentement } = req.body ?? {};
    if (consentement !== true) {
      return res.status(400).json({ message: "Votre accord est nécessaire pour enregistrer le questionnaire." });
    }
    const famillesAilleurs = lireFamillesAilleurs(req.body.famillesAilleurs);
    if (famillesAilleurs === null) return res.status(400).json({ message: "Famille d'aliments inconnue." });

    const foyerPropre = {};
    for (const t of TRANCHES_AGE) {
      const n = Number(foyer[t] ?? 0);
      if (!Number.isInteger(n) || n < 0 || n > 20) return res.status(400).json({ message: "Composition du foyer invalide." });
      foyerPropre[t] = n;
    }
    if (!Object.values(foyerPropre).some(n => n > 0)) return res.status(400).json({ message: "Indiquez au moins une personne dans le foyer." });
    if (!Array.isArray(objectifs) || objectifs.some(o => !OBJECTIFS.includes(o))) return res.status(400).json({ message: "Objectif invalide." });
    if (typeof platsAimes !== 'string' || typeof alimentsNonAimes !== 'string' || platsAimes.length > 500 || alimentsNonAimes.length > 500) {
      return res.status(400).json({ message: "Réponses trop longues (500 caractères maximum)." });
    }

    const existant = await ProfilNutrition.findOne({ userId: req.user.id });
    const profil = await ProfilNutrition.findOneAndUpdate(
      { userId: req.user.id },
      {
        $set: {
          foyer: foyerPropre, objectifs: [...new Set(objectifs)], platsAimes: platsAimes.trim(), alimentsNonAimes: alimentsNonAimes.trim(),
          consentement: { date: new Date(), version: VERSION_CONSENTEMENT },
          ...(famillesAilleurs ? { famillesAilleurs } : {})
        },
        // Premier questionnaire : un premier point avec la nutritionniste sous 7 jours
        $setOnInsert: { prochainPoint: new Date(Date.now() + 7 * 86400 * 1000) }
      },
      { upsert: true, returnDocument: 'after', runValidators: true }
    );
    return res.status(existant ? 200 : 201).json({ message: existant ? "Questionnaire mis à jour." : "Merci ! Notre nutritionniste vous recontacte bientôt.", profil });
  } catch (error) {
    console.error("Erreur enregistrerProfil:", error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du questionnaire." });
  }
}

// DELETE /api/auth/nutrition : droit de suppression (profil et tout le journal de suivi)
async function supprimerMonSuivi(req, res) {
  try {
    await Promise.all([
      ProfilNutrition.deleteOne({ userId: req.user.id }),
      SuiviNutrition.deleteMany({ userId: req.user.id }),
      EntretienNutrition.deleteMany({ userId: req.user.id })
    ]);
    return res.status(200).json({ message: "Vos réponses et votre suivi alimentaire ont été supprimés." });
  } catch (error) {
    console.error("Erreur supprimerMonSuivi:", error);
    return res.status(500).json({ message: "Erreur lors de la suppression." });
  }
}

// Routes de l'analyse : comptes clients seulement (checkRole(['user']) dans routes/auth.js)

// POST /api/auth/nutrition/analyse  { consentement: true, version: VERSION_ANALYSE, accordWhatsApp: boolean, famillesAilleurs? }
//   -> { message, analyse, accordWhatsApp, famillesAilleurs }
async function activerAnalyse(req, res) {
  try {
    const corps = objet(req.body) ? req.body : {};
    if (corps.consentement !== true) return res.status(400).json({ message: "Cochez la case « J'active l'analyse de mes livraisons » pour continuer." });
    if (corps.version !== VERSION_ANALYSE) return res.status(400).json({ message: "Le texte d'information a changé : rechargez la page et relisez-le avant d'activer l'analyse." });
    if (typeof corps.accordWhatsApp !== 'boolean') return res.status(400).json({ message: "Accord WhatsApp : oui ou non." });
    const famillesAilleurs = lireFamillesAilleurs(corps.famillesAilleurs);
    if (famillesAilleurs === null) return res.status(400).json({ message: "Famille d'aliments inconnue." });
    if (!(await ouvertAuxClients())) return res.status(409).json({ message: "L'analyse des livraisons n'est pas encore ouverte." });

    const profil = await ProfilNutrition.findOne({ userId: req.user.id }).select('foyer accordWhatsApp').lean();
    if (!profil || !TRANCHES_AGE.some(t => profil.foyer?.[t] > 0)) {
      return res.status(400).json({ message: "Remplissez d'abord le questionnaire (composition de votre foyer)." });
    }
    const maintenant = new Date();
    const maj = await ProfilNutrition.findOneAndUpdate({ userId: req.user.id }, {
      $set: {
        analyse: { active: true, date: maintenant, version: VERSION_ANALYSE },
        accordWhatsApp: accordWhatsApp(corps.accordWhatsApp, profil.accordWhatsApp, maintenant),
        ...(famillesAilleurs ? { famillesAilleurs } : {})
      }
    }, { returnDocument: 'after', runValidators: true }).lean();
    if (!maj) return res.status(400).json({ message: "Remplissez d'abord le questionnaire (composition de votre foyer)." });
    return res.status(200).json({ message: "Analyse de vos livraisons activée.", ...etatAnalyse(maj) });
  } catch (error) {
    console.error("Erreur activerAnalyse:", error);
    return res.status(500).json({ message: "Erreur lors de l'activation de l'analyse." });
  }
}

// PATCH /api/auth/nutrition/analyse  { famillesAilleurs?, accordWhatsApp? } -> { message, analyse, accordWhatsApp,
//   famillesAilleurs } ; 409 si l'analyse n'est pas active, sauf pour retirer l'accord WhatsApp (toujours possible)
async function modifierAnalyse(req, res) {
  try {
    const corps = objet(req.body) ? req.body : {};
    const famillesAilleurs = lireFamillesAilleurs(corps.famillesAilleurs);
    if (famillesAilleurs === null) return res.status(400).json({ message: "Famille d'aliments inconnue." });
    if (corps.accordWhatsApp !== undefined && typeof corps.accordWhatsApp !== 'boolean') return res.status(400).json({ message: "Accord WhatsApp : oui ou non." });
    if (famillesAilleurs === undefined && corps.accordWhatsApp === undefined) return res.status(400).json({ message: "Rien à modifier." });

    const profil = await ProfilNutrition.findOne({ userId: req.user.id }).select('analyse accordWhatsApp').lean();
    const retraitSeul = corps.accordWhatsApp === false && famillesAilleurs === undefined;
    if (!analyseActive(profil) && !retraitSeul) return res.status(409).json({ message: "Activez d'abord l'analyse de vos livraisons." });

    const $set = {
      ...(famillesAilleurs ? { famillesAilleurs } : {}),
      ...(corps.accordWhatsApp !== undefined ? { accordWhatsApp: accordWhatsApp(corps.accordWhatsApp, profil?.accordWhatsApp, new Date()) } : {})
    };
    const maj = profil ? await ProfilNutrition.findOneAndUpdate({ userId: req.user.id }, { $set }, { returnDocument: 'after', runValidators: true }).lean() : null;
    return res.status(200).json({ message: "Préférences de l'analyse enregistrées.", ...etatAnalyse(maj) });
  } catch (error) {
    console.error("Erreur modifierAnalyse:", error);
    return res.status(500).json({ message: "Erreur lors de la modification de l'analyse." });
  }
}

// DELETE /api/auth/nutrition/analyse -> { message } : le calcul s'arrête, accords, familles achetées ailleurs et objectif
// du mois effacés ; le questionnaire reste (son bouton « Supprimer mes réponses » efface tout)
async function desactiverAnalyse(req, res) {
  try {
    await ProfilNutrition.updateOne({ userId: req.user.id }, {
      $set: { analyse: { active: false, date: null, version: '' }, accordWhatsApp: { actif: false, date: null }, famillesAilleurs: [], objectifDuMois: null }
    });
    return res.status(200).json({ message: "Analyse désactivée : le calcul est arrêté, vos accords, vos familles achetées ailleurs et votre objectif du mois sont effacés." });
  } catch (error) {
    console.error("Erreur desactiverAnalyse:", error);
    return res.status(500).json({ message: "Erreur lors de la désactivation de l'analyse." });
  }
}

// Repères d'un client dont l'analyse tourne (contexte : { profil, valeurs }) : résultat de calculerReperes +
// { periode: { du, au, livraisons } } sur les 90 derniers jours (jours couverts plafonnés à 90) ; aucune livraison :
// { periode, vide: true }
async function reperesDuClient(userId, { profil, valeurs }) {
  const { du, au } = fenetreReperes();
  const { commandes, fiches } = await livraisonsDuClient(userId, du, au);
  const periode = { du, au, livraisons: commandes.length };
  if (!commandes.length) return { periode, vide: true };
  return { ...reperesDe(commandes, fiches, profil, valeurs, FENETRE_JOURS), periode };
}

// GET /api/auth/nutrition/reperes -> reperesDuClient du client connecté
async function mesReperes(req, res) {
  try {
    const contexte = await contexteAnalyse(req, res);
    if (!contexte) return;
    const reponse = await reperesDuClient(req.user.id, contexte);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(reponse);
  } catch (error) {
    console.error("Erreur mesReperes:", error);
    return res.status(500).json({ message: "Erreur lors du calcul de vos repères." });
  }
}

// Les `nombre` derniers mois civils à l'heure de Cotonou, du plus récent au plus ancien : { mois: 'AAAA-MM', debut, fin, jours }
function moisCotonou(nombre, maintenant = new Date()) {
  const local = new Date(maintenant.getTime() + HEURE_COTONOU_MS);
  const annee = local.getUTCFullYear();
  const mois = local.getUTCMonth();
  return Array.from({ length: nombre }, (_, i) => {
    const premier = new Date(Date.UTC(annee, mois - i, 1));
    return {
      mois: `${premier.getUTCFullYear()}-${String(premier.getUTCMonth() + 1).padStart(2, '0')}`,
      debut: new Date(premier.getTime() - HEURE_COTONOU_MS),
      fin: new Date(Date.UTC(annee, mois - i + 1, 1) - HEURE_COTONOU_MS),
      jours: new Date(Date.UTC(annee, mois - i + 1, 0)).getUTCDate()
    };
  });
}

// Historique d'un client dont l'analyse tourne : { mois: [{ mois: 'AAAA-MM', livraisons, famillesPresentes,
//   fruitsLegumesGParPersonneJour, joursRepas }] } : 6 mois civils (heure de Cotonou), du plus récent au plus ancien ;
//   jours couverts d'un mois plafonnés à son nombre de jours ; mois sans livraison : livraisons 0 et valeurs null
async function historiqueDuClient(userId, { profil, valeurs }) {
  const periodes = moisCotonou(MOIS_HISTORIQUE);
  const { commandes, fiches } = await livraisonsDuClient(userId, periodes.at(-1).debut, periodes[0].fin);
  return {
    mois: periodes.map(p => {
      const duMois = commandes.filter(c => c.date >= p.debut && c.date < p.fin);
      if (!duMois.length) return { mois: p.mois, livraisons: 0, famillesPresentes: null, fruitsLegumesGParPersonneJour: null, joursRepas: null };
      const r = reperesDe(duMois, fiches, profil, valeurs, p.jours);
      return { mois: p.mois, livraisons: duMois.length, famillesPresentes: r.famillesPresentes, fruitsLegumesGParPersonneJour: r.fruitsLegumesGParPersonneJour, joursRepas: r.joursRepas };
    })
  };
}

// GET /api/auth/nutrition/historique -> historiqueDuClient du client connecté
async function monHistorique(req, res) {
  try {
    const contexte = await contexteAnalyse(req, res);
    if (!contexte) return;
    const reponse = await historiqueDuClient(req.user.id, contexte);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json(reponse);
  } catch (error) {
    console.error("Erreur monHistorique:", error);
    return res.status(500).json({ message: "Erreur lors du chargement de votre historique." });
  }
}

// PUT /api/auth/nutrition/objectif  { objectif } -> { message, objectifDuMois } : un des objectifs publiés, mot pour mot
//   (liste fermée, aucun champ libre), pour le mois en cours. Donnée du client : jamais journalisée.
async function choisirObjectif(req, res) {
  try {
    const contexte = await contexteAnalyse(req, res);
    if (!contexte) return;
    const objectif = objet(req.body) ? req.body.objectif : undefined;
    if (typeof objectif !== 'string' || !(contexte.valeurs.objectifs ?? []).includes(objectif)) {
      return res.status(400).json({ message: "Choisissez un objectif dans la liste proposée." });
    }
    const objectifDuMois = { texte: objectif, mois: moisCotonou(1)[0].mois, date: new Date() };
    // Analyse revérifiée à l'écriture : une désactivation entre-temps l'emporte
    const { matchedCount } = await ProfilNutrition.updateOne({ userId: req.user.id, 'analyse.active': true }, { $set: { objectifDuMois } }, { runValidators: true });
    if (!matchedCount) return res.status(409).json({ message: "Activez d'abord l'analyse de vos livraisons." });
    return res.status(200).json({ message: "Objectif du mois enregistré.", objectifDuMois });
  } catch (error) {
    console.error("Erreur choisirObjectif:", error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement de votre objectif." });
  }
}

// DELETE /api/auth/nutrition/objectif -> { message }
async function retirerObjectif(req, res) {
  try {
    const contexte = await contexteAnalyse(req, res);
    if (!contexte) return;
    await ProfilNutrition.updateOne({ userId: req.user.id }, { $set: { objectifDuMois: null } });
    return res.status(200).json({ message: "Objectif du mois retiré." });
  } catch (error) {
    console.error("Erreur retirerObjectif:", error);
    return res.status(500).json({ message: "Erreur lors du retrait de votre objectif." });
  }
}

// ------------------------------------------------------------------
// Entretiens nutritionnels (étape 2) : questionnaire des 7 jours (SCA) et rappel de 24 h, avec un accord distinct
// du client (profil.entretiens). Le client vient toujours de la session ; le client ne voit que ses réponses, jamais
// un score. Journaux du serveur : le message de l'erreur seulement, jamais une réponse.
// ------------------------------------------------------------------

// Erreurs de validation de Mongoose : leur message peut citer la valeur refusée, donc leur nom seulement
const messageErreur = (e) => (e instanceof mongoose.Error.ValidationError || e instanceof mongoose.Error.CastError ? e.name : e?.message);

const vide = (v) => v === undefined || v === null || v === '';
const SCORE_SCA_MAX = 7 * GROUPES_SCA.reduce((s, g) => s + g.poids, 0); // 7 jours × somme des poids = 112

// Seuils du SCA réglés par la nutritionniste ou l'admin (rangés avec les paramètres des simulateurs) ; vides par défaut
async function lireSeuils() {
  const s = (await Parametres.findOne({ cle: 'general' }).select('seuilsSca').lean())?.seuilsSca;
  return { seuil1: s?.seuil1 ?? null, seuil2: s?.seuil2 ?? null, source: s?.source ?? '' };
}

// Accord en vigueur = donné avec le texte d'information actuel (VERSION_ENTRETIENS)
const accordDe = (profil) => ({
  actif: profil?.entretiens?.actif === true && profil.entretiens.version === VERSION_ENTRETIENS,
  date: profil?.entretiens?.date ?? null,
  version: profil?.entretiens?.version ?? ''
});

// Routes des entretiens côté client : comptes clients seulement (checkRole(['user']) dans routes/auth.js)

// POST /api/auth/nutrition/entretiens/accord  { consentement: true, version: VERSION_ENTRETIENS } -> { message, accord }
//   409 sans suivi alimentaire (profil)
async function accepterEntretiens(req, res) {
  try {
    const corps = objet(req.body) ? req.body : {};
    if (corps.consentement !== true) return res.status(400).json({ message: "Cochez la case « J'accepte les entretiens nutritionnels » pour continuer." });
    if (corps.version !== VERSION_ENTRETIENS) return res.status(400).json({ message: "Le texte d'information a changé : rechargez la page et relisez-le avant de donner votre accord." });
    const profil = await ProfilNutrition.findOneAndUpdate({ userId: req.user.id },
      { $set: { entretiens: { actif: true, date: new Date(), version: VERSION_ENTRETIENS } } },
      { returnDocument: 'after' }).select('entretiens').lean();
    if (!profil) return res.status(409).json({ message: "Remplissez d'abord votre suivi alimentaire." });
    return res.status(200).json({ message: "Accord aux entretiens nutritionnels enregistré.", accord: accordDe(profil) });
  } catch (error) {
    console.error("Erreur accepterEntretiens:", messageErreur(error));
    return res.status(500).json({ message: "Erreur lors de l'enregistrement de votre accord." });
  }
}

// DELETE /api/auth/nutrition/entretiens/accord -> { message } : accord retiré et tous les entretiens du client effacés
//   (toujours possible, même sans suivi)
async function retirerAccordEntretiens(req, res) {
  try {
    await ProfilNutrition.updateOne({ userId: req.user.id }, { $set: { entretiens: { actif: false, date: null, version: '' } } });
    await EntretienNutrition.deleteMany({ userId: req.user.id });
    return res.status(200).json({ message: "Accord retiré : vos entretiens nutritionnels sont effacés." });
  } catch (error) {
    console.error("Erreur retirerAccordEntretiens:", messageErreur(error));
    return res.status(500).json({ message: "Erreur lors du retrait de votre accord." });
  }
}

// ------------------------------------------------------------------
// Back-office : clients suivis, fiche, journal
// ------------------------------------------------------------------

// GET /api/admin/nutrition/clients?search&tri=alertes : clients ayant rempli le questionnaire (avec leur accord).
// Repères (lot 3) seulement si l'ouverture est faite et l'analyse du client active, sinon reperes et objectifDuMois null :
//   reperes: { famillesPresentes, aCompleter, fruitsLegumesGParPersonneJour, livraisons } sur les 90 derniers jours,
//   mêmes chiffres que GET /api/auth/nutrition/reperes (aucune livraison : livraisons 0, aCompleter 0, autres valeurs null).
// tri=alertes : le plus de repères à compléter d'abord, puis le prochain point le plus proche ; sinon par prochain point.
async function listerClientsSuivis(req, res) {
  try {
    await effacerSuivisInactifs(req);
    const [profils, doc] = await Promise.all([
      ProfilNutrition.find().populate('userId', 'username telephone quartier formuleHabituelle').sort({ prochainPoint: 1 }).lean(),
      ReperesNutrition.findOne({ cle: 'general' }).select('publie ouvertClients').lean()
    ]);
    const recherche = typeof req.query.search === 'string' && req.query.search.trim() ? new RegExp(echapperRegex(req.query.search.trim()), 'i') : null;

    const derniersSuivis = await SuiviNutrition.aggregate([
      { $sort: { createdAt: -1 } },
      { $group: { _id: '$userId', date: { $first: '$createdAt' }, type: { $first: '$type' } } }
    ]);
    const dernierParClient = new Map(derniersSuivis.map(s => [String(s._id), s]));

    const suivis = profils.filter(p => p.userId && (!recherche || recherche.test(p.userId.username) || recherche.test(p.userId.telephone || '')));
    // Une seule série de lectures pour tous les clients dont l'analyse tourne
    const ouvert = doc?.ouvertClients === true && !!doc.publie;
    const actifs = ouvert ? suivis.filter(analyseActive) : [];
    const { du, au } = fenetreReperes();
    const { commandes, fiches } = actifs.length ? await livraisonsDesClients(actifs.map(p => p.userId._id), du, au) : { commandes: [] };
    const parClient = new Map(actifs.map(p => [String(p.userId._id), []]));
    for (const c of commandes) parClient.get(c.userId).push(c);

    const reperesListe = (p) => {
      const siennes = parClient.get(String(p.userId._id));
      if (!siennes.length) return { famillesPresentes: null, aCompleter: 0, fruitsLegumesGParPersonneJour: null, livraisons: 0 };
      const r = reperesDe(siennes, fiches, p, doc.publie, FENETRE_JOURS);
      return {
        famillesPresentes: r.famillesPresentes, aCompleter: r.reperes.filter(x => x.etat === 'a-completer').length,
        fruitsLegumesGParPersonneJour: r.fruitsLegumesGParPersonneJour, livraisons: siennes.length
      };
    };

    const clients = suivis.map(p => {
      const visible = ouvert && analyseActive(p);
      return {
        userId: p.userId._id,
        nom: p.userId.username,
        telephone: p.userId.telephone || '',
        quartier: p.userId.quartier || '',
        formule: p.userId.formuleHabituelle || '',
        personnes: TRANCHES_AGE.reduce((s, t) => s + (p.foyer?.[t] || 0), 0),
        prochainPoint: p.prochainPoint,
        dernierSuivi: dernierParClient.get(String(p.userId._id)) || null,
        analyseActive: analyseActive(p),
        reperes: visible ? reperesListe(p) : null,
        objectifDuMois: visible ? objectifEnCours(p) : null
      };
    });
    if (req.query.tri === 'alertes') {
      const point = (c) => (c.prochainPoint ? new Date(c.prochainPoint).getTime() : Number.MAX_SAFE_INTEGER); // Sans point : en dernier
      clients.sort((a, b) => (b.reperes?.aCompleter ?? 0) - (a.reperes?.aCompleter ?? 0) || point(a) - point(b));
    }
    return res.status(200).json(clients);
  } catch (error) {
    console.error("Erreur listerClientsSuivis:", error);
    return res.status(500).json({ message: "Erreur lors du chargement des clients suivis." });
  }
}

// GET /api/admin/nutrition/clients/:userId : fiche (profil + journal)
async function ficheClient(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.userId)) return res.status(404).json({ message: "Client introuvable." });
    const [client, profil, journal] = await Promise.all([
      User.findOne({ _id: req.params.userId, role: 'user' }).select('username telephone quartier adresse formuleHabituelle').lean(),
      // Objectif du mois : seulement par /reperes, quand l'analyse tourne
      ProfilNutrition.findOne({ userId: req.params.userId }).select('-objectifDuMois').lean(),
      SuiviNutrition.find({ userId: req.params.userId }).populate('auteur', 'username').sort({ createdAt: -1 }).lean()
    ]);
    if (!client || !profil) return res.status(404).json({ message: "Ce client n'a pas rempli le questionnaire de suivi." });
    return res.status(200).json({ client, profil, journal });
  } catch (error) {
    console.error("Erreur ficheClient:", error);
    return res.status(500).json({ message: "Erreur lors du chargement de la fiche." });
  }
}

// GET /api/admin/nutrition/clients/:userId/reperes -> { reperes, historique, objectifDuMois } : mêmes réponses que
//   GET /api/auth/nutrition/reperes et /historique pour ce client ; 409 si l'ouverture n'est pas faite ou si son
//   analyse n'est pas active (consentement : visibles par le client, la nutritionniste et l'admin). Non journalisé.
async function reperesClient(req, res) {
  try {
    if (!mongoose.isValidObjectId(req.params.userId)) return res.status(404).json({ message: "Client introuvable." });
    const contexte = await contexteAnalyseDe(req.params.userId);
    if (contexte.refus) return res.status(409).json({ message: "Ce client n'a pas activé l'analyse de ses livraisons." });
    const [reperes, historique] = await Promise.all([
      reperesDuClient(req.params.userId, contexte),
      historiqueDuClient(req.params.userId, contexte)
    ]);
    res.set('Cache-Control', 'no-store');
    return res.status(200).json({ reperes, historique, objectifDuMois: objectifEnCours(contexte.profil) });
  } catch (error) {
    console.error("Erreur reperesClient:", error);
    return res.status(500).json({ message: "Erreur lors du chargement des repères du client." });
  }
}

// POST /api/admin/nutrition/clients/:userId/suivi  { type, contenu, visibleClient }
async function ajouterSuivi(req, res) {
  try {
    const { type, contenu } = req.body;
    if (!['Point mensuel', 'Recommandation', 'Note interne'].includes(type)) return res.status(400).json({ message: "Type de suivi invalide." });
    if (typeof contenu !== 'string' || !contenu.trim() || contenu.length > 2000) return res.status(400).json({ message: "Le contenu est obligatoire (2000 caractères maximum)." });

    const profil = mongoose.isValidObjectId(req.params.userId) ? await ProfilNutrition.findOne({ userId: req.params.userId }) : null;
    if (!profil) return res.status(404).json({ message: "Ce client n'a pas rempli le questionnaire de suivi." });

    // Une note interne n'est jamais montrée au client ; les autres le sont par défaut
    const visibleClient = type === 'Note interne' ? false : req.body.visibleClient !== false;
    const suivi = await SuiviNutrition.create({ userId: profil.userId, auteur: req.user.id, type, contenu: contenu.trim(), visibleClient });

    // Point mensuel fait : le suivant dans 30 jours (question 33)
    if (type === 'Point mensuel') {
      profil.prochainPoint = new Date(Date.now() + 30 * 86400 * 1000);
      await profil.save();
    }
    return res.status(201).json({ message: `${type} enregistré${type === 'Recommandation' ? 'e' : ''}.`, suivi, prochainPoint: profil.prochainPoint });
  } catch (error) {
    console.error("Erreur ajouterSuivi:", error);
    return res.status(500).json({ message: "Erreur lors de l'enregistrement du suivi." });
  }
}

// ------------------------------------------------------------------
// Back-office : entretiens nutritionnels et seuils du SCA (section « nutrition » : admin et nutritionniste)
// ------------------------------------------------------------------

// GET /api/admin/nutrition/seuils-sca -> { seuil1, seuil2, source } (null, null et '' tant qu'ils ne sont pas réglés)
async function obtenirSeuilsSca(req, res) {
  try {
    return res.status(200).json(await lireSeuils());
  } catch (error) {
    console.error("Erreur obtenirSeuilsSca:", messageErreur(error));
    return res.status(500).json({ message: "Erreur lors du chargement des seuils." });
  }
}

// PUT /api/admin/nutrition/seuils-sca  { seuil1, seuil2, source } -> { message, seuils } : les trois vides retirent les
//   seuils ; sinon 0 ≤ seuil1 < seuil2 ≤ 112 (nombres, « 21,5 » accepté) et source obligatoire (3 à 200 caractères).
//   Journalisé (valeurs et source : aucune donnée de client).
async function enregistrerSeuilsSca(req, res) {
  try {
    const corps = objet(req.body) ? req.body : {};
    let seuils = { seuil1: null, seuil2: null, source: '' };
    if (![corps.seuil1, corps.seuil2, corps.source].every(vide)) {
      const seuil1 = lireNombre(corps.seuil1);
      const seuil2 = lireNombre(corps.seuil2);
      const source = typeof corps.source === 'string' ? corps.source.trim() : '';
      if (!(seuil1 >= 0 && seuil1 < seuil2 && seuil2 <= SCORE_SCA_MAX)) {
        return res.status(400).json({ message: `Seuils : deux nombres de 0 à ${SCORE_SCA_MAX}, le premier plus petit que le second.` });
      }
      if (source.length < 3 || source.length > 200) return res.status(400).json({ message: "Citez la source des seuils (3 à 200 caractères)." });
      seuils = { seuil1, seuil2, source };
    }
    const p = await Parametres.obtenir();
    const avant = { seuil1: p.seuilsSca?.seuil1 ?? null, seuil2: p.seuilsSca?.seuil2 ?? null, source: p.seuilsSca?.source ?? '' };
    if (JSON.stringify(avant) === JSON.stringify(seuils)) return res.status(200).json({ message: "Aucun changement.", seuils });
    p.seuilsSca = seuils;
    await p.save();
    const nombre = (n) => String(n).replace('.', ',');
    await journaliser(req, {
      action: 'Modification', entite: 'Seuils du SCA', entiteId: p._id,
      resume: seuils.seuil1 === null ? 'Seuils du SCA retirés' : `Seuils du SCA : ${nombre(seuils.seuil1)} et ${nombre(seuils.seuil2)} (source : ${seuils.source})`,
      avant, apres: seuils
    });
    return res.status(200).json({ message: "Seuils enregistrés.", seuils });
  } catch (error) {
    console.error("Erreur enregistrerSeuilsSca:", messageErreur(error));
    return res.status(500).json({ message: "Erreur lors de l'enregistrement des seuils." });
  }
}

// ------------------------------------------------------------------
// Idées de repas par formule (D-18) : section « repas » (admin, gestionnaire, nutritionniste)
// ------------------------------------------------------------------

// slugs : packs existants (services/packService.js)
function lireMenu(body, slugs) {
  const formuleSlug = String(body.formuleSlug || '');
  const titre = typeof body.titre === 'string' ? body.titre.trim() : '';
  if (!slugs.includes(formuleSlug)) return { erreur: "Formule invalide." };
  if (!titre) return { erreur: "Le titre du menu est obligatoire." };
  const jours = JOURS.map(jour => {
    const saisi = Array.isArray(body.jours) ? body.jours.find(j => j?.jour === jour) : null;
    return { jour, dejeuner: String(saisi?.dejeuner ?? '').trim().slice(0, 200), diner: String(saisi?.diner ?? '').trim().slice(0, 200) };
  });
  if (!jours.some(j => j.dejeuner || j.diner)) return { erreur: "Renseignez au moins un repas." };
  // L'auteur garde l'idée en brouillon ou la soumet ; seule la décision de l'admin la publie
  const statut = body.statut === 'À valider' ? 'À valider' : 'Brouillon';
  return { menu: { formuleSlug, titre, jours, conseil: String(body.conseil ?? '').trim().slice(0, 500), statut } };
}

// GET /api/admin/repas
async function listerMenus(req, res) {
  try {
    const menus = await MenuType.find().populate('auteur', 'username').populate('validePar', 'username').sort({ formuleSlug: 1, updatedAt: -1 }).lean();
    return res.status(200).json(menus);
  } catch (error) {
    console.error("Erreur listerMenus:", error);
    return res.status(500).json({ message: "Erreur lors du chargement des menus." });
  }
}

// POST /api/admin/repas
async function creerMenu(req, res) {
  try {
    const { menu, erreur } = lireMenu(req.body, (await listerPacks()).map(p => p.slug));
    if (erreur) return res.status(400).json({ message: erreur });
    const cree = await MenuType.create({ ...menu, auteur: req.user.id });
    await journaliser(req, { action: 'Création', entite: 'Idée de repas', entiteId: cree._id, resume: `Idée de repas « ${cree.titre} » : ${cree.statut.toLowerCase()}` });
    return res.status(201).json(cree);
  } catch (error) {
    console.error("Erreur creerMenu:", error);
    return res.status(500).json({ message: "Erreur lors de la création du menu." });
  }
}

// PUT /api/admin/repas/:id : toute modification retire la publication (nouvelle validation nécessaire)
async function modifierMenu(req, res) {
  try {
    const { menu, erreur } = lireMenu(req.body, (await listerPacks()).map(p => p.slug));
    if (erreur) return res.status(400).json({ message: erreur });
    const maj = mongoose.isValidObjectId(req.params.id)
      ? await MenuType.findByIdAndUpdate(req.params.id, { $set: { ...menu, auteur: req.user.id, validePar: null, valideLe: null, remarque: '' } }, { returnDocument: 'after', runValidators: true })
      : null;
    if (!maj) return res.status(404).json({ message: "Idée de repas introuvable." });
    await journaliser(req, { action: 'Modification', entite: 'Idée de repas', entiteId: maj._id, resume: `Idée de repas « ${maj.titre} » modifiée : ${maj.statut.toLowerCase()}` });
    return res.status(200).json(maj);
  } catch (error) {
    console.error("Erreur modifierMenu:", error);
    return res.status(500).json({ message: "Erreur lors de la modification du menu." });
  }
}

// DELETE /api/admin/repas/:id : une idée publiée ne se supprime que par l'admin
async function supprimerMenu(req, res) {
  try {
    const idee = mongoose.isValidObjectId(req.params.id) ? await MenuType.findById(req.params.id) : null;
    if (!idee) return res.status(404).json({ message: "Idée de repas introuvable." });
    if (idee.statut === 'Publié' && req.user.role !== 'admin') return res.status(403).json({ message: "Une idée publiée ne se supprime que par l'admin." });
    await idee.deleteOne();
    await journaliser(req, { action: 'Suppression', entite: 'Idée de repas', entiteId: idee._id, resume: `Idée de repas « ${idee.titre} » supprimée` });
    return res.status(200).json({ message: "Idée de repas supprimée." });
  } catch (error) {
    console.error("Erreur supprimerMenu:", error);
    return res.status(500).json({ message: "Erreur lors de la suppression du menu." });
  }
}

// POST /api/admin/repas/:id/decision  { decision: 'publier' | 'renvoyer', remarque } : admin seulement (le porteur valide)
async function deciderMenu(req, res) {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: "Seul l'admin publie une idée de repas." });
    const { decision } = req.body;
    const remarque = typeof req.body.remarque === 'string' ? req.body.remarque.trim().slice(0, 500) : '';
    if (!['publier', 'renvoyer'].includes(decision)) return res.status(400).json({ message: "Décision invalide." });
    if (decision === 'renvoyer' && remarque.length < 3) return res.status(400).json({ message: "Indiquez ce qu'il faut revoir." });
    const idee = mongoose.isValidObjectId(req.params.id) ? await MenuType.findById(req.params.id) : null;
    if (!idee) return res.status(404).json({ message: "Idée de repas introuvable." });
    if (decision === 'publier') {
      if (idee.statut === 'Publié') return res.status(400).json({ message: "Cette idée est déjà publiée." });
      Object.assign(idee, { statut: 'Publié', validePar: req.user.id, valideLe: new Date(), remarque: '' });
    } else {
      Object.assign(idee, { statut: 'Brouillon', validePar: null, valideLe: null, remarque });
    }
    await idee.save();
    await journaliser(req, { action: 'Validation', entite: 'Idée de repas', entiteId: idee._id, resume: `Idée de repas « ${idee.titre} » ${decision === 'publier' ? 'publiée' : `renvoyée en brouillon : ${remarque}`}` });
    return res.status(200).json({ message: decision === 'publier' ? "Idée de repas publiée." : "Idée renvoyée en brouillon." , idee });
  } catch (error) {
    console.error("Erreur deciderMenu:", error);
    return res.status(500).json({ message: "Erreur lors de la décision." });
  }
}

module.exports = {
  monSuivi, enregistrerProfil, supprimerMonSuivi,
  activerAnalyse, modifierAnalyse, desactiverAnalyse, mesReperes, monHistorique, choisirObjectif, retirerObjectif, effacerSuivisInactifs,
  accepterEntretiens, retirerAccordEntretiens,
  listerClientsSuivis, ficheClient, reperesClient, ajouterSuivi,
  obtenirSeuilsSca, enregistrerSeuilsSca,
  listerMenus, creerMenu, modifierMenu, supprimerMenu, deciderMenu
};
