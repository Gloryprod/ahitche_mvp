const mongoose = require('mongoose');

// Bonus d'un client, saisi par l'admin (produit offert, réduction, remplacement d'un produit manquant ou abîmé…) :
// une information visible du client dans son espace, qui ne change jamais le prix d'une commande (une réduction passe
// toujours par la remise de la commande, validée par l'admin).
// À remettre -> Remis ou Annulé (motif interne) ; Remis -> À remettre pour corriger une erreur.

const TYPES_BONUS = ['Produit offert', 'Réduction', 'Remplacement', 'Autre'];
const STATUTS_BONUS = ['À remettre', 'Remis', 'Annulé'];

const bonusSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  type: { type: String, enum: TYPES_BONUS, required: true },
  libelle: { type: String, required: true, trim: true, minlength: 3, maxlength: 160 }, // Visible du client
  // FCFA, entier ; obligatoire pour une réduction
  montant: {
    type: Number, default: null, min: 0, max: 1000000,
    validate: { validator: (v) => v === null || Number.isInteger(v), message: 'Montant entier attendu.' },
    required: function () { return this.type === 'Réduction'; }
  },
  commandeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
  statut: { type: String, enum: STATUTS_BONUS, default: 'À remettre' },
  remisLe: { type: Date, default: null },
  motifAnnulation: { type: String, trim: true, maxlength: 300, default: '' }, // Interne, jamais envoyé au client
  creePar: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null }
}, { timestamps: true });

module.exports = {
  Bonus: mongoose.model('Bonus', bonusSchema),
  TYPES_BONUS, STATUTS_BONUS
};
