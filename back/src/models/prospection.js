const mongoose = require('mongoose');

// Prospection des participants aux enquêtes (section « prospection » : admin et coordinateur).
// Contrat : docs-internes/prospection/CONTRAT.md. Les numéros sont normalisés (« 229… », utils/texte.js) ;
// le journal n'en contient jamais, ni les prénoms.

const TYPES_SOURCE = ['enquete_site', 'import'];
const STATUTS_PROSPECT = ['a_contacter', 'contacte', 'interesse', 'client', 'refus'];
const TYPES_MESSAGE = ['merci', 'offre'];
const MODES_OFFRE = ['direct', 'merci_puis_oui'];
const TYPES_AVANTAGE = ['pourcentage', 'montant'];
// Dossier d'un participant effacé un an après la dernière action de l'équipe (index TTL sur supprimerLe)
const CONSERVATION_MS = 365 * 24 * 3600 * 1000;
const NUMERO = /^229(\d{8}|\d{10})$/;
const { ObjectId } = mongoose.Schema.Types;

// Origine d'une liste : l'enquête du site (créée d'office, intouchable) ou une fiche du porteur importée.
// texteAccord : le texte exact de l'accord donné par les participants.
const sourceSchema = new mongoose.Schema({
  nom: { type: String, required: true, trim: true, minlength: 1, maxlength: 80, unique: true },
  type: { type: String, enum: TYPES_SOURCE, required: true },
  texteAccord: { type: String, required: true, trim: true, minlength: 1, maxlength: 500 },
  collecteLe: { type: Date, default: null }
}, { timestamps: true });

const messageEnvoyeSchema = new mongoose.Schema({
  type: { type: String, enum: TYPES_MESSAGE, required: true },
  le: { type: Date, required: true },
  par: { type: ObjectId, ref: 'User', required: true }
}, { _id: false });

const prospectSchema = new mongoose.Schema({
  prenom: { type: String, trim: true, maxlength: 50, default: '' },
  telephone: { type: String, required: true, unique: true, match: NUMERO },
  source: { type: ObjectId, ref: 'SourceProspection', required: true },
  reponseEnquete: { type: ObjectId, ref: 'ReponseEnquete', default: null },
  besoins: { type: String, trim: true, maxlength: 300, default: '' },
  dejaClient: { type: Boolean, default: false }, // Compte client au même numéro avec une commande « Livrée »
  statut: { type: String, enum: STATUTS_PROSPECT, default: 'a_contacter' },
  contacteLe: { type: Date, default: null },
  interesseLe: { type: Date, default: null }, // Preuve du OUI en mode merci_puis_oui
  clientLe: { type: Date, default: null },
  derniereActionLe: { type: Date, required: true },
  messagesEnvoyes: { type: [messageEnvoyeSchema], default: [] },
  supprimerLe: { type: Date, required: true } // derniereActionLe + 365 jours
}, { timestamps: true });

prospectSchema.index({ supprimerLe: 1 }, { expireAfterSeconds: 0, name: 'effacement_un_an_apres_derniere_action' });

// Numéros qui ont répondu STOP : on ne leur écrit plus jamais. Conservation selon l'avis de la conformité :
// aucun effacement automatique par défaut.
const oppositionSchema = new mongoose.Schema({
  telephone: { type: String, required: true, unique: true, match: NUMERO },
  le: { type: Date, required: true, default: Date.now }
}, { versionKey: false });

// L'offre en cours : un seul document (cle « courante »), modifié par l'admin et journalisé
const offreSchema = new mongoose.Schema({
  cle: { type: String, default: 'courante', unique: true },
  titre: { type: String, required: true, trim: true, minlength: 1, maxlength: 80 },
  avantage: {
    type: { type: String, enum: TYPES_AVANTAGE, required: true },
    valeur: { type: Number, required: true, min: 1, max: 100000 }
  },
  dateFin: { type: Date, required: true }, // Jour à 0 h UTC : dernier jour de l'offre, à l'heure de Cotonou
  conditions: { type: String, trim: true, maxlength: 300, default: '' },
  mode: { type: String, enum: MODES_OFFRE, required: true },
  messageOffre: { type: String, required: true, trim: true, minlength: 1, maxlength: 700 },
  messageMerci: { type: String, trim: true, maxlength: 700, default: '' }
}, { timestamps: true });

module.exports = {
  SourceProspection: mongoose.model('SourceProspection', sourceSchema),
  Prospect: mongoose.model('Prospect', prospectSchema),
  OppositionProspection: mongoose.model('OppositionProspection', oppositionSchema),
  OffreProspection: mongoose.model('OffreProspection', offreSchema),
  TYPES_SOURCE, STATUTS_PROSPECT, TYPES_MESSAGE, MODES_OFFRE, TYPES_AVANTAGE, CONSERVATION_MS
};
