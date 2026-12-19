const mongoose = require('mongoose');

// Message groupé envoyé aux clients par l'admin ou le coordinateur (section « messages ») : e-mail par Resend et/ou
// file de liens WhatsApp (wa.me) envoyés un par un par l'équipe. Contrat : docs-internes/admin/CONTRAT-messages-groupes.md.
// Ni adresse e-mail ni numéro de téléphone ici : seulement la référence du compte.

const CANAUX = ['email', 'whatsapp'];
// Offre (promotion, nouveau pack, compléments) : seulement aux clients qui ont donné leur accord ou ont été livrés
const TYPES = ['information', 'offre'];

const destinataireSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  email: { type: String, enum: ['envoye', 'echec', null], default: null }, // null : e-mail non demandé
  idResend: { type: String, default: '' },
  erreur: { type: String, maxlength: 200, default: '' },
  whatsapp: { type: String, enum: ['a_faire', 'fait', null], default: null } // null : pas dans la file (sans téléphone, désinscrit)
}, { _id: false });

const envoiGroupeSchema = new mongoose.Schema({
  auteur: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: TYPES, required: true },
  canaux: {
    type: [{ type: String, enum: CANAUX }],
    validate: { validator: (v) => v.length >= 1 && new Set(v).size === v.length, message: 'Canaux invalides.' }
  },
  objet: {
    type: String, trim: true, maxlength: 120, default: '',
    required: function () { return this.canaux.includes('email'); }
  },
  texte: { type: String, required: true, trim: true, minlength: 1, maxlength: 2000 },
  destinataires: [destinataireSchema]
}, { timestamps: true });

// Historique des messages groupés effacé deux ans après l'envoi (index TTL)
envoiGroupeSchema.index({ createdAt: 1 }, { expireAfterSeconds: 730 * 24 * 3600, name: 'effacement_apres_deux_ans' });

module.exports = {
  EnvoiGroupe: mongoose.model('EnvoiGroupe', envoiGroupeSchema),
  CANAUX, TYPES
};
