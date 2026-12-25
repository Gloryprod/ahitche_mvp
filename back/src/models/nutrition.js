const mongoose = require('mongoose');
const { CODES_FAMILLES, GROUPES_SCA } = require('../config/nutrition');

// Suivi alimentaire (docs/conception-menu-admin.md, Nutrition et point 4.2).
// v1 : uniquement des données NON sensibles. Aucune donnée de santé (maladies, allergies, objectifs médicaux)
// ni de conviction (interdits religieux) : ces champs attendront l'autorisation préalable de l'APDP
// (Code du numérique, loi 2017-20, article 394).

const TRANCHES_AGE = ['0-5', '6-12', '13-17', '18-59', '60+'];
const OBJECTIFS = ['Manger plus équilibré', 'Varier les repas', 'Cuisiner plus vite', 'Maîtriser le budget', 'Repas adaptés aux enfants'];
const VERSION_CONSENTEMENT = '2026-10-v1';
// Consentement distinct à l'analyse des livraisons (repères alimentaires, lot 2 ; texte : concept, section 5.1)
const VERSION_ANALYSE = '2026-12-v2';
// Accord distinct aux entretiens nutritionnels (étape 2) : un nouveau texte d'information demande un nouvel accord
const VERSION_ENTRETIENS = '2026-12-v1';

// Profil du foyer, rempli par le client dans son espace
const profilSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  foyer: {
    '0-5': { type: Number, default: 0, min: 0, max: 20 },
    '6-12': { type: Number, default: 0, min: 0, max: 20 },
    '13-17': { type: Number, default: 0, min: 0, max: 20 },
    '18-59': { type: Number, default: 0, min: 0, max: 20 },
    '60+': { type: Number, default: 0, min: 0, max: 20 }
  },
  objectifs: [{ type: String, enum: OBJECTIFS }],
  platsAimes: { type: String, trim: true, maxlength: 500, default: '' },
  alimentsNonAimes: { type: String, trim: true, maxlength: 500, default: '' }, // Goûts uniquement (pas d'allergies en v1)
  consentement: {
    date: { type: Date, required: true },
    version: { type: String, required: true }
  },
  prochainPoint: { type: Date, default: null }, // Point mensuel (question 33)
  // Analyse des livraisons (lot 2) : activée par le client seul (jamais d'office). La désactivation efface les accords
  // et les familles achetées ailleurs ; rien du calcul n'est enregistré.
  famillesAilleurs: [{ type: String, enum: CODES_FAMILLES }],
  analyse: {
    active: { type: Boolean, default: false },
    date: { type: Date, default: null },
    version: { type: String, default: '' }
  },
  accordWhatsApp: {
    actif: { type: Boolean, default: false },
    date: { type: Date, default: null }
  },
  // Entretiens nutritionnels (étape 2) : accord donné et retiré par le client seul ; le retrait efface ses entretiens
  entretiens: {
    actif: { type: Boolean, default: false },
    date: { type: Date, default: null },
    version: { type: String, default: '' }
  },
  // Objectif du mois (lot 3) : un des objectifs publiés, mot pour mot (liste fermée) ; ne vaut que pour son mois
  // (heure de Cotonou). Effacé avec l'analyse.
  objectifDuMois: {
    type: new mongoose.Schema({
      texte: { type: String, required: true, maxlength: 120 },
      mois: { type: String, required: true, match: /^\d{4}-(0[1-9]|1[0-2])$/ },
      date: { type: Date, required: true }
    }, { _id: false }),
    default: null
  }
}, { timestamps: true });

// Journal du suivi dans la fiche client
const suiviSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  auteur: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: ['Point mensuel', 'Recommandation', 'Note interne'], required: true },
  contenu: { type: String, required: true, trim: true, maxlength: 2000 },
  visibleClient: { type: Boolean, default: false } // Recommandations et points mensuels : visibles dans l'espace client
}, { timestamps: true });

// Idées de repas par formule (D-18) : rédigées par l'équipe (gestionnaire, nutritionniste), sans conseil de santé,
// publiées seulement après validation du porteur (admin). Brouillon -> À valider -> Publié (ou renvoyée en brouillon).
const JOURS = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];
const STATUTS_IDEE = ['Brouillon', 'À valider', 'Publié'];
const MENTION_SANTE = "Ces conseils ne remplacent pas l'avis d'un professionnel de santé."; // Q 11.5
const menuSchema = new mongoose.Schema({
  formuleSlug: { type: String, required: true, match: /^ahi-[a-z][a-z0-9]{1,19}$/ }, // Pack existant : contrôlé par le contrôleur (packService)
  titre: { type: String, required: true, trim: true, maxlength: 120 },
  jours: [{
    _id: false,
    jour: { type: String, enum: JOURS },
    dejeuner: { type: String, trim: true, maxlength: 200, default: '' },
    diner: { type: String, trim: true, maxlength: 200, default: '' }
  }],
  conseil: { type: String, trim: true, maxlength: 500, default: '' },
  actif: { type: Boolean, default: true }, // Ancien affichage, remplacé par le statut
  statut: { type: String, enum: STATUTS_IDEE, default: 'Brouillon' },
  auteur: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  validePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  valideLe: { type: Date, default: null },
  remarque: { type: String, trim: true, maxlength: 500, default: '' } // Motif d'un renvoi en brouillon
}, { timestamps: true });

// Entretiens nutritionnels (étape 2), avec l'accord distinct du client : score de consommation alimentaire (SCA) du PAM
// sur 7 jours (jours de consommation de chacun des 8 groupes ; null = sans réponse) et rappel de 24 h du répondant.
// Remplis par le client (Brouillon, Envoyé) ou par la nutritionniste pendant l'entretien, validés par elle. Données
// nominatives : autorisation de l'APDP déclarée par le porteur le 24/12/2026. Aucun texte libre sur la santé, aucun
// « pourquoi » d'un moment sans repas (un jeûne révélerait une religion) ; scores calculés à la lecture, jamais
// enregistrés. Un seul entretien non validé par client. Effacement : supprimerLe (index TTL), recalculé pour tous les
// entretiens du client à chaque écriture (controllers/NutritionController.js, prolongerConservation).
const STATUTS_ENTRETIEN = ['Brouillon', 'Envoyé', 'Validé'];
const STATUTS_EN_COURS = ['Brouillon', 'Envoyé'];
const MOMENTS_RAPPEL = ['Matin', 'Midi', 'Soir', 'Entre les repas'];
const MOYENS_ENTRETIEN = ['Téléphone', 'WhatsApp', 'Visite'];
const MAX_LIGNES_RAPPEL = 40;
const CONSERVATION_ENTRETIENS_MS = 365 * 86400 * 1000; // Un an (décision du porteur)

// Messages sans la valeur refusée : une erreur de validation ne doit jamais recopier une réponse dans les journaux
const joursSca = {
  type: Number, default: null, min: [0, 'Jours de 0 à 7.'], max: [7, 'Jours de 0 à 7.'],
  validate: { validator: (v) => v === null || Number.isInteger(v), message: 'Nombre de jours entier attendu.' }
};
const ligneRappelSchema = new mongoose.Schema({
  moment: { type: String, enum: { values: MOMENTS_RAPPEL, message: 'Moment inconnu.' }, required: true },
  aliment: { type: String, required: true, trim: true, maxlength: [80, 'Aliment trop long.'] },
  quantite: { type: String, trim: true, maxlength: [40, 'Quantité trop longue.'], default: '' }, // Mesure ménagère
  famille: { type: String, enum: { values: CODES_FAMILLES, message: 'Famille inconnue.' }, default: null } // Classée par l'équipe
}, { _id: false });

const entretienSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  statut: { type: String, enum: STATUTS_ENTRETIEN, default: 'Brouillon' },
  sca: Object.fromEntries(GROUPES_SCA.map(g => [g.code, joursSca])),
  rappel24h: {
    type: [ligneRappelSchema], default: [],
    validate: { validator: (v) => v.length <= MAX_LIGNES_RAPPEL, message: `${MAX_LIGNES_RAPPEL} lignes au plus.` }
  },
  momentsVides: [{ type: String, enum: { values: MOMENTS_RAPPEL, message: 'Moment inconnu.' } }], // Rien mangé à ce moment
  moyen: { type: String, enum: { values: MOYENS_ENTRETIEN, message: 'Moyen inconnu.' }, default: null }, // Saisi par l'équipe
  dateEntretien: { type: Date, default: null },
  reponsesLe: { type: Date, default: Date.now }, // Dernières réponses : création ou modification (client ou équipe)
  validePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  valideLe: { type: Date, default: null },
  supprimerLe: { type: Date, required: true, default: () => new Date(Date.now() + CONSERVATION_ENTRETIENS_MS) }
}, { timestamps: true, optimisticConcurrency: true }); // Deux saisies en même temps : la seconde est refusée (VersionError)

entretienSchema.index({ userId: 1, dateEntretien: -1 });
entretienSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { statut: { $in: STATUTS_EN_COURS } }, name: 'un_entretien_en_cours_par_client' });
entretienSchema.index({ supprimerLe: 1 }, { expireAfterSeconds: 0, name: 'effacement_un_an_apres_le_dernier_entretien' });

module.exports = {
  ProfilNutrition: mongoose.model('ProfilNutrition', profilSchema),
  SuiviNutrition: mongoose.model('SuiviNutrition', suiviSchema),
  MenuType: mongoose.model('MenuType', menuSchema),
  EntretienNutrition: mongoose.model('EntretienNutrition', entretienSchema),
  TRANCHES_AGE, OBJECTIFS, JOURS, VERSION_CONSENTEMENT, VERSION_ANALYSE, VERSION_ENTRETIENS, STATUTS_IDEE, MENTION_SANTE,
  STATUTS_ENTRETIEN, STATUTS_EN_COURS, MOMENTS_RAPPEL, MOYENS_ENTRETIEN, MAX_LIGNES_RAPPEL, CONSERVATION_ENTRETIENS_MS
};
